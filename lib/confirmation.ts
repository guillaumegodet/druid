/**
 * @file confirmation.ts
 * @description Confirmation of the memberships by a reliable list (docs/decisions/0017-presence-deduite-des-sources.md):
 * « member of this lab according to this list, on this day ». It bounds the staff of the bibliometrics and the ABES
 * export; it never sets the presence. A confirmation older than CONFIRMATION_STALE_MONTHS is still valid: the record
 * only comes up « to confirm again ».
 *
 * Pure module (no network / DOM access).
 */
import type { Affiliation, MembershipConfirmation, Researcher } from '../types';

/** Age after which a confirmation comes up « to confirm again » (it keeps counting for the staff). */
export const CONFIRMATION_STALE_MONTHS = 18;

/** Filter values of the confirmation, and the legacy values of the former validation filter they replace. */
export type ConfirmationState = 'confirmed' | 'to_reconfirm' | 'not_confirmed';
export const CONFIRMATION_STATES: ConfirmationState[] = ['confirmed', 'to_reconfirm', 'not_confirmed'];
const LEGACY_FILTER_VALUES: Record<string, ConfirmationState> = { validated: 'confirmed', stale: 'to_reconfirm', not_validated: 'not_confirmed' };

/** A filter value read from an URL or a saved report: the former validation values map to the new ones. */
export const confirmationFilterValue = (value: string): ConfirmationState | undefined =>
  (CONFIRMATION_STATES as string[]).includes(value) ? (value as ConfirmationState) : LEGACY_FILTER_VALUES[value];

/** Most recent confirmation among the memberships of a record (YYYY-MM-DD dates compare as text). */
export const latestConfirmation = (affiliations: Affiliation[] | undefined): MembershipConfirmation | undefined =>
  (affiliations || []).map((a) => a.confirmation).filter((c): c is MembershipConfirmation => !!c?.date)
    .sort((a, b) => b.date.localeCompare(a.date))[0];

/** Is a confirmation older than `months` (a date that does not parse is never stale)? */
export const isConfirmationStale = (c: MembershipConfirmation | undefined, now: Date, months = CONFIRMATION_STALE_MONTHS): boolean => {
  if (!c?.date) return false;
  const d = new Date(`${c.date.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return false;
  d.setUTCMonth(d.getUTCMonth() + months);
  return now.getTime() > d.getTime();
};

/** State of a record: confirmed, confirmed long ago (to confirm again), or not confirmed. */
export const confirmationState = (r: Pick<Researcher, 'affiliations'>, now: Date): ConfirmationState => {
  const c = latestConfirmation(r.affiliations);
  if (!c) return 'not_confirmed';
  return isConfirmationStale(c, now) ? 'to_reconfirm' : 'confirmed';
};
