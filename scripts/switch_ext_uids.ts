/**
 * Switch of the `ext_` uids (docs/domaines/graphe-crisalid.md, rule 12; lib/directory/pg/extUidSwitch.ts): every person
 * that still carries an `ext_…` uid loses it (kept in `extra.former_uid`) and is named by its UUID, in the person and in
 * every table that names it by its key (graph state and actions, calls, connections, tasks).
 *
 * Order of the switch (CRISalid knows these persons as `local-ext_…`):
 *   1. freeze the export of people.csv, the cdb DAG, the graph jobs and the consumer of SoVisu+ actions;
 *   2. simulation with --pairs-out=pairs.tsv: the pairs « ext_… <TAB> UUID » for the renaming tool of CRISalid;
 *   3. rename in CRISalid (Neo4j and SoVisu+) with those pairs;
 *   4. --apply (same --only); the caches follow at their next run (scripts/lib/person_key.mjs, former_uid);
 *   5. export people.csv (CRISALID_EXPORT_NO_UID=former), run the DAG, check, resume the jobs.
 *
 * Simulation by default: everything runs in a transaction that is rolled back, so the figures are exact. --apply
 * writes, audited as `job:switch-ext-uids`. Replayable: a person switched already is left out.
 *
 * Usage (env DRUID_DATABASE_URL):
 *   node scripts/.build/switch_ext_uids.cjs [--only=ext_a,ext_b] [--pairs-out=pairs.tsv] [--apply]
 * --pairs-out names persons by their uid: keep it out of git.
 */
import { writeFileSync } from 'node:fs';
import { sql } from 'kysely';
import { withActor } from '../lib/db/client';
import { checkStorageEnv, closeDatabases, databaseFromEnv } from '../lib/directory/jobStorage';
import { extUidPairs, switchExtUids, type ExtUidPair, type ExtUidSwitchReport } from '../lib/directory/pg/extUidSwitch';

const ACTOR = 'job:switch-ext-uids';
class Rollback extends Error {}

const print = (r: ExtUidSwitchReport, apply: boolean) => {
  const t = r.tasks;
  console.log(`[switch_ext_uids] ${apply ? 'APPLIED' : 'simulation (nothing written)'}: ${r.persons} persons`);
  console.log(`  graph: known state ${r.graphState} (replaced under the UUID: ${r.graphStateReplaced}), actions ${r.graphActions}, received actions ${r.inboundActions}`);
  console.log(`  calls: eligibility ${r.eligibility}, matches ${r.callMatches}, opinions ${r.callFeedback}`);
  console.log(`  connections: opinions ${r.pairFeedback} (left under the former key, same author: ${r.pairFeedbackCollisions})`);
  console.log(`  tasks: ${t.rewritten} rewritten (keys ${t.keys}, links ${t.links}, uid ${t.uids}); rename tasks left: ${t.skippedRename}`);
  if (t.collisions.length) {
    console.log(`  tasks keeping their key (new key taken): ${t.collisions.length}`);
    for (const c of t.collisions.slice(0, 20)) console.log(`    #${c.id} ${c.key} → ${c.newKey}`);
  }
};

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const arg = (name: string) => (args.find((a) => a.startsWith(`--${name}=`)) || '').slice(name.length + 3);
  const only = arg('only').split(',').map((s) => s.trim()).filter(Boolean);
  const pairsOut = arg('pairs-out');
  if (only.some((u) => !u.startsWith('ext_'))) throw new Error('--only takes ext_… uids');
  checkStorageEnv(process.env);
  const db = databaseFromEnv(process.env, 1);
  let report: ExtUidSwitchReport | null = null;
  let pairs: ExtUidPair[] = [];
  try {
    await withActor(db, ACTOR, async (trx) => {
      // One run at a time (same lock as the other bulk writes of the directory tests and jobs).
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      pairs = await extUidPairs(trx, only);
      report = await switchExtUids(trx, pairs);
      if (!apply) throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  if (!report) throw new Error('no report');
  if (only.length && pairs.length < only.length) {
    const found = new Set(pairs.map((p) => p.uid));
    console.log(`  not found (no person carries this uid): ${only.filter((u) => !found.has(u)).join(', ')}`);
  }
  print(report, apply);
  if (pairsOut) {
    writeFileSync(pairsOut, pairs.map((p) => `${p.uid}\t${p.personId}\n`).join(''));
    console.log(`  pairs for the renaming tool of CRISalid: ${pairsOut} (${pairs.length})`);
  }
  await closeDatabases().catch(() => {});
}

main().catch(async (e) => {
  console.error('[switch_ext_uids] ✗', e instanceof Error ? e.message : e);
  await closeDatabases().catch(() => {});
  process.exit(1);
});
