/**
 * Seed of a fictitious instance into its PostgreSQL database (docs/decisions/0001-postgresql-seul-stockage.md): the
 * rows of instances/<slug>/demo-data.mjs go through the same transformation and load as a Grist
 * document (lib/migration), in ONE transaction as the database owner. Replayable: the directory and work tables are
 * emptied first, which is the point — the demo is reloaded at each deployment (scripts/seed_demo_on_pages.cjs).
 * The public demo also gets the fictitious calls for proposals, theses, eligibility and lab identifiers (with the candidates of
 * their alignment) of lib/seed/demoExtras.ts (its co-authorship network, instances/demo/dashboard-data/network.json,
 * names the publications the matching cites), and the « Mon suivi » of its anonymous visitor (lib/seed/demoFollowUp.ts).
 *
 * DRY-RUN by default (loaded, checked by PostgreSQL, rolled back); `--apply` commits.
 *
 * Usage (DATABASE_URL = druid_owner of the target, migrated with dbmate):
 *   npm run seed:demo -- [--instance demo|demo-2] [--apply]
 *
 * `--schema i_<name>`: the instance lives in that schema of a shared database (instance.json `postgres.schema`, the
 * public demos on the druid-saas Worker, docs/decisions/0001-postgresql-seul-stockage.md). With `--apply`
 * the schema is created and migrated first (lib/saas/tenantDb.ts, dbmate of node_modules); the load then runs with
 * `search_path` set to it for the transaction, so the loaders keep their unqualified names.
 */
import fs from 'node:fs';
import path from 'node:path';
import { sql } from 'kysely';
import { createDb } from '../lib/db/client';
import { demoExtras, type DemoNetwork, type DemoResearcherRow } from '../lib/seed/demoExtras';
import { demoDirectoryInput, emptyWorkInput, type DemoData } from '../lib/seed/demoSeed';
import { loadDemoExtras } from '../lib/seed/loadDemoExtras';
import { demoFollowUp, type DemoFollowUpRow } from '../lib/seed/demoFollowUp';
import { loadDemoFollowUp } from '../lib/seed/loadDemoFollowUp';
import { mergeReport, transformDirectory } from '../lib/seed/directory';
import { transformWork } from '../lib/seed/work';
import { loadDirectory, loadWork } from '../lib/seed/load';
import { migrateTenantSchema } from '../lib/saas/tenantDb';

// Static paths: the bundler (esbuild) ships both data files; the fictitious instances are the ones of this repository.
const DATA: Record<string, () => Promise<DemoData>> = {
  demo: () => import('../instances/demo/demo-data.mjs') as Promise<DemoData>,
  'demo-2': () => import('../instances/demo-2/demo-data.mjs') as Promise<DemoData>,
};
// Instances whose calls for proposals, theses and eligibility are seeded too (their labs are the targets of the calls).
const WITH_EXTRAS = new Set(['demo']);

/** network.json of the instance (publications cited by the matching), null when it ships none. */
const readNetwork = (slug: string): DemoNetwork | null => {
  for (const root of [process.cwd(), path.join(__dirname, '..', '..')]) {
    const file = path.join(root, 'instances', slug, 'dashboard-data', 'network.json');
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8')) as DemoNetwork;
  }
  return null;
};

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const at = args.indexOf('--instance');
const INSTANCE = at >= 0 ? String(args[at + 1] || '') : 'demo';
const atSchema = args.indexOf('--schema');
const SCHEMA = atSchema >= 0 ? String(args[atSchema + 1] || '') : null;

class DryRun extends Error {}

async function main() {
  const load = DATA[INSTANCE];
  if (!load) throw new Error(`--instance must be one of: ${Object.keys(DATA).join(', ')}`);
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL (role druid_owner) not configured');
  if (SCHEMA !== null && !/^i_[a-z0-9_]{1,40}$/.test(SCHEMA)) throw new Error('--schema must be i_<name> (instance.json postgres.schema)');

  const data = await load();
  const directory = transformDirectory(demoDirectoryInput(data));
  const extras = WITH_EXTRAS.has(INSTANCE)
    ? demoExtras(data.buildResearchers() as unknown as DemoResearcherRow[], readNetwork(INSTANCE), new Date().toISOString().slice(0, 10))
    : null;
  // « Mon suivi » of the visitor (lib/seed/demoFollowUp.ts): with the extras, after them (the theses).
  const followUp = WITH_EXTRAS.has(INSTANCE)
    ? demoFollowUp(data.buildResearchers() as unknown as DemoFollowUpRow[], new Date().toISOString().slice(0, 10))
    : null;
  const work = transformWork(emptyWorkInput(), directory.rows);
  const report = mergeReport(directory.report, {
    issues: work.issues, source: work.source,
    counts: Object.fromEntries(Object.entries(work.rows).map(([t, r]) => [t, r.length])),
  });
  // Only the missing tables are expected (no Corps_Categorie, no work table in a data file): anything else is a bug.
  const unexpected = report.issues.filter((i) => i.code !== 'table_missing');
  console.log(`[seed_demo] ${APPLY ? 'APPLY' : 'DRY-RUN'} · instance ${INSTANCE} · rows ${JSON.stringify(report.counts)}`);
  if (unexpected.length) {
    console.error(`[seed_demo] ✗ import issues in the data file: ${JSON.stringify(unexpected.slice(0, 5))}`);
    process.exit(1);
  }

  if (SCHEMA && APPLY) {
    await migrateTenantSchema(SCHEMA, { ownerUrl: process.env.DATABASE_URL, log: (l) => console.log(`[seed_demo] ${l}`) });
  }
  const db = createDb({ connectionString: process.env.DATABASE_URL, max: 1 });
  try {
    const counts = await db.transaction().execute(async (trx) => {
      if (SCHEMA) {
        const found = await sql<{ n: number }>`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = ${SCHEMA} AND table_name = 'person'`.execute(trx);
        if (!found.rows[0]?.n) throw new Error(`schema ${SCHEMA} is not migrated (run with --apply to create it)`);
        await sql`SELECT set_config('search_path', ${SCHEMA}, true)`.execute(trx);
      }
      const loaded = {
        ...await loadDirectory(trx, directory.rows, report),
        ...await loadWork(trx, work.rows),
        ...(extras ? await loadDemoExtras(trx, extras) : {}),
        ...(followUp ? await loadDemoFollowUp(trx, followUp) : {}),
      };
      console.log(`[seed_demo] loaded${SCHEMA ? ` in schema ${SCHEMA}` : ''} ${JSON.stringify(loaded)}`);
      if (!APPLY) throw new DryRun();
      return loaded;
    });
    console.log(`[seed_demo] committed (${counts.person} people, ${counts.structure} structures).`);
  } catch (e) {
    if (!(e instanceof DryRun)) throw e;
    console.log('[seed_demo] dry-run: rolled back — rerun with --apply to commit.');
  } finally {
    await db.destroy();
  }
}

main().catch((e) => { console.error('[seed_demo] ✗', e); process.exit(1); });
