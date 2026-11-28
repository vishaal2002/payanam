import { CheckIcon, DownloadSimpleIcon, LinkSimpleIcon, ShareFatIcon, XIcon } from '@phosphor-icons/react';
import { motion, useMotionValue, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { CardModel } from '../../lib/journeyCard';
import { EASE, SPRING } from '../../lib/motion';
import { sfx } from '../../sound';
import { AutoRickshaw } from '../brand/AutoRickshaw';
import { CARD_H, CARD_W, loadCardFonts, MAP_H, MAP_PADDING, paintCard } from './paintCard';

/** The reveal's auto, standing still, as markup for the card. */
function StillAuto() {
  const zero = useMotionValue(0);
  return <AutoRickshaw wheel={zero} lift={zero} bounce={zero} honk={zero} running={false} still />;
}

/** Drawn into a detached element with the app's own renderer, then read back as markup. */
function autoMarkup(): string {
  const host = document.createElement('div');
  const root = createRoot(host);
  flushSync(() => root.render(<StillAuto />));
  const svg = host.innerHTML;
  root.unmount();
  return svg;
}

function autoImage(): Promise<HTMLImageElement | null> {
  const svg = autoMarkup().replace('<svg', `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="300"`);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

type Made = { url: string; file: File };

/**
 * The journey card, made and shown. It prints like a fare ticket from the meter, top to bottom, with
 * the punched-ticket sound. Share sends the picture with the link where the browser can share
 * files; otherwise save the picture and copy the link. The link is always the public site's.
 *
 * It's a modal: the opener makes the rest of the page inert and takes focus back on close; Escape
 * closes it here, before anything else on the page hears the key.
 */
export default function JourneyCardSheet({ model, onClose }: Readonly<{ model: CardModel; onClose: () => void }>) {
  const reduce = useReducedMotion();
  const [made, setMade] = useState<Made | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const close = useRef<HTMLButtonElement>(null);
  const name = `payanam-${slug(model.from)}-to-${slug(model.to)}.png`;
  const shareText = `${model.from} to ${model.to}: leave ${model.leave}, arrive ${model.arrive}${model.arriveDay ? ` ${model.arriveDay.toLowerCase()}` : ''}.`;
  const canShareFiles = Boolean(made && typeof navigator.canShare === 'function' && navigator.canShare({ files: [made.file] }));

  useEffect(() => {
    let url: string | null = null;
    let gone = false;
    void (async () => {
      try {
        // The map engine is already loaded for the plan's map; fetch it here only when it isn't.
        const [, auto, map] = await Promise.all([
          loadCardFonts(),
          // A tick later: React won't render synchronously from inside an effect.
          Promise.resolve().then(autoImage),
          import('./cardMap')
            .then(({ cardMap }) =>
              cardMap(
                model.route.map((q) => [q.lat, q.lng] as const),
                { night: model.night, width: CARD_W, height: MAP_H, padding: MAP_PADDING },
              ),
            )
            .catch(() => null),
        ]);
        const canvas = document.createElement('canvas');
        paintCard(canvas, model, auto, map);
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
        if (!blob) throw new Error('canvas');
        if (gone) return;
        url = URL.createObjectURL(blob);
        setMade({ url, file: new File([blob], name, { type: 'image/png' }) });
        sfx.done();
      } catch {
        if (!gone) setFailed(true);
      }
    })();
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [model, name]);

  useEffect(() => {
    close.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const share = async () => {
    if (!made) return;
    try {
      await navigator.share({ files: [made.file], title: 'Payanam', text: shareText, url: model.url });
    } catch {
      /* dismissed */
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(model.url);
      sfx.done();
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked */
    }
  };

  // On the body: the plan panel's moving parents would otherwise trap a fixed overlay inside them.
  return createPortal(
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Journey card"
      data-journey-card
      className="fixed inset-0 z-[1300] grid place-items-center bg-[rgb(var(--scrim)/0.72)] p-4 backdrop-blur-sm"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.2 } }}
      onClick={onClose}
    >
      <motion.div
        className="glass relative flex max-h-full w-full max-w-[460px] flex-col gap-4 overflow-auto rounded-[28px] p-4"
        initial={reduce ? false : { y: 24, scale: 0.97 }}
        animate={{ y: 0, scale: 1 }}
        transition={SPRING.travel}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          // Tab wraps around inside the sheet (the page behind is inert, but the browser's own
          // controls would otherwise be next).
          if (e.key !== 'Tab') return;
          const items = [...e.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]')];
          const first = items[0];
          const last = items.at(-1);
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last?.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first?.focus();
          }
        }}
      >
        <div className="flex items-center justify-between px-1">
          <p className="title text-[17px] text-ink">Journey card</p>
          <button ref={close} type="button" onClick={onClose} aria-label="Close" className="press grid size-10 place-items-center rounded-full text-ink-2 hover:bg-line-2/70 hover:text-ink">
            <XIcon size={16} weight="bold" />
          </button>
        </div>

        {/* The ticket slot: the card prints into it from the top. */}
        <div className="relative overflow-hidden rounded-[18px] bg-sunken" style={{ aspectRatio: `${CARD_W} / ${CARD_H}` }}>
          {made ? (
            <motion.img
              src={made.url}
              alt={`Journey card: ${shareText}`}
              className="absolute inset-0 h-full w-full"
              initial={reduce ? false : { clipPath: 'inset(0 0 100% 0)', y: -12 }}
              animate={{ clipPath: 'inset(0 0 0% 0)', y: 0 }}
              transition={{ duration: 0.9, ease: EASE.glide }}
            />
          ) : (
            <div className="shimmer absolute inset-0" />
          )}
          <p role="status" className={failed ? 'absolute inset-x-4 top-1/2 -translate-y-1/2 text-center text-[13px] text-ink-2' : 'sr-only'}>
            {failed ? 'The card couldn’t be drawn in this browser.' : made ? 'The card is ready.' : 'Making the card.'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canShareFiles && (
            <button type="button" onClick={() => void share()} className="press inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full bg-ink px-4 text-[13.5px] font-medium text-bg">
              <ShareFatIcon size={15} weight="fill" /> Share
            </button>
          )}
          <a
            href={made?.url}
            download={name}
            aria-disabled={!made}
            onClick={(e) => {
              if (!made) e.preventDefault();
              else sfx.done();
            }}
            className={`press inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full px-4 text-[13.5px] font-medium ${
              canShareFiles ? 'text-ink shadow-[inset_0_0_0_1px_var(--line)]' : 'bg-ink text-bg'
            } ${made ? '' : 'pointer-events-none opacity-50'}`}
          >
            <DownloadSimpleIcon size={15} weight="bold" /> Save
          </a>
          <button type="button" onClick={() => void copy()} className="press inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-4 text-[13.5px] font-medium text-ink shadow-[inset_0_0_0_1px_var(--line)]">
            {copied ? <CheckIcon size={15} weight="bold" className="text-[var(--tone-go)]" /> : <LinkSimpleIcon size={15} weight="bold" />}
            <span aria-live="polite">{copied ? 'Copied' : 'Copy link'}</span>
          </button>
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  );
}
