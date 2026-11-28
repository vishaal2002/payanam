/**
 * Draws the journey card on a canvas, 1080 by 1350 (a portrait that fills a phone screen in a chat).
 * Colours are fixed rather than read from the page theme: the card is painted in the sky of the
 * departure (day or night), so it looks the same to whoever receives it.
 */
import type { RiskLevel } from '../../domain/modes';
import type { CardModel } from '../../lib/journeyCard';
import { kolamGeometry } from '../../lib/kolam';
import { mixHex } from '../../lib/riskStyle';

export const CARD_W = 1080;
export const CARD_H = 1350;
const M = 72;

interface Palette {
  sky: [string, string];
  panel: string;
  ink: string;
  ink2: string;
  ink3: string;
  line: string;
  dot: string;
  brand: string;
}

const DAY: Palette = {
  sky: ['#eceee9', '#e2e5df'],
  panel: '#f6f7f3',
  ink: '#101315',
  ink2: '#434950',
  ink3: '#646c73',
  line: '#d2d6cf',
  dot: '#c9cec6',
  brand: '#2747d4',
};

const NIGHT: Palette = {
  sky: ['#070b1c', '#1a2142'],
  panel: '#0f1530',
  ink: '#eef0ec',
  ink2: '#b8bec6',
  ink3: '#8a93a6',
  line: '#283152',
  dot: '#2b3558',
  brand: '#8196ff',
};

const RISK: Record<RiskLevel | 'x', string> = { 0: '#2f9a72', 1: '#d39b12', 2: '#e2642a', 3: '#c82539', 4: '#7a2a96', x: '#9aa19a' };
const MILESTONE = '#f2b705';
const TONE = { go: '#2f9a72', care: '#d39b12', wait: '', hold: '#c82539' } as const;

const FONT = {
  display: '"Mona Sans Variable", "Geist Variable", system-ui, sans-serif',
  sans: '"Geist Variable", system-ui, sans-serif',
  mono: '"Geist Mono Variable", ui-monospace, monospace',
  tamil: '"Noto Sans Tamil Variable", "Tamil Sangam MN", sans-serif',
};

/** The milestone mark (see BrandMark), in its own 20 by 24 units. */
const MARK_BODY = new Path2D('M2 23V9a8 8 0 0 1 16 0v14Z');
const MARK_CAP = new Path2D('M2.8 9a7.2 7.2 0 0 1 14.4 0Z');
const MARK_LINES = new Path2D('M6 14.5h8M7.5 18h5');

/** Make sure the page's fonts are ready before drawing with them. */
export async function loadCardFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  await Promise.all(
    [
      `700 80px ${FONT.display}`,
      `600 40px ${FONT.display}`,
      `500 28px ${FONT.sans}`,
      `400 24px ${FONT.mono}`,
      `500 26px ${FONT.tamil}`,
    ].map((f) => document.fonts.load(f, 'Payanam பயணம் 0123456789').catch(() => [])),
  );
}

function mark(ctx: CanvasRenderingContext2D, x: number, y: number, h: number, p: Palette) {
  const s = h / 24;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.fillStyle = p.panel;
  ctx.fill(MARK_BODY);
  ctx.fillStyle = MILESTONE;
  ctx.fill(MARK_CAP);
  ctx.strokeStyle = p.ink;
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.stroke(MARK_BODY);
  ctx.stroke(MARK_LINES);
  ctx.restore();
}

function setFont(ctx: CanvasRenderingContext2D, weight: number, size: number, family: string, wide = false) {
  ctx.font = `${weight} ${size}px ${family}`;
  // Mona Sans has a width axis; the app's display type runs wide.
  if ('fontStretch' in ctx) (ctx as CanvasRenderingContext2D & { fontStretch: string }).fontStretch = wide ? 'expanded' : 'normal';
}

/** The largest size, down to `min`, at which the text fits; past that it's shortened with an ellipsis. */
interface Fit {
  weight: number;
  family: string;
  max: number;
  min: number;
  width: number;
  wide?: boolean;
}

