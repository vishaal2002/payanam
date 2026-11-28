import { useState } from 'react';
import { creditLine, photoCaption, type PhotoInfo, type PlacePhoto } from '../../api/photos';
import type { UnitSystem } from '../../lib/format';
import { coverSizes } from '../../lib/thumb';

export interface PhotoProps {
  info: PhotoInfo | PlacePhoto;
  /** The `sizes` attribute for the frame, e.g. "44px" or "(min-width: 1024px) 480px, 100vw". Cropping is accounted for. */
  sizes: string;
  /** The frame's width / height. Defaults to the photo's own; the photo covers the frame. */
  ratio?: number;
  /** Classes for the outer figure (width, margins). */
  className?: string;
  /**
   * Where the credit goes. "overlay": a chip on the photo (frames about 200 px wide or more).
   * "below": a line under it. "none": the caller shows the credit elsewhere, as the licence requires.
   */
  credit?: 'overlay' | 'below' | 'none';
  /** Overrides the photo's own alt text ("Photo of <place>"). */
  alt?: string;
  /** Above the fold (a header banner): load at once, at high priority, over a blurred preview. */
  priority?: boolean;
  /** Fade the photo's foot into the panel, for a banner that runs into the content under it. */
  fade?: boolean;
  /** For the "Photo taken 0.8 km from here" caption on nearby photos. */
  units?: UnitSystem;
}

const CHIP = 'rounded-full bg-black/60 px-2.5 py-1 text-[13px] leading-[18px] text-white backdrop-blur-sm';

/**
 * A real, credited Wikimedia photo: 12 px radius, a 1 px inner edge, and a fade-in (opacity only)
 * from a placeholder. If the image fails to load, the whole figure steps aside.
 */
export function Photo(props: PhotoProps) {
  // A new photo starts its own fade.
  return <PhotoFrame key={props.info.file} {...props} />;
}

function PhotoFrame({ info, sizes, ratio, className = '', credit = 'overlay', alt, priority = false, fade = false, units }: PhotoProps) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  if (failed) return null;

  const aspect = info.width / info.height;
  const caption = 'kind' in info ? photoCaption(info, units) : null;
  const line = creditLine(info.credit);
  const label = `${caption ? `${caption}. ` : ''}${line}. Opens the photo's page on Wikimedia in a new tab.`;

  return (
    <figure className={`m-0 ${className}`}>
      <div className="relative overflow-hidden rounded-[12px] bg-sunken" style={{ aspectRatio: ratio ?? aspect }}>
        {priority && info.tiny && (
          <img
            src={info.tiny}
            alt=""
            aria-hidden
            decoding="async"
            crossOrigin="anonymous"
            referrerPolicy="no-referrer"
            className="absolute inset-0 size-full scale-110 object-cover blur-xl"
          />
        )}
        <img
          ref={(el) => {
            // Already decoded from cache before React could listen for load.
            if (el?.complete && el.naturalWidth > 0) setLoaded(true);
          }}
          src={info.src}
          srcSet={info.srcset}
          sizes={coverSizes(sizes, aspect, ratio ?? aspect)}
          width={info.width}
          height={info.height}
          alt={alt ?? info.alt}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          decoding="async"
          crossOrigin="anonymous"
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={`absolute inset-0 size-full object-cover transition-opacity duration-500 ease-[var(--ease-glide)] motion-reduce:transition-none ${loaded ? 'opacity-100' : 'opacity-0'}`}
        />
        {fade ? (
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-b from-transparent to-panel" />
        ) : (
          <span aria-hidden className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--ink)_14%,transparent)]" />
        )}
        {credit === 'overlay' && (
          <div className={`absolute right-2 flex max-w-[calc(100%-16px)] flex-col items-end gap-1 ${fade ? 'top-2' : 'bottom-2'}`}>
            {caption && <span className={`max-w-full truncate ${CHIP}`}>{caption}</span>}
            <a
              href={info.credit.sourceUrl}
              target="_blank"
              rel="noreferrer"
              aria-label={label}
              title={line}
              className={`relative flex max-w-full transition-colors before:absolute before:-inset-2 before:content-[''] hover:bg-black/75 ${CHIP}`}
            >
              {/* The author gives way first: the licence always shows. */}
              <span className="truncate">Photo: {info.credit.artist}</span>
              <span className="shrink-0 whitespace-pre"> · {info.credit.license}</span>
            </a>
          </div>
        )}
      </div>
      {credit === 'below' && (
        <figcaption className="mt-1.5 text-[13px] leading-snug text-pretty text-ink-3">
          {caption && <span>{caption}. </span>}
          <a href={info.credit.sourceUrl} target="_blank" rel="noreferrer" aria-label={label} className="underline decoration-line underline-offset-2 hover:text-ink">
            {line}
          </a>
        </figcaption>
      )}
    </figure>
  );
}
