import { describe, expect, it } from 'vitest';
import { inRangePubs, inYear } from '../../components/dashboard/yearRange';

const range = { start: 2020, end: 2022 };

describe('inYear / inRangePubs', () => {
  it('includes both bounds', () => {
    expect(inYear({ year: 2020 }, range)).toBe(true);
    expect(inYear({ year: 2022 }, range)).toBe(true);
    expect(inYear({ year: 2019 }, range)).toBe(false);
    expect(inYear({ year: 2023 }, range)).toBe(false);
  });

  it('leaves out a publication without a year', () => {
    expect(inYear({ year: null }, range)).toBe(false);
  });

  it('keeps the publications of the range, in their order and with their type', () => {
    const pubs = [{ year: 2021, id: 'a' }, { year: null, id: 'b' }, { year: 2018, id: 'c' }, { year: 2020, id: 'd' }];
    expect(inRangePubs(pubs, range).map((p) => p.id)).toEqual(['a', 'd']);
  });
});
