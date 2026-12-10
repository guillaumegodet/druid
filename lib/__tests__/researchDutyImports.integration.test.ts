// « Sans obligation de recherche » (person.no_research_duty, lib/researchDuty.ts) brought by the imports: the people
// file (`lab_file`) and the lab website (`site`) store the value under their source, in their import batch, never as a
// manual correction; a value a person ticked stays and the import's value is a conflict to review. Needs DATABASE_URL
// (druid_owner); run by the « database » CI job and `npm run test:db`. Rolled back: nothing is left in the database.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { sql } from 'kysely';
import { createDb } from '../db/client';
import type { CommandContext, DirectoryScope } from '../directory/ports';
import { createPgDirectoryCommands } from '../directory/pg/commands';
import { createPgDirectoryRepository } from '../directory/pg/repository';
import { applyPeopleImport, planPeopleImport, type PeopleImportRow } from '../directory/peopleImport';
import { applySiteImport, planSiteImport, SiteImportDocumentSchema, SiteImportSelectionSchema } from '../directory/siteImport';
import { transformDirectory } from '../seed/directory';
import { loadDirectory } from '../seed/load';
import { gristDirectoryFixture } from './fixtures/gristDirectory';

const url = process.env.DATABASE_URL;
const db = url ? createDb({ connectionString: url, max: 1 }) : null;
afterAll(async () => { await db?.destroy(); });
vi.setConfig({ testTimeout: 60000 });
class Rollback extends Error {}

const ALL: DirectoryScope = { all: true, labAnchors: [] };
const ctx: CommandContext = { scope: ALL, actor: 'alice@example.org', audit: () => {} };
const row = (r: Partial<PeopleImportRow>): PeopleImportRow =>
  ({ lastName: '', firstName: '', lab: '', email: '', team: '', employer: '', position: '', grade: '', orcid: '', idref: '', halId: '', uid: '', noResearchDuty: '', ...r });

describe.skipIf(!url)('« Sans obligation de recherche » brought by the imports', () => {
  it('stores the file\'s and the site\'s value under their source, and keeps a box ticked by hand', async () => {
    const directory = transformDirectory(gristDirectoryFixture());
    const got: Record<string, unknown> = {};
    await expect(db!.transaction().execute(async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      await loadDirectory(trx, directory.rows, directory.report);
      const repository = createPgDirectoryRepository({ db: trx });
      const commands = createPgDirectoryCommands({ db: trx, repository, today: () => '2026-12-10' });
      const directoryNow = async () => {
        const [people, institutions, structures] = await Promise.all([repository.people(ALL), repository.institutions(), repository.structures()]);
        return { people: people.items, institutions: institutions.items, structures: structures.items };
      };
      const runFile = async (rows: PeopleImportRow[], keep: 'complements' | 'differences') => {
        const d = await directoryNow();
        const input = { source: 'Fichier test', rows };
        const plan = planPeopleImport(input, d.people, d.institutions, d.structures);
        const fields = plan.updates.flatMap((u) => (keep === 'complements' ? u.complements : u.differences).map((c) => ({ index: u.index, field: c.field })));
        await applyPeopleImport({
          input, selection: { teams: [], creations: plan.creations.map((c) => c.index), joins: [], fields, validateNew: false },
          ...d, commands, ctx, today: '2026-12-10', actor: 'alice@example.org',
        });
        return fields.map((f) => f.field);
      };
      const state = async (personId: string) => {
        const person = await trx.selectFrom('person').select('no_research_duty').where('id', '=', personId).executeTakeFirstOrThrow();
        const rows = await trx.selectFrom('person_field_value').select(['source', 'value', 'import_batch_id'])
          .where('person_id', '=', personId).where('field', '=', 'no_research_duty').orderBy('source').execute();
        return { box: person.no_research_duty, rows: rows.map((r) => `${r.source}=${r.value}${r.import_batch_id ? ' (batch)' : ''}`) };
      };
      const personOf = async (recordId: number) =>
        (await trx.selectFrom('membership').select('person_id').where('id', '=', String(recordId)).executeTakeFirstOrThrow()).person_id;
      const conflictsOf = async (recordId: number) =>
        (await repository.people(ALL)).items.find((p) => p.gristRowId === recordId)?.fieldProvenance?.noResearchDuty?.conflicts;

      // A creation from the file: the box is the file's value.
      await runFile([row({ lastName: 'Nouvelle', firstName: 'Zoé', lab: 'LAB1', noResearchDuty: 'oui' })], 'complements');
      const zoe = (await trx.selectFrom('person').select('id').where('last_name', '=', 'Nouvelle').executeTakeFirstOrThrow()).id;
      got.created = await state(zoe);

      // A box ticked by hand, then a file that says otherwise (a difference, ticked): the hand wins, a conflict is raised.
      await commands.setNoResearchDuty([105], true, ctx);
      got.differenceOffered = await runFile([row({ lastName: 'Petit', lab: 'LAB2', uid: 'Petit-D', noResearchDuty: 'non' })], 'differences');
      got.afterFile = await state(await personOf(105));
      got.conflicts = await conflictsOf(105);

      // The lab website completes a box nobody checked.
      const doc = SiteImportDocumentSchema.parse({
        format: 'druid-site-import', version: 1, lab: 'LAB1', source: 'Site LAB1',
        people: [{ lastName: 'Dupont', firstName: 'Alice', noResearchDuty: 'oui' }],
      });
      const d = await directoryNow();
      const plan = planSiteImport(doc, d.people, d.institutions, d.structures);
      got.siteComplements = plan.matches.flatMap((m) => m.complements.map((c) => c.field)).filter((f) => f === 'noResearchDuty');
      await applySiteImport({
        doc, selection: SiteImportSelectionSchema.parse({ fields: plan.matches.map((m) => ({ index: m.index, field: 'noResearchDuty' })) }),
        ...d, commands, ctx, today: '2026-12-10', actor: 'alice@example.org',
      });
      got.afterSite = await state(await personOf(101));
      throw new Rollback();
    })).rejects.toBeInstanceOf(Rollback);

    expect(got).toEqual({
      created: { box: true, rows: ['lab_file=true (batch)'] },
      differenceOffered: ['noResearchDuty'],
      afterFile: { box: true, rows: ['lab_file=false (batch)', 'manual=true'] },
      conflicts: 1,
      siteComplements: ['noResearchDuty'],
      afterSite: { box: true, rows: ['site=true (batch)'] },
    });
  });
});
