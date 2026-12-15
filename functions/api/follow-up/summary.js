// Cloudflare Pages Function — `GET /api/follow-up/summary`: the summary of « Mon suivi » (lib/followUpSummary.ts), as
// server.cjs serves it, for the portfolio of the anonymous visitor of a read-only instance (functions/_lib/followUp.js).
// The alignment cases are counted on the alignment caches of the instance, at each call (a demo is small); no LDAP, so
// no « arrivals » card.
import { createFollowUpSummary } from '../../../lib/followUpSummary.ts';
import { followUpEnabled, visitorFollowsOf } from '../../_lib/followUp.js';
import { instanceOf } from '../../_lib/instance.js';
import { json } from '../../_lib/saas.js';
import { withStorage } from '../../_lib/storage.js';

export async function onRequestGet(context) {
  const instance = instanceOf(context);
  if (!followUpEnabled(instance)) return json(503, { error: 'Follow-up portfolio unavailable' });
  try {
    return await withStorage(context, async ({ store, missing }) => {
      if (missing) return json(500, { error: missing });
      const labs = await visitorFollowsOf(store.db, instance);
      const summary = await createFollowUpSummary({ db: store.db, repository: store.repository, align: store.align ?? null }).summary(labs);
      return json(200, summary, { 'Cache-Control': 'private, no-store' });
    });
  } catch (err) {
    console.error('[follow-up] summary error:', err);
    return json(500, { error: 'Follow-up portfolio unavailable' });
  }
}
