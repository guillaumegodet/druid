// The period filter of the dashboard aggregates: a publication is in a range when its year lies between the bounds,
// both included; a publication without a year is in no range.

import type { DashboardPublication } from './types';

interface Span {
  start: number;
  end: number;
}

type Dated = Pick<DashboardPublication, 'year'>;

/** The publication has a year within the range (bounds included). */
export const inYear = (p: Dated, range: Span): boolean =>
  typeof p.year === 'number' && p.year >= range.start && p.year <= range.end;

/** The publications with a year within the range. */
export const inRangePubs = <T extends Dated>(pubs: readonly T[], range: Span): T[] => pubs.filter((p) => inYear(p, range));
