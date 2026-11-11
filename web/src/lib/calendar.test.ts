import { describe, expect, it } from 'vitest';
import { tripIcs } from './calendar';

describe('calendar reminder', () => {
  const ics = tripIcs(
    {
      title: 'Leave for Pune, Maharashtra; via the ghat',
      startMs: Date.UTC(2026, 10, 12, 0, 40),
      endMs: Date.UTC(2026, 10, 12, 4, 10),
      details: ['Leave now, and take a 1h 30m break at Highway Dhaba, open when you get there.', 'Arrive about 09:40.'],
      url: 'https://example.com/?from=19.07600~72.87770~Mumbai~Maharashtra%2C%20India&to=18.52040~73.85670~Pune~Maharashtra%2C%20India&mode=car',
    },
    Date.UTC(2026, 10, 11, 9, 0),
  );
  const lines = ics.split('\r\n');

  it('is a single event in UTC with both alarms', () => {
    expect(ics).toContain('DTSTART:20261112T004000Z');
    expect(ics).toContain('DTEND:20261112T041000Z');
    expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(2);
    expect(ics).toContain('TRIGGER:-PT3H');
    expect(ics).toContain('TRIGGER:-PT30M');
  });

  it('escapes text and folds long lines to 75 octets', () => {
    expect(ics).toContain(String.raw`SUMMARY:Leave for Pune\, Maharashtra\; via the ghat`);
    for (const l of lines) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    // Unfolding gives the description back, link included.
    const unfolded = ics.replace(/\r\n /g, '');
    expect(unfolded).toContain('Re-check the forecast before you go: https://example.com/?from=19.07600~72.87770');
  });
});
