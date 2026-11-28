import { describe, expect, it } from 'vitest';
import { introDecision } from './brand';

describe('when the reveal plays', () => {
  it('plays on a first visit to the home screen', () => {
    expect(introDecision('', false, false)).toBe(true);
  });

  it('skips once this device has seen it', () => {
    expect(introDecision('', false, true)).toBe(false);
  });

  it('never stands in front of a trip link', () => {
    expect(introDecision('?from=19.07~72.87~Mumbai&to=18.52~73.85~Pune', true, false)).toBe(false);
  });

  it('obeys ?intro=off and ?intro=on over everything else', () => {
    expect(introDecision('?intro=off', false, false)).toBe(false);
    expect(introDecision('?intro=on', true, true)).toBe(true);
  });
});
