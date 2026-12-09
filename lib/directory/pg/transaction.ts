// Top-level transaction of the PostgreSQL commands (pgWriting, the directory commands' `writing`): run again on a
// deadlock, with the audit entries reported once, after the commit.
import type { Transaction } from 'kysely';
import type { DB } from '../../db/schema.gen';
import type { Db } from '../../db/client';
import { transactionWithRetry } from '../../db/core';
import type { CommandContext, WriteAudit } from '../commands';

/**
 * Top-level transaction of a command, run again from the start on a deadlock (lib/db/core.ts, transactionWithRetry).
 * The audit entries of an attempt are held back and reported once it has committed: an aborted attempt wrote nothing,
 * and a write run twice must not be reported twice.
 */
export const commandTransaction = async <T>(db: Db, ctx: CommandContext, run: (trx: Transaction<DB>) => Promise<T>): Promise<T> => {
  const report = ctx.audit;
  let entries: WriteAudit[] = [];
  ctx.audit = (entry) => { entries.push(entry); };
  try {
    const out = await transactionWithRetry(db, run, { onRetry: () => { entries = []; } });
    for (const entry of entries) report(entry);
    return out;
  } finally {
    ctx.audit = report;
  }
};
