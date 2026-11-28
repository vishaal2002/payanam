/**
 * Each road draws its kolam: a sikku (Pulli) kolam, one unbroken line weaving around a grid of dots,
 * generated from the road's own traits.
 *
 * Sikku kolams are mirror curves (Gerdes): put the dots at the centres of a board's cells, run a line
 * at 45° through the midpoints of the cell edges, and let it bounce off the board's edge and off
 * "mirrors" placed on some inner edges. Where there's no mirror the line crosses itself; around each
 * dot it loops. Mirrors are chosen so the whole figure stays one closed line, and the traits decide
 * the rest:
 * - the dot grid grows with the distance;
 * - each ghat is a loop: one dot ringed by mirrors on three sides, which the line circles once;
 * - each river is a crossing the line keeps (marked as an accent);
 * - each border is a break in the frame;
 * - a long supply gap leaves corners open (dots missing).
 * The seed only picks among equally honest arrangements, so the same road always draws the same kolam.
 *
 * Coordinates are in a 0 to 100 square (an SVG viewBox of "0 0 100 100").
 */
import type { RoadTraits } from '../domain/fingerprint';

export type KolamAccentKind = 'ghat' | 'river' | 'border' | 'gap';

export interface KolamAccent {
  kind: KolamAccentKind;
  x: number;
  y: number;
}

export interface KolamGeometry {
  cols: number;
  rows: number;
  dots: { x: number; y: number }[];
  /** SVG path data: one closed, unbroken line. */
  path: string;
  /** The frame around the kolam, broken once per border crossed (several subpaths when broken). */
  frame: string;
  accents: KolamAccent[];
  /** Length of `path` in viewBox units, for a stroke-dasharray draw-in. */
  length: number;
  /** The night share (0 to 1), for the stroke's warmth; null when unknown. */
  warmth: number | null;
}

/** Dots per side: 3 for a short hop, one more each time the distance doubles, up to 9. */
export function gridSize(km: number): number {
  return Math.max(3, Math.min(9, Math.round(Math.log2(Math.max(km, 1) / 12.5)) + 1));
}

/** Open corners for the longest stretch with nothing open: one per 60 km of it. */
export function openCorners(supplyGapKm: number | null, n: number): number {
  if (supplyGapKm === null) return 0;
  return Math.min(n <= 3 ? 1 : 4, Math.floor(supplyGapKm / 60));
}

/* ---------- Seeded randomness: the same seed, the same choices ---------- */

function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function rng(seed: string): () => number {
  let a = hash(seed);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], next: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/* ---------- The board: doubled coordinates, cell (i, j) spans [2i, 2i+2] x [2j, 2j+2] ---------- */

interface Pt {
  x: number;
  y: number;
}

const key = (x: number, y: number) => `${x},${y}`;

class Board {
  readonly present: boolean[][];
  readonly mirrors = new Set<string>();
  readonly locked = new Set<string>();
  readonly loops = new Set<string>();

  readonly n: number;

  constructor(n: number) {
    this.n = n;
    this.present = Array.from({ length: n }, () => Array.from({ length: n }, () => true));
  }

  has(i: number, j: number): boolean {
    return i >= 0 && j >= 0 && i < this.n && j < this.n && this.present[i]![j]!;
  }

  /** The two cells either side of an edge midpoint. */
  sides(x: number, y: number): [[number, number], [number, number]] {
    return y % 2 === 0
      ? [[(x - 1) / 2, y / 2 - 1], [(x - 1) / 2, y / 2]]
      : [[x / 2 - 1, (y - 1) / 2], [x / 2, (y - 1) / 2]];
  }

  /** The board's edge (or an open corner's) is always a mirror. */
  isMirror(x: number, y: number): boolean {
    const [a, b] = this.sides(x, y);
    return !this.has(...a) || !this.has(...b) || this.mirrors.has(key(x, y));
  }

  /** Edge midpoints of a cell: bottom, left, top, right. */
  edges(i: number, j: number): Pt[] {
    return [
      { x: 2 * i + 1, y: 2 * j },
      { x: 2 * i, y: 2 * j + 1 },
      { x: 2 * i + 1, y: 2 * j + 2 },
      { x: 2 * i + 2, y: 2 * j + 1 },
    ];
  }

  mirrorCount(i: number, j: number): number {
    return this.edges(i, j).filter((e) => this.isMirror(e.x, e.y)).length;
  }

  /** Inner edges, between two present cells. */
  innerEdges(): Pt[] {
    const out: Pt[] = [];
    for (let i = 0; i < this.n; i++) {
      for (let j = 0; j < this.n; j++) {
        if (!this.has(i, j)) continue;
        if (this.has(i, j + 1)) out.push({ x: 2 * i + 1, y: 2 * j + 2 });
        if (this.has(i + 1, j)) out.push({ x: 2 * i + 2, y: 2 * j + 1 });
      }
    }
    return out;
  }

