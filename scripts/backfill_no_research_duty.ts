/**
 * Take-over of « Sans obligation de recherche » (person.no_research_duty): records the former HR label
 * `LIB_TYPE_EMPLOI` (source `legacy`) and the default from the grade (source `grade_rule`) for every person, then
 * prints what the records of the current members show (lib/directory/pg/researchDutyBackfill.ts).
 *
 * Simulation by default: everything runs in a transaction that is rolled back, so the figures are exact. --apply
 * writes, audited as `job:backfill-no-research-duty`, under one import batch per source (« Cancel an import » in
 * Administration › Record sources removes it). Replayable: a second run writes nothing.
 *
 * Usage (env DRUID_DATABASE_URL):
 *   node scripts/.build/backfill_no_research_duty.cjs [--apply] [--out=report.csv]
 * --out writes one line per person (id, value, source, grade, former label): no names, but keep it out of git.
 */
import { writeFileSync } from 'node:fs';
import { sql } from 'kysely';
import { withActor } from '../lib/db/client';
import { checkStorageEnv, closeDatabases, databaseFromEnv } from '../lib/directory/jobStorage';
import { backfillNoResearchDuty, type ResearchDutyBackfillReport } from '../lib/directory/pg/researchDutyBackfill';

const ACTOR = 'job:backfill-no-research-duty';
class Rollback extends Error {}

const csvCell = (v: unknown) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

const print = (r: ResearchDutyBackfillReport, apply: boolean) => {
  const fmt = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ') || '0';
  const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
  const m = r.members;
  console.log(`[backfill_no_research_duty] ${apply ? 'APPLIED' : 'simulation (nothing written)'}: ${r.persons} records`);
  console.log(`  observations that change a value: legacy ${r.written.legacy}, grade_rule ${r.written.grade_rule}`);
  if (apply) console.log(`  import batches: ${Object.entries(r.batches).map(([s, id]) => `${s} #${id}`).join(', ') || 'none'}`);
  console.log(`  current members: ${m.total}`);
  console.log(`    checked « Sans obligation de recherche »: ${sum(m.checked)} (${fmt(m.checked)})`);
  console.log(`    unchecked by a source: ${sum(m.unchecked)} (${fmt(m.unchecked)})`);
  console.log(`    no source, grade that does not settle it: ${m.noSourceWithGrade}`);
  console.log(`    no source, no grade: ${m.noSourceWithoutGrade}`);
};

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const out = (args.find((a) => a.startsWith('--out=')) || '').slice(6);
  checkStorageEnv(process.env);
  const db = databaseFromEnv(process.env, 1);
  let report: ResearchDutyBackfillReport | null = null;
  try {
    await withActor(db, ACTOR, async (trx) => {
      // One run at a time (same lock as the other bulk writes of the directory tests and jobs).
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      report = await backfillNoResearchDuty(trx, { actor: ACTOR });
      if (!apply) throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  if (!report) throw new Error('no report');
  print(report, apply);
  if (out) {
    const r = report as ResearchDutyBackfillReport;
    writeFileSync(out, ['person_id;value;source;grade;legacy_label', ...r.rows.map((x) =>
      [x.personId, x.value ?? '', x.source ?? '', x.grade, x.legacyLabel].map(csvCell).join(';'))].join('\n') + '\n');
    console.log(`  detail: ${out}`);
  }
  await closeDatabases().catch(() => {});
}

main().catch(async (e) => {
  console.error('[backfill_no_research_duty] ✗', e instanceof Error ? e.message : e);
  await closeDatabases().catch(() => {});
  process.exit(1);
});
