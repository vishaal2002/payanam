/**
 * Real photos of the places on a road, each with its credit. Every photo comes from Wikimedia
 * Commons (or, rarely, a free file kept on English Wikipedia) and carries its author, licence and
 * file page, because CC BY and CC BY-SA ask for all three on every image.
 *
 * Honesty rules: a photo is "of" a place only when the place's own article or Wikidata item names
 * it. A photo found by searching around a point is "near" it, and says how far away it was taken.
 * When nothing honest turns up there is no photo; never a picture of somewhere similar.
 *
 * Cost: a plan asks Wikimedia a handful of batched questions (one Wikidata call, one or two Commons
 * calls, a couple of geosearches), and every answer is kept on the device for 30 days. The Wikimedia
 * APIs allow 200 requests a minute from a browser.
 */
import { config } from '../config/env';
import { ApiError } from '../lib/http';
import { distance, type UnitSystem } from '../lib/format';
import { persisted } from '../lib/persisted';
import { currentPlaceName } from '../lib/placeNames';
import { stripUtm, thumbSrcset, tinyThumb } from '../lib/thumb';

const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
/** Browsers can't set User-Agent; Wikimedia asks apps to identify themselves with this header instead. */
const API_USER_AGENT = 'Payanam/0.1 (https://getpayanam.vercel.app)';
/** Titles or ids per call, the API's cap for anonymous clients. */
const BATCH = 50;
const MONTH_MS = 30 * 86_400_000;

export interface PhotoCredit {
  /** The author as plain text, e.g. "Avinashkunigal". "Unknown author" when the file names none. */
  artist: string;
  /** Short licence name, e.g. "CC BY-SA 4.0", "CC0", "Public domain". */
  license: string;
  licenseUrl: string | null;
  /** The file's page on Commons (or Wikipedia), where the full credit lives. */
  sourceUrl: string;
}

export interface PhotoInfo {
  /** File name without "File:", spaces not underscores, e.g. "Tiger Valley Bridge view 3.jpg". */
  file: string;
  /** A single URL around 500 px wide, for when srcset is ignored. */
  src: string;
  /** Standard-width thumbnails from 120 to 1920 px, capped at the original width. Pair it with `sizes`. */
  srcset: string;
  /** A 40 px thumbnail for a blurred placeholder, or null. */
  tiny: string | null;
  /** The original's size, px: use for the aspect ratio. */
  width: number;
  height: number;
  /** Alt text: "Photo of <place>" for place photos, else the file's own title. */
  alt: string;
  mime: string;
  credit: PhotoCredit;
  /** A Commons Quality image or Featured picture. */
  quality: boolean;
  /** When the camera says it was taken (its own clock, read as UTC), epoch ms; null when unknown. */
  takenMs: number | null;
}

/** How a photo was found, strongest first. */
export type PhotoVia = 'banner' | 'wikidata' | 'article' | 'nearby';

export interface PlacePhoto extends PhotoInfo {
  /** "of": the place's own article or item names this photo. "near": taken close by, caption it so. */
  kind: 'of' | 'near';
  via: PhotoVia;
  /** For "near" photos: how far from the place it was taken, m (by the photo's geotag). */
  distanceM?: number;
}

/** What photosForPlaces needs about each place: whatever the story already knows. */
export interface PhotoPlace {
  /** Your key for the place; the result map uses it. */
  key: string;
  /** Article title, used for alt text. */
  title?: string;
  /** Wikidata item, e.g. "Q1929511". */
  wikidata?: string | null;
  /** The article's lead image file name (WikiPlace.image). */
  image?: string | null;
  lat: number;
  lng: number;
}

/* ---------------------------------------------------------------- pure helpers (tested) */

