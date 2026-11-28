import { animate, motion, useMotionValue, useReducedMotion } from 'motion/react';
import { forwardRef, useEffect, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { EASE, SPRING } from '../../lib/motion';
import { nextSnap, pickSnap, rubberBand, type SheetSnap } from '../../lib/layout';

const SNAP_LABEL: Record<SheetSnap, string> = { peek: 'lowered', half: 'half open', full: 'open' };
/** A press has to travel this far before it's a drag (below it, it's a tap on whatever is under it). */
const DRAG_PX = 6;

interface MobileSheetProps {
  id: string;
  label: string;
  snap: SheetSnap;
  onSnap: (s: SheetSnap) => void;
  /** Visible height at each snap, px from the bottom of the viewport. */
  snaps: Record<SheetSnap, number>;
  /** Pinned over the sheet's foot (the time thumb): content keeps clear of it. */
  bottomInset: number;
  /** The drag surface under the handle: the answer and leave/arrive, readable at peek. */
  header: ReactNode;
  children: ReactNode;
}

interface Drag {
  id: number;
  x0: number;
  y0: number;
  from: number;
  /** Content drags wait to see whether the gesture is vertical; the header drags at once. */
  lock: boolean;
  active: boolean;
  samples: { t: number; y: number }[];
}

/** px/s from the last ~100 ms of samples: positive is downward. */
function velocityOf(samples: readonly { t: number; y: number }[]): number {
  const last = samples[samples.length - 1];
  if (!last) return 0;
  const first = samples.find((s) => last.t - s.t <= 100) ?? last;
  const dt = last.t - first.t;
  return dt > 0 ? ((last.y - first.y) / dt) * 1000 : 0;
}

/**
 * Phones and tablets: the plan as a bottom sheet over the live map, with three snap points (peek,
 * half, full). The handle and header drag and fling; below full the content drags the sheet too,
 * and at full the content scrolls, handing back to the sheet when you pull down from its top. The
 * handle is also a button that steps through the snaps, for keyboards and screen readers.
 */
export const MobileSheet = forwardRef<HTMLElement, MobileSheetProps>(function MobileSheet({ id, label, snap, onSnap, snaps, bottomInset, header, children }, ref) {
  const reduce = useReducedMotion();
  const full = snaps.full;
  /** Translation down from fully open: the sheet is `full` tall and slides, it never resizes. */
  const y = useMotionValue(full + 40);
  const drag = useRef<Drag | null>(null);
  const dragging = useRef(false);
  const fling = useRef(0);
  const suppressClick = useRef(0);
  const content = useRef<HTMLDivElement>(null);
  const live = useRef({ snap, snaps, onSnap });
  useEffect(() => {
    live.current = { snap, snaps, onSnap };
  }, [snap, snaps, onSnap]);

  /** After a release: to a new snap (the effect below animates, carrying the fling), or back to this one. */
  const settle = (target: SheetSnap, velocity: number) => {
    if (target !== live.current.snap) {
      fling.current = velocity;
      live.current.onSnap(target);
      return;
    }
    // Motion's spring takes velocity in the value's units per second (px/s here).
    animate(y, live.current.snaps.full - live.current.snaps[target], reduce ? { duration: 0 } : { ...SPRING.travel, velocity });
  };

  // Snap changed from outside (the handle, Escape, a row focusing the map) or the screen resized.
  useEffect(() => {
    if (dragging.current) return;
    const ctl = animate(y, full - snaps[snap], reduce ? { duration: 0 } : { ...SPRING.travel, velocity: fling.current });
    fling.current = 0;
    return () => ctl.stop();
  }, [snap, snaps, full, reduce, y]);

  const begin = (e: ReactPointerEvent<HTMLElement>, lock: boolean) => {
    if (e.button !== 0 || drag.current) return;
    drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, from: full - y.get(), lock, active: false, samples: [{ t: performance.now(), y: e.clientY }] };
  };

  const move = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x0;
    const dy = e.clientY - d.y0;
    if (!d.active) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < DRAG_PX) return;
      // In the content, a sideways gesture belongs to whatever is under it (a rail, a slider).
      if (d.lock && Math.abs(dx) > Math.abs(dy)) {
        drag.current = null;
        return;
      }
      d.active = true;
      dragging.current = true;
      y.stop();
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const { snaps: s } = live.current;
    const visible = rubberBand(d.from - dy, s.peek, s.full);
    y.set(s.full - visible);
    d.samples.push({ t: performance.now(), y: e.clientY });
    if (d.samples.length > 12) d.samples.shift();
  };

  const end = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.active) return;
    dragging.current = false;
    suppressClick.current = performance.now();
    const v = velocityOf(d.samples);
    const { snaps: s } = live.current;
    settle(pickSnap(s.full - y.get(), v, s), v);
  };

  // At full, the content scrolls natively; pulling down from its very top drags the sheet instead.
  useEffect(() => {
    const el = content.current;
    if (!el) return;
    let start: { y: number; top: number; from: number } | null = null;
    let pulling = false;
    let samples: { t: number; y: number }[] = [];
    const onStart = (e: TouchEvent) => {
      if (live.current.snap !== 'full' || e.touches.length !== 1) return;
      start = { y: e.touches[0]!.clientY, top: el.scrollTop, from: live.current.snaps.full };
      pulling = false;
      samples = [];
    };
    const onMove = (e: TouchEvent) => {
      if (!start || start.top > 0) return;
      const yNow = e.touches[0]!.clientY;
      const dy = yNow - start.y;
      if (!pulling) {
        if (dy < DRAG_PX || el.scrollTop > 0) return;
        pulling = true;
        dragging.current = true;
        y.stop();
      }
      e.preventDefault();
      const s = live.current.snaps;
      y.set(s.full - rubberBand(start.from - dy, s.peek, s.full));
      samples.push({ t: performance.now(), y: yNow });
      if (samples.length > 12) samples.shift();
    };
    const onEnd = () => {
      if (pulling) {
        dragging.current = false;
        const v = velocityOf(samples);
        const s = live.current.snaps;
        settle(pickSnap(s.full - y.get(), v, s), v);
      }
      start = null;
      pulling = false;
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
    // settle reads everything through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [y]);

  const open = snap === 'full';

  return (
    <motion.aside
      ref={ref}
      id={id}
      aria-label={label}
      tabIndex={-1}
      className="fixed inset-x-0 bottom-0 z-20 flex flex-col rounded-t-[28px] bg-panel shadow-[0_-24px_50px_-28px_rgb(var(--shadow)/0.55)] outline-none [will-change:transform]"
      style={{ height: full, y }}
      exit={reduce ? { opacity: 0 } : { y: full + 40, transition: { duration: 0.3, ease: EASE.depart } }}
      onClickCapture={(e) => {
        // The release at the end of a drag isn't a tap on whatever it ended over.
        if (performance.now() - suppressClick.current < 350) {
          suppressClick.current = 0;
          e.stopPropagation();
          e.preventDefault();
        }
      }}
    >
      <div
        className="shrink-0 touch-none select-none"
        onPointerDown={(e) => begin(e, false)}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <button
          type="button"
          onClick={() => onSnap(nextSnap(snap))}
          aria-label={`Plan sheet, ${SNAP_LABEL[snap]}. ${snap === 'full' ? 'Lower it' : 'Raise it'}`}
          aria-controls={`${id}-content`}
          aria-expanded={open}
          className="mx-auto flex h-6 w-24 items-center justify-center rounded-full"
        >
          <span className="block h-1 w-10 rounded-full bg-line" aria-hidden />
        </button>
        {header}
      </div>
      <div
        ref={content}
        id={`${id}-content`}
        className={`min-h-0 flex-1 overscroll-contain ${open ? 'overflow-y-auto' : 'touch-pan-x overflow-hidden'}`}
        style={{ paddingBottom: bottomInset + 16 }}
        onPointerDown={(e) => {
          if (!open && (e.target as HTMLElement).closest('input, textarea, select') === null) begin(e, true);
        }}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onFocusCapture={(e) => {
          // Tabbing into content hidden below the fold opens the sheet so you can see where you are.
          if (open) return;
          const r = (e.target as HTMLElement).getBoundingClientRect();
          if (r.bottom > window.innerHeight - bottomInset) onSnap('full');
        }}
      >
        {children}
      </div>
    </motion.aside>
  );
});
