import type { Researcher } from '../types';

/**
 * Record opened by the `id` of a `?page=RESEARCHER_DETAIL` URL.
 *
 * - Public id first: uid (uid_dyna), else `ext_<name>-<initial>` (lib/directory/people.ts).
 * - `g<rowId>`: the key the scripts give a record without uid (scripts/sync_tasks.cjs, the « Open the link » of the
 *   tasks). The public `ext_` id is computed in the browser, from the name and the homonyms, so a script cannot know it.
 * - `G-<rowId>`: old URLs, before the uid became the public id.
 *
 * A row id matches the record or one of its grouped affiliations (a person with several qualified memberships shows
 * as one record). `researchers` is already filtered by rights: an id outside the scope matches nothing.
 */
export function findResearcherByUrlId(researchers: Researcher[], id: string): Researcher | undefined {
  const byId = researchers.find((r) => r.id === id);
  if (byId) return byId;
  const m = /^(?:g|G-)(\d+)$/.exec(id);
  if (!m) return undefined;
  const rowId = Number(m[1]);
  return researchers.find((r) => r.gristRowId === rowId)
    || researchers.find((r) => (r.affiliations || []).some((a) => a.gristRowId === rowId));
}
