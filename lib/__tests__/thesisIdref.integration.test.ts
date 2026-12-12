// Theses follow the IdRef they were read with (lib/thesisStore.ts dropThesesOfFormerIdref): an IdRef removed or replaced
// in the record, by an alignment or by the sync drops the theses.fr theses found with it (a homonym's, when the IdRef
// was wrong); a thesis typed by hand stays. Needs DATABASE_URL_APP (role druid_app): `npm run test:db`; rolled back.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { sql, type Transaction } from 'kysely';
import { createDb, withActor, type DB } from '../db/client';
import type { CommandContext } from '../directory/ports';
import { createPgDirectoryCommands } from '../directory/pg/commands';
import { createPgDirectoryRepository } from '../directory/pg/repository';
import { writeRecordFields } from '../directory/pg/recordFields';
import { dropThesesOfFormerIdref } from '../thesisStore';

const url = process.env.DATABASE_URL_APP;
const db = url ? createDb({ connectionString: url, max: 2 }) : null;
afterAll(async () => { await db?.destroy(); });
vi.setConfig({ testTimeout: 30000 });

class Rollback extends Error {}
const inRollback = async (fn: (trx: Transaction<DB>) => Promise<void>, actor = 'test.user') => {
  await expect(withActor(db!, actor, async (trx) => {
    await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
    await fn(trx);
    throw new Rollback();
  })).rejects.toBeInstanceOf(Rollback);
};
const ALL = { all: true, labAnchors: [] };
const ctx: CommandContext = { scope: ALL, actor: 'test.user', audit: () => {} };

/** A person with a primary IdRef, checked on theses.fr under it (one thesis found), and a thesis typed by hand. */
const seed = async (trx: Transaction<DB>, uid: string, idref: string) => {
  const id = (await trx.insertInto('person').values({ last_name: 'Meitner', first_name: 'Lise', uid } as any)
    .returning('id').executeTakeFirstOrThrow()).id;
  const recordId = Number((await trx.insertInto('membership').values({ person_id: id, lab_label: 'LABX' } as any)
    .returning('id').executeTakeFirstOrThrow()).id);
  await trx.insertInto('person_identifier').values({ person_id: id, scheme: 'idref', value: idref, is_primary: true, source: 'record' }).execute();
  await trx.insertInto('person_thesis').values([
    { person_id: id, nnt: '1995POIT0001', title: 'A homonym\'s thesis', status: 'defended', source: 'theses.fr' },
    { person_id: id, nnt: 'manual-1', title: 'Typed by hand', status: 'defended', source: 'manual' },
  ] as any).execute();
  await trx.insertInto('person_thesis_check').values({ person_id: id, idref, found: 1 } as any).execute();
  return { id, recordId };
};
const state = async (trx: Transaction<DB>, id: string) => ({
  theses: (await trx.selectFrom('person_thesis').select('nnt').where('person_id', '=', id).orderBy('nnt').execute()).map((r) => r.nnt),
  checked: !!(await trx.selectFrom('person_thesis_check').select('person_id').where('person_id', '=', id).executeTakeFirst()),
});

describe.skipIf(!url)('theses follow the IdRef', () => {
  it('a record save that keeps the IdRef keeps the thesis; removing it drops the theses.fr one', async () => {
    await inRollback(async (trx) => {
      const { id, recordId } = await seed(trx, 'test-meitner-l', '000000027');
      const repository = createPgDirectoryRepository({ db: trx });
      const commands = createPgDirectoryCommands({ db: trx, repository, today: () => '2026-12-12' });
      const read = async () => { repository.invalidate(); return (await repository.people(ALL)).items.find((p) => p.uid === 'test-meitner-l')!; };

      const r0 = await read();
      await commands.updatePerson(recordId, { ...r0, firstName: 'Elise', baseIdentifiers: r0.identifiers }, ctx);
      expect(await state(trx, id)).toEqual({ theses: ['1995POIT0001', 'manual-1'], checked: true });

      const r1 = await read();
      await commands.updatePerson(recordId, { ...r1, identifiers: { ...r1.identifiers, idref: '' }, baseIdentifiers: r1.identifiers }, ctx);
      expect(await state(trx, id)).toEqual({ theses: ['manual-1'], checked: false });
    });
  });

  it('an alignment replacing the IdRef drops them too, and the sync clears what another path left', async () => {
    await inRollback(async (trx) => {
      const a = await seed(trx, 'test-meitner-a', '000000035');
      await sql`SELECT set_config('druid.actor', 'job:test', true)`.execute(trx);
      await writeRecordFields(trx, a.id, String(a.recordId), { IdRef: '000000043', IdRef_derniere_maj: '2026-12-12' });
      expect(await state(trx, a.id)).toEqual({ theses: ['manual-1'], checked: false });

      // An IdRef deleted outside the writers (SQL, merge): left as is until the sync clears it.
      const b = await seed(trx, 'test-meitner-b', '000000051');
      const c = await seed(trx, 'test-meitner-c', '000000078');
      await trx.deleteFrom('person_identifier').where('person_id', '=', b.id).where('scheme', '=', 'idref').execute();
      expect((await state(trx, b.id)).checked).toBe(true);
      expect(await dropThesesOfFormerIdref(trx)).toBeGreaterThanOrEqual(1);
      expect(await state(trx, b.id)).toEqual({ theses: ['manual-1'], checked: false });
      expect(await state(trx, c.id)).toEqual({ theses: ['1995POIT0001', 'manual-1'], checked: true });
    });
  });
});