/** "File:Tiger_Valley_Bridge_view_3.jpg" to "Tiger Valley Bridge view 3.jpg", the way MediaWiki titles it. */
export function normalizeFile(name: string): string {
  const bare = name.replace(/^(file|image):/i, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  return bare.charAt(0).toUpperCase() + bare.slice(1);
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

const truncate = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

function decodeEntity(m: string, e: string): string {
  const named = ENTITIES[e.toLowerCase()];
  if (named) return named;
  if (e[0] !== '#') return m;
  const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
}

/** HTML (as Commons metadata comes) to one line of plain text, at most `max` characters. */
export function plainText(html: string | undefined, max = 80): string {
  if (!html) return '';
  const text = html
    // Block tags separate words; inline ones (<b>, <a>, <span>) sit inside them.
    .replace(/<\/?(br|p|div|li|ul|ol|tr|td|th|table|tbody)\b[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#\d+|#x[\da-f]+|[a-z]+\d*);/gi, decodeEntity)
    .replace(/\s+/g, ' ')
    .trim();
  return truncate(text, max);
}

/** A link to a person: a wiki user page or a Flickr profile (not their talk page). */
const PERSON_LINK = /<a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
const PERSON_HREF = /(\/wiki\/User:|[?&]title=User:|flickr\.com\/(people|photos)\/)/i;

/**
 * The author as a person reads it. Commons' Artist field is free HTML: often a single user link,
 * sometimes a whole "This photo was taken by …, feel free to use…" template, or a derivative's
 * source list. The first link to a person is the author; otherwise the text itself, tidied.
 */
export function cleanArtist(html: string | undefined): string {
  if (!html) return 'Unknown author';
  let name = '';
  for (const m of html.matchAll(PERSON_LINK)) {
    if (PERSON_HREF.test(m[1]!)) {
      name = plainText(m[2], 200);
      if (name) break;
    }
  }
  const t = (name || plainText(html, 400))
    .replace(/^no machine-readable author provided\.\s*/i, '')
    .replace(/\s*assumed \(based on copyright claims\)\.?$/i, '')
    .replace(/^user:\s*/i, '')
    .replace(/\s*\((talk|contribs)\)\s*$/i, '')
    .trim();
  return t ? truncate(t, 60) : 'Unknown author';
}

/** Raster formats a photo comes in. SVG, GIF, PDF and video are never photos of a place. */
const PHOTO_EXT = /\.(jpe?g|png|webp|tiff?)$/i;
/** Titles that name a map, a logo, a sign or a chart rather than the place itself. */
const NOT_A_PHOTO =
  /\b(maps?|locator|location|plans?|layout|logos?|emblems?|seals?|coat of arms|flags?|signs?|signboards?|signage|diagrams?|charts?|graphs?|schematic|icons?|symbols?|montage|collage|posters?|stamps?|coins?|screenshots?|census)\b/i;

/** Whether a file name could be a photograph of a place. */
export function isPhotoTitle(file: string): boolean {
  const name = normalizeFile(file);
  return PHOTO_EXT.test(name) && !NOT_A_PHOTO.test(name.replace(/\.[a-z]+$/i, '').replace(/[_\-.,()]/g, ' '));
}

/** Commons' DateTimeOriginal ("2026-09-26 11:19:00", "2006-01-03", "<b>1947-present</b>") to epoch ms, or null. */
export function parseTaken(raw: string | undefined): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(plainText(raw, 40));
  if (!m) return null;
  const [y, mo, d, h = '0', mi = '0', s = '0'] = m.slice(1);
  const ms = Date.UTC(+y!, +mo! - 1, +d!, +h, +mi, +s);
  return Number.isFinite(ms) && +mo! >= 1 && +mo! <= 12 ? ms : null;
}

const PHOTO_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/tiff']);
const QUALITY_CATS = ['Category:Quality images', 'Category:Featured pictures on Wikimedia Commons'];

interface Meta {
  value?: string;
}

export interface RawImagePage {
  title: string;
  missing?: boolean;
  invalid?: boolean;
  imageinfo?: {
    width: number;
    height: number;
    mime: string;
    thumburl?: string;
    url: string;
    descriptionurl: string;
    extmetadata?: Record<string, Meta | undefined>;
  }[];
  categories?: { title: string }[];
  coordinates?: { lat: number; lon: number; dist?: number }[];
}

/** What's kept on the device for one file: PhotoInfo without the URLs derived from `url`. */
export type PhotoRecord = Omit<PhotoInfo, 'src' | 'srcset' | 'tiny'> & {
  /** Any one thumbnail URL (or the original, when it's too small to resize). */
  url: string;
};

/**
 * One file's imageinfo, read into a record, or null when it can't be shown honestly: no licence,
 * marked non-free, not a photo format, or too small to be worth a frame.
 */
export function readPhoto(page: RawImagePage | undefined): PhotoRecord | null {
  const info = page?.imageinfo?.[0];
  if (!page || !info) return null;
  const meta = info.extmetadata ?? {};
  const license = plainText(meta.LicenseShortName?.value, 40);
  if (!license) return null;
  if (meta.NonFree?.value === 'true' || /fair use|non-free|all rights reserved/i.test(license)) return null;
  if (!PHOTO_MIME.has(info.mime) || Math.min(info.width, info.height) < 200) return null;
  const file = normalizeFile(page.title);
  return {
    file,
    url: stripUtm(info.thumburl ?? info.url),
    width: info.width,
    height: info.height,
    alt: plainText(meta.ObjectName?.value, 120) || file.replace(/\.[a-z]+$/i, ''),
    mime: info.mime,
    credit: {
      artist: cleanArtist(meta.Artist?.value),
      license,
      licenseUrl: meta.LicenseUrl?.value?.trim() || null,
      sourceUrl: info.descriptionurl,
    },
    quality: (page.categories ?? []).some((c) => QUALITY_CATS.includes(c.title)),
    takenMs: parseTaken(meta.DateTimeOriginal?.value),
  };
}

export function toInfo(r: PhotoRecord, alt?: string): PhotoInfo {
  const { url, ...rest } = r;
  const set = thumbSrcset(url, r.width);
  return { ...rest, alt: alt ?? r.alt, src: set.src, srcset: set.srcset, tiny: tinyThumb(url, r.width) };
}

/** Words that name a kind of place rather than this place: "Kune Falls" is told apart by "kune". */
const GENERIC_WORDS = new Set(
  'falls fall waterfall waterfalls temple temples fort palace river lake dam hill hills station caves cave church mosque national park sanctuary wildlife beach valley pass peak mount mountain road railway junction district village town city india state lower upper north south east west great sri shri'.split(' '),
);

const words = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Whether a file's title names the place (by a distinctive word of at least four letters). */
export function mentionsPlace(file: string, placeName: string | undefined): boolean {
  if (!placeName) return false;
  const own = words(placeName).filter((w) => w.length >= 4 && !GENERIC_WORDS.has(w));
  if (!own.length) return false;
  const title = new Set(words(file.replace(/\.[a-z]+$/i, '')));
  return own.some((w) => title.has(w));
}

type Candidate = { record: PhotoRecord; distanceM: number };

/**
 * The best photo found around a point, or null. Only photos that name the place in their title, or
 * landscape Quality and Featured pictures, count: anything within 1 km is often a plant, a face or
 * a bus stop, which would say nothing about the place. Then Quality first, landscape, large and
 * JPEG, nearer winning ties. Files already used for another place are skipped.
 */
export function rankNearby(candidates: Candidate[], placeName?: string, used: ReadonlySet<string> = new Set()): Candidate | null {
  const score = ({ record: r, distanceM }: Candidate, named: boolean) =>
    (named ? 2 : 0) + (r.quality ? 3 : 0) + (r.width > r.height * 1.1 ? 1 : 0) + (r.width >= 1600 ? 1 : 0) + (r.mime === 'image/jpeg' ? 1 : 0) - distanceM / 500;
  let best: { c: Candidate; s: number } | null = null;
  for (const c of candidates) {
    if (used.has(c.record.file) || !isPhotoTitle(c.record.file)) continue;
    const named = mentionsPlace(c.record.file, placeName);
    if (!named && !(c.record.quality && c.record.width > c.record.height)) continue;
    const s = score(c, named);
    if (!best || s > best.s) best = { c, s };
  }
  return best?.c ?? null;
}

/** A place name reduced for comparison: "Mysore (city)", "Leh, Ladakh" and "Lēh" all read "leh"/"mysore". */
export function nameKey(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\s*\(.*\)\s*$/, '')
    .replace(/,.*$/, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

function metres(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const x = (bLng - aLng) * Math.cos(((aLat + bLat) / 2) * (Math.PI / 180));
  return Math.hypot(x, bLat - aLat) * 111_195;
}

interface ArticlePage {
  title: string;
  missing?: boolean;
  index?: number;
  coordinates?: { lat: number; lon: number }[];
  pageprops?: { wikibase_item?: string; disambiguation?: string };
  pageimage?: string;
}

/** How far an article's coordinates may sit from the searched point and still be that place, m. */
const SAME_PLACE_M = 25_000;

/**
 * The article that is this place: an exact title (or one redirecting from it) whose coordinates
 * lie within 25 km, never a disambiguation page. With `nameMustMatch`, the title itself must read
 * as the place's name (for geosearch hits, which can be anything nearby).
 */
export function pickArticle(
  pages: ArticlePage[],
  place: { name: string; lat: number; lng: number },
  nameMustMatch: boolean,
): ArticlePage | null {
  const names = new Set([nameKey(place.name), nameKey(currentPlaceName(place.name))]);
  let best: { page: ArticlePage; d: number } | null = null;
  for (const p of pages) {
    const c = p.coordinates?.[0];
    if (p.missing || !c || p.pageprops?.disambiguation !== undefined) continue;
    if (nameMustMatch && !names.has(nameKey(p.title))) continue;
    const d = metres(place.lat, place.lng, c.lat, c.lon);
    if (d <= SAME_PLACE_M && (!best || d < best.d)) best = { page: p, d };
  }
  return best?.page ?? null;
}

interface Claim {
  rank?: 'preferred' | 'normal' | 'deprecated';
  mainsnak?: { datavalue?: { value?: unknown } };
}

/** A commonsMedia claim's file name: the preferred statement, else the first that isn't deprecated. */
export function claimFile(claims: Claim[] | undefined): string | null {
  const live = (claims ?? []).filter((c) => c.rank !== 'deprecated' && typeof c.mainsnak?.datavalue?.value === 'string');
  const pick = live.find((c) => c.rank === 'preferred') ?? live[0];
  return pick ? normalizeFile(pick.mainsnak!.datavalue!.value as string) : null;
}

/** "Photo taken 0.8 km from here" for a nearby photo; null for a photo of the place itself. */
export function photoCaption(p: Pick<PlacePhoto, 'kind' | 'distanceM'>, units: UnitSystem = 'metric'): string | null {
  if (p.kind !== 'near') return null;
  return `Photo taken ${distance(Math.max(0.1, (p.distanceM ?? 0) / 1000), units)} from here`;
}

/** "Photo: Avinashkunigal · CC BY-SA 4.0" */
export function creditLine(c: PhotoCredit): string {
  return `Photo: ${c.artist} · ${c.license}`;
}

/* ---------------------------------------------------------------- network */

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const id = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(id);
      reject(signal.reason);
    });
  });

