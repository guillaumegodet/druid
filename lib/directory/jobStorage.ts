// Storage of the Node jobs and scripts (druid-internal docs/plan-migration-postgresql.md, lot 3): the same repository and
// domain commands as the API, on the PostgreSQL database of the instance (DRUID_DATABASE_URL, role druid_app). The
// JavaScript jobs take it from the server bundle (scripts/lib/storage.cjs → server-api.cjs), the TypeScript scripts
// import it directly (bundled by esbuild). The Grist storage was removed in lot 2 of docs/plan-retrait-grist.md.
import { createDb, type Db } from '../db/client';
import type { CommandContext, DirectoryCommands, DirectoryRepository, TableClient } from './ports';
import { createPgDirectoryRepository } from './pg/repository';
import { createPgDirectoryCommands } from './pg/commands';
import { createPgTableClient } from './pg/tableClient';

/**
 * Checks the storage settings of the environment: DRUID_DATABASE_URL is required. DRUID_STORAGE, from the time a Grist
 * storage existed, may still say `postgres`; any other value is refused rather than ignored.
 */
export const checkStorageEnv = (env: Record<string, string | undefined>): void => {
  const kind = String(env.DRUID_STORAGE || 'postgres').trim().toLowerCase();
  if (kind !== 'postgres') throw new Error(`DRUID_STORAGE=${kind}: the directory is stored in PostgreSQL only (Grist storage removed)`);
  if (!env.DRUID_DATABASE_URL) throw new Error('The directory storage needs DRUID_DATABASE_URL');
};
/** One pool per process and database. */
const pools = new Map<string, Db>();
export const databaseFromEnv = (env: Record<string, string | undefined>, max = 4, allowExitOnIdle = true): Db => {
  const url = env.DRUID_DATABASE_URL!;
  // DRUID_DATABASE_SCHEMA: the schema of a tenant of a multi-tenant deployment (druid-internal docs/plan-druid-saas.md,
  // lot 3 b — the runner sets it for the alignment scripts); unset = the public schema (Nantes).
  const schema = String(env.DRUID_DATABASE_SCHEMA || '').trim() || undefined;
  const key = `${url}#${schema || ''}`;
  if (!pools.has(key)) pools.set(key, createDb({ connectionString: url, max, allowExitOnIdle, schema }));
  return pools.get(key)!;
};
/** Closes the pools (end of a job, so that the process can exit). */
export const closeDatabases = async () => {
  for (const db of pools.values()) await db.destroy();
  pools.clear();
};

/**
 * Tables of the directory for the jobs: the migrated tables seen as the former Grist document
 * (lib/directory/pg/tableClient.ts), writes audited under the job's name.
 */
export const tablesFromEnv = (env: Record<string, string | undefined>, userAgent = 'Druid-CRISalid-jobs/1.0'): TableClient => {
  checkStorageEnv(env);
  return createPgTableClient({ db: databaseFromEnv(env), actor: `job:${userAgent}` });
};

export interface JobStorage {
  /** Tables of the directory (the PostgreSQL table view). */
  grist: TableClient;
  repository: DirectoryRepository;
  commands: DirectoryCommands;
}

export const jobStorageFromEnv = (env: Record<string, string | undefined>, userAgent?: string): JobStorage => {
  checkStorageEnv(env);
  const db = databaseFromEnv(env);
  const repository = createPgDirectoryRepository({ db });
  return { grist: tablesFromEnv(env, userAgent), repository, commands: createPgDirectoryCommands({ db, repository }) };
};

/**
 * Command context of a job: institution right (a job is run by an administrator on the server); the scripts print
 * their own report of what they wrote, `onWrite` lets them count the writes.
 */
export const jobContext = (onWrite: CommandContext['audit'] = () => {}, actor = 'job'): CommandContext => ({
  scope: { all: true, labAnchors: [] },
  actor,
  audit: onWrite,
});
