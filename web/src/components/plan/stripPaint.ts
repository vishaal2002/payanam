/**
 * How the strip map paints the sky: by the sun's altitude where and when you'll be there, dimmed by
 * cloud. Deliberately outside the risk palette (night blue, twilight rose and lilac, day sky blue),
 * so the sky never reads as a condition.
 */
import type { SkySample } from '../../domain/strip';

type Rgb = readonly [number, number, number];

const NIGHT: Rgb = [28, 36, 72];
const DAWN: Rgb = [226, 168, 190];
const DUSK: Rgb = [176, 146, 210];
const DAY: Rgb = [152, 200, 236];
const CLOUD_DAY: Rgb = [176, 184, 192];
const CLOUD_NIGHT: Rgb = [58, 64, 76];

const mix = (a: Rgb, b: Rgb, t: number): Rgb => {
  const k = Math.max(0, Math.min(1, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
};

/** Rain heavier than this, mm in the hour, is hatched on the sky band. */
export const RAIN_HATCH_MM = 0.3;

export function skyColor(s: Pick<SkySample, 'sunAltDeg' | 'cloudPct' | 'phase' | 'ms'>): string {
  const a = s.sunAltDeg;
  // Twilight takes the colour of its end of the day.
  const morning = s.phase === 'dawn' || (s.phase !== 'dusk' && new Date(s.ms).getHours() < 12);
  const twilight = morning ? DAWN : DUSK;
  let c: Rgb;
  if (a <= -10) c = NIGHT;
  else if (a < 0) c = mix(NIGHT, twilight, (a + 10) / 10);
  else if (a < 10) c = mix(twilight, DAY, a / 10);
  else c = DAY;
  if (s.cloudPct !== null && s.cloudPct > 0) {
    const dayness = Math.max(0, Math.min(1, (a + 6) / 16));
    c = mix(c, mix(CLOUD_NIGHT, CLOUD_DAY, dayness), (s.cloudPct / 100) * 0.6);
  }
  return `rgb(${Math.round(c[0])} ${Math.round(c[1])} ${Math.round(c[2])})`;
}
