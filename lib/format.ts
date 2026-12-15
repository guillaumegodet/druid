// Numbers, percentages and dates shown by the interface, in the language of the interface (numberLocale(): fr-FR or
// en-GB). The Node scripts keep their own formats: they have no interface language.

import { numberLocale } from './i18n';

/** A number with the separators of the language; `digits` fixes the number of decimals. */
export const fmtNumber = (n: number, digits?: number): string =>
  n.toLocaleString(numberLocale(), digits === undefined ? undefined : { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Rounded percentage of `part` in `whole`, null when `whole` is 0 (no rate rather than 0 %). */
export const ratioPct = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 100) : null);

/** A percentage as shown: « 42 % », « — » when there is none. */
export const pctLabel = (v: number | null | undefined): string => (v == null ? '—' : `${v} %`);

/** Short date and time: 11/12/2026 14:05. */
export const SHORT_DATE_TIME: Intl.DateTimeFormatOptions = { dateStyle: 'short', timeStyle: 'short' };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ].*)?$/;

/**
 * The Date of an ISO value, null for anything else (free text such as « rolling », a partial date). A bare date
 * (2026-12-11) is read at local midnight: read as UTC midnight, it would show the day before west of Greenwich.
 */
const isoDate = (value: string): Date | null => {
  if (!ISO_DATE.test(value)) return null;
  const d = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** The date alone (11/12/2026, or as `options` ask); `empty` for no value, the value itself when it is no ISO date. */
export function fmtDate(value: string | null | undefined, options?: Intl.DateTimeFormatOptions, empty = ''): string {
  if (!value) return empty;
  const d = isoDate(value);
  return d ? d.toLocaleDateString(numberLocale(), options) : value;
}

/** The date and the time (or as `options` ask); `empty` for no value, the value itself when it is no ISO date. */
export function fmtDateTime(value: string | null | undefined, options?: Intl.DateTimeFormatOptions, empty = ''): string {
  if (!value) return empty;
  const d = isoDate(value);
  return d ? d.toLocaleString(numberLocale(), options) : value;
}

/**
 * How long ago a date was, in its largest whole unit: days under two weeks, weeks under two months, months under two
 * years, then years (« 3 j », « 2 sem. », « 5 mois », « 3 ans » in French). Months and years are spelled out: the
 * short French month (« 5 m. ») reads as minutes. « Today » under a day, '' for no ISO date.
 */
export function fmtAge(value: string | null | undefined, now: Date = new Date()): string {
  const d = value ? isoDate(value) : null;
  if (!d) return '';
  const days = Math.max(0, Math.floor((now.getTime() - d.getTime()) / 86_400_000));
  const locale = numberLocale();
  if (days === 0) return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(0, 'day');
  const [n, unit]: [number, 'day' | 'week' | 'month' | 'year'] = days < 14 ? [days, 'day']
    : days < 61 ? [Math.floor(days / 7), 'week']
      : days < 730 ? [Math.floor(days / 30.44), 'month']
        : [Math.floor(days / 365.25), 'year'];
  const unitDisplay = unit === 'month' || unit === 'year' ? 'long' : 'short';
  return new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay }).format(n);
}
