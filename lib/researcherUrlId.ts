import type { Researcher } from '../types';

/**
 * Record opened by the `id` of a `?page=RESEARCHER_DETAIL` URL.
 *
 * - Public id first: uid (LDAP account), else the UUID of the person (lib/directory/people.ts, assignPublicIds).
 * - UUID of the person, also for a record that has a uid (a link written before the person got an LDAP account).
 * - Former uid (`formerUid`): an `ext_…` withdrawn from the record, in favourites and links sent by email.
 * - `g<rowId>`: the key the scripts give a record without uid (scripts/sync_tasks.cjs, the « Open the link » of the
 *   tasks), and the id of the second row of a person whose rows are not grouped.
 * - `G-<rowId>`: old URLs, before the uid became the public id.
 *
 * A row id matches the record or one of its grouped affiliations (a person with several qualified memberships shows
 * as one record). `researchers` is already filtered by rights: an id outside the scope matches nothing.
 */
export function findResearcherByUrlId(researchers: Researcher[], id: string): Researcher | undefined {
  const byId = researchers.find((r) => r.id === id);
  if (byId) return byId;
  const byPerson = researchers.find((r) => !!r.personId && r.personId === id);
  if (byPerson) return byPerson;
  const byFormerUid = researchers.find((r) => !!r.formerUid && r.formerUid === id);
  if (byFormerUid) return byFormerUid;
  const m = /^(?:g|G-)(\d+)$/.exec(id);
  if (!m) return undefined;
  const rowId = Number(m[1]);
  return researchers.find((r) => r.gristRowId === rowId)
    || researchers.find((r) => (r.affiliations || []).some((a) => a.gristRowId === rowId));
}