  /** Follow the line from point `p` heading `d` until it closes; returns its vertices and segment keys. */
  trace(p: Pt, d: Pt): { points: Pt[]; segments: number[] } {
    const points: Pt[] = [];
    const segments: number[] = [];
    let { x, y } = p;
    let { x: dx, y: dy } = d;
    const guard = this.n * this.n * 4 + 4;
    do {
      points.push({ x, y });
      segments.push(segKey(x, y, dx, dy));
      x += dx;
      y += dy;
      if (this.isMirror(x, y)) {
        if (y % 2 === 0) dy = -dy;
        else dx = -dx;
      }
    } while ((x !== p.x || y !== p.y || dx !== d.x || dy !== d.y) && points.length <= guard);
    return { points, segments };
  }

  /** Every closed line on the board, and which line each segment belongs to. */
  lines(): { loops: Pt[][]; label: Map<number, number> } {
    const label = new Map<number, number>();
    const loops: Pt[][] = [];
    for (let i = 0; i < this.n; i++) {
      for (let j = 0; j < this.n; j++) {
        if (!this.has(i, j)) continue;
        const [b, l, t, r] = this.edges(i, j);
        for (const [from, to] of [[b!, l!], [l!, t!], [t!, r!], [r!, b!]] as const) {
          if (label.has(segKey(from.x, from.y, to.x - from.x, to.y - from.y))) continue;
          const line = this.trace(from, { x: to.x - from.x, y: to.y - from.y });
          for (const s of line.segments) label.set(s, loops.length);
          loops.push(line.points);
        }
      }
    }
    return { loops, label };
  }

  /** The lines meeting at an inner edge midpoint (one when both strands there are the same line). */
  linesAt(x: number, y: number, label: Map<number, number>): Set<number> {
    const out = new Set<number>();
    for (const dx of [-1, 1]) {
      for (const dy of [-1, 1]) {
        const id = label.get(segKey(x, y, dx, dy));
        if (id !== undefined) out.add(id);
      }
    }
    return out;
  }
}

/** A segment by its midpoint (doubled again, so it's an integer pair). */
const segKey = (x: number, y: number, dx: number, dy: number) => (2 * x + dx) * 1000 + (2 * y + dy);

/* ---------- Building the figure ---------- */

/** Would making this edge a mirror give a plain cell three mirrors (which reads as a loop it isn't)? */
function overloads(b: Board, e: Pt): boolean {
  return b.sides(e.x, e.y).some(([i, j]) => b.has(i, j) && !b.loops.has(key(i, j)) && b.mirrorCount(i, j) >= 2);
}

/**
 * Join every line into one. At an inner edge where two different lines meet, flipping it (crossing
 * to mirror, or mirror to crossing) joins them. Edges are tried in a seeded order, locked ones never.
 */
function unify(b: Board, order: Pt[]): boolean {
  for (let guard = 0; guard < 400; guard++) {
    const { loops, label } = b.lines();
    if (loops.length <= 1) return true;
    let flipped = false;
    for (const strict of [true, false]) {
      for (const e of order) {
        const k = key(e.x, e.y);
        if (b.locked.has(k) || b.linesAt(e.x, e.y, label).size < 2) continue;
        if (b.mirrors.has(k)) b.mirrors.delete(k);
        else if (strict && overloads(b, e)) continue;
        else b.mirrors.add(k);
        flipped = true;
        break;
      }
      if (flipped) break;
    }
    if (!flipped) return false;
  }
  return false;
}

const count = (b: Board) => b.lines().loops.length;

/** A few more mirrors where they keep one line and no false loops: the seed's own variation. */
function decorate(b: Board, order: Pt[]) {
  const target = Math.round(order.length * 0.2);
  for (const e of order) {
    if (b.mirrors.size >= target) break;
    const k = key(e.x, e.y);
    if (b.mirrors.has(k) || overloads(b, e)) continue;
    b.mirrors.add(k);
    if (count(b) !== 1) b.mirrors.delete(k);
  }
}

/** Open a plain cell's mirrors (unlocked ones) until it has two at most, so it doesn't read as a loop. */
function relieve(b: Board, i: number, j: number) {
  if (!b.has(i, j) || b.loops.has(key(i, j))) return;
  for (const f of b.edges(i, j)) {
    if (b.mirrorCount(i, j) <= 2) return;
    const k = key(f.x, f.y);
    if (b.mirrors.has(k) && !b.locked.has(k)) b.mirrors.delete(k);
  }
}

