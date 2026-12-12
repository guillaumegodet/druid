import { describe, it, expect } from 'vitest';
import { ResearcherStatus } from '../../types';
import {
  Presence, derivePresence, employerKindOf, ldapAccountOf, isHomeStaff, legacyStatus, DEPARTURE_NOTICE_MONTHS,
} from '../presence';
import { presenceFromFacts } from '../../scripts/lib/presence.mjs';

const today = '2026-10-07';
const base = { employer: 'home' as const, hasRealUid: true, ldapEtat: 'N', today };

describe('employerKindOf', () => {
  it('home, external, unknown', () => {
    expect(employerKindOf('NANTES UNIVERSITE', '0442953W')).toBe('home');
    expect(employerKindOf('Nantes Université')).toBe('home');
    expect(employerKindOf('CNRS', '0753639Y')).toBe('external');
    expect(employerKindOf('')).toBe('unknown');
    expect(employerKindOf('non renseigné')).toBe('unknown');
  });
});

describe('ldapAccountOf', () => {
  it('only a real uid found in the cache has an account; D = closing', () => {
    expect(ldapAccountOf('dupont-j', 'N')).toBe('active');
    expect(ldapAccountOf('dupont-j', 'A')).toBe('active');
    expect(ldapAccountOf('dupont-j', 'D')).toBe('closing');
    expect(ldapAccountOf('dupont-j', undefined)).toBe('none');
    expect(ldapAccountOf('ext_dupont-j', 'N')).toBe('none');
    expect(ldapAccountOf('', 'N')).toBe('none');
  });
});

