// Switch of the `ext_` uids (lib/directory/pg/extUidSwitch.ts) on PostgreSQL: the person loses its uid (kept in
// `extra.former_uid`), the tables that name it by its key follow, a replay changes nothing. Needs DATABASE_URL_APP: run
// by the « database » CI job and `npm run test:db`. Rolled back. Fictitious names.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { sql, Transaction } from 'kysely';
import { createDb, withActor, type DB } from '../db/client';
import { extUidPairs, switchExtUids } from '../directory/pg/extUidSwitch';
import { findPersonByKey } from '../directory/pg/personKey';

const url = process.env.DATABASE_URL_APP;
const db = url ? createDb({ connectionString: url, max: 1 }) : null;
afterAll(async () => { await db?.destroy(); });
vi.setConfig({ testTimeout: 30000 });

class Rollback extends Error {}
const inRollback = async (fn: (trx: Transaction<DB>) => Promise<void>) => {
  try {
    await withActor(db!, 'test:ext-switch', async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(726110)`.execute(trx);
      await fn(trx);
      throw new Rollback();
    });
  } catch (e) {
    if (e instanceof Rollback) return;
    throw e;   // the failed assertion itself, with its diff
  }
  throw new Error('not rolled back');
};

const person = async (trx: Transaction<DB>, uid: string | null, lastName: string) =>
  String((await trx.insertInto('person').values({ uid, first_name: 'Test', last_name: lastName }).returning('id').executeTakeFirstOrThrow()).id);

const task = (trx: Transaction<DB>, key: string, values: Record<string, unknown> = {}) => trx.insertInto('task').values({
  key, type: key.split(':')[0], base: 'Annuaire', channel: 'interne', title: 'Test', status: 'a_faire', created_by: 'test:ext-switch', ...values,
} as never).returning('id').executeTakeFirstOrThrow();

describe.skipIf(!url)('switch of the ext_ uids (PostgreSQL)', () => {
  it('moves the person and everything keyed by its uid to its UUID; a replay changes nothing', async () => {
    await inRollback(async (trx) => {
      const a = await person(trx, 'ext_zz-sw-a', 'Swone');
      const b = await person(trx, 'ext_zz-sw-b', 'Swtwo');
      const other = await person(trx, 'zz-sw-c', 'Swthree');

      await trx.insertInto('graph_identifier_state').values([
        { uid: 'ext_zz-sw-a', type: 'orcid', value: '0000-0002-1825-0097', origin: 'people_csv' },
        { uid: 'ext_zz-sw-a', type: 'idref', value: '12345678X', origin: 'people_csv' },
        { uid: a, type: 'orcid', value: '0000-0001-0000-0000', origin: 'people_csv' },   // stale: replaced
      ]).execute();
      await trx.insertInto('graph_action').values({ action_type: 'REMOVE', uid: 'ext_zz-sw-b', type: 'orcid', value: '0000-0002-1825-0097', status: 'blocked' } as never).execute();
      await trx.insertInto('inbound_graph_action').values({ id: 'zz-sw-msg-1', action_type: 'ADD', uid: 'ext_zz-sw-a', status: 'applied', payload: '{}' } as never).execute();

      await trx.insertInto('funder').values({ funder_id: 'zz-sw', name: 'ZZ', category: 'Europe' }).execute();
      await trx.insertInto('funding_programme').values({ programme_id: 'zz-sw-prog', funder_id: 'zz-sw', name: 'Prog', source: 'ft-portal' }).execute();
      await trx.insertInto('funding_call').values({ call_id: 'ZZ-SW-1', programme_id: 'zz-sw-prog', title: 'Topic' }).execute();
      await trx.insertInto('call_match_run').values({ run_id: 'zz-sw-run', programme_id: 'zz-sw-prog', started_at: new Date() } as never).execute();
      await trx.insertInto('call_match').values({ pair_id: 'ZZ-SW-1|local-ext_zz-sw-a', run_id: 'zz-sw-run', call_id: 'ZZ-SW-1', person_uid: 'local-ext_zz-sw-a', uid: 'ext_zz-sw-a', score: 0.5, overall: 'none' } as never).execute();
      await trx.insertInto('call_feedback').values({ pair_id: 'ZZ-SW-1|local-ext_zz-sw-a', author: 'alice', verdict: 'relevant' } as never).execute();

      const pair = (key: string, author: string) => ({ pair_key: key, slug: 'zz', a_label: 'A', b_label: 'B', verdict: 'relevant', author });
      await trx.insertInto('collab_pair_feedback').values([
        pair('u:ext_zz-sw-a|u:zz-sw-c', 'alice'),
        pair('u:ext_zz-sw-b|u:zz-sw-c', 'bob'),
        pair(`u:${b}|u:zz-sw-c`, 'bob'),   // bob already judged the pair under the new key: his former opinion stays
      ] as never).execute();

      await task(trx, 'parcours_depart_observe:ext_zz-sw-a', { uid: 'ext_zz-sw-a', link: '/?page=RESEARCHER_DETAIL&id=ext_zz-sw-a' });
      await task(trx, 'annuaire_doublon:ext_zz-sw-b+zz-sw-c', { uid: 'zz-sw-c', person_id: other });
      await task(trx, 'annuaire_uid_ldap:ext_zz-sw-b>zz-sw-b', { uid: 'ext_zz-sw-b', person_id: b });
      await task(trx, 'crisalid_renommer:ext_zz-sw-a>zz-sw-x', { uid: 'zz-sw-x' });

      const pairs = await extUidPairs(trx, ['ext_zz-sw-a', 'ext_zz-sw-b']);
      expect(pairs).toEqual([{ uid: 'ext_zz-sw-a', personId: a }, { uid: 'ext_zz-sw-b', personId: b }]);
      const report = await switchExtUids(trx, pairs);
      expect(report).toMatchObject({
        persons: 2, graphState: 2, graphStateReplaced: 1, graphActions: 1, inboundActions: 1, callMatches: 1, callFeedback: 1,
        pairFeedback: 1, pairFeedbackCollisions: 1, tasks: { rewritten: 3, keys: 3, links: 1, uids: 2, collisions: [], skippedRename: 1 },
      });

      const p = await trx.selectFrom('person').select(['uid', 'extra']).where('id', '=', a).executeTakeFirstOrThrow();
      expect(p.uid).toBeNull();
      expect((p.extra as Record<string, unknown>).former_uid).toBe('ext_zz-sw-a');
      // SoVisu+ actions still addressed to the former key find the person.
      expect((await findPersonByKey(trx, 'ext_zz-sw-a'))?.id).toBe(a);

      expect(await trx.selectFrom('graph_identifier_state').select(['type', 'value']).where('uid', '=', a).orderBy('type').execute())
        .toEqual([{ type: 'idref', value: '12345678X' }, { type: 'orcid', value: '0000-0002-1825-0097' }]);
      expect((await trx.selectFrom('graph_action').select('uid').where('value', '=', '0000-0002-1825-0097').execute()).map((r) => r.uid)).toEqual([b]);
      expect((await trx.selectFrom('inbound_graph_action').select('uid').where('id', '=', 'zz-sw-msg-1').executeTakeFirstOrThrow()).uid).toBe(a);
      expect(await trx.selectFrom('call_match').select(['pair_id', 'person_uid', 'uid']).where('run_id', '=', 'zz-sw-run').execute())
        .toEqual([{ pair_id: `ZZ-SW-1|local-${a}`, person_uid: `local-${a}`, uid: a }]);
      expect((await trx.selectFrom('call_feedback').select('pair_id').where('author', '=', 'alice').where('pair_id', 'like', 'ZZ-SW-1|%').execute()).map((r) => r.pair_id))
        .toEqual([`ZZ-SW-1|local-${a}`]);
      expect((await trx.selectFrom('collab_pair_feedback').select('pair_key').where('slug', '=', 'zz').execute()).map((r) => r.pair_key).sort())
        .toEqual([[`u:${a}`, 'u:zz-sw-c'].sort().join('|'), `u:${b}|u:zz-sw-c`, 'u:ext_zz-sw-b|u:zz-sw-c'].sort());

      const tasks = await trx.selectFrom('task').select(['key', 'uid', 'person_id', 'link', 'extra']).where('created_by', '=', 'test:ext-switch').orderBy('key').execute();
      expect(tasks.map((t) => [t.key, t.uid, t.person_id])).toEqual([
        [`annuaire_doublon:${[b, 'zz-sw-c'].sort().join('+')}`, 'zz-sw-c', other],
        [`annuaire_uid_ldap:${b}>zz-sw-b`, null, b],
        ['crisalid_renommer:ext_zz-sw-a>zz-sw-x', 'zz-sw-x', null],
        [`parcours_depart_observe:${a}`, null, a],
      ].sort((x, y) => String(x[0]).localeCompare(String(y[0]))));
      const parcours = tasks.find((t) => String(t.key).startsWith('parcours_'));
      expect(parcours?.link).toBe(`/?page=RESEARCHER_DETAIL&id=${a}`);
      expect((parcours?.extra as Record<string, unknown>).ext_switch).toEqual({
        key: 'parcours_depart_observe:ext_zz-sw-a', link: '/?page=RESEARCHER_DETAIL&id=ext_zz-sw-a', uid: 'ext_zz-sw-a',
      });

      // Replay: nobody carries these uids any more.
      expect(await extUidPairs(trx, ['ext_zz-sw-a', 'ext_zz-sw-b'])).toEqual([]);
      expect((await switchExtUids(trx, [])).persons).toBe(0);
    });
  });
});
