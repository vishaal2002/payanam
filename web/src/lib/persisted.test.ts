import { beforeEach, describe, expect, it } from 'vitest';
import { persisted } from './persisted';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  globalThis.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: () => null,
    length: 0,
  } as Storage;
});

describe('persisted cache', () => {
  it('keeps answers, including "nothing here", until they go stale', () => {
    let t = 1000;
    const c = persisted<string | null>('t', 500, 10, () => t);
    c.set('a', 'Maharashtra');
    c.set('sea', null);
    expect(c.get('a')).toEqual({ value: 'Maharashtra' });
    expect(c.get('sea')).toEqual({ value: null });
    expect(c.get('b')).toBeUndefined();
    t += 501;
    expect(c.get('a')).toBeUndefined();
  });

  it('survives a reload, and drops the oldest past its cap', () => {
    let t = 0;
    const c = persisted<number>('cap', 1e9, 2, () => t);
    for (const k of ['x', 'y', 'z']) {
      t += 1;
      c.set(k, t);
    }
    const again = persisted<number>('cap', 1e9, 2, () => t);
    expect(again.get('x')).toBeUndefined();
    expect(again.get('z')).toEqual({ value: 3 });
  });

  it('carries on when storage is blocked', () => {
    globalThis.localStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    } as unknown as Storage;
    const c = persisted<number>('blocked', 1e9);
    c.set('a', 1);
    expect(c.get('a')).toEqual({ value: 1 });
  });
});
