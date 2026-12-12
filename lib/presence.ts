/**
 * @file presence.ts
 * @description The three axes that replace the INTERNE / EXTERNE / DEPART / PARTI status
 * (docs/decisions/0008-statut-en-trois-axes.md):
 *
 * - **employer** — who pays: the home institution, another one, or not filled in (Grist `Employeur`);
 * - **presence** — is the person still in the unit: PRESENT, DEPART (end announced), PARTI;
 * - **LDAP account** — raw fact: active, closing (dynaEtat D) or none.
 *
 * The uid no longer plays any part: an `ext_` uid or a real one only tells whether there is an
 * LDAP account to read. The legacy status stays computed (`legacyStatus`) until every screen has
 * moved to the three axes.
 *
 * Pure module (no network / DOM access): testable, used by gristService.
 */
import { ResearcherStatus, Presence, type LdapAccountState, type EmployerKind } from '../types';
import { fuzzyDateUpperBound, todayIso } from './dates';
import { isExternalEmployer } from './homeEmployer';
import { DEPARTURE_NOTICE_MONTHS, presenceFromFacts } from '../scripts/lib/presence.mjs';

// Defined in types.ts (validation.ts needs them without importing this module), re-exported here.
export { Presence, DEPARTURE_NOTICE_MONTHS };
export type { LdapAccountState, EmployerKind };

/** Employer axis from the Grist employer (label, UAI): « non renseigné » or empty = unknown. */
export const employerKindOf = (name: unknown, uai?: unknown): EmployerKind => {
  if (isExternalEmployer(name, uai)) return 'external';
  const n = String(name ?? '').trim();
  return (n && !/^non renseign/i.test(n)) || String(uai ?? '').trim() ? 'home' : 'unknown';
};

/** LDAP account of a record: a real uid (not `ext_`) found in the LDAP cache; D = closing. */
export const ldapAccountOf = (uid: unknown, ldapEtat: unknown): LdapAccountState => {
  const u = String(uid ?? '').trim();
  if (!u || u.startsWith('ext_') || ldapEtat === undefined || ldapEtat === null) return 'none';
  return String(ldapEtat).trim().toUpperCase().startsWith('D') ? 'closing' : 'active';
};

export interface PresenceInput {
  employer: EmployerKind;
  /** Real uid (not ext_) and an LDAP cache loaded? Only then can an absence from LDAP mean a departure. */
  hasRealUid: boolean;
  /** dynaEtat of the LDAP cache entry; undefined when the uid is not in the cache. */
  ldapEtat?: string;
  /** Fuzzy dates (YYYY, YYYY-MM, YYYY-MM-DD). */
  employmentEnd?: string;
  membershipEnd?: string;
  /** Retired without emeritus status (lib/emeritus.ts). */
  retireeWithoutEmeritus?: boolean;
  /** Planned end of the active LDAP account (`accountEnd` of the LDAP cache): the retirement date of a retiree. */
  ldapAccountEnd?: string;
  today?: string;
}

/**
 * Presence in the unit, from the sources alone (docs/decisions/0017-presence-deduite-des-sources.md; rule shared with
 * the task jobs in scripts/lib/presence.mjs):
 * 1. membership end past ⇒ PARTI (of this unit, even if the employment goes on);
 * 2. retired without emeritus status ⇒ PARTI, unless the retirement is still to come (employment end, failing it the
 *    end of the LDAP account): within DEPARTURE_NOTICE_MONTHS ⇒ DEPART, otherwise the rules below;
 * 3. home (or unknown) employer with a real uid: uid gone from LDAP ⇒ PARTI, LDAP D ⇒ DEPART — for another employer
 *    the LDAP account is a hosted one and says nothing;
 * 4. employment end past ⇒ PARTI, within DEPARTURE_NOTICE_MONTHS ⇒ DEPART;
 * 5. membership end within DEPARTURE_NOTICE_MONTHS ⇒ DEPART;
 * 6. otherwise PRESENT.
 */
export const derivePresence = (p: PresenceInput): Presence => presenceFromFacts({
  today: p.today ?? todayIso(),
  membershipEnd: fuzzyDateUpperBound(p.membershipEnd),
  employmentEnd: fuzzyDateUpperBound(p.employmentEnd),
  retireeWithoutEmeritus: !!p.retireeWithoutEmeritus,
  ldapAccountEnd: p.ldapAccountEnd || '',
  readsLdap: p.employer !== 'external' && p.hasRealUid,
  ldapEtat: p.ldapEtat,
}).presence as Presence;

/**
 * Home staff (the « Internal » shortcut, D6): employed by the home institution, or employer not
 * filled in but holding an LDAP account (what the directory sync relied on until the employer
 * fill of 2026-10-07). Says nothing about presence.
 */
export const isHomeStaff = (employer: EmployerKind, ldapAccount: LdapAccountState): boolean =>
  employer === 'home' || (employer === 'unknown' && ldapAccount !== 'none');

/**
 * Legacy status, for the screens not moved to the three axes yet: DEPART / PARTI as the presence;
 * a present person is INTERNE when home staff, EXTERNE otherwise.
 */
export const legacyStatus = (presence: Presence, employer: EmployerKind, ldapAccount: LdapAccountState): ResearcherStatus => {
  if (presence === Presence.PARTI) return ResearcherStatus.PARTI;
  if (presence === Presence.DEPART) return ResearcherStatus.DEPART;
  return isHomeStaff(employer, ldapAccount) ? ResearcherStatus.INTERNE : ResearcherStatus.EXTERNE;
};
