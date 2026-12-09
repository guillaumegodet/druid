// Storage client of the Node jobs and scripts (docs/decisions/0001-postgresql-seul-stockage.md): the PostgreSQL
// directory of the domain API, taken from the server bundle (server-api.cjs, built by `npm run build:server` and
// shipped in the image). One door to the directory for the sync scripts, the scheduled jobs and the server routes.
const path = require('path');

let lib = null;
const load = () => {
  if (!lib) {
    try {
      lib = require(path.join(__dirname, '../../server-api.cjs'));
    } catch (err) {
      throw new Error(`server-api.cjs unavailable (run \`npm run build:server\`): ${err.message}`);
    }
  }
  return lib;
};

/**
 * Tables of the directory, configured from the environment (DRUID_DATABASE_URL): the migrated tables seen as the
 * former Grist document (lib/directory/pg/tableClient.ts) — records(table, filter?), tableIds(), columns(table),
 * addRecords, updateRecords, deleteRecords, addColumns, updateColumns, addTables, sql. Built on each call (the
 * PostgreSQL pool is shared by the process). The name stays until a later step of
 * the Grist removal (docs/decisions/0001-postgresql-seul-stockage.md).
 */
const grist = (userAgent) => load().tablesFromEnv(process.env, userAgent);
/** Closes the PostgreSQL pool (end of a job). */
const close = () => load().closeDatabases();
/** Repository and domain commands (lib/directory/jobStorage.ts), with the command context of a job. */
const jobStorage = (userAgent) => load().jobStorageFromEnv(process.env, userAgent);
const jobContext = (onWrite) => load().jobContext(onWrite);
module.exports = { grist, close, jobStorage, jobContext };
