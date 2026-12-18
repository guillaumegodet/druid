// Origin of the writes (audit_log.origin) and history of a record: a write of the page assistant is marked, the next
// command of the same transaction is not. Needs DATABASE_URL_APP (role druid_app): `npm run test:db`; rolled back.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { sql, type Transaction } from 'kysely';
import { createDb, withActor, type DB } from '../db/client';
import type { CommandContext } from '../directory/ports';
import { createPgDirectoryCommands } from '../directory/pg/commands';
import { createPgDirectoryRepository } from '../directory/pg/repository';

const url = process.env.DATABASE_URL_APP;
const db = url ? createDb({ connectionString: url, max: 2 }) : null;
afterAll(async () => { await db?.destroy(); });
vi.setConfig({ testTimeout: 30000 });

class Rollback extends Error {}
const inRollback = async (fn: (trx: Transaction<DB>) => Promise<void>) => {
  await expect(withActor(db!, 'test.user', async (trx) => {
    await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
    await fn(trx);
    throw new Rollback();
  })).rejects.toBeInstanceOf(Rollback);
};
const ALL = { all: true, labAnchors: [] };
const ctx: CommandContext = { scope: ALL, actor: 'test.user', audit: () => {} };

describe.skipIf(!url)('record history', () => {
  it('marks the writes of the assistant, not the next ones', async () => {
    await inRollback(async (trx) => {
      const id = (await trx.insertInto('person').values({ last_name: 'Noether', first_name: 'Emmy', uid: 'test-noether-e' } as any)
        .returning('id').executeTakeFirstOrThrow()).id;
      const recordId = Number((await trx.insertInto('membership').values({ person_id: id, lab_label: 'LABX' } as any)
        .returning('id').executeTakeFirstOrThrow()).id);
      const repository = createPgDirectoryRepository({ db: trx });
      const commands = createPgDirectoryCommands({ db: trx, repository, today: () => '2026-12-18' });
      const read = async () => { repository.invalidate(); return (await repository.people(ALL)).items.find((p) => p.uid === 'test-noether-e')!; };

      const r0 = await read();
      await commands.updatePerson(recordId, { ...r0, identifiers: { ...r0.identifiers, orcid: '0000-0002-1825-0097' } }, { ...ctx, origin: 'assistant' });
      const r1 = await read();
      await commands.updatePerson(recordId, { ...r1, firstName: 'Amalie Emmy' }, ctx);

      const origins = await trx.selectFrom('audit_log').select(['table_name', 'origin'])
        .where(sql<string>`COALESCE(after ->> 'person_id', before ->> 'person_id')`, '=', id).where('table_name', '=', 'person_identifier').execute();
      expect(origins).toEqual([{ table_name: 'person_identifier', origin: 'assistant' }]);

      const entries = await commands.history(recordId, ctx);
      expect(entries.map((e) => [e.origin, e.changes.map((c) => [c.table, c.action, c.subject ?? '', c.fields.join(',')])])).toEqual([
        [null, [['person', 'update', '', 'first_name']]],
        ['assistant', [['person_identifier', 'insert', 'orcid', '']]],
        [null, [['person', 'insert', '', ''], ['membership', 'insert', 'LABX', '']]],
      ]);
      expect(entries.every((e) => e.actor === 'test.user')).toBe(true);
    });
  });
});