/** Ring a dot with mirrors on three sides, open towards a neighbour: the line circles it once. */
function addLoop(b: Board, i: number, j: number, next: () => number, order: Pt[]): boolean {
  const edges = b.edges(i, j);
  const inner = (e: Pt) => b.sides(e.x, e.y).every(([a, c]) => b.has(a, c));
  for (const gate of shuffle(edges.filter(inner), next)) {
    // An edge already locked (a neighbour's loop) must already be what this loop needs there.
    const clash = edges.some((e) => b.locked.has(key(e.x, e.y)) && b.isMirror(e.x, e.y) === (e === gate));
    if (clash) continue;
    const before = new Set(b.mirrors);
    const keys = edges.map((e) => key(e.x, e.y));
    const newlyLocked = keys.filter((k) => !b.locked.has(k));
    b.loops.add(key(i, j));
    for (const e of edges) {
      if (e === gate) b.mirrors.delete(key(e.x, e.y));
      else if (!b.isMirror(e.x, e.y)) b.mirrors.add(key(e.x, e.y));
    }
    for (const k of newlyLocked) b.locked.add(k);
    // A neighbour left with three mirrors would read as a loop too.
    for (const [a, c] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]] as const) relieve(b, a, c);
    if (unify(b, order)) return true;
    for (const k of newlyLocked) b.locked.delete(k);
    b.loops.delete(key(i, j));
    b.mirrors.clear();
    for (const k of before) b.mirrors.add(k);
  }
  return false;
}

const MAX_LOOPS = 8;
const MAX_RIVERS = 6;
const MAX_BORDERS = 4;

const PAD = 9;
const FRAME = 2;

export function kolamGeometry(traits: RoadTraits, seed: string): KolamGeometry {
  const n = gridSize(traits.km);
  const b = new Board(n);
  const half = (100 - 2 * PAD) / (2 * n);
  const at = (x: number, y: number) => ({ x: round(PAD + x * half), y: round(PAD + y * half) });
  const accents: KolamAccent[] = [];

  // 1. A long supply gap opens corners: those dots go, and the board's edge runs round them.
  const corners = shuffle([[0, 0], [n - 1, 0], [n - 1, n - 1], [0, n - 1]] as [number, number][], rng(`${seed}:corners`));
  for (const [i, j] of corners.slice(0, openCorners(traits.supplyGapKm, n))) {
    b.present[i]![j] = false;
    accents.push({ kind: 'gap', ...at(2 * i + 1, 2 * j + 1) });
  }

  // 2. One line over the board, with the seed's own variation.
  const order = shuffle(b.innerEdges(), rng(`${seed}:edges`));
  unify(b, order);
  decorate(b, order);

  // 3. Ghats: a loop each, on dots that don't touch another loop. Inner dots first: on the edge, a
  // loop looks like the petals the board's edge makes anyway.
  const loopRng = rng(`${seed}:ghats`);
  const inside = (i: number, j: number) => i > 0 && j > 0 && i < n - 1 && j < n - 1;
  const cells = shuffle(
    Array.from({ length: n * n }, (_, k) => [k % n, Math.floor(k / n)] as [number, number]),
    loopRng,
  ).sort((a, c) => Number(inside(...c)) - Number(inside(...a)));
  let loops = 0;
  const wanted = Math.min(traits.ghats ?? 0, MAX_LOOPS, Math.floor((n * n) / 5));
  for (const [i, j] of cells) {
    if (loops >= wanted) break;
    const touching = [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]].some(([a, c]) => b.loops.has(key(a!, c!)));
    if (!b.has(i, j) || touching) continue;
    if (addLoop(b, i, j, loopRng, order)) {
      loops++;
      accents.push({ kind: 'ghat', ...at(2 * i + 1, 2 * j + 1) });
    }
  }

  // 4. Rivers: crossings the line keeps, by turning a mirror back into a crossing where that's safe.
  const riverRng = rng(`${seed}:rivers`);
  const wantRivers = Math.min(traits.rivers ?? 0, MAX_RIVERS);
  let rivers = 0;
  for (const e of shuffle(b.innerEdges(), riverRng)) {
    if (rivers >= wantRivers) break;
    const k = key(e.x, e.y);
    if (b.locked.has(k) || !b.mirrors.has(k)) continue;
    b.mirrors.delete(k);
    if (count(b) !== 1) {
      b.mirrors.add(k);
      continue;
    }
    b.locked.add(k);
    accents.push({ kind: 'river', ...at(e.x, e.y) });
    rivers++;
  }
  // Too few mirrors to turn: mark crossings the line already makes, away from the loops.
  for (const e of shuffle(b.innerEdges(), riverRng)) {
    if (rivers >= wantRivers) break;
    const k = key(e.x, e.y);
    if (b.locked.has(k) || b.mirrors.has(k) || b.sides(e.x, e.y).some(([i, j]) => b.loops.has(key(i, j)))) continue;
    b.locked.add(k);
    accents.push({ kind: 'river', ...at(e.x, e.y) });
    rivers++;
  }

  const { loops: lines } = b.lines();
  const line = lines.reduce((a, c) => (c.length > a.length ? c : a), [] as Pt[]);
  const { path, length } = smooth(line.map((p) => at(p.x, p.y)));
  const frame = frameWithBreaks(Math.min(traits.borders ?? 0, MAX_BORDERS), rng(`${seed}:frame`), accents);

  const dots: { x: number; y: number }[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (b.has(i, j)) dots.push(at(2 * i + 1, 2 * j + 1));

  return { cols: n, rows: n, dots, path, frame, accents, length: round(length), warmth: traits.nightShare };
}