describe('derivePresence', () => {
  it('home staff: LDAP state, then absence from LDAP', () => {
    expect(derivePresence(base)).toBe(Presence.PRESENT);
    expect(derivePresence({ ...base, ldapEtat: 'D' })).toBe(Presence.DEPART);
    expect(derivePresence({ ...base, ldapEtat: undefined })).toBe(Presence.PARTI);
    expect(derivePresence({ ...base, employer: 'unknown', ldapEtat: 'D' })).toBe(Presence.DEPART);
  });

  it('another employer: the hosted LDAP account says nothing (D3)', () => {
    expect(derivePresence({ ...base, employer: 'external', ldapEtat: 'D' })).toBe(Presence.PRESENT);
    expect(derivePresence({ ...base, employer: 'external', ldapEtat: undefined })).toBe(Presence.PRESENT);
  });

  it('no real uid: dates only', () => {
    const ext = { employer: 'unknown' as const, hasRealUid: false, today };
    expect(derivePresence(ext)).toBe(Presence.PRESENT);
    expect(derivePresence({ ...ext, employmentEnd: '2025' })).toBe(Presence.PARTI);
    expect(derivePresence({ ...ext, employmentEnd: '2026-12-31' })).toBe(Presence.DEPART);
    expect(derivePresence({ ...ext, employmentEnd: '2027-06' })).toBe(Presence.PRESENT);
  });

  it(`an employment end within ${DEPARTURE_NOTICE_MONTHS} months is an announced departure, a fuzzy one by its last day`, () => {
    expect(derivePresence({ ...base, employmentEnd: '2027-01-07' })).toBe(Presence.DEPART);
    expect(derivePresence({ ...base, employmentEnd: '2027-01-08' })).toBe(Presence.PRESENT);
    expect(derivePresence({ ...base, employmentEnd: '2027' })).toBe(Presence.PRESENT);
    expect(derivePresence({ ...base, employmentEnd: '2026' })).toBe(Presence.DEPART);
  });

  it('a membership end past means gone from this unit, even while the employment goes on (D1)', () => {
    expect(derivePresence({ ...base, membershipEnd: '2026-08-31' })).toBe(Presence.PARTI);
    expect(derivePresence({ ...base, membershipEnd: '2026-08-31', employmentEnd: '2031-09-30' })).toBe(Presence.PARTI);
    expect(derivePresence({ ...base, employer: 'external', membershipEnd: '2026-09' })).toBe(Presence.PARTI);
    expect(derivePresence({ ...base, membershipEnd: '2026' })).toBe(Presence.DEPART);
  });

  it(`a membership end within ${DEPARTURE_NOTICE_MONTHS} months is an announced departure (D13)`, () => {
    expect(derivePresence({ ...base, membershipEnd: '2026-12-31' })).toBe(Presence.DEPART);
    expect(derivePresence({ ...base, membershipEnd: '2027-01-08' })).toBe(Presence.PRESENT);
    // A departure from the institution, past or announced, is seen as well.
    expect(derivePresence({ ...base, membershipEnd: '2027-06-30', employmentEnd: '2026-09-30' })).toBe(Presence.PARTI);
    expect(derivePresence({ ...base, membershipEnd: '2027-06-30', employmentEnd: '2026-11-30' })).toBe(Presence.DEPART);
  });

  it('retiree without emeritus status, whatever the LDAP account', () => {
    expect(derivePresence({ ...base, retireeWithoutEmeritus: true })).toBe(Presence.PARTI);
    expect(derivePresence({ ...base, retireeWithoutEmeritus: true, ldapEtat: 'D' })).toBe(Presence.PARTI);
  });

  it('retiree whose retirement is still to come: the employment end, failing it the end of the LDAP account, decides', () => {
    const retiree = { ...base, retireeWithoutEmeritus: true };
    // Filed under « RETRAITE » ahead of the day: leaving within three months, present before.
    expect(derivePresence({ ...retiree, employmentEnd: '2026-12-15' })).toBe(Presence.DEPART);
    expect(derivePresence({ ...retiree, ldapAccountEnd: '2026-12-15' })).toBe(Presence.DEPART);
    expect(derivePresence({ ...retiree, ldapAccountEnd: '2027-08-31' })).toBe(Presence.PRESENT);
    // Past, or no date at all: gone.
    expect(derivePresence({ ...retiree, employmentEnd: '2026-09-30' })).toBe(Presence.PARTI);
    expect(derivePresence({ ...retiree, ldapAccountEnd: '2026-09-30' })).toBe(Presence.PARTI);
    // The employment end comes first; the account of another employer says nothing.
    expect(derivePresence({ ...retiree, employmentEnd: '2026-09-30', ldapAccountEnd: '2027-08-31' })).toBe(Presence.PARTI);
    expect(derivePresence({ ...retiree, employer: 'external', ldapAccountEnd: '2027-08-31' })).toBe(Presence.PARTI);
    // A membership end past still wins, an account closing still announces the departure.
    expect(derivePresence({ ...retiree, ldapAccountEnd: '2027-08-31', membershipEnd: '2026-08-31' })).toBe(Presence.PARTI);
    expect(derivePresence({ ...retiree, ldapAccountEnd: '2027-08-31', ldapEtat: 'D' })).toBe(Presence.DEPART);
  });
});

// The situations where the former validation decided, as measured on 2026-12-11 (anonymous): the sources now decide.
describe('derivePresence without the validation (cases of the removal)', () => {
  const today = '2026-12-11';
  const home = { employer: 'home' as const, hasRealUid: true, ldapEtat: 'N', today };
  it('A. an employment end past, even one older than a list that named the person, means gone (D5)', () => {
    expect(derivePresence({ ...home, employmentEnd: '2026-06-30' })).toBe(Presence.PARTI);
    expect(derivePresence({ ...home, hasRealUid: false, employmentEnd: '2025-08-31' })).toBe(Presence.PARTI);
  });
  it('B and C. a membership end past means gone, before or after a list that named the person', () => {
    expect(derivePresence({ ...home, membershipEnd: '2026-08-31', employmentEnd: '2028-08-31' })).toBe(Presence.PARTI);
  });
  it('D. an LDAP account closing is an announced departure, a retirement a departure', () => {
    expect(derivePresence({ ...home, ldapEtat: 'D' })).toBe(Presence.DEPART);
    expect(derivePresence({ ...home, ldapEtat: 'D', retireeWithoutEmeritus: true })).toBe(Presence.PARTI);
  });
  it('G. a departure named by a list without any date is no longer shown: the person is present', () => {
    expect(derivePresence({ ...home, employmentEnd: '2027-08-31' })).toBe(Presence.PRESENT);
  });
});

