import { config } from '../config/env';
import { getJson } from '../lib/http';
import { persisted } from '../lib/persisted';
import { stripUtm } from '../lib/thumb';

/** A Wikipedia article with coordinates: a landmark, river, town or temple near the route. */
export interface WikiPlace {
  pageId: number;
  title: string;
  /** Wikidata short description, e.g. "river in South India". */
  description: string;
  lat: number;
  lng: number;
  /** A 250 px thumbnail (a standard width), without tracking parameters. */
  thumbnail: string | null;
  /** The article's free lead image, as a file name without "File:" (photos.ts reads its credit). */
  image?: string | null;
  /** The article's Wikidata item, e.g. "Q1929511". */
  wikidata?: string | null;
}

interface WikiPage {
  pageid: number;
  title: string;
  description?: string;
  coordinates?: { lat: number; lon: number }[];
  thumbnail?: { source: string };
  pageimage?: string;
  pageprops?: { wikibase_item?: string };
}

/** The API's geosearch radius cap, m. */
export const WIKI_RADIUS_M = 10_000;

/** What's nearby on Wikipedia changes slowly: a week, keyed to about 1 km. */
const nearby = persisted<WikiPlace[]>('wiki', 7 * 86_400_000, 80);

/**
 * Articles within 10 km of one point. One call returns titles, short descriptions, coordinates,
 * thumbnails, lead image names and Wikidata items together (generator + props). `origin=*` makes
 * the anonymous request CORS-readable.
 */
export async function fetchWikiNear(lat: number, lng: number, signal?: AbortSignal): Promise<WikiPlace[]> {
  const key = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const hit = nearby.get(key);
  // Entries saved before images and items were read lack `wikidata`: ask again for those.
  if (hit && hit.value.every((p) => p.wikidata !== undefined)) return hit.value;
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    origin: '*',
    generator: 'geosearch',
    ggscoord: `${lat.toFixed(5)}|${lng.toFixed(5)}`,
    ggsradius: String(WIKI_RADIUS_M),
    ggslimit: '30',
    prop: 'coordinates|description|pageimages|pageprops',
    // pageimages keeps to free images by default (pilicense=free), so `name` is always creditable.
    piprop: 'thumbnail|name',
    pithumbsize: '250',
    pilimit: '30',
    ppprop: 'wikibase_item',
    colimit: '30',
  });
  const data = await getJson<{ query?: { pages?: WikiPage[] } }>(`${config.wikipediaApiUrl}?${params}`, {
    service: 'Wikipedia',
    signal,
    timeoutMs: 12_000,
    retries: 1,
  });
  const places: WikiPlace[] = (data.query?.pages ?? [])
    .filter((p) => p.coordinates?.length)
    .map((p) => ({
      pageId: p.pageid,
      title: p.title,
      description: p.description ?? '',
      lat: p.coordinates![0]!.lat,
      lng: p.coordinates![0]!.lon,
      thumbnail: p.thumbnail ? stripUtm(p.thumbnail.source) : null,
      image: p.pageimage ?? null,
      wikidata: p.pageprops?.wikibase_item ?? null,
    }));
  nearby.set(key, places);
  return places;
}

export function wikiUrl(title: string): string {
  const host = new URL(config.wikipediaApiUrl).origin;
  return `${host}/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
}
