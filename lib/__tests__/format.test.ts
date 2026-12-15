import { i18n } from '@lingui/core';
import { afterEach, describe, expect, it } from 'vitest';
import { fmtAge, fmtDate, fmtDateTime, fmtNumber, pctLabel, ratioPct, SHORT_DATE_TIME } from '../format';

// The test setup activates English (lib/__tests__/setup.ts): numberLocale() is en-GB.
afterEach(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

const french = () => {
  i18n.load('fr', {});
  i18n.activate('fr');
};

describe('fmtNumber', () => {
  it('uses the separators of the interface language', () => {
    expect(fmtNumber(1234567)).toBe('1,234,567');
    french();
    expect(fmtNumber(1234567).replace(/\s/g, ' ')).toBe('1 234 567');
  });

  it('fixes the number of decimals on request', () => {
    expect(fmtNumber(1.5, 2)).toBe('1.50');
    expect(fmtNumber(2.345, 1)).toBe('2.3');
    expect(fmtNumber(3, 0)).toBe('3');
    french();
    expect(fmtNumber(1.5, 2)).toBe('1,50');
  });
});

describe('ratioPct / pctLabel', () => {
  it('rounds the share, null for an empty whole', () => {
    expect(ratioPct(1, 3)).toBe(33);
    expect(ratioPct(2, 3)).toBe(67);
    expect(ratioPct(0, 5)).toBe(0);
    expect(ratioPct(3, 0)).toBeNull();
  });

  it('shows a dash when there is no percentage', () => {
    expect(pctLabel(42)).toBe('42 %');
    expect(pctLabel(0)).toBe('0 %');
    expect(pctLabel(null)).toBe('—');
    expect(pctLabel(undefined)).toBe('—');
    expect(pctLabel(ratioPct(1, 0))).toBe('—');
  });
});

describe('fmtDate', () => {
  it('reads a bare ISO date on the local calendar day', () => {
    expect(fmtDate('2026-12-11')).toBe('11/12/2026');
    french();
    expect(fmtDate('2026-12-11')).toBe('11/12/2026');
  });

  it('formats a timestamp, with options', () => {
    expect(fmtDate('2026-12-11T12:00:00', { day: 'numeric', month: 'long', year: 'numeric' })).toBe('11 December 2026');
  });

  it('gives back a value that is no ISO date, and `empty` for no value', () => {
    expect(fmtDate('rolling')).toBe('rolling');
    expect(fmtDate('2026-12')).toBe('2026-12');
    expect(fmtDate('2026-13-45')).toBe('2026-13-45');
    expect(fmtDate(null)).toBe('');
    expect(fmtDate(undefined, undefined, '—')).toBe('—');
    expect(fmtDate('', undefined, '—')).toBe('—');
  });
});

describe('fmtDateTime', () => {
  it('formats the date and the time', () => {
    expect(fmtDateTime('2026-12-11T14:05:00', SHORT_DATE_TIME)).toBe('11/12/2026, 14:05');
    french();
    expect(fmtDateTime('2026-12-11T14:05:00', SHORT_DATE_TIME)).toBe('11/12/2026 14:05');
  });

  it('accepts the PostgreSQL text form of a timestamp', () => {
    expect(fmtDateTime('2026-12-11 14:05:00', SHORT_DATE_TIME)).toBe('11/12/2026, 14:05');
  });

  it('gives back a value that is no ISO date, and `empty` for no value', () => {
    expect(fmtDateTime('soon')).toBe('soon');
    expect(fmtDateTime(null, undefined, '—')).toBe('—');
  });
});

describe('fmtAge', () => {
  const now = new Date('2026-12-15T12:00:00');
  it('days, weeks, months, years, in the interface language', () => {
    expect(fmtAge('2026-12-15T08:00:00', now)).toBe('today');
    expect(fmtAge('2026-12-12', now)).toBe('3 days');
    expect(fmtAge('2026-11-24', now)).toBe('3 wks');
    expect(fmtAge('2026-07-01', now)).toBe('5 months');
    expect(fmtAge('2023-12-01', now)).toBe('3 years');
    french();
    expect(fmtAge('2026-12-12', now).replace(/\s/g, ' ')).toBe('3 j');
    expect(fmtAge('2026-11-24', now).replace(/\s/g, ' ')).toBe('3 sem.');
    expect(fmtAge('2026-10-01', now).replace(/\s/g, ' ')).toBe('2 mois');
    expect(fmtAge('2023-12-01', now).replace(/\s/g, ' ')).toBe('3 ans');
    expect(fmtAge('2026-12-15', now)).toBe('aujourd’hui');
  });
  it('nothing for no ISO date', () => {
    expect(fmtAge('', now)).toBe('');
    expect(fmtAge('rolling', now)).toBe('');
  });
});
