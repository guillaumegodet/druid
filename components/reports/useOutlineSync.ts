// Keeps the block list of the report editor and the preview in step: picking a block in the
// list scrolls the preview to it; scrolling the preview marks the block being read in the
// list and keeps its line visible.

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

/** Distance between the top of the preview and the reading line, and margin kept around a block. */
const READING_OFFSET = 80;
const SCROLL_MARGIN = 16;

/**
 * Index of the block being read. The reading line stays near the top of the view, then slides
 * down to its bottom over the last screen: the last blocks, which cannot reach the top, get
 * their turn too.
 * @param tops top of each block, in pixels from the start of the scrolled content
 */
export function readingIndex(tops: number[], scrollTop: number, viewHeight: number, contentHeight: number): number {
  const max = Math.max(0, contentHeight - viewHeight);
  const span = Math.min(viewHeight, max);
  const slide = span > 0 ? Math.min(1, Math.max(0, 1 - (max - scrollTop) / span)) : 0;
  const offset = Math.min(READING_OFFSET, viewHeight);
  const line = scrollTop + offset + slide * (viewHeight - offset);
  let index = 0;
  tops.forEach((top, i) => { if (top <= line) index = i; });
  return index;
}

const blockElements = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-block-id]')];
const findBlock = (root: HTMLElement | null, id: string | null) =>
  (root && id ? blockElements(root).find((el) => el.dataset.blockId === id) : undefined);

const scrollBehavior = (): ScrollBehavior =>
  (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

/** Scrolls the list, and only the list, just enough to show the line of a block. */
function revealLine(outline: HTMLElement | null, id: string | null) {
  const line = findBlock(outline, id);
  if (!outline || !line) return;
  const view = outline.getBoundingClientRect();
  const rect = line.getBoundingClientRect();
  const above = rect.top - view.top - SCROLL_MARGIN;
  const below = rect.bottom - view.bottom + SCROLL_MARGIN;
  if (above < 0) outline.scrollBy({ top: above, behavior: scrollBehavior() });
  else if (below > 0) outline.scrollBy({ top: below, behavior: scrollBehavior() });
}

interface OutlineSync {
  outlineRef: RefObject<HTMLElement | null>;
  previewRef: RefObject<HTMLElement | null>;
  /** Block being read in the preview; null until the first scroll or pick. */
  activeId: string | null;
  /** A block was picked in the list: the preview scrolls to it. */
  pickInOutline: (id: string) => void;
  /** A block was picked in the preview: only the list moves. */
  pickInPreview: (id: string) => void;
}

/** @param ready the two columns are mounted (the listeners are attached from then on) */
export function useOutlineSync(ready: boolean, selectedId: string | null, onSelect: (id: string) => void): OutlineSync {
  const outlineRef = useRef<HTMLElement | null>(null);
  const previewRef = useRef<HTMLElement | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  // The column last used leads. While it is the list, the scrolling of the preview (going to
  // the picked block, or a layout shift caused by a setting) does not move the list back.
  const previewLeads = useRef(true);

  useEffect(() => {
    const outline = outlineRef.current;
    const preview = previewRef.current;
    if (!ready || !outline || !preview) return;
    let frame = 0;
    const follow = () => {
      frame = 0;
      if (!previewLeads.current) return;
      const blocks = blockElements(preview);
      if (blocks.length === 0) return;
      const origin = preview.getBoundingClientRect().top - preview.scrollTop;
      const tops = blocks.map((el) => el.getBoundingClientRect().top - origin);
      const index = readingIndex(tops, preview.scrollTop, preview.clientHeight, preview.scrollHeight);
      setActiveId(blocks[index].dataset.blockId ?? null);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(follow); };
    const lead = () => { previewLeads.current = true; };
    const yieldLead = () => { previewLeads.current = false; };
    // Scrolling keys reach the page itself when no field has the focus.
    const onKey = (e: KeyboardEvent) => { previewLeads.current = !outline.contains(e.target as Node); };
    const gestures = ['wheel', 'touchmove', 'pointerdown'] as const;
    preview.addEventListener('scroll', onScroll, { passive: true });
    gestures.forEach((g) => preview.addEventListener(g, lead, { capture: true, passive: true }));
    outline.addEventListener('pointerdown', yieldLead, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      cancelAnimationFrame(frame);
      preview.removeEventListener('scroll', onScroll);
      gestures.forEach((g) => preview.removeEventListener(g, lead, true));
      outline.removeEventListener('pointerdown', yieldLead, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [ready]);

  useEffect(() => revealLine(outlineRef.current, activeId), [activeId]);
  // The settings opened under the selected line, and those closed elsewhere, move the lines.
  useEffect(() => revealLine(outlineRef.current, selectedId), [selectedId]);

  const pickInPreview = useCallback((id: string) => {
    onSelect(id);
    setActiveId(id);
  }, [onSelect]);
  const pickInOutline = useCallback((id: string) => {
    previewLeads.current = false;
    pickInPreview(id);
    const preview = previewRef.current;
    const block = findBlock(preview, id);
    if (!preview || !block) return;
    const top = block.getBoundingClientRect().top - preview.getBoundingClientRect().top - SCROLL_MARGIN;
    preview.scrollBy({ top, behavior: scrollBehavior() });
  }, [pickInPreview]);

  return { outlineRef, previewRef, activeId, pickInOutline, pickInPreview };
}
