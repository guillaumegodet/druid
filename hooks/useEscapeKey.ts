import { useEffect, useRef } from 'react';

/**
 * Calls `onEscape` when the Escape key is pressed anywhere in the window, while `active` (the dialog, panel or full
 * screen view is open). The latest `onEscape` is used without listening again, so an inline arrow is fine.
 *
 * `exclusive`: for a modal opened over a view that also closes on Escape (a full-screen chart, a record): it listens in
 * the capture phase and stops the propagation, so that Escape closes the modal only.
 *
 * Not for menus that also close on an outside click and give the focus back (AccountMenu, Sidebar, MultiSelectFilter,
 * CountryPicker).
 */
export function useEscapeKey(onEscape: () => void, active = true, { exclusive = false } = {}): void {
  const handler = useRef(onEscape);
  handler.current = onEscape;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (exclusive) e.stopImmediatePropagation();
      handler.current();
    };
    window.addEventListener('keydown', onKey, exclusive);
    return () => window.removeEventListener('keydown', onKey, exclusive);
  }, [active, exclusive]);
}
