import { config } from '../config/env';
import { ApiError } from '../lib/http';
import { createWeatherEngine } from './engine';
import { forecastShelf } from '../lib/forecastShelf';
import { WeatherMonitor, type Budget } from './monitor';
import { metNorway } from './providers/metNorway';
import { openMeteo, openMeteoIsFreeTier } from './providers/openMeteo';
import type { ProviderId, WeatherProvider } from './types';

export type { ForecastSource, HourConditions, PointForecast, ProviderId } from './types';
export type { ProviderStatus } from './monitor';

const REGISTRY: Record<ProviderId, WeatherProvider> = {
  'open-meteo': openMeteo,
  'met-norway': metNorway,
};

/**
 * Budgets sit under each service's published limits. Open-Meteo's free API allows 600 a minute,
 * 5,000 an hour and 10,000 a day per IP; a paid or self-hosted Open-Meteo has no budget here.
 * MET asks for at most 20 requests a second per application and publishes no daily cap.
 */
const BUDGETS: Partial<Record<ProviderId, Budget>> = {
  ...(openMeteoIsFreeTier() ? { 'open-meteo': { perMinute: 500, perHour: 4500, perDay: 9000 } } : {}),
  'met-norway': { perMinute: 300, perHour: 3000, perDay: 15_000 },
};

export const weatherMonitor = new WeatherMonitor(BUDGETS);

const providers = config.weatherProviders.map((id) => REGISTRY[id as ProviderId]).filter((p): p is WeatherProvider => Boolean(p));

export const weather = createWeatherEngine({
  providers: providers.length ? providers : [openMeteo, metNorway],
  monitor: weatherMonitor,
  shelf: forecastShelf,
});

export const providerName = (id: ProviderId) => REGISTRY[id].name;

/**
 * Side calls to Open-Meteo that have no fallback (live wind, air quality) still count against its
 * budget and respect its rest after errors, so they never push the route forecast over a limit.
 */
export async function viaOpenMeteo<T>(cost: number, run: () => Promise<T>): Promise<T> {
  const blocked = weatherMonitor.blocked('open-meteo', cost);
  if (blocked) throw new ApiError('Open-Meteo', 'rate_limited', `Open-Meteo is paused for now (${blocked}).`);
  weatherMonitor.spend('open-meteo', cost);
  try {
    const out = await run();
    weatherMonitor.ok('open-meteo');
    return out;
  } catch (err) {
    if (err instanceof ApiError) weatherMonitor.fail('open-meteo', err.kind, err.message);
    throw err;
  }
}
