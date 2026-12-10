// Take-over of « Sans obligation de recherche » (lib/directory/pg/researchDutyBackfill.ts), against a migrated database.
// Needs DATABASE_URL_APP (role druid_app): run by `npm run test:db`; skipped otherwise. Rolled back at the end.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { sql, Transaction } from 'kysely';
import { createDb, withActor, type DB } from '../db/client';
import { correctFieldValue } from '../directory/pg/fieldValues';
import { createFieldConflictsStore } from '../directory/pg/fieldConflicts';
import { backfillNoResearchDuty } from '../directory/pg/researchDutyBackfill';

const url = process.env.DATABASE_URL_APP;
const db = url ? createDb({ connectionString: url, max: 2 }) : null;
afterAll(async () => { await db?.destroy(); });
vi.setConfig({ testTimeout: 30000 });

class Rollback extends Error {}
const ACTOR = 'job:backfill-no-research-duty';

describe.skipIf(!url)('backfillNoResearchDuty', () => {
  it('records the former label and the default from the grade; replayable; each source can be cancelled', async () => {
    await expect(withActor(db!, ACTOR, async (trx: Transaction<DB>) => {
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      const add = async (last_name: string, corps_grade: string | null, employment_type_label: string | null) => {
        const { id } = await trx.insertInto('person').values({ last_name, corps_grade, employment_type_label } as any).returning('id').executeTakeFirstOrThrow();
        await trx.insertInto('membership').values({ person_id: id, lab_label: 'LAB1' } as any).execute();
        return id;
      };
      const mcf = await add('Mcf', 'MCF', 'Enseignant-chercheur titulaire');
      const engineerSupport = await add('Support', 'IE', "Personnel titulaire n'ayant pas d'obligation statutaire de recherche");
      const engineerResearch = await add('Recherche', 'IR', 'Chercheur titulaire');
      const engineerUnknown = await add('Inconnu', 'IR', null);
      const admin = await add('Admin', 'SAENES', null);
      const puph = await add('Puph', 'PUPH', "Personnel titulaire n'ayant pas d'obligation statutaire de recherche");
      const corrected = await add('Corrige', 'TCH', "Personnel titulaire n'ayant pas d'obligation statutaire de recherche");
      await correctFieldValue(trx, corrected, 'no_research_duty', false, 'marie.dupont');
      const ours = [mcf, engineerSupport, engineerResearch, engineerUnknown, admin, puph, corrected];
      const box = async (id: string) => (await trx.selectFrom('person').select('no_research_duty').where('id', '=', id).executeTakeFirstOrThrow()).no_research_duty;

      const first = await backfillNoResearchDuty(trx, { actor: ACTOR, now: '2026-12-10T12:00:00Z' });
      expect(Object.fromEntries(await Promise.all(ours.map(async (id) => [id, await box(id)])))).toEqual({
        [mcf]: false, [engineerSupport]: true, [engineerResearch]: false, [engineerUnknown]: null, [admin]: true,
        // The grade wins over the former label (a PU-PH does research); a correction in the record wins over both.
        [puph]: false, [corrected]: false,
      });
      expect(first.rows.find((r) => r.personId === corrected)?.source).toBe('manual');
      expect(first.batches.legacy).toBeTruthy();
      expect(first.batches.grade_rule).toBeTruthy();

      // Replayable: nothing more to write, no new batch.
      const again = await backfillNoResearchDuty(trx, { actor: ACTOR, now: '2026-12-11T12:00:00Z' });
      expect(again.written).toEqual({ legacy: 0, grade_rule: 0 });
      expect(again.batches).toEqual({});

      // « Cancel an import » on the former label: the engineer it checked goes back to no value.
      await createFieldConflictsStore(trx as any).undoImport(first.batches.legacy!, 'marie.dupont');
      expect(await box(engineerSupport)).toBeNull();
      expect(await box(admin)).toBe(true);
      throw new Rollback();
    })).rejects.toBeInstanceOf(Rollback);
  });
});
