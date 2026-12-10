// Take-over of « Sans obligation de recherche » (person.no_research_duty): records, for every person, the default
// from the grade (`grade_rule`, lib/researchDuty.ts), then reports what the records show. Run by
// scripts/backfill_no_research_duty.ts, in simulation (rolled back) unless asked to write.
//
// The first run (2026-12-10) also recorded the former HR label `LIB_TYPE_EMPLOI` as source `legacy`; the label is
// no longer read since, its observations stay (and can still be cancelled with their import batch).
//
// Replayable: a second run changes nothing (an unchanged observation only moves observed_at). The run writes under
// its own import batch, so that « Cancel an import » (Administration › Record sources) removes it; an empty batch is
// deleted at the end.
import type { Transaction } from 'kysely';
import type { DB } from '../../db/schema.gen';
import { noResearchDutyFromGrade } from '../../researchDuty';
import { GRADE_RULE_SOURCE, observeFieldValue, readSourceRanks } from './fieldValues';

const FIELD = 'no_research_duty';

export interface ResearchDutyBackfillReport {
  persons: number;
  /** Observations that changed a value. */
  written: { grade_rule: number };
  /** Import batch kept; absent when the run wrote nothing. */
  batches: { grade_rule?: string };
  /** What the records of the current members show after the run (persons with a membership not ended). */
  members: {
    total: number;
    checked: Record<string, number>;
    unchecked: Record<string, number>;
    /** No source at all: a grade that does not settle it, or no grade. */
    noSourceWithGrade: number;
    noSourceWithoutGrade: number;
  };
  /** Per person, for the optional detailed report (names are personal data: never printed). */
  rows: { personId: string; value: string | null; source: string | null; grade: string }[];
}

export const backfillNoResearchDuty = async (
  trx: Transaction<DB>, opts: { actor: string; now?: string },
): Promise<ResearchDutyBackfillReport> => {
  const now = opts.now ?? new Date().toISOString();
  const ranks = (await readSourceRanks(trx)).get(FIELD) ?? new Map<string, number>();
  const batch = String((await trx.insertInto('import_batch').values({
    kind: 'import', source: GRADE_RULE_SOURCE, label: 'Reprise « Sans obligation de recherche » : valeur d\'après le corps',
    created_by: opts.actor,
  } as any).returning('id').executeTakeFirstOrThrow()).id);

  const existing = new Set((await trx.selectFrom('person_field_value').select('person_id')
    .where('field', '=', FIELD).where('source', '=', GRADE_RULE_SOURCE).where('value', 'is not', null).execute())
    .map((r) => r.person_id));
  const persons = await trx.selectFrom('person').select(['id', 'corps_grade', 'employment_type']).orderBy('id').execute();

  const written = { grade_rule: 0 };
  const final = new Map<string, { value: string | null; source: string | null }>();
  for (const p of persons) {
    const value = noResearchDutyFromGrade(p.corps_grade, p.employment_type);
    // Nothing to say and nothing said before: no row (a null row per person would only be noise).
    if (value === null && !existing.has(p.id)) continue;
    const r = await observeFieldValue(trx, {
      personId: p.id, field: FIELD, source: GRADE_RULE_SOURCE, value, importBatchId: batch, now, ranks,
    });
    if (r.changed) written.grade_rule += 1;
    final.set(p.id, { value: r.value, source: r.source });
  }

  const batches: ResearchDutyBackfillReport['batches'] = {};
  const used = await trx.selectFrom('person_field_value').select('id').where('import_batch_id', '=', batch).limit(1).executeTakeFirst();
  if (used) batches.grade_rule = batch;
  else await trx.deleteFrom('import_batch').where('id', '=', batch).execute();

  // Current members: a membership without an end, or ending today or later.
  const today = now.slice(0, 10);
  const memberIds = new Set((await trx.selectFrom('membership').select('person_id').distinct()
    .where((eb) => eb.or([eb('end_upper', 'is', null), eb('end_upper', '>=', today as any)])).execute()).map((r) => r.person_id));
  const members: ResearchDutyBackfillReport['members'] = { total: 0, checked: {}, unchecked: {}, noSourceWithGrade: 0, noSourceWithoutGrade: 0 };
  const rows: ResearchDutyBackfillReport['rows'] = [];
  const column = new Map((await trx.selectFrom('person').select(['id', 'no_research_duty']).execute())
    .map((c) => [c.id, c.no_research_duty === null ? null : String(c.no_research_duty)]));
  for (const p of persons) {
    // A person the run did not observe can only hold a value from another source (record, lab file…).
    const value = column.get(p.id) ?? null;
    const source = final.get(p.id)?.source ?? (value === null ? null : 'other');
    rows.push({ personId: p.id, value, source, grade: p.corps_grade ?? '' });
    if (!memberIds.has(p.id)) continue;
    members.total += 1;
    const key = source ?? 'none';
    if (value === 'true') members.checked[key] = (members.checked[key] ?? 0) + 1;
    else if (value === 'false') members.unchecked[key] = (members.unchecked[key] ?? 0) + 1;
    else if (String(p.corps_grade ?? '').trim()) members.noSourceWithGrade += 1;
    else members.noSourceWithoutGrade += 1;
  }

  return { persons: persons.length, written, batches, members, rows };
};