/**
 * One GET to a MediaWiki API with the Api-User-Agent header (it costs a CORS preflight, so it goes
 * only on these batched calls). One retry on a throttle or a server error, after Retry-After when
 * the browser lets us read it.
 */
async function wikimediaJson<T>(base: string, params: Record<string, string>, signal?: AbortSignal): Promise<T> {
  const url = `${base}?${new URLSearchParams({ format: 'json', origin: '*', ...params })}`;
  for (let attempt = 0; ; attempt++) {
    const timeout = AbortSignal.timeout(15_000);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let res: Response;
    try {
      res = await fetch(url, { signal: combined, headers: { Accept: 'application/json', 'Api-User-Agent': API_USER_AGENT } });
    } catch {
      if (signal?.aborted) throw signal.reason;
      if (attempt === 0) continue;
      throw timeout.aborted
        ? new ApiError('Wikimedia', 'timeout', 'Wikimedia took too long to respond.')
        : new ApiError('Wikimedia', 'network', "Couldn't reach Wikimedia. Check your connection.");
    }
    if (res.ok) {
      const data = (await res.json().catch(() => null)) as (T & { error?: { info?: string } }) | null;
      if (!data) throw new ApiError('Wikimedia', 'parse', 'Wikimedia returned an unreadable response.');
      if (data.error) throw new ApiError('Wikimedia', 'client', `Wikimedia: ${data.error.info ?? 'request refused'}`);
      return data;
    }
    const retryable = res.status === 429 || res.status >= 500;
    if (retryable && attempt === 0) {
      await sleep(Math.min(10, Number(res.headers.get('retry-after')) || 2) * 1000, signal);
      continue;
    }
    const kind = res.status === 429 ? 'rate_limited' : retryable ? 'server' : 'client';
    throw new ApiError('Wikimedia', kind, `Wikimedia responded with HTTP ${res.status}.`, res.status);
  }
}

