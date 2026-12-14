// Migration 20261215090000_task_keys_person_key.sql (docs/domaines/taches-doublons.md): the task
// keys and links that named a record without uid by its row (g<row id>) name it by the key of its person, and the way
// down restores them. The migration already ran on the test database: its up and down sections are replayed here on
// tasks written for the test. Needs DATABASE_URL (the owner: the migration creates temporary functions); run by the
// « database » CI job and `npm run test:db`. Rolled back. Fictitious names.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { sql, Transaction } from 'kysely';
import { createDb, type DB } from '../db/client';

const url = process.env.DATABASE_URL;
const db = url ? createDb({ connectionString: url, max: 1 }) : null;
afterAll(async () => { await db?.destroy(); });
vi.setConfig({ testTimeout: 30000 });

const MIGRATION = readFileSync(join(__dirname, '../../db/migrations/20261215090000_task_keys_person_key.sql'), 'utf8');
const UP = MIGRATION.slice(MIGRATION.indexOf('-- migrate:up'), MIGRATION.indexOf('-- migrate:down'));
const DOWN = MIGRATION.slice(MIGRATION.indexOf('-- migrate:down'));

class Rollback extends Error {}
const inRollback = async (fn: (trx: Transaction<DB>) => Promise<void>) => {
  await expect(db!.transaction().execute(async (trx) => {
    await fn(trx);
    throw new Rollback();
  })).rejects.toBeInstanceOf(Rollback);
};

describe.skipIf(!url)('task keys of the records without uid (migration)', () => {
  it('renames g<row> to the key of the person, keeps the history, and goes back down', async () => {
    await inRollback(async (trx) => {
      const lab = await trx.insertInto('structure').values({ local_id: 'TEST-TK', acronym: 'TTKLAB', name: 'Test lab', level: '2' })
        .returning('id').executeTakeFirstOrThrow();
      const ext = await trx.insertInto('person').values({ first_name: 'Ana', last_name: 'Testkey' }).returning('id').executeTakeFirstOrThrow();
      const ldap = await trx.insertInto('person').values({ uid: 'test-taskkey', first_name: 'Ben', last_name: 'Testkey' }).returning('id').executeTakeFirstOrThrow();
      const [m1, m2, m3] = await trx.insertInto('membership').values([
        { person_id: ext.id, structure_id: lab.id },
        { person_id: ext.id, structure_id: lab.id, end_date: '2001' },
        { person_id: ldap.id, structure_id: lab.id },
      ]).returning('id').execute();
      const g = (m: { id: unknown }) => `g${m.id}`;
      const link = (k: string) => `/?page=RESEARCHER_DETAIL&id=${k}`;
      const task = (key: string, link: string | null, status = 'a_faire') => ({ type: key.split(':')[0], title: 'Test', key, link, status });
      const ids = (await trx.insertInto('task').values([
        task(`annuaire_doctorant_docteur:${g(m1)}`, link(g(m1))),
        task(`annuaire_uid_ldap:${g(m1)}>test-ldap`, null),
        task(`parcours_depart_observe:${g(m3)}`, link(g(m3)), 'fait'),   // the person got a uid since
        task(`annuaire_arrivee_a_completer:m${m2.id}`, link(g(m2))),      // keyed by membership: its link only
        // Two rows of the same person under the same type: one key left, to the open task.
        task(`parcours_statut_incoherent:${g(m1)}`, link(g(m1)), 'fait'),
        task(`parcours_statut_incoherent:${g(m2)}`, link(g(m2))),
        task('annuaire_doublon:test-taskkey+zzz-g1', null),                 // no g<row> token: untouched
      ]).returning('id').execute()).map((t) => t.id);
      const read = () => trx.selectFrom('task').select(['key', 'link', 'extra']).where('id', 'in', ids).orderBy('id').execute();
      const before = await read();

      await sql.raw(UP).execute(trx);
      const after = await read();
      expect(after.map((t) => [t.key, t.link])).toEqual([
        [`annuaire_doctorant_docteur:${ext.id}`, link(String(ext.id))],
        [`annuaire_uid_ldap:${ext.id}>test-ldap`, null],
        ['parcours_depart_observe:test-taskkey', link('test-taskkey')],
        [`annuaire_arrivee_a_completer:m${m2.id}`, link(String(ext.id))],
        [`parcours_statut_incoherent:${g(m1)}`, link(String(ext.id))],
        [`parcours_statut_incoherent:${ext.id}`, link(String(ext.id))],
        ['annuaire_doublon:test-taskkey+zzz-g1', null],
      ]);
      expect((after[0].extra as Record<string, string>).former_key).toBe(`annuaire_doctorant_docteur:${g(m1)}`);

      await sql.raw(DOWN).execute(trx);
      expect(await read()).toEqual(before);
    });
  });
});
