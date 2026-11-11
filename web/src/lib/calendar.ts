/**
 * "Remind me to leave", as a calendar file (RFC 5545). Made in the browser and opened by whatever
 * calendar the person uses: no account, no server, no API. Two alarms: one three hours before to
 * re-check the forecast (models update through the day), and one half an hour before to go.
 */
export interface TripEvent {
  title: string;
  startMs: number;
  endMs: number;
  /** Lines for the description; the plan's link is added after them. */
  details: string[];
  url?: string;
}

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** Text values escape backslashes, semicolons, commas and newlines. */
const text = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Lines longer than 75 octets fold onto continuation lines that start with a space. */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let cur = '';
  let len = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (len + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = '';
      len = 0;
    }
    cur += ch;
    len += n;
  }
  return [...out, cur].join('\r\n ');
}

export function tripIcs(e: TripEvent, nowMs = Date.now()): string {
  const url = e.url ?? '';
  const description = [...e.details, url && `Re-check the forecast before you go: ${url}`].filter(Boolean).join('\n');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Payanam//Journey planner//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${e.startMs}-${Math.round(nowMs)}@payanam`,
    `DTSTAMP:${stamp(nowMs)}`,
    `DTSTART:${stamp(e.startMs)}`,
    `DTEND:${stamp(Math.max(e.endMs, e.startMs + 60_000))}`,
    `SUMMARY:${text(e.title)}`,
    `DESCRIPTION:${text(description)}`,
    ...(url ? [`URL:${url}`] : []),
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'TRIGGER:-PT3H',
    `DESCRIPTION:${text('Re-check the forecast for your trip')}`,
    'END:VALARM',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'TRIGGER:-PT30M',
    `DESCRIPTION:${text(e.title)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

export function downloadIcs(filename: string, ics: string) {
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}
