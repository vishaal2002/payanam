/**
 * Wikimedia thumbnail URLs. Since 2025 the thumbnailer serves only a fixed ladder of widths (any
 * other width is an HTTP 400), and the API appends `?utm_…` tracking to every URL it hands out, so
 * the same image reached through Wikipedia and through Commons would download and cache twice.
 * These helpers turn whatever URL the API gave into clean, standard-width variants.
 */

/** Every width the thumbnailer still serves, px (3840 too, but that is never worth the bytes). */
export const THUMB_WIDTHS = [20, 40, 60, 120, 250, 330, 500, 960, 1280, 1920] as const;

/** The widths a photo's srcset offers: from a 44 px row icon at 2x up to a full-width banner. */
export const SRCSET_WIDTHS = [120, 250, 330, 500, 960, 1280, 1920] as const;

/** `/thumb/…/<prefix><N>px-<name>`, where the prefix is `lossless-page1-` and the like for TIFF and PDF pages. */
const THUMB_TAIL = /^(.*\/thumb\/.+\/)((?:lossless-)?(?:page\d+-)?)(\d+)px-([^/?#]+)$/;

const WIKIMEDIA_HOST = /^(thumb|upload)\.wikimedia\.org$/;

/** The smallest standard width at or above `w`, so a thumb is never upscaled by the browser. */
export function snapWidth(w: number): number {
  return THUMB_WIDTHS.find((s) => s >= w) ?? THUMB_WIDTHS[THUMB_WIDTHS.length - 1]!;
}

/** A Wikimedia image URL with its `utm_*` parameters removed and an `https:` scheme. Other URLs pass through. */
export function stripUtm(url: string): string {
  let u: URL;
  try {
    u = new URL(url.startsWith('//') ? `https:${url}` : url);
  } catch {
    return url;
  }
  if (!WIKIMEDIA_HOST.test(u.host)) return url;
  for (const k of [...u.searchParams.keys()]) if (k.startsWith('utm_')) u.searchParams.delete(k);
  u.protocol = 'https:';
  return u.toString();
}

/** Whether a URL is a resizable thumbnail (as opposed to an original file). */
export function isThumbUrl(url: string): boolean {
  return THUMB_TAIL.test(stripUtm(url).split('?')[0]!);
}

/**
 * The same thumbnail at another width. The derived suffix that SVG and TIFF thumbs carry
 * (`…/500px-Map.svg.png`) is kept as it is. Null for a URL that isn't a thumbnail.
 */
export function thumbAt(url: string, width: number): string | null {
  const clean = stripUtm(url);
  const m = THUMB_TAIL.exec(clean.split('?')[0]!);
  if (!m) return null;
  return `${m[1]}${m[2]}${width}px-${m[4]}`;
}

export interface ThumbSet {
  /** A sensible single URL for browsers that ignore srcset: the largest candidate up to 500 px. */
  src: string;
  /** `url 120w, url 250w, …`; a single `url <width>w` when the file is too small to resize. */
  srcset: string;
  /** The candidate widths, ascending. */
  widths: number[];
}

/**
 * A srcset for a photo from any one of its URLs (a thumbnail at some width, or the original when
 * the original is smaller than the thumbnail asked for). Widths at or above the original are left
 * out, because the thumbnailer won't upscale a raster image; when none is left, the original
 * itself is the only candidate.
 */
export function thumbSrcset(url: string, originalWidth: number, widths: readonly number[] = SRCSET_WIDTHS): ThumbSet {
  const clean = stripUtm(url);
  const fit = [...widths].sort((a, b) => a - b).filter((w) => w < originalWidth);
  if (!isThumbUrl(clean) || !fit.length) {
    return { src: clean, srcset: `${clean} ${originalWidth}w`, widths: [originalWidth] };
  }
  const urls = fit.map((w) => thumbAt(clean, w)!);
  const srcIndex = Math.max(0, fit.filter((w) => w <= 500).length - 1);
  return { src: urls[srcIndex]!, srcset: fit.map((w, i) => `${urls[i]} ${w}w`).join(', '), widths: fit };
}

/** Splits a `sizes` list at its top-level commas (not the ones inside `min()` or `calc()`). */
function splitSizes(sizes: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < sizes.length; i++) {
    const ch = sizes[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) {
      out.push(sizes.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(sizes.slice(start).trim());
  return out.filter(Boolean);
}

/**
 * `sizes` for a photo cropped to cover a frame of another shape. The browser picks a srcset
 * candidate by the frame's width, but a 7:1 banner covering a 2.6:1 frame is drawn 2.7 times wider
 * than the frame, so it would pick a thumb far too small. Each length is scaled by how much wider
 * the photo is drawn: `"(min-width: 1024px) 480px, 100vw"` becomes
 * `"(min-width: 1024px) calc(480px * 2.69), calc(100vw * 2.69)"`. Unchanged when nothing is cropped
 * from the sides.
 */
export function coverSizes(sizes: string, photoAspect: number, frameAspect: number): string {
  const factor = Math.round((photoAspect / frameAspect) * 100) / 100;
  if (!(factor > 1)) return sizes;
  return splitSizes(sizes)
    .map((entry) => {
      // The length is the last top-level token; anything before it is the media condition.
      let depth = 0;
      let cut = -1;
      for (let i = entry.length - 1; i >= 0 && cut < 0; i--) {
        const ch = entry[i];
        if (ch === ')') depth++;
        else if (ch === '(') depth--;
        else if (/\s/.test(ch!) && depth === 0) cut = i;
      }
      const length = entry.slice(cut + 1);
      return `${cut < 0 ? '' : `${entry.slice(0, cut)} `}calc(${length} * ${factor})`;
    })
    .join(', ');
}

/** A tiny version (`width` px) for a blurred placeholder, or null when the file has no thumb that small. */
export function tinyThumb(url: string, originalWidth: number, width = 40): string | null {
  return width < originalWidth ? thumbAt(url, width) : null;
}