function fitText(ctx: CanvasRenderingContext2D, text: string, { weight, family, max, min, width, wide = false }: Fit): { text: string; size: number } {
  for (let size = max; size >= min; size -= 2) {
    setFont(ctx, weight, size, family, wide);
    if (ctx.measureText(text).width <= width) return { text, size };
  }
  setFont(ctx, weight, min, family, wide);
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > width) t = t.slice(0, -1);
  return { text: `${t.trimEnd()}…`, size: min };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function pulli(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, gap: number, color: string) {
  ctx.fillStyle = color;
  for (let py = y + gap / 2; py < y + h; py += gap) {
    for (let px = x + gap / 2; px < x + w; px += gap) {
      ctx.beginPath();
      ctx.arc(px, py, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

const levelAt = (m: CardModel, t: number): RiskLevel | null => m.ribbon.find((r) => t >= r.from && t <= r.to)?.level ?? null;

/** The road drawn through points in px: a dark casing, then each stretch in the colour of what you'll meet. */
function strokeRoute(ctx: CanvasRenderingContext2D, m: CardModel, pts: readonly (readonly [number, number])[], p: Palette) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
  ctx.strokeStyle = p.ink;
  ctx.globalAlpha = 0.92;
  ctx.lineWidth = 22;
  ctx.stroke();
  ctx.globalAlpha = 1;
  for (let i = 1; i < pts.length; i++) {
    ctx.beginPath();
    ctx.moveTo(pts[i - 1]![0], pts[i - 1]![1]);
    ctx.lineTo(pts[i]![0], pts[i]![1]);
    ctx.strokeStyle = RISK[levelAt(m, (m.route[i - 1]!.t + m.route[i]!.t) / 2) ?? 'x'];
    ctx.lineWidth = 12;
    ctx.stroke();
  }
  // Where you leave: a pulli ring. Where you arrive: the milestone.
  const [sx, sy] = pts[0]!;
  ctx.beginPath();
  ctx.arc(sx, sy, 17, 0, Math.PI * 2);
  ctx.fillStyle = p.panel;
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = p.ink;
  ctx.stroke();
  const [ex, ey] = pts.at(-1)!;
  mark(ctx, ex - 22, ey - 50, 54, p);
}

/** Without a map: the road fitted into a panel of pulli, its shape kept. */
function routePanel(ctx: CanvasRenderingContext2D, m: CardModel, box: { x: number; y: number; w: number; h: number }, p: Palette) {
  roundRect(ctx, box.x, box.y, box.w, box.h, 40);
  ctx.fillStyle = p.panel;
  ctx.fill();
  ctx.save();
  roundRect(ctx, box.x, box.y, box.w, box.h, 40);
  ctx.clip();
  pulli(ctx, box.x, box.y, box.w, box.h, 30, p.dot);
  const pad = 50;
  const bw = box.w - pad * 2;
  const bh = box.h - pad * 2;
  const w0 = Math.max(1e-6, ...m.route.map((q) => q.x));
  const h0 = Math.max(1e-6, ...m.route.map((q) => q.y));
  const s = Math.min(bw / w0, bh / h0);
  const ox = box.x + pad + (bw - w0 * s) / 2;
  const oy = box.y + pad + (bh - h0 * s) / 2;
  strokeRoute(ctx, m, m.route.map((q) => [ox + q.x * s, oy + q.y * s] as const), p);
  ctx.restore();
}

function ribbon(ctx: CanvasRenderingContext2D, m: CardModel, x: number, y: number, w: number, p: Palette) {
  const h = 16;
  const inner = w - 64;
  const ix = x + 32;
  ctx.save();
  roundRect(ctx, ix, y, inner, h, h / 2);
  ctx.clip();
  for (const r of m.ribbon) {
    ctx.fillStyle = RISK[r.level ?? 'x'];
    ctx.fillRect(ix + r.from * inner, y, Math.max(1, (r.to - r.from) * inner) + 0.5, h);
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(x + 10, y + h / 2, 10, 0, Math.PI * 2);
  ctx.fillStyle = p.panel;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = p.ink;
  ctx.stroke();
  mark(ctx, x + w - 22, y - 10, 34, p);
}

/** The map is drawn this tall, full-bleed from the top; the title sits over its upper part. */
export const MAP_H = 800;
/** Keep the road clear of the title above and the fade below. */
export const MAP_PADDING = { top: 470, bottom: 110, left: 110, right: 110 };
/** The sky closes over the map's top this far down, so the title, seal and legend read. */
const TOP_FADE = 500;

const ATTRIBUTION = 'Weather Open-Meteo (CC BY 4.0) · OpenFreeMap © OpenMapTiles · Data © OpenStreetMap contributors';

function paintSky(ctx: CanvasRenderingContext2D, m: CardModel, p: Palette, map: CardMapImage | null) {
  const sky = ctx.createLinearGradient(0, 0, 0, CARD_H);
  sky.addColorStop(0, p.sky[0]);
  sky.addColorStop(1, p.sky[1]);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  if (map) {
    ctx.drawImage(map.image, 0, 0, CARD_W, MAP_H);
    // The sky closes over the map's top, so the title reads, and again at its foot.
    const top = ctx.createLinearGradient(0, 0, 0, TOP_FADE);
    top.addColorStop(0, hexA(p.sky[0], 0.97));
    top.addColorStop(0.84, hexA(p.sky[0], 0.9));
    top.addColorStop(1, hexA(p.sky[0], 0));
    ctx.fillStyle = top;
    ctx.fillRect(0, 0, CARD_W, TOP_FADE);
    const footColor = mixHex(p.sky[1], p.sky[0], MAP_H / CARD_H);
    const foot = ctx.createLinearGradient(0, MAP_H - 200, 0, MAP_H);
    foot.addColorStop(0, hexA(footColor, 0));
    foot.addColorStop(1, hexA(footColor, 1));
    ctx.fillStyle = foot;
    ctx.fillRect(0, MAP_H - 200, CARD_W, 200);
  } else {
    ctx.globalAlpha = 0.5;
    pulli(ctx, 0, 0, CARD_W, 380, 34, p.dot);
    ctx.globalAlpha = 1;
  }
  if (!m.night) {
    // Daylight: a soft warm wash from the top right.
    const glow = ctx.createRadialGradient(CARD_W, 0, 0, CARD_W, 0, 700);
    glow.addColorStop(0, `${MILESTONE}33`);
    glow.addColorStop(1, `${MILESTONE}00`);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
  }
}

/** The seal's size and where it sits: top right, beside the names. */
const SEAL = { size: 220, y: 150 };

/**
 * The road's kolam as a seal: pulli and one unbroken line on a panel, the same geometry the app
 * draws (`kolamGeometry`), in the card's own palette. Neel, warmed toward milestone yellow by the
 * share of the road driven after dark; never a risk colour.
 */
function paintKolam(ctx: CanvasRenderingContext2D, k: NonNullable<CardModel['kolam']>, x: number, y: number, size: number, p: Palette) {
  const g = kolamGeometry(k.traits, k.seed);
  roundRect(ctx, x, y, size, size, 30);
  ctx.fillStyle = hexA(p.panel, 0.94);
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = p.line;
  ctx.stroke();
  const ink = g.warmth !== null && g.warmth >= 0.05 ? mixHex(MILESTONE, p.brand, Math.min(1, g.warmth) * 0.7) : p.brand;
  const accent: Record<string, string> = { ghat: MILESTONE, river: p.brand, border: p.ink2, gap: p.ink3 };
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = p.line;
  ctx.lineWidth = 0.9;
  ctx.stroke(new Path2D(g.frame));
  ctx.fillStyle = p.ink2;
  for (const d of g.dots) {
    ctx.beginPath();
    ctx.arc(d.x, d.y, 1.15, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.5;
  ctx.stroke(new Path2D(g.path));
  for (const a of g.accents) {
    ctx.beginPath();
    ctx.arc(a.x, a.y, a.kind === 'river' ? 1.7 : 1.9, 0, Math.PI * 2);
    ctx.fillStyle = accent[a.kind] ?? p.ink3;
    ctx.fill();
  }
  ctx.restore();
}

/** Words broken at the legend's interpuncts into at most `max` lines that fit `width`. */
function legendLines(ctx: CanvasRenderingContext2D, legend: string, width: number, max: number): string[] {
  const lines: string[] = [];
  for (const part of legend.split(' · ')) {
    const last = lines.at(-1);
    if (last !== undefined && ctx.measureText(`${last} · ${part}`).width <= width) lines[lines.length - 1] = `${last} · ${part}`;
    else lines.push(part);
  }
  if (lines.length <= max) return lines;
  // Too many traits for the room: the first ones stay, and the rest are cut at a whole trait.
  return lines.slice(0, max);
}

function paintHeader(ctx: CanvasRenderingContext2D, m: CardModel, p: Palette) {
  const right = CARD_W - M;
  // With a kolam, the names share the top with its seal.
  const width = CARD_W - M * 2 - (m.kolam ? SEAL.size + 32 : 0);
  mark(ctx, M, 66, 52, p);
  setFont(ctx, 650, 38, FONT.display, true);
  ctx.fillStyle = p.ink;
  ctx.fillText('Payanam', M + 62, 110);
  const nameW = ctx.measureText('Payanam').width;
  setFont(ctx, 500, 24, FONT.tamil);
  ctx.fillStyle = p.ink3;
  ctx.fillText('பயணம்', M + 62 + nameW + 14, 108);
  ctx.textAlign = 'right';
  setFont(ctx, 450, 26, FONT.mono);
  ctx.fillStyle = p.ink2;
  ctx.fillText(m.date, right, 92);
  setFont(ctx, 450, 22, FONT.mono);
  ctx.fillStyle = p.ink3;
  ctx.fillText(`${m.modeLabel} · ${m.distance}`.toUpperCase(), right, 124);
  ctx.textAlign = 'left';

  const from = fitText(ctx, m.from, { weight: 700, family: FONT.display, max: 92, min: 50, width, wide: true });
  setFont(ctx, 700, from.size, FONT.display, true);
  ctx.fillStyle = p.ink;
  ctx.fillText(from.text, M, 238);
  setFont(ctx, 500, 30, FONT.sans);
  ctx.fillStyle = p.ink3;
  ctx.fillText('to', M, 300);
  const to = fitText(ctx, m.to, { weight: 700, family: FONT.display, max: 92, min: 50, width: width - 48, wide: true });
  setFont(ctx, 700, to.size, FONT.display, true);
  ctx.fillStyle = p.ink;
  ctx.fillText(to.text, M + 46, 330);
  let line = 374;
  if (m.via.length) {
    const via = fitText(ctx, `via ${m.via.join(', ')}`, { weight: 500, family: FONT.sans, max: 26, min: 20, width });
    setFont(ctx, 500, via.size, FONT.sans);
    ctx.fillStyle = p.ink2;
    ctx.fillText(via.text, M, line);
    line += 38;
  }
  if (m.kolam) {
    paintKolam(ctx, m.kolam, right - SEAL.size, SEAL.y, SEAL.size, p);
    // The legend runs under the names, the full width of the card (the seal ends above it).
    // A halo in the sky's colour keeps it clear of the map labels fading in under it.
    setFont(ctx, 450, 23, FONT.mono);
    const lines = legendLines(ctx, m.kolam.legend, CARD_W - M * 2, m.via.length ? 1 : 2);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 10;
    ctx.strokeStyle = hexA(p.sky[0], 0.9);
    ctx.fillStyle = p.ink2;
    lines.forEach((l, i) => {
      const y = Math.max(line, SEAL.y + SEAL.size + 36) + i * 32;
      ctx.strokeText(l, M, y);
      ctx.fillText(l, M, y);
    });
  }
}

/** Leave, on the road, arrive: the figures large, "am"/"pm" small beside them. */
function paintAnswer(ctx: CanvasRenderingContext2D, m: CardModel, p: Palette, y: number) {
  const right = CARD_W - M;
  const width = CARD_W - M * 2;
  const tone = TONE[m.tone] || p.brand;
  setFont(ctx, 600, 26, FONT.sans);
  ctx.fillStyle = tone;
  ctx.beginPath();
  ctx.arc(M + 9, y - 9, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillText(m.toneLabel, M + 28, y);
  ctx.textAlign = 'right';
  setFont(ctx, 450, 24, FONT.mono);
  ctx.fillStyle = p.ink3;
  ctx.fillText(`WORST ON THE WAY: ${m.worstLabel.toUpperCase()}`, right, y);
  ctx.textAlign = 'left';

  const base = y + 105;
  const col = width / 3;
  const cell = (label: string, value: { main: string; period: string }, x: number, sub?: string | null) => {
    setFont(ctx, 450, 22, FONT.mono);
    ctx.fillStyle = p.ink3;
    ctx.fillText(label.toUpperCase(), x, base - 70);
    setFont(ctx, 600, 26, FONT.sans);
    const periodW = value.period ? ctx.measureText(value.period).width + 8 : 0;
    const v = fitText(ctx, value.main, { weight: 700, family: FONT.display, max: 64, min: 36, width: col - 20 - periodW, wide: true });
    setFont(ctx, 700, v.size, FONT.display, true);
    ctx.fillStyle = p.ink;
    ctx.fillText(v.text, x, base);
    if (value.period) {
      const w = ctx.measureText(v.text).width;
      setFont(ctx, 600, 26, FONT.sans);
      ctx.fillStyle = p.ink2;
      ctx.fillText(value.period, x + w + 8, base);
    }
    if (sub) {
      setFont(ctx, 500, 22, FONT.sans);
      ctx.fillStyle = p.ink3;
      ctx.fillText(sub, x, base + 32);
    }
  };
  cell('Leave', m.leaveHero, M);
  cell('On the road', { main: m.trip, period: '' }, M + col);
  cell('Arrive', m.arriveHero, M + col * 2, m.arriveDay);
  ribbon(ctx, m, M, base + 47, width, p);
}

/**
 * A few moments on the way, each at its hour: one column, in the order you reach them, on a thin line
 * with a dot per moment. The names start after the widest time, so "12:44 am" never runs into them.
 */
function paintStops(ctx: CanvasRenderingContext2D, m: CardModel, p: Palette, first: number) {
  const right = CARD_W - M;
  const ROW = 40;
  const timeX = M + 34;
  setFont(ctx, 450, 24, FONT.mono);
  const timeW = Math.max(0, ...m.stops.map((s) => ctx.measureText(s.time).width));
  const labelX = timeX + timeW + 24;
  if (m.stops.length > 1) {
    ctx.strokeStyle = p.line;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(M + 9, first - 9);
    ctx.lineTo(M + 9, first - 9 + (m.stops.length - 1) * ROW);
    ctx.stroke();
  }
  m.stops.forEach((s, i) => {
    const row = first + i * ROW;
    const color = s.kind === 'weather' ? RISK[2] : p.ink3;
    ctx.beginPath();
    ctx.arc(M + 9, row - 9, 7, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    setFont(ctx, 450, 24, FONT.mono);
    ctx.fillStyle = color;
    ctx.fillText(s.time, timeX, row);
    // One size for every moment; a long name is shortened rather than shrunk.
    const label = fitText(ctx, s.label, { weight: 500, family: FONT.sans, max: 26, min: 26, width: right - labelX });
    setFont(ctx, 500, label.size, FONT.sans);
    ctx.fillStyle = p.ink;
    ctx.fillText(label.text, labelX, row);
  });
}

/** The foot: the auto on a dotted road, and where to see the live plan. */
function paintFoot(ctx: CanvasRenderingContext2D, m: CardModel, p: Palette, auto: HTMLImageElement | null) {
  const right = CARD_W - M;
  const footY = 1304;
  ctx.setLineDash([2, 12]);
  ctx.lineCap = 'round';
  ctx.strokeStyle = p.line;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(M, footY);
  ctx.lineTo(right, footY);
  ctx.stroke();
  ctx.setLineDash([]);
  const autoW = 112;
  if (auto) ctx.drawImage(auto, M, footY - autoW * (150 / 220), autoW, autoW * (150 / 220));
  ctx.textAlign = 'right';
  const link = fitText(ctx, m.link, { weight: 500, family: FONT.mono, max: 24, min: 18, width: CARD_W - M * 2 - 200 });
  setFont(ctx, 500, link.size, FONT.mono);
  ctx.fillStyle = p.ink2;
  ctx.fillText(link.text, right, footY - 20);
  ctx.textAlign = 'left';
}

export interface CardMapImage {
  image: CanvasImageSource;
  points: readonly (readonly [number, number])[];
}

/**
 * Paint the card. `map` is the basemap fitted to the route (see cardMap), drawn full-bleed under the
 * title; without it the road sits in a panel of pulli. `auto` is the reveal's auto, at the foot.
 */
export function paintCard(canvas: HTMLCanvasElement, m: CardModel, auto: HTMLImageElement | null, map: CardMapImage | null = null): void {
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d')!;
  const p = m.night ? NIGHT : DAY;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  paintSky(ctx, m, p, map);
  if (map) strokeRoute(ctx, m, map.points, p);
  else routePanel(ctx, m, { x: M, y: 400, w: CARD_W - M * 2, h: 360 }, p);
  setFont(ctx, 400, 16, FONT.sans);
  ctx.textAlign = 'right';
  ctx.fillStyle = p.ink3;
  ctx.fillText(ATTRIBUTION, CARD_W - M, MAP_H + 6);
  ctx.textAlign = 'left';
  paintHeader(ctx, m, p);
  paintAnswer(ctx, m, p, 862);
  paintStops(ctx, m, p, 1078);
  paintFoot(ctx, m, p, auto);
}

/** A #rrggbb colour with an alpha, for gradients. */
function hexA(hex: string, a: number): string {
  const v = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}
