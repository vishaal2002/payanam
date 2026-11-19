/**
 * Asks the browser to fetch the tiles under a planned route, so the service worker can keep them.
 * One corridor, capped. Nothing is fetched until the basemap style has named its tile template.
 */
import { basemapTileTemplate, onBasemapReady } from '../map/payanamStyle';
import { tilesAlong } from './corridor';

const seen = new Set<string>();

export function rememberCorridor(path: readonly (readonly [number, number])[]): boolean {
  const template = basemapTileTemplate();
  if (!template || path.length < 2) return false;
  const id = `${template}|${path[0]![0].toFixed(2)},${path[0]![1].toFixed(2)}|${path.length}|${path.at(-1)![0].toFixed(2)}`;
  if (seen.has(id)) return true;
  seen.add(id);
  void prefetch(tilesAlong(path, template));
  return true;
}

/** Prefetch once the style is in, including when the plan arrived first. */
export function whenCorridorReady(path: readonly (readonly [number, number])[]): () => void {
  return onBasemapReady(() => {
    rememberCorridor(path);
  });
}

async function prefetch(urls: string[]): Promise<void> {
  let cursor = 0;
  const run = async () => {
    while (cursor < urls.length) {
      const url = urls[cursor]!;
      cursor += 1;
      try {
        await fetch(url);
      } catch {
        /* offline, or the tile server declined: the ones that arrived are still cached */
      }
    }
  };
  await Promise.all([run(), run(), run()]);
}
