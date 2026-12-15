// « Mon suivi » of the anonymous visitor of a read-only public instance (`features.followUp` of its instance.json, the
// public demo): the visitor is the account named like the slug (functions/api/me.js gives it that login), its portfolio
// the lab_follower rows of that account (seeded with the demo, lib/seed/demoFollowUp.ts). It reads every lab of the
// directory, like any visitor of the demo, but « Mon suivi » shows the labs it follows, as a correspondent sees them.
// Shared by functions/api/me.js, functions/api/follow-up/summary.js and functions/api/tasks/[[path]].js. No route.
import { createLabFollowerStore } from '../../lib/labFollowers.ts';

/** The instance shows « Mon suivi » to its anonymous visitor (never a tenant: its members log in). */
export const followUpEnabled = (instance) => !!instance.features?.followUp && !instance.tenant;

/** Login of the anonymous visitor: the slug (functions/api/me.js buildUser). */
const visitorOf = (instance) => instance.slug;

/** Portfolio of the visitor, as `access.follows` (server.cjs addFollowedLabs): [{ structureId, lab, name, roles }]. */
export const visitorFollowsOf = async (db, instance) =>
  (await createLabFollowerStore(db).ofUser(visitorOf(instance)))
    .map(({ structureId, lab, name, roles }) => ({ structureId, lab, name: name ?? null, roles }));

/** Same, with a database client of its own: [] when the instance has none, or the database fails (the visitor then has no
 * portfolio and no « Mon suivi », as a login whose portfolio cannot be read). */
export const readVisitorFollows = async (context, instance) => {
  if (!followUpEnabled(instance)) return [];
  try {
    // Loaded here, not at the top: /api/me reaches this module, and its guards run under plain Node
    // (scripts/tests/functions-guards.mjs), which cannot resolve the directory storage the bundle of the Functions holds.
    const { withStorage } = await import('./storage.js');
    return await withStorage(context, async ({ store, missing }) => (missing ? [] : visitorFollowsOf(store.db, instance)));
  } catch (err) {
    console.error('[follow-up] portfolio of the visitor unavailable:', err instanceof Error ? err.message : err);
    return [];
  }
};
