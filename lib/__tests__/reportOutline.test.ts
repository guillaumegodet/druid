import { describe, expect, it } from 'vitest';
import { readingIndex } from '../../components/reports/useOutlineSync';

// Four blocks in a 2,000 px content seen through a 600 px window; the last two are short.
const TOPS = [0, 500, 1800, 1900];
const at = (scrollTop: number) => readingIndex(TOPS, scrollTop, 600, 2000);

describe('readingIndex', () => {
  it('starts on the first block', () => {
    expect(at(0)).toBe(0);
  });

  it('moves to a block when it comes near the top of the view', () => {
    expect(at(400)).toBe(0);
    expect(at(430)).toBe(1);
  });

  it('gives a turn to the last blocks, which cannot reach the top', () => {
    const seen = new Set(Array.from({ length: 1401 }, (_, y) => at(y)));
    expect([...seen]).toEqual([0, 1, 2, 3]);
    expect(at(1400)).toBe(3);
  });

  it('stays on the first block when everything fits in the view', () => {
    expect(readingIndex([0, 100, 200], 0, 600, 300)).toBe(0);
  });
});
