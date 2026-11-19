/**
 * The map under the journey card: Payanam's own basemap (OpenFreeMap tiles in the app's colours),
 * rendered once, off screen, fitted to the route, and handed back as pixels with a way to place
 * points on it. It's one render of the tiles that view needs, made when someone opens the card.
 */
import { Map as GlMap, setWorkerUrl, type LngLatBoundsLike, type StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { loadPayanamStyle, QUIET_LABELS } from '../../map/payanamStyle';

setWorkerUrl(mapWorkerUrl);

export interface CardMap {
  /** The rendered map, `width` by `height` px. */
  image: HTMLCanvasElement;
  /** Where each route point lands on the image, in px. */
  points: [number, number][];
}

/** Give up on the map (and draw the plain card) if the tiles take longer than this. */
const TIMEOUT_MS = 9000;

export async function cardMap(
  path: readonly (readonly [number, number])[],
  opts: { night: boolean; width: number; height: number; padding: { top: number; bottom: number; left: number; right: number } },
): Promise<CardMap | null> {
  if (path.length < 2) return null;
  const style = await loadPayanamStyle(opts.night ? 'dark' : 'light');
  const host = document.createElement('div');
  Object.assign(host.style, { position: 'fixed', left: '-20000px', top: '0', width: `${opts.width}px`, height: `${opts.height}px`, pointerEvents: 'none' });
  document.body.appendChild(host);
  const lats = path.map((p) => p[0]);
  const lngs = path.map((p) => p[1]);
  const bounds: LngLatBoundsLike = [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ];
  let map: GlMap | null = null;
  try {
    map = new GlMap({
      container: host,
      // The tinted style is a complete MapLibre style; its local type is just looser.
      style: style as StyleSpecification | string,
      bounds,
      fitBoundsOptions: { padding: opts.padding, maxZoom: 12 },
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
      pixelRatio: 1,
      canvasContextAttributes: { preserveDrawingBuffer: true },
    });
    const gl = map;
    gl.on('styledata', () => {
      for (const id of QUIET_LABELS) if (gl.getLayer(id)) gl.setLayoutProperty(id, 'visibility', 'none');
    });
    const ready = await new Promise<boolean>((resolve) => {
      const t = window.setTimeout(() => resolve(false), TIMEOUT_MS);
      gl.once('idle', () => {
        window.clearTimeout(t);
        resolve(true);
      });
      gl.once('error', () => undefined);
    });
    if (!ready) return null;
    const image = document.createElement('canvas');
    image.width = opts.width;
    image.height = opts.height;
    image.getContext('2d')!.drawImage(gl.getCanvas(), 0, 0, opts.width, opts.height);
    const points = path.map((p) => {
      const at = gl.project([p[1], p[0]]);
      return [at.x, at.y] as [number, number];
    });
    return { image, points };
  } catch {
    // No WebGL, or the style didn't load: the card is drawn without the map.
    return null;
  } finally {
    map?.remove();
    host.remove();
  }
}
