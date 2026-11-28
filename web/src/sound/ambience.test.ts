import { describe, expect, it } from 'vitest';
import { ambienceLevels, type AmbienceInput } from './ambience';
import { DEFAULT_VOLUME, parsePref, parseVolume } from './engine';

const calm: AmbienceInput = { speedKmh: 60, rainMmH: 0, gustKmh: 0, night: false };

describe('road ambience levels', () => {
  it('is silent rain and silent wind on a dry, still day', () => {
    const l = ambienceLevels(calm);
    expect(l.rain.hiss).toBe(0);
    expect(l.rain.drops).toBe(0);
    expect(l.wind.gain).toBe(0);
    expect(l.crickets.gain).toBe(0);
  });

  it('hums louder and brighter, and revs higher, as the speed rises', () => {
    const slow = ambienceLevels({ ...calm, speedKmh: 20 });
    const fast = ambienceLevels({ ...calm, speedKmh: 100 });
    expect(fast.hum.gain).toBeGreaterThan(slow.hum.gain);
    expect(fast.hum.cutoffHz).toBeGreaterThan(slow.hum.cutoffHz);
    expect(fast.engine.freqHz).toBeGreaterThan(slow.engine.freqHz);
    expect(ambienceLevels({ ...calm, speedKmh: 0 }).hum.gain).toBe(0);
  });

  it('rains harder with more mm/h, from patter to wash, and stops growing at a downpour', () => {
    const drizzle = ambienceLevels({ ...calm, rainMmH: 0.5 });
    const heavy = ambienceLevels({ ...calm, rainMmH: 15 });
    expect(drizzle.rain.drops).toBeGreaterThan(drizzle.rain.hiss);
    expect(heavy.rain.hiss + heavy.rain.drops).toBeGreaterThan(drizzle.rain.hiss + drizzle.rain.drops);
    expect(heavy.rain.hiss).toBeGreaterThan(drizzle.rain.hiss);
    expect(ambienceLevels({ ...calm, rainMmH: 80 })).toEqual(ambienceLevels({ ...calm, rainMmH: 200 }));
  });

  it('only hears wind once gusts pass a breeze, and swells faster in a gale', () => {
    expect(ambienceLevels({ ...calm, gustKmh: 12 }).wind.gain).toBe(0);
    const windy = ambienceLevels({ ...calm, gustKmh: 40 });
    const gale = ambienceLevels({ ...calm, gustKmh: 90 });
    expect(windy.wind.gain).toBeGreaterThan(0);
    expect(gale.wind.gain).toBeGreaterThan(windy.wind.gain);
    expect(gale.wind.swellHz).toBeGreaterThan(windy.wind.swellHz);
  });

  it('brings crickets out at night, quieter under heavy rain', () => {
    const night = ambienceLevels({ ...calm, night: true });
    const wetNight = ambienceLevels({ ...calm, night: true, rainMmH: 20 });
    expect(night.crickets.gain).toBeGreaterThan(0);
    expect(wetNight.crickets.gain).toBeLessThan(night.crickets.gain);
  });

  it('stays subtle and finite whatever the forecast says', () => {
    for (const input of [
      { speedKmh: 400, rainMmH: 999, gustKmh: 300, night: true },
      { speedKmh: -5, rainMmH: -1, gustKmh: Number.NaN, night: false },
    ]) {
      const l = ambienceLevels(input);
      const gains = [l.hum.gain, l.engine.gain, l.rain.hiss, l.rain.drops, l.wind.gain, l.crickets.gain];
      for (const g of gains) {
        expect(Number.isFinite(g)).toBe(true);
        expect(g).toBeGreaterThanOrEqual(0);
        expect(g).toBeLessThanOrEqual(0.06);
      }
    }
  });
});

describe('sound preference', () => {
  it('reads only an explicit choice; the old silent default of "on" becomes unset', () => {
    expect(parsePref(null)).toBe('unset');
    expect(parsePref('on')).toBe('on');
    expect(parsePref('off')).toBe('off');
    expect(parsePref('true')).toBe('unset');
  });

  it('keeps a stored volume in range and falls back to the default', () => {
    expect(parseVolume(null)).toBe(DEFAULT_VOLUME);
    expect(parseVolume('')).toBe(DEFAULT_VOLUME);
    expect(parseVolume('loud')).toBe(DEFAULT_VOLUME);
    expect(parseVolume('0.6')).toBe(0.6);
    expect(parseVolume('0')).toBe(0);
    expect(parseVolume('4')).toBe(1);
  });
});
