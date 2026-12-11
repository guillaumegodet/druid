// Take-over of the associates, visitors and PhD students (consolidation of the grades, after the CRISalid model). Run
// by scripts/consolidate_associates.ts, in simulation (rolled back) unless asked to write.
//
// 1. Associates and visitors: a grade that stands for a membership type (« Chercheur_Asso », « CH_INVITÉ »…,
//    lib/gradeAliases.ts) leaves the grade and goes to the primary membership (`assoc_mmb`, `visit_mmb`), unless that
//    membership already has a type. Every source value of the grade saying it is cleared (a correction typed in the
//    record is removed), so the grade shown becomes the corps another source knows, or nothing.
// 2. PhD students: the grade `Doctorant` and the employment type `DOCTORANT` follow each other (lib/phdStudent.ts),
//    recorded as the source `grade_rule` of both fields.
// 3. The default of « Sans obligation de recherche » follows (an associate without a corps does research).
//
// Replayable: a second run changes nothing. No import batch: the audit log (actor of the run) is the way back.
import type { Transaction } from 'kysely';
import type { DB } from '../../db/schema.gen';
import { membershipTypeOfGrade } from '../../gradeAliases';
import { PHD_EMPLOYMENT_TYPE, PHD_GRADE } from '../../phdStudent';
import { MANUAL_SOURCE } from '../fieldMerge';
import { dropFieldCorrection, observeFieldValue, observeGradeRule } from './fieldValues';

export interface AssociatesBackfillRow {
  personId: string;
  uid: string | null;
  /** Grade shown before and after. */
  before: string;
  after: string;
  membershipType: string;
  /** set: written on the primary membership; kept: it had a type already; none: no membership to carry it. */
  membership: 'set' | 'kept' | 'none';
}

export interface PhdBackfillRow {
  personId: string;
  uid: string | null;
  gradeBefore: string;
  gradeAfter: string;
  typeBefore: string;
  typeAfter: string;
}

export interface AssociatesBackfillReport {
  associates: {
    persons: number;
    /** Source values cleared, per source (manual = corrections removed). */
    cleared: Record<string, number>;
    membership: { set: Record<string, number>; kept: Record<string, number>; none: number };
    /** Grade shown afterwards, '' = none. */
    gradesAfter: Record<string, number>;
    rows: AssociatesBackfillRow[];
  };
  phd: {
    /** Persons the rule looked at (grade Doctorant or employment type DOCTORANT shown). */
    persons: number;
    /** Changes of the shown values, « before → after ». */
    grade: Record<string, number>;
    employmentType: Record<string, number>;
    /** Employment type DOCTORANT left on a record whose grade won (same or better ranked source). */
    typeWithOtherGrade: number;
    /** Grade Doctorant left on a record whose employment type won (better ranked source). */
    gradeWithOtherType: number;
    rows: PhdBackfillRow[];
  };
  /** Changes of « Sans obligation de recherche » shown, « before → after ». */
  noResearchDuty: Record<string, number>;
}

const inc = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
const show = (v: unknown): string => (v === null || v === undefined || v === '' ? '∅' : String(v));

