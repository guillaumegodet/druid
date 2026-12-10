// Take-over of « Sans obligation de recherche » (person.no_research_duty): records, for every person, the two
// automatic sources of lib/researchDuty.ts — the former HR label (`legacy`) and the default from the grade
// (`grade_rule`) — then reports what the records show. Run by scripts/backfill_no_research_duty.ts, in simulation
// (rolled back) unless asked to write.
//
// Replayable: a second run changes nothing (an unchanged observation only moves observed_at). Each source writes
// under its own import batch, so that « Cancel an import » (Administration › Record sources) removes it; an empty
// batch is deleted at the end.
import type { Transaction } from 'kysely';
import type { DB } from '../../db/schema.gen';
import { noResearchDutyFromGrade, noResearchDutyFromLegacyLabel } from '../../researchDuty';
import { GRADE_RULE_SOURCE, observeFieldValue, readSourceRanks } from './fieldValues';

const FIELD = 'no_research_duty';
const LEGACY_SOURCE = 'legacy';

export interface ResearchDutyBackfillReport {
  persons: number;
  /** Observations that changed a value, per source. */
  written: { legacy: number; grade_rule: number };
  /** Import batches kept (id per source); absent when the source wrote nothing. */
  batches: { legacy?: string; grade_rule?: string };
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
  rows: { personId: string; value: string | null; source: string | null; grade: string; legacyLabel: string }[];
}

export const backfillNoResearchDuty = async (
  trx: Transaction<DB>, opts: { actor: string; now?: string },
): Promise<ResearchDutyBackfillReport> => {
  const now = opts.now ?? new Date().toISOString();
  const ranks = (await readSourceRanks(trx)).get(FIELD) ?? new Map<string, number>();
  const newBatch = async (source: string, label: string) => String((await trx.insertInto('import_batch')
    .values({ kind: 'import', source, label, created_by: opts.actor } as any).returning('id').executeTakeFirstOrThrow()).id);
  const batch = {
    legacy: await newBatch(LEGACY_SOURCE, 'Reprise « Sans obligation de recherche » : ancien libellé LIB_TYPE_EMPLOI'),
    grade_rule: await newBatch(GRADE_RULE_SOURCE, 'Reprise « Sans obligation de recherche » : valeur d\'après le corps'),
  };

  const existing = new Set((await trx.selectFrom('person_field_value').select(['person_id', 'source'])
    .where('field', '=', FIELD).where('value', 'is not', null).execute()).map((r) => `${r.person_id}|${r.source}`));
  const persons = await trx.selectFrom('person')
    .select(['id', 'corps_grade', 'employment_type', 'employment_type_label']).orderBy('id').execute();

  const written = { legacy: 0, grade_rule: 0 };
  const final = new Map<string, { value: string | null; source: string | null }>();
  for (const p of persons) {
    const values: [keyof typeof written, string | null][] = [
      [LEGACY_SOURCE, noResearchDutyFromLegacyLabel(p.employment_type_label)],
      [GRADE_RULE_SOURCE, noResearchDutyFromGrade(p.corps_grade, p.employment_type)],
    ];
    for (const [source, value] of values) {
      // Nothing to say and nothing said before: no row (a null row per person would only be noise).
      if (value === null && !existing.has(`${p.id}|${source}`)) continue;
      const r = await observeFieldValue(trx, { personId: p.id, field: FIELD, source, value, importBatchId: batch[source], now, ranks });
      if (r.changed) written[source] += 1;
      final.set(p.id, { value: r.value, source: r.source });
    }
  }

  const batches: ResearchDutyBackfillReport['batches'] = {};
  for (const source of [LEGACY_SOURCE, GRADE_RULE_SOURCE] as const) {
    const used = await trx.selectFrom('person_field_value').select('id').where('import_batch_id', '=', batch[source]).limit(1).executeTakeFirst();
    if (used) batches[source] = batch[source];
    else await trx.deleteFrom('import_batch').where('id', '=', batch[source]).execute();
  }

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
    rows.push({ personId: p.id, value, source, grade: p.corps_grade ?? '', legacyLabel: p.employment_type_label ?? '' });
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
