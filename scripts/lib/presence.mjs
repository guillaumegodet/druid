/**
 * @file presence.mjs
 * @description Presence of a person in a unit — PRESENT, DEPART (end announced) or PARTI — deduced from the sources
 * alone: membership and employment end dates, LDAP account, retirement. No status typed by hand outweighs them
 * (decision 0017; a reliable list writes dated facts and confirms memberships, it no longer sets a presence).
 * Single definition, shared by lib/presence.ts (front, server bundle, Pages Functions) and the Node jobs
 * (scripts/sync_tasks.cjs, through `require()` of this ES module, supported by Node 24).
 *
 * It lives under scripts/lib/ and not lib/ because the Docker image ships scripts/ but not lib/ (Dockerfile), like
 * home_employer.mjs. Dates come in already reduced to their last possible day (`2027` → 2027-12-31, lib/dates.ts
 * fuzzyDateUpperBound): each caller parses its own cells.
 */

/** An end this close is an announced departure. Beyond it the person is present: a doctoral contract ending in three
 * years says nothing about this year. */
export const DEPARTURE_NOTICE_MONTHS = 3;

/** Emeritus codes of the grade typology (lib/emeritus.ts). CREM is still read as an emeritus trace. */
export const EMERITUS_GRADES = Object.freeze(['PREM', 'MCFEM', 'DREM', 'CREM']);

/** Accents removed, upper case, trimmed. */
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();

/**
 * Is there an emeritus trace in at least one of the sources: an emeritus grade code, or a label (employment type,
 * LDAP category) saying « EMERITE »?
 * @param {{ grade?: unknown, typeEmploi?: unknown, ldapCategory?: unknown }} s
 */
export const hasEmeritusTrace = (s) =>
  EMERITUS_GRADES.includes(norm(s.grade)) || /EMERIT/.test(norm(s.typeEmploi)) || /EMERIT/.test(norm(s.ldapCategory));

/**
 * Retired without emeritus status (decision of 2026-09-15): the HR category « RETRAITE » (LDAP or employment type)
 * outweighs an LDAP account still active — unless a retirement date still to come is known (presenceFromFacts).
 * @param {{ grade?: unknown, typeEmploi?: unknown, ldapCategory?: unknown }} s
 */
export const isRetireeWithoutEmeritus = (s) =>
  (/^RETRAITE/.test(norm(s.typeEmploi)) || /^RETRAITE/.test(norm(s.ldapCategory))) && !hasEmeritusTrace(s);

/** `today` + n months, as YYYY-MM-DD (day clamped by Date). */
const addMonths = (today, months) => {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
};

/**
 * @typedef {object} PresenceFacts
 * @property {string} today                YYYY-MM-DD.
 * @property {string} [membershipEnd]      Last day of the membership end, '' when none.
 * @property {string} [employmentEnd]      Last day of the employment end, '' when none.
 * @property {boolean} [retireeWithoutEmeritus]
 * @property {string} [ldapAccountEnd]     Planned end of the active LDAP account (YYYY-MM-DD, '' when none), read only
 *                                         for a retiree and with `readsLdap`: the HR system files a person under
 *                                         « RETRAITE » before the day, and the account ends on the retirement date.
 * @property {boolean} [readsLdap]         The LDAP account says something: home (or unknown) employer, real uid, and an
 *                                         LDAP cache loaded. For another employer the account is a hosted one.
 * @property {string} [ldapEtat]           dynaEtat of the cache entry; undefined = the uid is not in the cache.
 */

/**
 * Presence and the reason for it. Order:
 * 1. membership end past ⇒ PARTI (of this unit, even if the employment goes on);
 * 2. retired without emeritus status ⇒ PARTI, unless the retirement is still to come: the employment end, failing it
 *    the end of the LDAP account, is not past ⇒ within DEPARTURE_NOTICE_MONTHS DEPART, otherwise the rules below;
 * 3. LDAP account gone ⇒ PARTI, closing ⇒ DEPART (only when `readsLdap`);
 * 4. employment end past ⇒ PARTI, within DEPARTURE_NOTICE_MONTHS ⇒ DEPART;
 * 5. membership end within DEPARTURE_NOTICE_MONTHS ⇒ DEPART;
 * 6. otherwise PRESENT.
 * Reasons: membership_end_past, retired, retiring_soon, ldap_gone, ldap_closing, employment_end_past, employment_end_soon,
 * membership_end_soon, '' (present).
 * @param {PresenceFacts} p
 * @returns {{ presence: 'PRESENT' | 'DEPART' | 'PARTI', reason: string }}
 */
export const presenceFromFacts = (p) => {
  const notice = addMonths(p.today, DEPARTURE_NOTICE_MONTHS);
  if (p.membershipEnd && p.membershipEnd < p.today) return { presence: 'PARTI', reason: 'membership_end_past' };
  if (p.retireeWithoutEmeritus) {
    const retirement = p.employmentEnd || (p.readsLdap ? p.ldapAccountEnd : '') || '';
    if (!retirement || retirement < p.today) return { presence: 'PARTI', reason: 'retired' };
    if (retirement <= notice) return { presence: 'DEPART', reason: 'retiring_soon' };
  }
  if (p.readsLdap) {
    if (p.ldapEtat === undefined || p.ldapEtat === null) return { presence: 'PARTI', reason: 'ldap_gone' };
    if (norm(p.ldapEtat).startsWith('D')) return { presence: 'DEPART', reason: 'ldap_closing' };
  }
  if (p.employmentEnd) {
    if (p.employmentEnd < p.today) return { presence: 'PARTI', reason: 'employment_end_past' };
    if (p.employmentEnd <= notice) return { presence: 'DEPART', reason: 'employment_end_soon' };
  }
  if (p.membershipEnd && p.membershipEnd <= notice) return { presence: 'DEPART', reason: 'membership_end_soon' };
  return { presence: 'PRESENT', reason: '' };
};
