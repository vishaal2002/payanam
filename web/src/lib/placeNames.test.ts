import { describe, expect, it } from 'vitest';
import { currentPlaceName, placeWeight } from './placeNames';

describe('old city names', () => {
  it('swaps a whole old name for the one the map uses', () => {
    expect(currentPlaceName('Mangalore')).toBe('Mangaluru');
    expect(currentPlaceName('  bangalore airport ')).toBe('Bengaluru airport');
    expect(currentPlaceName('Bombay, Maharashtra')).toBe('Mumbai, Maharashtra');
  });

  it('leaves partly typed names and other places as typed', () => {
    expect(currentPlaceName('Mangal')).toBe('Mangal');
    expect(currentPlaceName('Mangalorean')).toBe('Mangalorean');
    expect(currentPlaceName('Udupi')).toBe('Udupi');
  });

  it('puts hamlets after towns, and leaves the rest in order', () => {
    expect(placeWeight('hamlet')).toBeGreaterThan(placeWeight('city'));
    expect(placeWeight('village')).toBe(placeWeight('town'));
    expect(placeWeight(undefined)).toBe(0);
  });
});
