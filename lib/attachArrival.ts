/**
 * @file attachArrival.ts
 * @description « Attach the arrival » of the LDAP « Arrivals and departures » tab (components/followUp/ArrivalAttachModal.tsx,
 * and the assistant): the record is created from LDAP with the same values as « Create », its membership carries the lab
 * and what the lab said (type, arrival date, team), and it is confirmed at once; the fields answered « unknown » are
 * recorded as such.
 */
import { t } from '@lingui/core/macro';
import type { Structure } from '../types';
import type { LdapArrival } from './ldapMoves';
import type { MembershipCompletion } from './directory/ports';
import type { AuditOrigin } from './auditOrigin';
import { blankResearcher, fetchLdapPerson, prefillFromLdap } from './ldapPerson';
import { DirectoryApi } from './directoryApi';
import { GristService } from './gristService';
import { todayIso } from './dates';

export async function attachLdapArrival(
  arrival: LdapArrival, lab: string, completion: Omit<MembershipCompletion, 'membershipId'>, structures: Structure[], origin?: AuditOrigin,
): Promise<number> {
  const person = await fetchLdapPerson(arrival.uid);
  const employers = await GristService.fetchInstitutions().then((xs) => xs.map((x) => x.name)).catch(() => [] as string[]);
  const { researcher } = prefillFromLdap(blankResearcher(arrival.uid), person, structures, employers);
  const { recordId } = await DirectoryApi.createPerson({
    ...researcher,
    affiliations: [{
      structureName: lab, team: completion.team || '', startDate: completion.arrivalDate || '',
      membershipType: completion.membershipType, isPrimary: true,
    }],
  }, origin);
  await GristService.confirmMemberships([{ recordId, confirmation: { date: todayIso(), source: t`Arrival attached by the lab (Druid)` } }], origin);
  if (completion.unknown?.length) await DirectoryApi.completeMembership({ membershipId: recordId, unknown: completion.unknown }, origin);
  return recordId;
}
