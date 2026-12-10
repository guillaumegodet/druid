// « Sans obligation de recherche » (person.no_research_duty, lib/researchDuty.ts) written by people: the box of the
// record and the bulk action of the list. Needs DATABASE_URL (druid_owner); run by the « database » CI job and
// `npm run test:db`. Rolled back: nothing is left in the database.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { sql } from 'kysely';
import { createDb } from '../db/client';
import type { CommandContext, DirectoryScope } from '../directory/ports';
import { createPgDirectoryCommands } from '../directory/pg/commands';
import { createPgDirectoryRepository } from '../directory/pg/repository';
import { transformDirectory } from '../seed/directory';
import { loadDirectory } from '../seed/load';
import { gristDirectoryFixture } from './fixtures/gristDirectory';

const url = process.env.DATABASE_URL;
const db = url ? createDb({ connectionString: url, max: 1 }) : null;
afterAll(async () => { await db?.destroy(); });
vi.setConfig({ testTimeout: 60000 });
class Rollback extends Error {}

const ALL: DirectoryScope = { all: true, labAnchors: [] };
const ctxOf = (scope: DirectoryScope = ALL): CommandContext => ({ scope, actor: 'alice@example.org', audit: () => {} });
const lab = (anchor: string) => ctxOf({ all: false, labAnchors: [anchor] });
const attempt = (p: Promise<unknown>) => p.then((r) => r ?? 'ok', (e) => `${e.status} ${e.message}`);

describe.skipIf(!url)('« Sans obligation de recherche » written by people', () => {
  it('records a ticked box, a confirmation or a bulk action as manual, and nothing for a record saved as read', async () => {
    const directory = transformDirectory(gristDirectoryFixture());
    const got: Record<string, unknown> = {};
    await expect(db!.transaction().execute(async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      await loadDirectory(trx, directory.rows, directory.report);
      const repo = createPgDirectoryRepository({ db: trx });
      const commands = createPgDirectoryCommands({ db: trx, repository: repo, today: () => '2026-12-10' });
      const read = async (recordId: number) => (await repo.people(ALL)).items.find((p) => p.gristRowId === recordId)!;
      const personOf = async (recordId: number) =>
        (await trx.selectFrom('membership').select('person_id').where('id', '=', String(recordId)).executeTakeFirstOrThrow()).person_id;
      const state = async (recordId: number) => {
        const personId = await personOf(recordId);
        const person = await trx.selectFrom('person').select('no_research_duty').where('id', '=', personId).executeTakeFirstOrThrow();
        const rows = await trx.selectFrom('person_field_value').select(['source', 'value', 'asserted_by'])
          .where('person_id', '=', personId).where('field', '=', 'no_research_duty').orderBy('source').execute();
        return { box: person.no_research_duty, rows: rows.map((r) => `${r.source}=${r.value}${r.asserted_by ? ` by ${r.asserted_by}` : ''}`) };
      };

      let r = await read(105);
      await commands.updatePerson(105, { ...r, email: 'a@example.org' } as any, ctxOf());
      got.savedAsRead = await state(105);

      r = await read(105);
      await commands.updatePerson(105, { ...r, employment: { ...r.employment, noResearchDuty: true } } as any, ctxOf());
      got.ticked = await state(105);

      // Read before a bulk untick: saved as read it keeps the new value, saved with the box changed it is refused.
      const stale = await read(105);
      got.bulk = await commands.setNoResearchDuty([105], false, ctxOf());
      await commands.updatePerson(105, { ...stale, email: 'b@example.org' } as any, ctxOf());
      got.staleAsRead = await state(105);
      got.staleChanged = await attempt(commands.updatePerson(105, { ...stale, employment: { ...stale.employment, noResearchDuty: false } } as any, ctxOf()));

      // Confirming the box as it is still writes the manual value (it is what « verified » means).
      got.confirmed = await commands.setNoResearchDuty([105], false, ctxOf());

      // Lab right: inside its lab only.
      got.labRight = [
        await attempt(commands.setNoResearchDuty([105], true, lab('lab2'))),
        await attempt(commands.setNoResearchDuty([105], true, lab('lab1'))),
      ];

      // A grade that gives a value at creation, box left unticked: no manual value.
      const { recordId } = await commands.createPerson({
        uid: 'admin-s', lastName: 'Admin', firstName: 'Sam', affiliations: [{ structureName: 'LAB2', isPrimary: true }],
        employment: { grade: 'SAENES', noResearchDuty: false }, identifiers: {}, socials: {}, profiles: {},
        validation: { validated: false, validationScope: [] },
      } as any, ctxOf());
      got.created = await state(recordId);
      throw new Rollback();
    })).rejects.toBeInstanceOf(Rollback);

    expect(got).toEqual({
      savedAsRead: { box: null, rows: [] },
      ticked: { box: true, rows: ['manual=true by alice@example.org'] },
      bulk: { updated: 1 },
      staleAsRead: { box: false, rows: ['manual=false by alice@example.org'] },
      staleChanged: '409 A value of this record was changed meanwhile: reload the record before correcting it',
      confirmed: { updated: 1 },
      labRight: [{ updated: 1 }, '403 Rows outside scope or unknown: Annuaire'],
      created: { box: true, rows: ['grade_rule=true'] },
    });
  });
});