const round = (v: number) => Math.round(v * 100) / 100;

/**
 * The closed line through the edge midpoints, drawn smooth: quadratic curves from segment midpoint
 * to segment midpoint, each bent by the vertex between. Straight through a crossing, round at a mirror.
 */
function smooth(v: Pt[]): { path: string; length: number } {
  if (v.length < 2) return { path: '', length: 0 };
  const mid = (k: number) => {
    const a = v[k % v.length]!;
    const c = v[(k + 1) % v.length]!;
    return { x: round((a.x + c.x) / 2), y: round((a.y + c.y) / 2) };
  };
  let d = `M${mid(0).x} ${mid(0).y}`;
  let length = 0;
  for (let k = 1; k <= v.length; k++) {
    const p0 = mid(k - 1);
    const c = v[k % v.length]!;
    const p1 = mid(k);
    d += `Q${c.x} ${c.y} ${p1.x} ${p1.y}`;
    length += quadLength(p0, c, p1);
  }
  return { path: `${d}Z`, length };
}

/** Length of a quadratic Bézier, by a fine polyline (plenty for a draw-in). */
export function quadLength(p0: Pt, c: Pt, p1: Pt, steps = 12): number {
  let len = 0;
  let prev = p0;
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const u = 1 - t;
    const p = { x: u * u * p0.x + 2 * u * t * c.x + t * t * p1.x, y: u * u * p0.y + 2 * u * t * c.y + t * t * p1.y };
    len += Math.hypot(p.x - prev.x, p.y - prev.y);
    prev = p;
  }
  return len;
}

/** The square frame, with one gap per border, spread around it and kept off the corners. */
function frameWithBreaks(breaks: number, next: () => number, accents: KolamAccent[]): string {
  const lo = FRAME;
  const hi = 100 - FRAME;
  const side = hi - lo;
  if (!breaks) return `M${lo} ${lo}H${hi}V${hi}H${lo}Z`;
  const perimeter = side * 4;
  const gap = 10;
  const pointAt = (s: number): Pt => {
    const t = ((s % perimeter) + perimeter) % perimeter;
    const k = Math.floor(t / side);
    const a = t - k * side;
    return [{ x: lo + a, y: lo }, { x: hi, y: lo + a }, { x: hi - a, y: hi }, { x: lo, y: hi - a }][k]!;
  };
  const start = next() * perimeter;
  const centres = Array.from({ length: breaks }, (_, k) => {
    const s = start + (k * perimeter) / breaks;
    // Keep each gap whole on one side: slide it off a corner.
    const along = ((s % side) + side) % side;
    const slide = along < gap ? gap - along : along > side - gap ? side - gap - along : 0;
    return s + slide;
  }).sort((a, b) => a - b);
  for (const c of centres) accents.push({ kind: 'border', ...roundPt(pointAt(c)) });
  let d = '';
  for (let k = 0; k < centres.length; k++) {
    const from = centres[k]! + gap / 2;
    const to = (centres[(k + 1) % centres.length]! - gap / 2) + (k === centres.length - 1 ? perimeter : 0);
    const p = pointAt(from);
    d += `M${round(p.x)} ${round(p.y)}`;
    // Walk the corners between the two gaps.
    for (let corner = Math.ceil(from / side) * side; corner < to; corner += side) {
      const q = pointAt(corner);
      d += `L${round(q.x)} ${round(q.y)}`;
    }
    const q = pointAt(to);
    d += `L${round(q.x)} ${round(q.y)}`;
  }
  return d;
}

const roundPt = (p: Pt) => ({ x: round(p.x), y: round(p.y) });
