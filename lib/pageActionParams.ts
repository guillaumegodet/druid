/**
 * @file pageActionParams.ts
 * @description Parameters of a page-assistant action as the person reads them on its card (components/chat/
 * PageActionCard.tsx): short values, lists joined, an object as « key value » pairs, and a list of objects (the
 * candidates to accept, for instance) as one line per item rather than JSON.
 */

const MAX_LENGTH = 80;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** One value as a short readable text. */
export function formatParamValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (Array.isArray(value)) return value.length ? value.map(formatParamValue).join(', ') : '—';
  if (isPlainObject(value)) {
    return Object.entries(value)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => `${k} ${formatParamValue(v)}`)
      .join(' · ');
  }
  const text = String(value);
  return text.length > MAX_LENGTH ? `${text.slice(0, MAX_LENGTH - 3)}…` : text;
}

/** The lines of a parameter: one per item for a list of objects, a single line otherwise. */
export const paramLines = (value: unknown): string[] =>
  (Array.isArray(value) && value.length > 0 && value.every(isPlainObject)
    ? value.map(formatParamValue)
    : [formatParamValue(value)]);
