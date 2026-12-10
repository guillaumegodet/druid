// Take-over of « Sans obligation de recherche » (lib/directory/pg/researchDutyBackfill.ts), against a migrated database.
// Needs DATABASE_URL_APP (role druid_app): run by `npm run test:db`; skipped otherwise. Rolled back at the end.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { sql, Transaction } from 'kysely';
import { createDb, withActor, type DB } from '../db/client';
import { correctFieldValue, observeFieldValue } from '../directory/pg/fieldValues';
import { createFieldConflictsStore } from '../directory/pg/fieldConflicts';
import { backfillNoResearchDuty } from '../directory/pg/researchDutyBackfill';

const url = process.env.DATABASE_URL_APP;
const db = url ? createDb({ connectionString: url, max: 2 }) : null;
afterAll(async () => { await db?.destroy(); });
vi.setConfig({ testTimeout: 30000 });

class Rollback extends Error {}
const ACTOR = 'job:backfill-no-research-duty';

describe.skipIf(!url)('backfillNoResearchDuty', () => {
  it('records the default from the grade; replayable; the run can be cancelled', async () => {
    await expect(withActor(db!, ACTOR, async (trx: Transaction<DB>) => {
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      const add = async (last_name: string, corps_grade: string | null) => {
        const { id } = await trx.insertInto('person').values({ last_name, corps_grade } as any).returning('id').executeTakeFirstOrThrow();
        await trx.insertInto('membership').values({ person_id: id, lab_label: 'LAB1' } as any).execute();
        return id;
      };
      const mcf = await add('Mcf', 'MCF');
      const engineerUnknown = await add('Inconnu', 'IR');
      const engineerLegacy = await add('Ancien', 'IE');
      const admin = await add('Admin', 'SAENES');
      const puph = await add('Puph', 'PUPH');
      const corrected = await add('Corrige', 'SAENES');
      // Observations of the former HR label (source `legacy`, first run of 2026-12-10): kept, lowest rank.
      for (const id of [engineerLegacy, puph]) {
        await observeFieldValue(trx, { personId: id, field: 'no_research_duty', source: 'legacy', value: 'true', now: '2026-12-10T12:00:00Z' });
      }
      await correctFieldValue(trx, corrected, 'no_research_duty', false, 'marie.dupont');
      const ours = [mcf, engineerUnknown, engineerLegacy, admin, puph, corrected];
      const box = async (id: string) => (await trx.selectFrom('person').select('no_research_duty').where('id', '=', id).executeTakeFirstOrThrow()).no_research_duty;

      const first = await backfillNoResearchDuty(trx, { actor: ACTOR, now: '2026-12-11T12:00:00Z' });
      expect(Object.fromEntries(await Promise.all(ours.map(async (id) => [id, await box(id)])))).toEqual({
        [mcf]: false, [engineerUnknown]: null, [engineerLegacy]: true, [admin]: true,
        // The grade wins over the former label (a PU-PH does research); a correction in the record wins over the grade.
        [puph]: false, [corrected]: false,
      });
      expect(first.rows.find((r) => r.personId === corrected)?.source).toBe('manual');
      expect(first.batches.grade_rule).toBeTruthy();

      // Replayable: nothing more to write, no new batch.
      const again = await backfillNoResearchDuty(trx, { actor: ACTOR, now: '2026-12-12T12:00:00Z' });
      expect(again.written).toEqual({ grade_rule: 0 });
      expect(again.batches).toEqual({});

      // « Cancel an import » on the run: the default from the grade goes, the former label shows again.
      await createFieldConflictsStore(trx as any).undoImport(first.batches.grade_rule!, 'marie.dupont');
      expect(await box(admin)).toBeNull();
      expect(await box(puph)).toBe(true);
      expect(await box(engineerLegacy)).toBe(true);
      throw new Rollback();
    })).rejects.toBeInstanceOf(Rollback);
  });
});
