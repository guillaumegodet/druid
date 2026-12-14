import { useEffect, useRef, type RefObject } from 'react';

/**
 * Closes a menu or a popover while it is open: on a click outside `ref`, and on Escape. The latest `onClose` is used
 * without listening again, so an inline arrow is fine. For a dialog that closes on Escape only, see useEscapeKey.
 */
export function useDismiss(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void): void {
  const handler = useRef(onClose);
  handler.current = onClose;
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) handler.current();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') handler.current(); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [ref, open]);
}
