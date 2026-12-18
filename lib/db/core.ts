// PostgreSQL access of Druid without the driver import (docs/decisions/0001-postgresql-seul-stockage.md:
// Kysely for the queries, plain SQL migrations run by dbmate in db/migrations). `createDbWith` takes node-postgres as
// an argument: the server (lib/db/client.ts) passes the package, the Cloudflare Pages Functions pass the bundle of
// functions/_generated/pg.js (scripts/functions_pg_bundle.cjs). The row types (schema.gen.ts) are generated from the
// migrated schema by `npm run db:types`; the CI checks they are up to date.
import { Kysely, PostgresDialect, sql, Transaction } from 'kysely';
import type pg from 'pg';
import type { DB } from './schema.gen';
import { isRetryableTransactionError } from './retryable.ts';
import type { AuditOrigin } from '../auditOrigin';

export type { DB };
export type Db = Kysely<DB>;
/** What `createDbWith` needs from node-postgres. */
type PgDriver = Pick<typeof pg, 'Pool' | 'types'>;

// `date` columns stay 'YYYY-MM-DD' strings (no JavaScript Date at local midnight): same choice as the generated types.
const DATE_OID = 1082;

export interface DbOptions {
  connectionString: string;
  /** Pool size: the database is small and shared with the jobs. */
  max?: number;
  /** A job: its process may end while idle connections remain (they no longer keep it alive). */
  allowExitOnIdle?: boolean;
  /**
   * PostgreSQL schema holding the tables (multi-tenant deployment, docs/domaines/saas.md: one
   * schema per tenant). Every query names its tables `<schema>.<table>` (Kysely withSchema): no `search_path` to set,
   * which a pooled connection (Hyperdrive) would not keep anyway. Absent = the default search path (`public`).
   */
  schema?: string;
}

/**
 * node-postgres options of a connection string, with the meaning libpq gives to `sslmode`: `require` (and `prefer`) =
 * TLS without verification of the server certificate (a managed database with a self-signed certificate, Clever Cloud),
 * `disable` = no TLS; the verifying modes, a `sslrootcert` or an explicit `uselibpqcompat` are left to the driver. pg 8
 * reads `require` as `verify-full` (and pg 9 will change it again), so the parameter is taken out of the string and
 * `ssl` set explicitly. The same string goes untouched to dbmate (lib/pq), which already follows libpq.
 */
export const pgConnectionOptions = (connectionString: string): { connectionString: string; ssl?: false | { rejectUnauthorized: false } } => {
  const m = /[?&]sslmode=([^&#]*)/.exec(connectionString);
  if (!m || /[?&](sslrootcert|uselibpqcompat)=/.test(connectionString)) return { connectionString };
  const mode = decodeURIComponent(m[1]);
  if (mode !== 'require' && mode !== 'prefer' && mode !== 'disable') return { connectionString };
  const stripped = connectionString.replace(m[0], m[0].startsWith('?') ? '?' : '').replace('?&', '?').replace(/[?&]$/, '');
  return { connectionString: stripped, ssl: mode === 'disable' ? false : { rejectUnauthorized: false } };
};

export const createDbWith = <T = DB>(driver: PgDriver, { connectionString, max = 5, allowExitOnIdle = false, schema }: DbOptions): Kysely<T> => {
  const getTypeParser = (oid: number, format?: any) => (oid === DATE_OID ? (v: string) => v : driver.types.getTypeParser(oid, format));
  const db = new Kysely<T>({
    dialect: new PostgresDialect({ pool: new driver.Pool({ ...pgConnectionOptions(connectionString), max, allowExitOnIdle, types: { getTypeParser } }) }),
  });
  return schema ? db.withSchema(schema) : db;
};

/**
 * Names the author (`druid.actor`) and the origin (`druid.origin`, e.g. the page assistant) of the writes of the current
 * transaction, which the audit_row trigger copies into audit_log. Both are set each time: a savepoint of a shared
 * transaction never inherits the origin of a previous command.
 */
export const setAuditAuthor = async (trx: Kysely<DB> | Transaction<DB>, actor: string, origin?: AuditOrigin): Promise<void> => {
  await sql`SELECT set_config('druid.actor', ${actor}, true), set_config('druid.origin', ${origin ?? ''}, true)`.execute(trx);
};

/**
 * Runs `fn` in a transaction whose writes the audit log attributes to `actor` (Keycloak / Access user, or the name of
 * a job) and to `origin` when given: the audit_row trigger reads them, set for this transaction only.
 */
export const withActor = <T>(db: Db, actor: string, fn: (trx: Transaction<DB>) => Promise<T>, origin?: AuditOrigin): Promise<T> =>
  db.transaction().execute(async (trx) => {
    await setAuditAuthor(trx, actor, origin);
    return fn(trx);
  });

export { isRetryableTransactionError };

/** Attempts of `transactionWithRetry`: the first run and two more. */
export const TRANSACTION_ATTEMPTS = 3;

export interface RetryOptions {
  attempts?: number;
  /** Pause before the attempt after `attempt` (ms): short, with jitter so that the two sides do not collide again. */
  wait?: (attempt: number) => number;
  /** Called before each new attempt: `fn` resets there what it keeps outside the transaction (audit entries…). */
  onRetry?: (err: unknown, attempt: number) => void;
}

/**
 * Runs `fn` in a transaction and runs it again from the start when PostgreSQL aborts it on a deadlock or a
 * serialization failure (`TRANSACTION_ATTEMPTS` in all). Two writes that lock the same people in a different order (an
 * LDAP apply during the storage of the LDAP values after a sync, 2026-12-09) no longer end in an error: the aborted
 * one waits and goes through once the other has committed. `fn` must leave no trace outside the transaction, or
 * reset it in `onRetry`.
 */
export const transactionWithRetry = async <T>(db: Db, fn: (trx: Transaction<DB>) => Promise<T>,
  { attempts = TRANSACTION_ATTEMPTS, wait = (attempt) => 100 * attempt + Math.floor(Math.random() * 200), onRetry }: RetryOptions = {}): Promise<T> => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.transaction().execute(fn);
    } catch (err) {
      if (attempt >= attempts || !isRetryableTransactionError(err)) throw err;
      onRetry?.(err, attempt);
      await new Promise((resolve) => setTimeout(resolve, wait(attempt)));
    }
  }
};
