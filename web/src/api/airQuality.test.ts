import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchAirQuality } from './airQuality';

afterEach(() => vi.unstubAllGlobals());

function stubAir() {
  const asked: number[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const lats = new URL(url).searchParams.get('latitude')!.split(',');
    asked.push(lats.length);
    const loc = { hourly: { time: [1_800_000_000], pm2_5: [45], pm10: [80] } };
    return new Response(JSON.stringify(lats.length === 1 ? loc : lats.map(() => loc)), { status: 200 });
  }));
  return asked;
}

describe('air quality calls', () => {
  it('asks once per 0.4° cell and remembers it', async () => {
    const asked = stubAir();
    // Three weather points about 10 km apart share one air cell; the fourth is 100 km away.
    const pts = [{ lat: 28.6, lng: 77.2 }, { lat: 28.65, lng: 77.25 }, { lat: 28.7, lng: 77.15 }, { lat: 27.7, lng: 77.2 }];
    const out = await fetchAirQuality(pts);
    expect(asked).toEqual([2]);
    expect(out).toHaveLength(4);
    expect(out[0]!.get(1_800_000_000_000)).toBe(out[1]!.get(1_800_000_000_000));
    await fetchAirQuality(pts.slice(0, 2));
    expect(asked).toEqual([2]);
  });
});
