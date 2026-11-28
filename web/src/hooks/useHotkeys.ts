import { useEffect, useRef } from 'react';

export interface Hotkeys {
  /** ← / →: one hour (Shift: six). Negative is earlier. */
  onStep?: (hours: number) => void;
  /** B: back to the best departure. */
  onBest?: () => void;
  /** 1, 2, 3: pick a route (zero-based). */
  onRoute?: (index: number) => void;
  /** Space: preview the drive (play and pause). */
  onPreview?: () => void;
  /** Esc: stop the preview, lower the sheet. Return true when it did something. */
  onEscape?: () => boolean;
  /** ?: the shortcut list. */
  onHelp?: () => void;
}

const TEXT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number', 'date', 'time', 'datetime-local', 'month', 'week']);

/** Typing somewhere, or on a control that already owns this key. */
export function ownsKey(target: EventTarget | null, key: string): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (target as HTMLInputElement).type;
    if (TEXT_TYPES.has(type)) return true;
    // A slider already moves on the arrows (and Home, End, Page keys).
    if (type === 'range' && key.startsWith('Arrow')) return true;
    // Space toggles a checkbox or a radio.
    if ((type === 'checkbox' || type === 'radio') && key === ' ') return true;
  }
  // Space and Enter press whatever button or link has focus.
  if (key === ' ' && target.closest('button, a[href], summary, [role="button"], [role="radio"], [role="tab"], [role="switch"], [role="menuitem"], [role="option"]')) return true;
  // Arrow keys move within radio groups, tabs, menus and listboxes.
  if (key.startsWith('Arrow') && target.closest('[role="radiogroup"], [role="tablist"], [role="menu"], [role="listbox"], [role="slider"]')) return true;
  return false;
}

/** A dialog is open (Settings, the journey card, the shortcut list): its own keys win, Esc included. */
const modalOpen = () => document.querySelector('[role="dialog"]') !== null;

/**
 * The plan's keyboard: ← → hours, B best, 1 2 3 routes, Space preview, Esc stop or lower, ? help.
 * Ignored while typing, on controls that already use the key, with a modifier held (so browser and
 * OS shortcuts keep working), and while another dialog is open.
 */
export function useHotkeys(keys: Hotkeys, enabled = true): void {
  const live = useRef(keys);
  useEffect(() => {
    live.current = keys;
  });

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      if (ownsKey(e.target, e.key)) return;
      const k = live.current;
      if (e.key === '?' && k.onHelp) {
        if (modalOpen()) return;
        e.preventDefault();
        k.onHelp();
        return;
      }
      if (modalOpen()) return;
      switch (e.key) {
        case 'ArrowLeft':
        case 'ArrowRight': {
          if (!k.onStep) return;
          e.preventDefault();
          k.onStep((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 6 : 1));
          return;
        }
        case 'b':
        case 'B':
          if (!k.onBest) return;
          e.preventDefault();
          k.onBest();
          return;
        case '1':
        case '2':
        case '3':
          if (!k.onRoute) return;
          e.preventDefault();
          k.onRoute(Number(e.key) - 1);
          return;
        case ' ':
          if (!k.onPreview || e.repeat) return;
          e.preventDefault();
          k.onPreview();
          return;
        case 'Escape':
          if (k.onEscape?.()) e.preventDefault();
          return;
        default:
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}
