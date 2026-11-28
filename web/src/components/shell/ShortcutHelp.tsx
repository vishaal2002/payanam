import { XIcon } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { SPRING } from '../../lib/motion';

const KEYS: readonly (readonly [string[], string])[] = [
  [['←', '→'], 'One hour earlier or later'],
  [['Shift', '←', '→'], 'Six hours'],
  [['B'], 'Back to the best departure'],
  [['1', '2', '3'], 'Pick a route'],
  [['Space'], 'Preview the drive, pause, resume'],
  [['Esc'], 'Stop the preview, or lower the sheet'],
  [['?'], 'This list'],
];

function tabbable(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  return [...root.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]')].filter((el) => el.tabIndex >= 0 && !el.hasAttribute('disabled'));
}

/**
 * The keyboard shortcuts, as a small modal list. Focus moves into it, Tab stays inside it, and
 * Escape or the close button hands focus back to wherever it was.
 */
export function ShortcutHelp({ open, onClose }: Readonly<{ open: boolean; onClose: () => void }>) {
  const reduce = useReducedMotion();
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const restore = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    restore.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.current?.querySelector<HTMLElement>('button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const els = tabbable(panel.current);
      if (!els.length) return;
      const first = els[0]!;
      const last = els[els.length - 1]!;
      const inside = panel.current?.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      // Back to where you were, if it's still there.
      if (restore.current?.isConnected) restore.current.focus({ preventScroll: true });
    };
  }, [open, onClose]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <div key="help" className="fixed inset-0 z-[1400] grid place-items-center p-4">
          <motion.div
            aria-hidden
            className="absolute inset-0 bg-[rgb(var(--shadow)/0.4)]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
          />
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${id}-title`}
            className="glass relative w-full max-w-[400px] rounded-[24px] p-5"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: 8, transition: { duration: 0.15 } }}
            transition={SPRING.snap}
          >
            <div className="flex items-center justify-between">
              <h2 id={`${id}-title`} className="title text-ink">
                Keyboard <em>shortcuts</em>
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close the shortcut list"
                className="press -mr-2 grid size-11 place-items-center rounded-full text-ink-2 hover:bg-line-2/70 hover:text-ink"
              >
                <XIcon size={16} weight="bold" />
              </button>
            </div>
            <dl className="mt-3 divide-y divide-line-2">
              {KEYS.map(([keys, what]) => (
                <div key={what} className="flex items-center justify-between gap-4 py-2.5">
                  <dt className="flex shrink-0 gap-1">
                    {keys.map((k) => (
                      <kbd
                        key={k}
                        className="min-w-7 rounded-[8px] bg-raised px-1.5 py-0.5 text-center font-mono text-[13px] text-ink shadow-[inset_0_0_0_1px_var(--line),0_1px_0_0_var(--line)]"
                      >
                        {k}
                      </kbd>
                    ))}
                  </dt>
                  <dd className="text-right text-[14px] text-ink-2">{what}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-[13px] text-ink-3">Shortcuts wait while you type in a field.</p>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
