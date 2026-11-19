import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchAirQuality } from '../api/airQuality';
import { fetchElevations } from '../api/elevation';
import { fetchForecasts } from '../api/forecast';
import { fetchRoutes } from '../api/routing';
import { chooseRoutes, orderAlong, closedPassIds, type ClosureNote } from '../domain/closure';
import { buildJourney, haversineKm, withGrades } from '../domain/journey';
import { MODES } from '../domain/modes';
import { assignForecastPoints, buildPlan, forecastDaysNeeded, forecastGridFor, recommend, type Plan } from '../domain/window';
import { ApiError, isAbort } from '../lib/http';
import { loadSaved } from '../lib/offline';
import type { TripRequest } from '../lib/trip';
import { seedStops } from './useStops';

export type PlanStage = 'routes' | 'forecast';

export type PlanState =
  | { status: 'idle' }
  | { status: 'loading'; stage: PlanStage; trip: TripRequest }
  /** `savedMs`: this is a copy saved for offline use, read at that time, not a fresh plan. */
  | { status: 'ready'; plan: Plan; trip: TripRequest; savedMs?: number }
  | { status: 'error'; message: string; retryable: boolean; trip: TripRequest };

/** Plans longer than this are outside what the hourly forecast can usefully cover. */
const MAX_TRIP_S = 6 * 24 * 3600;

export async function computePlan(
  trip: TripRequest,
  onStage: (s: PlanStage) => void,
  signal: AbortSignal,
): Promise<Plan> {
  const mode = MODES[trip.mode];
  const straight = haversineKm([trip.from.lng, trip.from.lat], [trip.to.lng, trip.to.lat]);
  if (straight < 0.3) throw new ApiError('Planner', 'client', 'Start and destination are the same place.');

  onStage('routes');
  const nowMs = Date.now();
  const ends = [trip.from, ...(trip.via ?? []), trip.to];
  let raw = await fetchRoutes(mode.profile, ends, signal);
  let closures: ClosureNote[] = [];
  const choice = chooseRoutes(raw, nowMs);
  if (choice.retryVia.length) {
    try {
      const via = orderAlong(trip.from, trip.to, [...(trip.via ?? []), ...choice.retryVia.map((d) => d.via)]);
      const again = await fetchRoutes(mode.profile, via, signal);
      const before = new Set(choice.routes.flatMap((r) => closedPassIds(r.coordinates, nowMs)));
      const open = chooseRoutes(again, nowMs);
      const after = new Set(open.routes.flatMap((r) => closedPassIds(r.coordinates, nowMs)));
      const improved = [...before].some((id) => !after.has(id));
      if (improved) {
        raw = open.routes;
        closures = [
          ...choice.retryVia.filter((d) => !after.has(d.passId)).map((d) => ({ passId: d.passId, viaName: d.viaName })),
          ...open.avoided,
        ];
      } else {
        raw = choice.routes;
        closures = choice.avoided;
      }
    } catch (err) {
      if (isAbort(err)) throw err;
      raw = choice.routes;
      closures = choice.avoided;
    }
  } else {
    raw = choice.routes;
    closures = choice.avoided;
  }
  let journeys = raw.slice(0, 3).map((r, i) => {
    const journey = buildJourney(r, mode, i);
    return closures.length ? { ...journey, closures } : journey;
  });
  const longest = Math.max(...journeys.map((j) => j.totalS));
  if (longest > MAX_TRIP_S) {
    throw new ApiError(
      'Planner',
      'client',
      `This ${mode.verb} takes over 6 days, longer than the forecast can cover. Try a shorter leg.`,
    );
  }

  onStage('forecast');
  const longestKm = Math.max(...journeys.map((j) => j.distanceKm));
  const assignment = assignForecastPoints(journeys, forecastGridFor(mode.forecastGridDeg, longestKm));
  const allCheckpoints = journeys.flatMap((j) => j.checkpoints);
  // Weather is required; air quality and terrain enrich the plan but never block it.
  const [forecasts, air, elevations] = await Promise.all([
    fetchForecasts(assignment.points, forecastDaysNeeded(nowMs, longest), signal),
    fetchAirQuality(assignment.points, signal).catch(() => null),
    fetchElevations(allCheckpoints, signal).catch(() => null),
  ]);
  if (air) {
    forecasts.forEach((f, k) => {
      const byHour = air[k];
      f.hours.forEach((h, j) => {
        h.aqi = byHour?.get(f.startMs + j * 3_600_000) ?? null;
      });
    });
  }
  if (elevations) {
    let at = 0;
    journeys = journeys.map((j) => {
      const slice = elevations.slice(at, at + j.checkpoints.length);
      at += j.checkpoints.length;
      return withGrades(j, slice);
    });
  }
  return buildPlan({
    mode,
    loadLbs: trip.loadLbs,
    nowMs,
    journeys,
    forecasts,
    assignment,
    coverage: { air: Boolean(air), terrain: Boolean(elevations) },
    deadlineMs: trip.arriveBy ?? null,
  });
}

export function usePlan() {
  const [state, setState] = useState<PlanState>({ status: 'idle' });
  const controller = useRef<AbortController | null>(null);

  const run = useCallback(async (trip: TripRequest) => {
    controller.current?.abort();
    const ctrl = new AbortController();
    controller.current = ctrl;
    setState({ status: 'loading', stage: 'routes', trip });
    // No connection, and this trip was saved: open the saved copy (it says when it was read).
    const saved = async () => {
      const s = await loadSaved(trip);
      if (!s || ctrl.signal.aborted) return false;
      if (s.stops) seedStops(s.plan.createdMs, s.stops.journeyId, s.stops.list);
      const deadlineMs = trip.arriveBy ?? null;
      const plan = { ...s.plan, deadlineMs, recommended: recommend(s.plan.evaluations, s.plan.journeys, deadlineMs) };
      setState({ status: 'ready', plan, trip, savedMs: s.savedMs });
      return true;
    };
    if (!navigator.onLine && (await saved())) return;
    try {
      const plan = await computePlan(trip, (stage) => setState({ status: 'loading', stage, trip }), ctrl.signal);
      if (!ctrl.signal.aborted) setState({ status: 'ready', plan, trip });
    } catch (err) {
      if (isAbort(err) || ctrl.signal.aborted) return;
      const api = err instanceof ApiError ? err : null;
      if ((api?.kind === 'network' || api?.kind === 'timeout') && (await saved())) return;
      // The free services limit each connection per hour; say so in plain words rather than relaying the raw reply.
      const busy = api?.kind === 'rate_limited'
        ? `The free ${api.service.toLowerCase()} service has hit its hourly limit for your connection. It resets within the hour; try again in a few minutes.`
        : null;
      setState({
        status: 'error',
        message: busy ?? api?.message ?? 'Something went wrong while planning. Please try again.',
        retryable: api?.retryable ?? true,
        trip,
      });
    }
  }, []);

  const reset = useCallback(() => {
    controller.current?.abort();
    setState({ status: 'idle' });
  }, []);

  useEffect(() => () => controller.current?.abort(), []);

  return { state, run, reset };
}
