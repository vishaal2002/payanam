import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchAirQuality } from '../api/airQuality';
import { fetchElevations } from '../api/elevation';
import { fetchForecasts } from '../api/forecast';
import { fetchRoutes } from '../api/routing';
import { buildJourney, haversineKm, withGrades } from '../domain/journey';
import { MODES } from '../domain/modes';
import { assignForecastPoints, buildPlan, forecastDaysNeeded, forecastGridFor, type Plan } from '../domain/window';
import { ApiError, isAbort } from '../lib/http';
import type { TripRequest } from '../lib/trip';

export type PlanStage = 'routes' | 'forecast';

export type PlanState =
  | { status: 'idle' }
  | { status: 'loading'; stage: PlanStage; trip: TripRequest }
  | { status: 'ready'; plan: Plan; trip: TripRequest }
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
  const raw = await fetchRoutes(mode.profile, trip.from, trip.to, signal);
  let journeys = raw.slice(0, 3).map((r, i) => buildJourney(r, mode, i));
  const longest = Math.max(...journeys.map((j) => j.totalS));
  if (longest > MAX_TRIP_S) {
    throw new ApiError(
      'Planner',
      'client',
      `This ${mode.verb} takes over 6 days, longer than the forecast can cover. Try a shorter leg.`,
    );
  }

  onStage('forecast');
  const nowMs = Date.now();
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
    try {
      const plan = await computePlan(trip, (stage) => setState({ status: 'loading', stage, trip }), ctrl.signal);
      if (!ctrl.signal.aborted) setState({ status: 'ready', plan, trip });
    } catch (err) {
      if (isAbort(err) || ctrl.signal.aborted) return;
      const api = err instanceof ApiError ? err : null;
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
