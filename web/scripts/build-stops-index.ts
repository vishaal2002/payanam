/**
 * Build the static stops index from `osmium export -f geojsonseq -a type,id` output.
 *
 *   node scripts/build-stops-index.ts <stops.geojsonseq> <out-dir> [source-label]
 *
 * Writes <out-dir>/index.json plus <out-dir>/{core,food}/<lat>_<lng>.json tiles. Runs on Node 24+
 * (built-in TypeScript type stripping), so there's nothing to install. Data: © OpenStreetMap
 * contributors, ODbL.
 */
import { createReadStream, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { buildTiles, stopFromFeature, TILE_DEG, type IndexedStop, type StopsManifest } from '../src/lib/stopsIndex.ts';

const [input, outDir, source = 'Geofabrik India extract'] = process.argv.slice(2);
if (!input || !outDir) {
  console.error('usage: node scripts/build-stops-index.ts <stops.geojsonseq> <out-dir> [source-label]');
  process.exit(2);
}

async function* readStops(path: string): AsyncGenerator<IndexedStop> {
  const lines = createInterface({ input: createReadStream(path, 'utf8'), crlfDelay: Infinity });
  for await (const raw of lines) {
    // geojsonseq lines may start with an ASCII record separator (RFC 8142).
    const line = (raw.charCodeAt(0) === 0x1e ? raw.slice(1) : raw).trim();
    if (!line) continue;
    const stop = stopFromFeature(JSON.parse(line));
    if (stop) yield stop;
  }
}

const stops: IndexedStop[] = [];
for await (const s of readStops(input)) stops.push(s);
const { tiles, bbox, counts } = buildTiles(stops);
if (!stops.length) {
  console.error('No stops found: refusing to publish an empty index.');
  process.exit(1);
}

for (const layer of ['core', 'food']) rmSync(join(outDir, layer), { recursive: true, force: true });
const manifest: StopsManifest = {
  version: 1,
  built: new Date().toISOString(),
  source,
  licence: '© OpenStreetMap contributors, ODbL 1.0',
  tileDeg: TILE_DEG,
  bbox: bbox.map((v) => Math.round(v * 1e4) / 1e4) as StopsManifest['bbox'],
  tiles: { core: [], food: [] },
  counts,
};
let bytes = 0;
for (const [key, list] of [...tiles].sort(([a], [b]) => a.localeCompare(b))) {
  const [layer, tile] = key.split('/') as ['core' | 'food', string];
  mkdirSync(join(outDir, layer), { recursive: true });
  const body = JSON.stringify(list);
  bytes += body.length;
  writeFileSync(join(outDir, layer, `${tile}.json`), body);
  manifest.tiles[layer].push(tile);
}
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'index.json'), `${JSON.stringify(manifest, null, 1)}\n`);
console.log(`${stops.length} stops in ${tiles.size} tiles, ${(bytes / 1e6).toFixed(1)} MB`, counts);
