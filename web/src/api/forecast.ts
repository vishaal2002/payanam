/**
 * Route forecasts, provider-independent. The engine in src/weather picks a service (Open-Meteo first,
 * MET Norway as fallback by default), caches by grid cell and records where each point came from.
 */
import { weather } from '../weather';
import type { PointForecast } from '../weather/types';

export type { HourConditions, PointForecast } from '../weather/types';

export function fetchForecasts(points: { lat: number; lng: number }[], days: number, signal?: AbortSignal): Promise<PointForecast[]> {
  return weather.forecasts(points, days, signal);
}
