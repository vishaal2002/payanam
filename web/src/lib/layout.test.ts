import { describe, expect, it } from 'vitest';
import { lowerSnap, nextSnap, pickSnap, rubberBand, sheetSnaps } from './layout';

describe('sheetSnaps', () => {
  it('peeks at about a quarter, halves, and stops short of the top on a 390 x 844 phone', () => {
    const s = sheetSnaps(844, 84);
    expect(s.peek).toBe(Math.max(Math.round(844 * 0.24), 84 + 128));
    expect(s.half).toBe(422);
    expect(s.full).toBe(Math.round(844 * 0.92));
  });

  it('keeps peek tall enough for the answer above the thumb on a short screen', () => {
    const s = sheetSnaps(600, 110);
    expect(s.peek).toBeGreaterThanOrEqual(110 + 128);
    expect(s.half).toBeGreaterThanOrEqual(s.peek + 80);
    expect(s.full).toBeGreaterThanOrEqual(s.half);
  });
});

describe('pickSnap', () => {
  const snaps = { peek: 200, half: 420, full: 776 };

  it('settles on the nearest snap after a slow release', () => {
    expect(pickSnap(260, 0, snaps)).toBe('peek');
    expect(pickSnap(380, 100, snaps)).toBe('half');
    expect(pickSnap(700, -100, snaps)).toBe('full');
  });

  it('flings one snap past where it is, in the direction thrown', () => {
    expect(pickSnap(300, -900, snaps)).toBe('half');
    expect(pickSnap(430, -900, snaps)).toBe('full');
    expect(pickSnap(700, 900, snaps)).toBe('half');
    expect(pickSnap(400, 900, snaps)).toBe('peek');
  });

  it('projects a slow release a little along its way', () => {
    // 100 px down from half at 330 px/s: closer to half where it stopped, but heading for peek.
    expect(pickSnap(322, 0, snaps)).toBe('half');
    expect(pickSnap(322, 330, snaps)).toBe('peek');
  });

  it('a fling past the ends stays at the ends', () => {
    expect(pickSnap(790, -1200, snaps)).toBe('full');
    expect(pickSnap(180, 1200, snaps)).toBe('peek');
  });
});

describe('snap steps', () => {
  it('cycles on the handle and lowers on Escape', () => {
    expect(nextSnap('peek')).toBe('half');
    expect(nextSnap('half')).toBe('full');
    expect(nextSnap('full')).toBe('peek');
    expect(lowerSnap('full')).toBe('half');
    expect(lowerSnap('half')).toBe('peek');
    expect(lowerSnap('peek')).toBeNull();
  });
});

describe('rubberBand', () => {
  it('passes through inside the range and gives way less and less outside it', () => {
    expect(rubberBand(300, 200, 700)).toBe(300);
    const a = rubberBand(750, 200, 700) - 700;
    const b = rubberBand(900, 200, 700) - 700;
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(50);
    expect(b).toBeLessThan(200);
    expect(rubberBand(150, 200, 700)).toBeGreaterThan(150);
  });
});
