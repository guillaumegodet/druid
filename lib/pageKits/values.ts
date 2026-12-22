/**
 * @file values.ts
 * @description Reading the values the assistant gives to the actions of the screens (lib/pageAgent.ts): a name among
 * known ones, a fuzzy date, a key of the model vocabulary. The errors are in English: they go back to the model,
 * which then asks the user or tries again.
 */
import { fuzzyDateLowerBound, normalizeFuzzyDate } from '../dates';
import { findByName } from '../globalPageActions';

/** The one known value matching `wanted` (same rules as findByName), else an error listing the known values. */
export function resolveOne(known: string[], wanted: string, what: string): string {
  const found = findByName(known, wanted, (k) => [k]);
  if (found.length === 1) return found[0];
  const sample = (found.length ? found : known).slice(0, 15).join(', ') || '—';
  throw new Error(found.length ? `several ${what}s match « ${wanted} »: ${sample}` : `no ${what} matches « ${wanted} »; known: ${sample}`);
}

/** A date of the model as stored by the forms (YYYY, YYYY-MM or YYYY-MM-DD). */
export function fuzzyDate(value: string, field: string): string {
  const date = normalizeFuzzyDate(value);
  if (!date) throw new Error(`${field}: « ${value} » is not a date — write YYYY, YYYY-MM or YYYY-MM-DD`);
  return date;
}

/** The end is not before the start (compared on the first day of each, so that `2025` and `2025-08` agree). */
export function checkDateOrder(start: string | undefined, end: string | undefined, what: string): void {
  if (start && end && fuzzyDateLowerBound(end) < fuzzyDateLowerBound(start)) {
    throw new Error(`${what}: the end (${end}) is before the start (${start})`);
  }
}

/** Key of the model vocabulary for a value of the screen (`{ present: 'PRESENT' }`, 'PRESENT' → 'present'). */
export const keyOfValue = <K extends string, V extends string>(map: Record<K, V>, value: string): K | undefined =>
  (Object.keys(map) as K[]).find((k) => map[k] === value);
