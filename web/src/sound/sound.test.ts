import { cubicBezier } from 'motion';
import { describe, expect, it } from 'vitest';
import { EASE } from '../lib/motion';
import { ARRIVE, BANNER_DROP, BREAKER, DRIVE_DELAY, DRIVE_S, HOLD_S, HORN_AT, JOINTS, TAGLINE_AT, TAMIL_AT, TAMIL_S, hopAt, routeProgressAt, routeTimeAt } from '../lib/splash';
import { BRAKE_AT, engineRateAt, speedAt, splashCues } from './splash';

describe('splash timeline', () => {
  it("matches Motion's own easing for the drive, so cues land where the animation is", () => {
    const motionEase = cubicBezier(...EASE.route);
    for (const x of [0.1, 0.25, 0.4, 0.5, 0.7, 0.9]) {
      expect(routeProgressAt(DRIVE_DELAY + x * DRIVE_S)).toBeCloseTo(motionEase(x), 4);
    }
  });

  it('inverts the drive: the time a point is reached gives that point back', () => {
    expect(routeTimeAt(0)).toBeCloseTo(DRIVE_DELAY, 5);
    expect(routeTimeAt(1)).toBeCloseTo(ARRIVE, 5);
    for (const p of [...JOINTS, BREAKER]) expect(routeProgressAt(routeTimeAt(p))).toBeCloseTo(p, 5);
  });

  it('writes the Tamil in full, and settles the tagline, before the hand-off', () => {
    expect(TAMIL_AT + TAMIL_S).toBeLessThan(HOLD_S - 0.1);
    expect(TAGLINE_AT).toBeLessThan(HOLD_S - 0.3);
  });

  it('hops highest over the speed breaker, a little at each joint, and sits flat between', () => {
    expect(hopAt(BREAKER)).toBeCloseTo(1, 1);
    for (const j of JOINTS) expect(hopAt(j)).toBeGreaterThan(0.15);
    expect(hopAt(0.4)).toBeLessThan(0.01);
    expect(hopAt(1)).toBeLessThan(0.01);
  });
});

describe('splash score', () => {
  const cues = splashCues(false);
  const at = (name: string) => cues.filter((c) => c.name.startsWith(name)).map((c) => c.at);

  it('bumps the wheels at each joint and over the breaker, on the frame the auto hops', () => {
    expect(at('joint')).toEqual(JOINTS.map(routeTimeAt));
    expect(at('breaker')).toEqual([routeTimeAt(BREAKER)]);
  });

  it('is heard before it is seen: meter flag and lever, then the engine, then the drive', () => {
    const [flag] = at('meter flag');
    const [lever] = at('lever');
    const [engine] = at('engine');
    expect(flag!).toBeLessThan(lever!);
    expect(lever!).toBeLessThan(engine!);
    expect(engine!).toBeLessThan(DRIVE_DELAY);
  });

  it('brakes as it pulls up, honks twice, then the banner drops', () => {
    expect(at('brakes')[0]).toBeCloseTo(BRAKE_AT);
    expect(BRAKE_AT).toBeLessThan(ARRIVE);
    expect(at('horn')).toEqual([...HORN_AT]);
    expect(at('banner drop')[0]).toBeCloseTo(BANNER_DROP);
  });

  it('revs with the auto: fastest mid-drive, idling at either end', () => {
    expect(engineRateAt(DRIVE_DELAY + DRIVE_S / 2)).toBeGreaterThan(28);
    expect(engineRateAt(DRIVE_DELAY + 0.01)).toBeLessThan(15);
    expect(engineRateAt(ARRIVE + 0.5)).toBeCloseTo(13);
    expect(speedAt(DRIVE_DELAY + DRIVE_S / 2)).toBeCloseTo(1, 2);
  });

  it('is in time order and done by the hand-off', () => {
    expect(cues.map((c) => c.at)).toEqual([...cues.map((c) => c.at)].sort((a, b) => a - b));
    expect(Math.max(...cues.map((c) => c.at + (c.dur ?? 0)))).toBeLessThanOrEqual(HOLD_S + 1e-9);
  });

  it('keeps reduced motion to one quiet arrival', () => {
    expect(splashCues(true)).toHaveLength(1);
  });
});