/** A step that only adds to the answer: if it fails (but wasn't cancelled), go on without it. */
async function optional<T>(work: Promise<T>, fallback: T, signal?: AbortSignal): Promise<T> {
  try {
    return await work;
  } catch (err) {
    if (signal?.aborted) throw err;
    return fallback;
  }
}

const chunks = <T>(xs: T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** The imageinfo parameters every file query shares. */
const IMAGE_PROPS = {
  prop: 'imageinfo|categories',
  iiprop: 'url|size|mime|extmetadata',
  // Any thumb width gives the URL template that thumbSrcset resizes; 330 is a standard step.
  iiurlwidth: '330',
  iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl|NonFree|DateTimeOriginal|ObjectName',
  iiextmetadatalanguage: 'en',
  clcategories: QUALITY_CATS.join('|'),
  cllimit: 'max',
};

interface QueryResponse<P> {
  query?: {
    pages?: P[];
    normalized?: { from: string; to: string }[];
    redirects?: { from: string; to: string }[];
  };
}

/** File pages by normalised name, with the API's own title normalisations and redirects followed. */
async function imagePages(base: string, files: string[], signal?: AbortSignal): Promise<Map<string, RawImagePage>> {
  const data = await wikimediaJson<QueryResponse<RawImagePage>>(
    base,
    { action: 'query', formatversion: '2', redirects: '1', titles: files.map((f) => `File:${f}`).join('|'), ...IMAGE_PROPS },
    signal,
  );
  const byTitle = new Map((data.query?.pages ?? []).map((p) => [normalizeFile(p.title), p]));
  const alias = new Map(
    [...(data.query?.normalized ?? []), ...(data.query?.redirects ?? [])].map((r) => [normalizeFile(r.from), normalizeFile(r.to)]),
  );
  const out = new Map<string, RawImagePage>();
  for (const f of files) {
    let t = f;
    for (let i = 0; i < 3 && !byTitle.has(t) && alias.has(t); i++) t = alias.get(t)!;
    const page = byTitle.get(t);
    if (page) out.set(f, page);
  }
  return out;
}

/** File name to its record, or null when it can't be shown. Licences rarely change: 30 days. */
const infoCache = persisted<PhotoRecord | null>('photo', MONTH_MS, 400);
/** Wikidata item to its photo (P18) and Wikivoyage banner (P948). */
const itemCache = persisted<{ p18: string | null; p948: string | null }>('photo.item', MONTH_MS, 400);
/** A place (its point to ~100 m, and name) to the best photo taken within 1 km of it. */
const nearCache = persisted<{ file: string; distanceM: number } | null>('photo.near', MONTH_MS, 200);
/** A destination to the photo chosen for it. */
const destCache = persisted<{ file: string; via: PhotoVia } | null>('photo.dest', MONTH_MS, 100);

/**
 * Credit and sizes for up to any number of files, in batches of 50 per call. Files that aren't on
 * Commons are looked up on English Wikipedia (free files kept there locally). Files without a free
 * licence, or that aren't photos, are left out of the result.
 * The map is keyed by normalizeFile(name).
 */
export async function photoInfo(files: string[], signal?: AbortSignal): Promise<Map<string, PhotoInfo>> {
  const out = new Map<string, PhotoInfo>();
  const keep = (f: string, record: PhotoRecord | null) => {
    infoCache.set(f, record);
    if (record) out.set(f, toInfo(record));
  };
  const ask: string[] = [];
  for (const f of new Set(files.map(normalizeFile))) {
    if (!isPhotoTitle(f)) continue;
    const hit = infoCache.get(f);
    if (!hit) ask.push(f);
    else if (hit.value) out.set(f, toInfo(hit.value));
  }
  for (const batch of chunks(ask, BATCH)) {
    const pages = await imagePages(COMMONS_API, batch, signal);
    const local: string[] = [];
    for (const f of batch) {
      const page = pages.get(f);
      if (!page || (page.missing && !page.imageinfo)) local.push(f);
      else keep(f, readPhoto(page));
    }
    if (!local.length) continue;
    const wiki = await optional(imagePages(config.wikipediaApiUrl, local, signal), null, signal);
    if (wiki) for (const f of local) keep(f, readPhoto(wiki.get(f)));
  }
  return out;
}

/** Photo (P18) and banner (P948) for Wikidata items, 50 per call. */
async function itemImages(ids: string[], signal?: AbortSignal): Promise<Map<string, { p18: string | null; p948: string | null }>> {
  const out = new Map<string, { p18: string | null; p948: string | null }>();
  const ask: string[] = [];
  for (const id of new Set(ids)) {
    const hit = itemCache.get(id);
    if (hit) out.set(id, hit.value);
    else ask.push(id);
  }
  for (const batch of chunks(ask, BATCH)) {
    const data = await wikimediaJson<{ entities?: Record<string, { missing?: string; claims?: Record<string, Claim[]> }> }>(
      WIKIDATA_API,
      { action: 'wbgetentities', ids: batch.join('|'), props: 'claims' },
      signal,
    );
    for (const id of batch) {
      const e = data.entities?.[id];
      const value = { p18: claimFile(e?.claims?.P18), p948: claimFile(e?.claims?.P948) };
      itemCache.set(id, value);
      out.set(id, value);
    }
  }
  return out;
}

/** The best free photo of a place geotagged within 1 km of it: one Commons call that returns credits too. */
async function nearbyPhoto(
  lat: number,
  lng: number,
  placeName: string | undefined,
  used: ReadonlySet<string>,
  signal?: AbortSignal,
): Promise<Candidate | null> {
  const key = `${lat.toFixed(3)},${lng.toFixed(3)}:${placeName ? nameKey(placeName) : ''}`;
  const hit = nearCache.get(key);
  if (hit) {
    if (!hit.value) return null;
    const record = infoCache.get(hit.value.file)?.value;
    if (record && !used.has(record.file)) return { record, distanceM: hit.value.distanceM };
  }
  const point = `${lat.toFixed(5)}|${lng.toFixed(5)}`;
  const data = await wikimediaJson<QueryResponse<RawImagePage>>(
    COMMONS_API,
    {
      action: 'query',
      formatversion: '2',
      generator: 'geosearch',
      ggsnamespace: '6',
      ggscoord: point,
      ggsradius: '1000',
      ggslimit: '20',
      ...IMAGE_PROPS,
      prop: `${IMAGE_PROPS.prop}|coordinates`,
      codistancefrompoint: point,
    },
    signal,
  );
  const candidates = (data.query?.pages ?? []).flatMap((p) => {
    const record = readPhoto(p);
    const c = p.coordinates?.[0];
    if (!record || !c) return [];
    return [{ record, distanceM: c.dist ?? metres(lat, lng, c.lat, c.lon) }];
  });
  const best = rankNearby(candidates, placeName, used);
  nearCache.set(key, best ? { file: best.record.file, distanceM: Math.round(best.distanceM) } : null);
  if (best) infoCache.set(best.record.file, best.record);
  return best;
}

/** Run `fn` over `items` with at most `limit` in flight (Wikimedia asks for 3 or fewer). */
async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/**
 * A photo for each place that has an honest one, keyed by `PhotoPlace.key`. In order of trust:
 * the article's own lead image, then the Wikidata item's photo (P18), then, for at most `nearby`
 * places still without one (the first in the list), the best free photo geotagged within 1 km.
 *
 * Calls when nothing is cached: one Wikidata call (only if some place lacks a lead image), one
 * Commons call per 50 files, and one geosearch per nearby place, three at a time. Only the Commons
 * call failing fails the whole; a failed Wikidata call or geosearch just finds fewer photos.
 */
export async function photosForPlaces(
  places: readonly PhotoPlace[],
  signal?: AbortSignal,
  opts: { nearby?: number } = {},
): Promise<Map<string, PlacePhoto>> {
  const { nearby = 2 } = opts;
  const out = new Map<string, PlacePhoto>();
  const candidates = new Map<string, { file: string; via: PhotoVia }[]>();
  for (const p of places) {
    candidates.set(p.key, p.image && isPhotoTitle(p.image) ? [{ file: normalizeFile(p.image), via: 'article' }] : []);
  }

  const needItem = places.filter((p) => p.wikidata && !candidates.get(p.key)!.length);
  if (needItem.length) {
    const items = await optional(itemImages(needItem.map((p) => p.wikidata!), signal), new Map(), signal);
    for (const p of needItem) {
      const p18 = items.get(p.wikidata!)?.p18;
      if (p18 && isPhotoTitle(p18)) candidates.get(p.key)!.push({ file: p18, via: 'wikidata' });
    }
  }

  const files = [...candidates.values()].flat().map((c) => c.file);
  const infos = files.length ? await photoInfo(files, signal) : new Map<string, PhotoInfo>();
  const used = new Set<string>();
  for (const p of places) {
    const found = candidates.get(p.key)!.find((c) => infos.has(c.file));
    if (!found) continue;
    const info = infos.get(found.file)!;
    used.add(info.file);
    out.set(p.key, { ...info, alt: p.title ? `Photo of ${p.title}` : info.alt, kind: 'of', via: found.via });
  }

  const rest = places.filter((p) => !out.has(p.key)).slice(0, Math.max(0, nearby));
  await mapLimit(rest, 3, async (p) => {
    const best = await optional(nearbyPhoto(p.lat, p.lng, p.title, used, signal), null, signal);
    if (!best) return;
    used.add(best.record.file);
    out.set(p.key, {
      ...toInfo(best.record, p.title ? `Photo taken near ${p.title}` : undefined),
      kind: 'near',
      via: 'nearby',
      distanceM: best.distanceM,
    });
  });
  return out;
}

/** The English Wikipedia article that is this place, by title first, then by a geosearch whose title matches. */
async function findArticle(place: { name: string; lat: number; lng: number; region?: string }, signal?: AbortSignal): Promise<ArticlePage | null> {
  const props = { prop: 'coordinates|pageprops|pageimages', ppprop: 'wikibase_item|disambiguation', piprop: 'name', colimit: 'max', pilimit: 'max' };
  const names = new Set([place.name, currentPlaceName(place.name)]);
  if (place.region) names.add(`${place.name}, ${place.region}`);
  const byTitle = await wikimediaJson<QueryResponse<ArticlePage>>(
    config.wikipediaApiUrl,
    { action: 'query', formatversion: '2', redirects: '1', titles: [...names].join('|'), ...props },
    signal,
  );
  const exact = pickArticle(byTitle.query?.pages ?? [], place, false);
  if (exact) return exact;
  const around = await wikimediaJson<QueryResponse<ArticlePage>>(
    config.wikipediaApiUrl,
    {
      action: 'query',
      formatversion: '2',
      generator: 'geosearch',
      ggscoord: `${place.lat.toFixed(5)}|${place.lng.toFixed(5)}`,
      ggsradius: '10000',
      ggslimit: '30',
      ...props,
    },
    signal,
  );
  return pickArticle(around.query?.pages ?? [], place, true);
}

/** A banner is a Wikivoyage strip: at least twice as wide as it is tall. */
const BANNER_ASPECT = 2;

/**
 * A photo of the destination itself, for the plan header. Finds the place's own article (its exact
 * title, or a nearby article with the same name, within 25 km), then prefers the Wikivoyage banner
 * from its Wikidata item (wide, made for a header), else the item's photo, else the article's lead
 * image. Null when the place can't be identified for sure or has no free photo; never a photo of
 * somewhere else. Two to four calls the first time, none for 30 days after.
 */
export async function destinationPhoto(
  place: { name: string; lat: number; lng: number; /** State or country, to tell apart places that share a name. */ region?: string },
  signal?: AbortSignal,
): Promise<PlacePhoto | null> {
  const key = `${nameKey(place.name)}@${place.lat.toFixed(2)},${place.lng.toFixed(2)}`;
  const alt = `Photo of ${place.name}`;
  const hit = destCache.get(key);
  if (hit) {
    if (!hit.value) return null;
    const info = (await photoInfo([hit.value.file], signal)).get(hit.value.file);
    if (info) return { ...info, alt, kind: 'of', via: hit.value.via };
  }

  const article = await findArticle(place, signal);
  if (!article) {
    destCache.set(key, null);
    return null;
  }
  const qid = article.pageprops?.wikibase_item;
  // Without Wikidata there's still the article's own lead image.
  const item = qid ? (await optional(itemImages([qid], signal), new Map(), signal)).get(qid) : undefined;
  const order: { file: string; via: PhotoVia }[] = [];
  if (item?.p948) order.push({ file: item.p948, via: 'banner' });
  if (item?.p18) order.push({ file: item.p18, via: 'wikidata' });
  if (article.pageimage) order.push({ file: normalizeFile(article.pageimage), via: 'article' });
  const infos = await photoInfo(order.map((o) => o.file), signal);
  const pick = order.find((o) => {
    const info = infos.get(o.file);
    return info && (o.via !== 'banner' || info.width / info.height >= BANNER_ASPECT);
  });
  destCache.set(key, pick ? { file: pick.file, via: pick.via } : null);
  return pick ? { ...infos.get(pick.file)!, alt, kind: 'of', via: pick.via } : null;
}