export const backfillAssociates = async (trx: Transaction<DB>, opts: { now?: string } = {}): Promise<AssociatesBackfillReport> => {
  const now = opts.now ?? new Date().toISOString();
  const personsBefore = new Map((await trx.selectFrom('person').select(['id', 'uid', 'corps_grade', 'employment_type', 'no_research_duty']).execute())
    .map((p) => [p.id, p]));

  // ── 1. Associates and visitors ──
  const gradeValues = await trx.selectFrom('person_field_value').select(['person_id', 'source', 'value'])
    .where('field', '=', 'corps_grade').where('value', 'is not', null).execute();
  const byPerson = new Map<string, { source: string; value: string; type: string }[]>();
  for (const v of gradeValues) {
    const type = membershipTypeOfGrade(v.value);
    if (!type) continue;
    if (!byPerson.has(v.person_id)) byPerson.set(v.person_id, []);
    byPerson.get(v.person_id)!.push({ source: v.source, value: String(v.value), type });
  }
  // A grade shown with no source row (former loads): the column alone.
  for (const [id, p] of personsBefore) {
    const type = membershipTypeOfGrade(p.corps_grade);
    if (type && !byPerson.has(id)) byPerson.set(id, [{ source: '', value: String(p.corps_grade), type }]);
  }

  const associates: AssociatesBackfillReport['associates'] = {
    persons: byPerson.size, cleared: {}, membership: { set: {}, kept: {}, none: 0 }, gradesAfter: {}, rows: [],
  };
  for (const [personId, values] of byPerson) {
    // The value shown says which type, else the first one found.
    const shown = personsBefore.get(personId)?.corps_grade;
    const type = membershipTypeOfGrade(shown) ?? values[0].type;
    const memberships = await trx.selectFrom('membership').select(['id', 'type', 'role']).where('person_id', '=', personId).execute();
    const primary = memberships.find((m) => String(m.role ?? '').toUpperCase() === 'PRINCIPAL') ?? (memberships.length === 1 ? memberships[0] : null);
    let membership: AssociatesBackfillRow['membership'] = 'none';
    if (!primary) associates.membership.none += 1;
    else if (primary.type) { membership = 'kept'; inc(associates.membership.kept, primary.type); }
    else {
      await trx.updateTable('membership').set({ type }).where('id', '=', primary.id).where('type', 'is', null).execute();
      membership = 'set'; inc(associates.membership.set, type);
    }
    for (const v of values) {
      if (v.source === MANUAL_SOURCE) await dropFieldCorrection(trx, personId, 'corps_grade');
      else if (v.source) await observeFieldValue(trx, { personId, field: 'corps_grade', source: v.source, value: null, now });
      else await trx.updateTable('person').set({ corps_grade: null }).where('id', '=', personId).execute();
      inc(associates.cleared, v.source || 'column');
    }
    // The membership type moved without the record's write path: the rules follow.
    await observeGradeRule(trx, personId, { now });
    const after = (await trx.selectFrom('person').select('corps_grade').where('id', '=', personId).executeTakeFirstOrThrow()).corps_grade ?? '';
    inc(associates.gradesAfter, after);
    associates.rows.push({ personId, uid: personsBefore.get(personId)?.uid ?? null, before: String(shown ?? ''), after,
      membershipType: membership === 'kept' ? String(primary!.type) : membership === 'set' ? type : '', membership });
  }

  // ── 2. PhD students (and 3., the default of no_research_duty, which the rule recomputes) ──
  const phdIds = (await trx.selectFrom('person').select('id')
    .where((eb) => eb.or([eb('corps_grade', '=', PHD_GRADE), eb('employment_type', '=', PHD_EMPLOYMENT_TYPE)])).execute()).map((p) => p.id);
  for (const id of phdIds) if (!byPerson.has(id)) await observeGradeRule(trx, id, { now });

  const phd: AssociatesBackfillReport['phd'] = { persons: phdIds.length, grade: {}, employmentType: {}, typeWithOtherGrade: 0, gradeWithOtherType: 0, rows: [] };
  const noResearchDuty: Record<string, number> = {};
  for (const p of await trx.selectFrom('person').select(['id', 'corps_grade', 'employment_type', 'no_research_duty']).execute()) {
    const b = personsBefore.get(p.id);
    if (!b) continue;
    if (!byPerson.has(p.id) && (b.corps_grade ?? null) !== (p.corps_grade ?? null)) inc(phd.grade, `${show(b.corps_grade)} → ${show(p.corps_grade)}`);
    if ((b.employment_type ?? null) !== (p.employment_type ?? null)) inc(phd.employmentType, `${show(b.employment_type)} → ${show(p.employment_type)}`);
    if (p.employment_type === PHD_EMPLOYMENT_TYPE && p.corps_grade && p.corps_grade !== PHD_GRADE) phd.typeWithOtherGrade += 1;
    if (p.corps_grade === PHD_GRADE && p.employment_type && p.employment_type !== PHD_EMPLOYMENT_TYPE) phd.gradeWithOtherType += 1;
    const gradeMoved = !byPerson.has(p.id) && (b.corps_grade ?? null) !== (p.corps_grade ?? null);
    if (gradeMoved || (b.employment_type ?? null) !== (p.employment_type ?? null)) {
      phd.rows.push({ personId: p.id, uid: b.uid ?? null, gradeBefore: b.corps_grade ?? '', gradeAfter: p.corps_grade ?? '',
        typeBefore: b.employment_type ?? '', typeAfter: p.employment_type ?? '' });
    }
    if ((b.no_research_duty ?? null) !== (p.no_research_duty ?? null)) inc(noResearchDuty, `${show(b.no_research_duty)} → ${show(p.no_research_duty)}`);
  }
  return { associates, phd, noResearchDuty };
};
