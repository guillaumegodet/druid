/**
 * Take-over of the associates, visitors and PhD students (lib/directory/pg/associatesBackfill.ts), after the CRISalid
 * model: an associate or a visitor is a membership type (`assoc_mmb`, `visit_mmb`), not a grade; the grade
 * `Doctorant` and the employment type `DOCTORANT` follow each other.
 *
 * Simulation by default: everything runs in a transaction that is rolled back, so the figures are exact. --apply
 * writes, audited as `job:consolidate_associates` (before/after of every row: the way back). Replayable: a second run
 * writes nothing. Run it after the migration 20261211100000 (ranks of the source grade_rule).
 *
 * Usage (env DRUID_DATABASE_URL):
 *   node scripts/.build/consolidate_associates.cjs [--apply] [--out=report.csv]
 * --out writes one line per associate (person id, uid, grade before / after, membership type): no names, but keep it
 * out of git.
 */
import { writeFileSync } from 'node:fs';
import { sql } from 'kysely';
import { withActor } from '../lib/db/client';
import { checkStorageEnv, closeDatabases, databaseFromEnv } from '../lib/directory/jobStorage';
import { backfillAssociates, type AssociatesBackfillReport } from '../lib/directory/pg/associatesBackfill';

const ACTOR = 'job:consolidate_associates';
class Rollback extends Error {}

const csvCell = (v: unknown) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const fmt = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k || '∅'} ${n}`).join(', ') || '0';

const print = (r: AssociatesBackfillReport, apply: boolean) => {
  const a = r.associates;
  console.log(`[consolidate_associates] ${apply ? 'APPLIED' : 'simulation (nothing written)'}`);
  console.log(`  associates / visitors: ${a.persons} records`);
  console.log(`    source values cleared: ${fmt(a.cleared)}`);
  console.log(`    primary membership: type set ${fmt(a.membership.set)}; type kept ${fmt(a.membership.kept)}; no membership ${a.membership.none}`);
  console.log(`    grade shown afterwards: ${fmt(a.gradesAfter)}`);
  console.log(`  PhD students: ${r.phd.persons} records looked at`);
  console.log(`    grade: ${fmt(r.phd.grade)}`);
  console.log(`    employment type: ${fmt(r.phd.employmentType)}`);
  console.log(`    employment type DOCTORANT left with another grade (the grade's source ranks as well or better): ${r.phd.typeWithOtherGrade}`);
  console.log(`    grade Doctorant left with another employment type (the type's source ranks better): ${r.phd.gradeWithOtherType}`);
  console.log(`  « Sans obligation de recherche »: ${fmt(r.noResearchDuty)}`);
};

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const out = (args.find((a) => a.startsWith('--out=')) || '').slice(6);
  checkStorageEnv(process.env);
  const db = databaseFromEnv(process.env, 1);
  let report: AssociatesBackfillReport | null = null;
  try {
    await withActor(db, ACTOR, async (trx) => {
      // One run at a time (same lock as the other bulk writes of the directory tests and jobs).
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      report = await backfillAssociates(trx);
      if (!apply) throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  if (!report) throw new Error('no report');
  print(report, apply);
  if (out) {
    const r = report as AssociatesBackfillReport;
    writeFileSync(out, ['kind;person_id;uid;grade_before;grade_after;employment_type_before;employment_type_after;membership_type;membership',
      ...r.associates.rows.map((x) => ['associate', x.personId, x.uid, x.before, x.after, '', '', x.membershipType, x.membership].map(csvCell).join(';')),
      ...r.phd.rows.map((x) => ['phd', x.personId, x.uid, x.gradeBefore, x.gradeAfter, x.typeBefore, x.typeAfter, '', ''].map(csvCell).join(';')),
    ].join('\n') + '\n');
    console.log(`  detail: ${out}`);
  }
  await closeDatabases().catch(() => {});
}

main().catch(async (e) => {
  console.error('[consolidate_associates] ✗', e instanceof Error ? e.message : e);
  await closeDatabases().catch(() => {});
  process.exit(1);
});
