// Task « Rename in CRISalid » (lib/directory/pg/crisalidRename.ts): opened by switchUid and by a merge when the key of a
// person changes while CRISalid knows the former one, with the pair in `extra`; the former uid kept in
// `extra.former_uid`. Needs DATABASE_URL_APP: run by the « database » CI job and `npm run test:db`. Rolled back.
// Fictitious names.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { sql, Transaction } from 'kysely';
import { createDb, withActor, type DB } from '../db/client';
import type { CommandContext } from '../directory/ports';
import { createPgDirectoryCommands } from '../directory/pg/commands';
import { createPgDirectoryRepository } from '../directory/pg/repository';

const url = process.env.DATABASE_URL_APP;
const db = url ? createDb({ connectionString: url, max: 1 }) : null;
afterAll(async () => { await db?.destroy(); });
vi.setConfig({ testTimeout: 30000 });

class Rollback extends Error {}
const inRollback = async (fn: (trx: Transaction<DB>) => Promise<void>) => {
  await expect(withActor(db!, 'test:rename', async (trx) => {
    await sql`SELECT pg_advisory_xact_lock(726110)`.execute(trx);
    await fn(trx);
    throw new Rollback();
  })).rejects.toBeInstanceOf(Rollback);
};

const ctx: CommandContext = { scope: { all: true, labAnchors: [] }, actor: 'manager-a', audit: () => {} };

/** A person with one membership in a test lab; returns its id and its row. */
const record = async (trx: Transaction<DB>, uid: string | null, lastName: string) => {
  const lab = await trx.selectFrom('structure').select('id').where('local_id', '=', 'TEST-RN').executeTakeFirst()
    ?? await trx.insertInto('structure').values({ local_id: 'TEST-RN', acronym: 'TRNLAB', name: 'Test lab', level: '2' }).returning('id').executeTakeFirstOrThrow();
  const p = await trx.insertInto('person').values({ uid, first_name: 'Test', last_name: lastName }).returning('id').executeTakeFirstOrThrow();
  const m = await trx.insertInto('membership').values({ person_id: p.id, structure_id: lab.id }).returning('id').executeTakeFirstOrThrow();
  return { personId: p.id, rowId: Number(m.id) };
};
const renameTasks = (trx: Transaction<DB>) => trx.selectFrom('task').select(['key', 'uid', 'link', 'origin', 'created_by', 'extra'])
  .where('type', '=', 'crisalid_renommer').orderBy('key').execute();
const formerUid = async (trx: Transaction<DB>, id: string) =>
  ((await trx.selectFrom('person').select('extra').where('id', '=', id).executeTakeFirstOrThrow()).extra as Record<string, unknown>).former_uid;

describe.skipIf(!url)('rename in CRISalid (PostgreSQL)', () => {
  it('switchUid: a former uid opens the task and stays in former_uid; a UUID only when the graph knows it', async () => {
    await inRollback(async (trx) => {
      const commands = createPgDirectoryCommands({ db: trx, repository: createPgDirectoryRepository({ db: trx }) });
      const ext = await record(trx, 'ext_zz-rn-a', 'Rnone');
      await commands.switchUid({ fromUid: 'ext_zz-rn-a', toUid: 'zz-rn-a', author: 'alice' }, ctx);
      expect(await renameTasks(trx)).toEqual([{
        key: 'crisalid_renommer:ext_zz-rn-a>zz-rn-a', uid: 'zz-rn-a', link: '/?page=RESEARCHER_DETAIL&id=zz-rn-a',
        origin: 'druid:switch_uid', created_by: 'manager-a', extra: { crisalid_from: 'ext_zz-rn-a', crisalid_to: 'zz-rn-a' },
      }]);
      expect(await formerUid(trx, ext.personId)).toBe('ext_zz-rn-a');

      // A record without uid never exported (no known state in the graph): nothing to rename.
      const fresh = await record(trx, null, 'Rntwo');
      await commands.switchUid({ fromUid: '', rowId: fresh.rowId, toUid: 'zz-rn-b', author: 'alice' }, ctx);
      // Exported under its UUID (CRISALID_EXPORT_NO_UID): the known state of the graph names it.
      const exported = await record(trx, null, 'Rnthree');
      await trx.insertInto('graph_identifier_state').values({ uid: exported.personId, type: 'orcid', value: '0000-0002-1825-0097', origin: 'people_csv' }).execute();
      await commands.switchUid({ fromUid: '', rowId: exported.rowId, toUid: 'zz-rn-c', author: 'alice' }, ctx);
      expect((await renameTasks(trx)).map((t) => t.key)).toEqual([
        `crisalid_renommer:${exported.personId}>zz-rn-c`, 'crisalid_renommer:ext_zz-rn-a>zz-rn-a',
      ].sort());
      expect(await formerUid(trx, fresh.personId)).toBeUndefined();
    });
  });

  it('merge: the absorbed uid and the former key of the kept record are renamed to the kept key', async () => {
    await inRollback(async (trx) => {
      const commands = createPgDirectoryCommands({ db: trx, repository: createPgDirectoryRepository({ db: trx }) });
      // The kept record (exported under its UUID) takes the LDAP uid of the absorbed ext_ record.
      const keep = await record(trx, null, 'Rnfour');
      await trx.insertInto('graph_identifier_state').values({ uid: keep.personId, type: 'idref', value: '12345678X', origin: 'people_csv' }).execute();
      const drop = await record(trx, 'ext_zz-rn-d', 'Rnfour');
      await commands.mergeRows({ keepRowId: keep.rowId, dropRowId: drop.rowId, fields: { uid_dyna: 'zz-rn-d' }, author: 'alice' }, ctx);
      expect((await renameTasks(trx)).map((t) => [t.key, t.origin])).toEqual([
        [`crisalid_renommer:${keep.personId}>zz-rn-d`, 'druid:merge'],
        ['crisalid_renommer:ext_zz-rn-d>zz-rn-d', 'druid:merge'],
      ].sort((a, b) => a[0].localeCompare(b[0])));
      expect(await formerUid(trx, keep.personId)).toBe('ext_zz-rn-d');

      // Two records with a uid, the kept key unchanged: only the absorbed one is renamed.
      const a = await record(trx, 'zz-rn-e', 'Rnfive');
      const b = await record(trx, 'zz-rn-e-1', 'Rnfive');
      await commands.mergeRows({ keepRowId: a.rowId, dropRowId: b.rowId, fields: {}, author: 'alice' }, ctx);
      expect((await renameTasks(trx)).filter((t) => String(t.key).includes('zz-rn-e')).map((t) => t.key)).toEqual(['crisalid_renommer:zz-rn-e-1>zz-rn-e']);
    });
  });
});
