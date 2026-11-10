import type { WindSample } from '../api/wind';

export interface Bounds {
  south: number;
  north: number;
  west: number;
  east: number;
}

/** A regular lat/lng grid of wind vectors with bilinear lookup. u is eastward, v northward, km/h. */
export interface WindField {
  bounds: Bounds;
  nx: number;
  ny: number;
  u: Float32Array;
  v: Float32Array;
}

/** Grid nodes, row-major from the south-west corner. */
export function gridPoints(b: Bounds, nx: number, ny: number): { lat: number; lng: number }[] {
  const pts: { lat: number; lng: number }[] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      pts.push({
        lat: b.south + ((b.north - b.south) * j) / (ny - 1),
        lng: b.west + ((b.east - b.west) * i) / (nx - 1),
      });
    }
  }
  return pts;
}

export function buildField(b: Bounds, nx: number, ny: number, samples: WindSample[]): WindField {
  const u = new Float32Array(nx * ny);
  const v = new Float32Array(nx * ny);
  samples.forEach((s, k) => {
    // Direction is where the wind comes FROM; the vector points where it goes.
    const rad = (s.direction * Math.PI) / 180;
    u[k] = -s.speed * Math.sin(rad);
    v[k] = -s.speed * Math.cos(rad);
  });
  return { bounds: b, nx, ny, u, v };
}

export function sampleField(f: WindField, lat: number, lng: number): [number, number] | null {
  const { bounds: b, nx, ny } = f;
  const x = ((lng - b.west) / (b.east - b.west)) * (nx - 1);
  const y = ((lat - b.south) / (b.north - b.south)) * (ny - 1);
  if (x < 0 || y < 0 || x > nx - 1 || y > ny - 1) return null;
  const i = Math.min(Math.floor(x), nx - 2);
  const j = Math.min(Math.floor(y), ny - 2);
  const fx = x - i;
  const fy = y - j;
  const at = (arr: Float32Array, a: number, c: number) => arr[c * nx + a]!;
  const lerp = (arr: Float32Array) =>
    at(arr, i, j) * (1 - fx) * (1 - fy)
    + at(arr, i + 1, j) * fx * (1 - fy)
    + at(arr, i, j + 1) * (1 - fx) * fy
    + at(arr, i + 1, j + 1) * fx * fy;
  return [lerp(f.u), lerp(f.v)];
}

export function contains(outer: Bounds, inner: Bounds): boolean {
  return inner.south >= outer.south && inner.north <= outer.north && inner.west >= outer.west && inner.east <= outer.east;
}
