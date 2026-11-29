import { aqiBand } from '../../api/airQuality';
import { lensLevel, type Lens } from '../../domain/lenses';
import type { RiskLevel } from '../../domain/modes';
import { PASS_BY_ID } from '../../domain/passes';
import { FACTOR_LABEL } from '../../domain/verdict';
import type { Evaluation, Plan } from '../../domain/window';
import { distance, temperature, type UnitSystem } from '../../lib/format';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The worst level a lens reaches on this departure; null when nothing on the road was read. */
export function lensWorst(e: Evaluation, lens: Lens): RiskLevel | null {
  return e.readings.reduce<RiskLevel | null>((m, r) => {
    const l = lensLevel(r.assessment, lens);
    return l !== null && (m === null || l > m) ? l : m;
  }, null);
}

/** One phrase per lens, from what the traveller actually meets on this departure. */
export function lensSummary(lens: Lens, plan: Plan, e: Evaluation, units: UnitSystem): string {
  const rs = e.readings.filter((r) => r.conditions && r.assessment);
  const total = plan.journeys[e.journeyIndex]!.distanceKm;
  // Nothing read means nothing known: never "clear" or "daylight" by default.
  if (!rs.length && (lens === 'sky' || lens === 'light' || lens === 'heat')) return 'No forecast';
  const gap = e.unknownKm > 0.5 ? `, ${distance(e.unknownKm, units)} without a forecast` : '';
  switch (lens) {
    case 'all': {
      const unknown = e.unknownKm > 0.5 ? `, ${distance(e.unknownKm, units)} without a forecast` : '';
      return `The worst of every condition, stretch by stretch${unknown}`;
    }
    case 'sky': {
      const worst = rs.reduce<(typeof rs)[number] | null>((w, r) => (lensLevel(r.assessment, 'sky')! > (w ? lensLevel(w.assessment, 'sky')! : 0) ? r : w), null);
      if (!worst) return gap ? `Clear skies where forecast${gap}` : 'Clear skies the whole way';
      const f = (['thunder', 'rain', 'snow', 'wind', 'visibility'] as const).find((k) => worst.assessment!.levels[k] === lensLevel(worst.assessment, 'sky'));
      return `${f ? cap(FACTOR_LABEL[f]) : 'Weather'} from ${distance(worst.checkpoint.km, units)}${gap}`;
    }
    case 'air': {
      if (!plan.coverage.air) return 'Air-quality forecast unavailable';
      const aqis = rs.map((r) => r.conditions!.aqi).filter((v): v is number => v !== null);
      if (!aqis.length) return 'Beyond the air-quality forecast';
      const max = Math.max(...aqis);
      return `AQI up to ${max} (${aqiBand(max).toLowerCase()}, estimated)`;
    }
    case 'light': {
      const darkKm = rs.filter((r) => !r.conditions!.isDay).reduce((s, r) => s + r.checkpoint.spanKm, 0);
      const glareKm = rs.filter((r) => r.assessment!.levels.glare > 0).reduce((s, r) => s + r.checkpoint.spanKm, 0);
      const parts: string[] = [];
      if (glareKm >= 0.5) parts.push(`${distance(glareKm, units)} into a low sun`);
      if (darkKm > total - 0.5) parts.push('all after dark');
      else if (darkKm >= 0.5) parts.push(`${distance(darkKm, units)} after dark`);
      return (parts.length ? cap(parts.join(', ')) : gap ? 'In daylight where forecast' : 'All in daylight') + gap;
    }
    case 'heat': {
      if (!rs.length) return 'No forecast';
      const max = Math.max(...rs.map((r) => r.conditions!.feelsC));
      const min = Math.min(...rs.map((r) => r.conditions!.tempC));
      return min < 3 ? `Down to ${temperature(min, units)}` : `Feels up to ${temperature(max, units)}`;
    }
    case 'land': {
      const shut = rs.find((r) => r.assessment!.levels.closure > 0 && r.checkpoint.passId);
      if (shut) return `${PASS_BY_ID[shut.checkpoint.passId!]!.name} ${shut.assessment!.levels.closure === 4 ? 'likely shut' : 'may be shut'}`;
      if (!plan.coverage.terrain) return 'Terrain unavailable';
      const steepest = Math.max(0, ...plan.journeys[e.journeyIndex]!.checkpoints.map((c) => c.gradePct));
      if (steepest < 3) return 'Mostly level roads';
      const wet = rs.some((r) => r.assessment!.levels.ghat > 0);
      return `Grades to ${steepest.toFixed(0)}%${wet ? ', wet' : ', dry'}`;
    }
  }
}