describe('presenceFromFacts (rule shared with the task jobs)', () => {
  const facts = { today: '2026-12-11', readsLdap: true, ldapEtat: 'N' };
  it('gives the reason of the presence', () => {
    expect(presenceFromFacts(facts)).toEqual({ presence: 'PRESENT', reason: '' });
    expect(presenceFromFacts({ ...facts, membershipEnd: '2026-08-31' })).toEqual({ presence: 'PARTI', reason: 'membership_end_past' });
    expect(presenceFromFacts({ ...facts, retireeWithoutEmeritus: true })).toEqual({ presence: 'PARTI', reason: 'retired' });
    expect(presenceFromFacts({ ...facts, retireeWithoutEmeritus: true, employmentEnd: '2027-02-26' })).toEqual({ presence: 'DEPART', reason: 'retiring_soon' });
    expect(presenceFromFacts({ ...facts, retireeWithoutEmeritus: true, ldapAccountEnd: '2027-08-31' })).toEqual({ presence: 'PRESENT', reason: '' });
    expect(presenceFromFacts({ ...facts, retireeWithoutEmeritus: true, ldapAccountEnd: '2027-02-26', readsLdap: false })).toEqual({ presence: 'PARTI', reason: 'retired' });
    expect(presenceFromFacts({ ...facts, ldapEtat: undefined })).toEqual({ presence: 'PARTI', reason: 'ldap_gone' });
    expect(presenceFromFacts({ ...facts, ldapEtat: 'D' })).toEqual({ presence: 'DEPART', reason: 'ldap_closing' });
    expect(presenceFromFacts({ ...facts, employmentEnd: '2026-12-10' })).toEqual({ presence: 'PARTI', reason: 'employment_end_past' });
    expect(presenceFromFacts({ ...facts, employmentEnd: '2027-03-11' })).toEqual({ presence: 'DEPART', reason: 'employment_end_soon' });
    expect(presenceFromFacts({ ...facts, membershipEnd: '2027-03-11' })).toEqual({ presence: 'DEPART', reason: 'membership_end_soon' });
  });
  it('without readsLdap (another employer, no uid, no LDAP cache), an absence from LDAP says nothing', () => {
    expect(presenceFromFacts({ ...facts, readsLdap: false, ldapEtat: undefined })).toEqual({ presence: 'PRESENT', reason: '' });
  });
});

describe('isHomeStaff / legacyStatus', () => {
  it('home employer, or unknown employer with an LDAP account', () => {
    expect(isHomeStaff('home', 'none')).toBe(true);
    expect(isHomeStaff('unknown', 'active')).toBe(true);
    expect(isHomeStaff('unknown', 'none')).toBe(false);
    expect(isHomeStaff('external', 'active')).toBe(false);
  });
  it('maps back to the four legacy values', () => {
    expect(legacyStatus(Presence.PRESENT, 'home', 'active')).toBe(ResearcherStatus.INTERNE);
    expect(legacyStatus(Presence.PRESENT, 'external', 'active')).toBe(ResearcherStatus.EXTERNE);
    expect(legacyStatus(Presence.PRESENT, 'unknown', 'none')).toBe(ResearcherStatus.EXTERNE);
    expect(legacyStatus(Presence.DEPART, 'external', 'none')).toBe(ResearcherStatus.DEPART);
    expect(legacyStatus(Presence.PARTI, 'home', 'active')).toBe(ResearcherStatus.PARTI);
  });
});
