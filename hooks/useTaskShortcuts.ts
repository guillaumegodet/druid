import { useEffect, type RefObject } from 'react';

/** A field that takes the keys typed (J, K and Enter go to it). */
const isTypingTarget = (el: EventTarget | null): boolean =>
  el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

/** An element Enter already activates by itself. */
const isActivatable = (el: EventTarget | null): boolean =>
  el instanceof HTMLElement && !!el.closest('button, a, summary');

/** A modal window is open above the list: the Druid modals are a fixed full-screen layer (`fixed inset-0`), some with
 * role="dialog". */
const modalOpen = (): boolean => !!document.querySelector('[role="dialog"], [aria-modal="true"], .fixed.inset-0');

/**
 * Keyboard shortcuts of the task list (decision D10 of the plan of the task screen): J / K open the next / previous task,
 * Enter presses the main action of the open task (the element marked `data-task-primary` in the panel). Ignored while
 * the focus is in a field or a modal window is open.
 */
export function useTaskShortcuts(enabled: boolean, onStep: (delta: 1 | -1) => void, panel: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target) || modalOpen()) return;
      const key = e.key.toLowerCase();
      if (key === 'j' || key === 'k') {
        e.preventDefault();
        onStep(key === 'j' ? 1 : -1);
      } else if (e.key === 'Enter' && !isActivatable(e.target)) {
        const primary = panel.current?.querySelector<HTMLElement>('[data-task-primary]:not(:disabled)');
        if (primary) { e.preventDefault(); primary.click(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, onStep, panel]);
}
