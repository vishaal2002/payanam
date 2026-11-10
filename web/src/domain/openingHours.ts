/**
 * A deliberately small reader for OpenStreetMap `opening_hours`: the forms that cover most fuel
 * stations, dhabas, chargers and hospitals ("24/7", "Mo-Sa 06:00-22:00; Su off",
 * "08:00-12:00,14:00-20:00", "18:00-02:00"). Anything it can't read with confidence (months,
 * holidays, sunrise, comments) answers null, "unknown", never a guess.
 */

const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] as const;
const DAY_RE = '(?:Mo|Tu|We|Th|Fr|Sa|Su)';
const SELECTOR = new RegExp(`^((?:${DAY_RE}(?:-${DAY_RE})?|PH|SH)(?:\\s*,\\s*(?:${DAY_RE}(?:-${DAY_RE})?|PH|SH))*)\\s+`);
const SPAN = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})(\+)?$/;
/** Features this reader doesn't model. Seeing one makes the whole value unknown. */
const UNSUPPORTED = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|week|sunrise|sunset|dawn|dusk|easter)\b|"|\[|\d{4}/i;

interface Rule {
  /** Mo = 0 ... Su = 6. */
  days: boolean[];
  /** Minutes from local midnight; an end past 1440 runs into the next day. Empty = closed. */
  spans: [number, number][];
}

export type OpeningHours = 'always' | Rule[];

function parseDays(sel: string): boolean[] | null {
  const days = new Array<boolean>(7).fill(false);
  let any = false;
  for (const part of sel.split(',').map((p) => p.trim())) {
    if (part === 'PH' || part === 'SH') continue; // holidays: unknowable here, so this part is skipped
    const [a, b] = part.split('-') as [string, string | undefined];
    const from = DAYS.indexOf(a as (typeof DAYS)[number]);
    const to = b ? DAYS.indexOf(b as (typeof DAYS)[number]) : from;
    if (from < 0 || to < 0) return null;
    for (let d = from; ; d = (d + 1) % 7) {
      days[d] = true;
      any = true;
      if (d === to) break;
    }
  }
  return any ? days : null;
}

function parseSpans(text: string): [number, number][] | null {
  const spans: [number, number][] = [];
  for (const part of text.split(',').map((p) => p.trim())) {
    const m = SPAN.exec(part);
    if (!m) return null;
    const start = Number(m[1]) * 60 + Number(m[2]);
    let end = Number(m[3]) * 60 + Number(m[4]);
    if (start > 1440 || end > 48 * 60) return null;
    if (m[5]) end = Math.max(end, 1440); // "18:00+" : open-ended, read as until midnight
    if (end <= start) end += 1440; // over midnight
    spans.push([start, end]);
  }
  return spans;
}

export function parseOpeningHours(raw: string | null | undefined): OpeningHours | null {
  const value = raw?.trim();
  if (!value || UNSUPPORTED.test(value)) return null;
  if (value === '24/7') return 'always';
  const rules: Rule[] = [];
  for (const piece of value.split(/;|\|\|/).map((p) => p.trim()).filter(Boolean)) {
    const sel = SELECTOR.exec(`${piece} `);
    let days = new Array<boolean>(7).fill(true);
    let rest = piece;
    if (sel) {
      const parsed = parseDays(sel[1]!);
      // A rule only about holidays ("PH off") can't be applied, and needn't be.
      if (!parsed) {
        if (/^(?:PH|SH)(?:\s*,\s*(?:PH|SH))*$/.test(sel[1]!.trim())) continue;
        return null;
      }
      days = parsed;
      rest = piece.slice(sel[1]!.length).trim();
    }
    if (rest === '24/7' || rest === '00:00-24:00') rules.push({ days, spans: [[0, 1440]] });
    else if (/^(off|closed)$/i.test(rest)) rules.push({ days, spans: [] });
    else {
      const spans = parseSpans(rest);
      if (!spans) return null;
      rules.push({ days, spans });
    }
  }
  return rules.length ? rules : null;
}

/**
 * The spans that apply on a weekday: the last rule naming that day wins, and a day no rule names is
 * closed ("Mo-Fr 09:00-17:00" means shut at weekends), as OSM specifies.
 */
function spansOn(rules: Rule[], day: number): [number, number][] {
  let spans: [number, number][] = [];
  for (const r of rules) if (r.days[day]) spans = r.spans;
  return spans;
}

/**
 * Open at `localMs`: epoch ms already shifted to the place's local clock, read with UTC getters.
 * Null when the hours are missing or beyond this reader.
 */
export function isOpenAt(hours: OpeningHours | null, localMs: number): boolean | null {
  if (!hours) return null;
  if (hours === 'always') return true;
  const d = new Date(localMs);
  const day = (d.getUTCDay() + 6) % 7; // JS Sunday = 0; OSM week starts Monday
  const minute = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (spansOn(hours, day).some(([s, e]) => minute >= s && minute < e)) return true;
  // Last night's span running past midnight.
  return spansOn(hours, (day + 6) % 7).some(([, e]) => e > 1440 && minute < e - 1440);
}
