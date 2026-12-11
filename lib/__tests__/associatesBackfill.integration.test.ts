// Associates, visitors and PhD students against a migrated database: the rules derived from the grade
// (lib/directory/pg/fieldValues.ts, lib/phdStudent.ts) and the take-over (lib/directory/pg/associatesBackfill.ts).
// Needs DATABASE_URL_APP (role druid_app): run by `npm run test:db`; skipped otherwise. Rolled back at the end.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { sql, Transaction } from 'kysely';
import { createDb, withActor, type DB } from '../db/client';
import { correctFieldValue, observeFieldValue, observeGradeRule } from '../directory/pg/fieldValues';
import { backfillAssociates } from '../directory/pg/associatesBackfill';

const url = process.env.DATABASE_URL_APP;
const db = url ? createDb({ connectionString: url, max: 2 }) : null;
afterAll(async () => { await db?.destroy(); });
vi.setConfig({ testTimeout: 30000 });

class Rollback extends Error {}
const T = '2026-12-11T12:00:00Z';

/** Runs the body in a transaction rolled back at the end; a failed expectation inside is reported as it is. */
const inTransaction = async (body: (trx: Transaction<DB>) => Promise<void>) => {
  try {
    await withActor(db!, 'test', async (trx: Transaction<DB>) => {
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      await body(trx);
      throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
};

const addPerson = async (trx: Transaction<DB>, last_name: string, membershipType: string | null = null) => {
  const { id } = await trx.insertInto('person').values({ last_name } as any).returning('id').executeTakeFirstOrThrow();
  await trx.insertInto('membership').values({ person_id: id, lab_label: 'LAB1', role: 'PRINCIPAL', type: membershipType } as any).execute();
  return id;
};
const shown = async (trx: Transaction<DB>, id: string) => trx.selectFrom('person')
  .select(['corps_grade', 'employment_type', 'no_research_duty']).where('id', '=', id).executeTakeFirstOrThrow();
const observeAs = (trx: Transaction<DB>, personId: string, field: string, source: string, value: unknown) =>
  observeFieldValue(trx, { personId, field, source, value, now: T });
/** A source value written as the former loads did, before the grade was normalized at write time. */
const storeRaw = (trx: Transaction<DB>, personId: string, source: string, value: string) =>
  trx.insertInto('person_field_value').values({ person_id: personId, field: 'corps_grade', source, value,
    asserted_at: T, observed_at: T, acknowledged: '{}' } as any).execute();

describe.skipIf(!url)('PhD students: grade and employment type follow each other', () => {
  it('derives the missing half, weighs a disagreement by the sources, and follows a change', async () => {
    await inTransaction(async (trx) => {
      // Grade Doctorant (LDAP), contract VACATAIRE (LDAP): the employment type follows the grade.
      const a = await addPerson(trx, 'A');
      await observeAs(trx, a, 'corps_grade', 'ldap', 'Doctorant');
      await observeAs(trx, a, 'employment_type', 'ldap', 'VACATAIRE');
      expect(await shown(trx, a)).toEqual({ corps_grade: 'Doctorant', employment_type: 'DOCTORANT', no_research_duty: false });

      // LDAP says DOCTORANT, the former Grist load says Post-doc: the better ranked source wins.
      const b = await addPerson(trx, 'B');
      await observeAs(trx, b, 'corps_grade', 'legacy', 'Post-doc');
      await observeAs(trx, b, 'employment_type', 'ldap', 'DOCTORANT');
      expect(await shown(trx, b)).toMatchObject({ corps_grade: 'Doctorant', employment_type: 'DOCTORANT' });
      // The LDAP moves on: the derived grade goes, the former one shows again.
      await observeAs(trx, b, 'employment_type', 'ldap', 'CDD UNIVERSITE');
      expect(await shown(trx, b)).toMatchObject({ corps_grade: 'Post-doc', employment_type: 'CDD UNIVERSITE' });

      // Same source on both sides: the grade wins, the employment type is left as the source says.
      const c = await addPerson(trx, 'C');
      await observeAs(trx, c, 'corps_grade', 'ldap', 'Post-doc');
      await observeAs(trx, c, 'employment_type', 'ldap', 'DOCTORANT');
      expect(await shown(trx, c)).toMatchObject({ corps_grade: 'Post-doc', employment_type: 'DOCTORANT' });

      // A PhD student by employment type alone gets the grade.
      const d = await addPerson(trx, 'D');
      await observeAs(trx, d, 'employment_type', 'hr_file', 'DOCTORANT');
      expect(await shown(trx, d)).toMatchObject({ corps_grade: 'Doctorant', employment_type: 'DOCTORANT' });

      // A correction typed in the record wins over the rule.
      await correctFieldValue(trx, a, 'corps_grade', 'ATER', 'marie.dupont');
      expect(await shown(trx, a)).toMatchObject({ corps_grade: 'ATER', employment_type: 'VACATAIRE' });
    });
  });

  it('an associate without a corps does research', async () => {
    await inTransaction(async (trx) => {
      const e = await addPerson(trx, 'E', 'assoc_mmb');
      await observeGradeRule(trx, e, { now: T });
      expect((await shown(trx, e)).no_research_duty).toBe(false);
    });
  });
});

describe.skipIf(!url)('backfillAssociates', () => {
  it('moves an associate grade to the primary membership, shows the corps another source knows; replayable', async () => {
    await inTransaction(async (trx) => {
      // Only the former load says « associate »: no grade left, assoc_mmb on the membership, research duty unchecked.
      const f = await addPerson(trx, 'F');
      await storeRaw(trx, f, 'legacy', 'Chercheur_Asso');
      await trx.updateTable('person').set({ corps_grade: 'Chercheur_Asso' }).where('id', '=', f).execute();
      // A correction typed in the record said « visitor »; the LDAP knows the corps; the membership has a type already.
      const g = await addPerson(trx, 'G', 'stat_mmb');
      await observeAs(trx, g, 'corps_grade', 'ldap', 'MCF');
      await storeRaw(trx, g, 'manual', 'Chercheur_inv');
      await trx.updateTable('person').set({ corps_grade: 'Chercheur_inv' }).where('id', '=', g).execute();
      // A PhD student by employment type only.
      const h = await addPerson(trx, 'H');
      await observeAs(trx, h, 'employment_type', 'legacy', 'DOCTORANT');
      await trx.deleteFrom('person_field_value').where('person_id', '=', h).where('source', '=', 'grade_rule').execute();
      await trx.updateTable('person').set({ corps_grade: null }).where('id', '=', h).execute();

      const report = await backfillAssociates(trx, { now: T });
      expect(await shown(trx, f)).toEqual({ corps_grade: null, employment_type: null, no_research_duty: false });
      expect(await shown(trx, g)).toMatchObject({ corps_grade: 'MCF', no_research_duty: false });
      expect(await shown(trx, h)).toMatchObject({ corps_grade: 'Doctorant', employment_type: 'DOCTORANT' });
      const types = Object.fromEntries((await trx.selectFrom('membership').select(['person_id', 'type'])
        .where('person_id', 'in', [f, g]).execute()).map((m) => [m.person_id, m.type]));
      expect(types).toEqual({ [f]: 'assoc_mmb', [g]: 'stat_mmb' });
      expect(report.associates.rows.filter((r) => [f, g].includes(r.personId)).map((r) => [r.after, r.membership]).sort())
        .toEqual([['', 'set'], ['MCF', 'kept']]);
      expect(report.associates.cleared).toMatchObject({ legacy: 1, manual: 1 });

      // Replayable: nothing left to move.
      const again = await backfillAssociates(trx, { now: T });
      expect(again.associates.persons).toBe(0);
      expect(again.phd.grade).toEqual({});
      expect(again.phd.employmentType).toEqual({});
    });
  });
});
