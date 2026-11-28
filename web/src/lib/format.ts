export type UnitSystem = 'metric' | 'imperial';

const KM_MI = 0.621371;

/** Metric everywhere except the few places that drive in miles. */
export function defaultUnits(): UnitSystem {
  const region = new Intl.Locale(navigator.language).maximize().region;
  return region === 'US' || region === 'LR' || region === 'MM' ? 'imperial' : 'metric';
}

export function distance(km: number, u: UnitSystem, digits?: number): string {
  const v = u === 'imperial' ? km * KM_MI : km;
  const d = digits ?? (v < 10 ? 1 : 0);
  return `${v.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: 0 })} ${u === 'imperial' ? 'mi' : 'km'}`;
}

export function speed(kmh: number, u: UnitSystem): string {
  return u === 'imperial' ? `${Math.round(kmh * KM_MI)} mph` : `${Math.round(kmh)} km/h`;
}

export function temperature(c: number, u: UnitSystem): string {
  return u === 'imperial' ? `${Math.round(c * 1.8 + 32)}°F` : `${Math.round(c)}°C`;
}

export function rain(mm: number, u: UnitSystem): string {
  return u === 'imperial' ? `${(mm / 25.4).toFixed(2)} in/h` : `${mm.toFixed(1)} mm/h`;
}

export function snow(cm: number, u: UnitSystem): string {
  return u === 'imperial' ? `${(cm / 2.54).toFixed(1)} in/h` : `${cm.toFixed(1)} cm/h`;
}

export function weight(lbs: number, u: UnitSystem): string {
  return u === 'imperial'
    ? `${lbs.toLocaleString()} lb`
    : `${(lbs * 0.00045359237).toLocaleString(undefined, { maximumFractionDigits: 1 })} t`;
}

export function duration(seconds: number): string {
  const total = Math.round(seconds / 60);
  const d = Math.floor(total / 1440);
  const h = Math.floor((total % 1440) / 60);
  const m = total % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return m ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const hourFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric' });

function dayDiff(ms: number, nowMs: number): number {
  const a = new Date(ms);
  const b = new Date(nowMs);
  a.setHours(0, 0, 0, 0);
  b.setHours(0, 0, 0, 0);
  return Math.round((a.getTime() - b.getTime()) / 86_400_000);
}

/** "3:40 PM", "Tomorrow 3:40 PM", "Sat 3:40 PM". */
export function clock(ms: number, nowMs = Date.now()): string {
  const diff = dayDiff(ms, nowMs);
  const t = timeFmt.format(ms);
  if (diff === 0) return t;
  if (diff === 1) return `Tomorrow ${t}`;
  return `${dayFmt.format(ms)} ${t}`;
}

/** A time inside a sentence that says when you do something: "at 6:30", "tomorrow at 6:30", "on Sat at 6:30". */
export function clockAt(ms: number, nowMs = Date.now()): string {
  const diff = dayDiff(ms, nowMs);
  const t = timeFmt.format(ms);
  if (diff === 0) return `at ${t}`;
  if (diff === 1) return `tomorrow at ${t}`;
  return `on ${dayFmt.format(ms)} at ${t}`;
}

/** A time inside a sentence, time first: "8:25", "8:25 tomorrow", "8:25 on Sat". `clock` is for labels. */
export function clockLater(ms: number, nowMs = Date.now()): string {
  const diff = dayDiff(ms, nowMs);
  const t = timeFmt.format(ms);
  if (diff === 0) return t;
  if (diff === 1) return `${t} tomorrow`;
  return `${t} on ${dayFmt.format(ms)}`;
}

/** A clock time split for display type: { main: '6:30', period: 'AM' } (period empty on 24-hour locales). */
export function clockHero(ms: number): { main: string; period: string } {
  const parts = timeFmt.formatToParts(ms);
  const period = parts.find((p) => p.type === 'dayPeriod')?.value ?? '';
  const main = parts.filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim();
  return { main, period };
}

/** Time and day separately, for tight layouts: { time: '3:40 PM', day: 'Tomorrow' }. */
export function clockParts(ms: number, nowMs = Date.now()): { time: string; day: string } {
  return { time: timeFmt.format(ms), day: dayLabel(ms, nowMs) };
}

export function hourLabel(ms: number): string {
  return hourFmt.format(ms);
}

export function dayLabel(ms: number, nowMs = Date.now()): string {
  const diff = dayDiff(ms, nowMs);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return dayFmt.format(ms);
}
