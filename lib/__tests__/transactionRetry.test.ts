import { describe, expect, it } from 'vitest';
import { TRANSACTION_ATTEMPTS, isRetryableTransactionError, transactionWithRetry } from '../db/core';
import { commandTransaction } from '../directory/pg/transaction';
import { computeLdapCandidatesDiffFrom, ldapCandidatePatches } from '../directory/ldap';
import { fuzzyDateEncoderFor } from '../directory/annuaireWrite';
import type { WriteAudit } from '../directory/commands';

/** Database stub: each `execute` runs `fn` with a fake transaction, failing first with the given errors. */
const stubDb = (failures: unknown[]) => {
  let calls = 0;
  const db = {
    transaction: () => ({
      execute: async (fn: (trx: any) => Promise<any>) => {
        calls++;
        const out = await fn({});
        const failure = failures.shift();
        if (failure) throw failure;
        return out;
      },
    }),
  };
  return { db: db as any, calls: () => calls };
};
const deadlock = Object.assign(new Error('deadlock detected'), { code: '40P01' });
const noWait = { wait: () => 0 };

describe('transaction run again on a deadlock', () => {
  it('recognizes deadlocks and serialization failures only', () => {
    expect(isRetryableTransactionError(deadlock)).toBe(true);
    expect(isRetryableTransactionError({ code: '40001' })).toBe(true);
    expect(isRetryableTransactionError({ code: '23505' })).toBe(false);
    expect(isRetryableTransactionError(null)).toBe(false);
  });

  it('runs the transaction again after a deadlock and returns its result', async () => {
    const { db, calls } = stubDb([deadlock]);
    await expect(transactionWithRetry(db, async () => 'ok', noWait)).resolves.toBe('ok');
    expect(calls()).toBe(2);
  });

  it('gives up after the last attempt, and at once on another error', async () => {
    const stubbed = stubDb(Array(TRANSACTION_ATTEMPTS).fill(deadlock));
    await expect(transactionWithRetry(stubbed.db, async () => 'ok', noWait)).rejects.toBe(deadlock);
    expect(stubbed.calls()).toBe(TRANSACTION_ATTEMPTS);
    const unique = { code: '23505' };
    const other = stubDb([unique]);
    await expect(transactionWithRetry(other.db, async () => 'ok', noWait)).rejects.toBe(unique);
    expect(other.calls()).toBe(1);
  });

  it('reports the audit entries of the committed attempt once, none of an aborted command', async () => {
    const reported: WriteAudit[] = [];
    const ctx = { scope: { all: true, labAnchors: [] }, audit: (e: WriteAudit) => { reported.push(e); } };
    const entry: WriteAudit = { table: 'Annuaire', kind: 'update', rows: [1], count: 1 };
    const { db } = stubDb([deadlock]);
    await commandTransaction(db, ctx, async () => { ctx.audit(entry); return 1; });
    expect(reported).toEqual([entry]);
    const failing = stubDb(Array(TRANSACTION_ATTEMPTS).fill(deadlock));
    await expect(commandTransaction(failing.db, ctx, async () => { ctx.audit(entry); })).rejects.toBe(deadlock);
    expect(reported).toHaveLength(1);
  });
});

describe('LDAP candidates: uid already carried', () => {
  const records = [
    { id: 10, fields: { uid_dyna: 'dupont-a', LABO: 'LAB1', Nom: 'Dupont', Prenom: 'A.' } },
    { id: 20, fields: { uid_dyna: '', LABO: 'LAB2', Nom: 'Dupont', Prenom: 'Alice' } },
  ] as any;
  const proposal = { gristRowId: 20, nom: 'Dupont', prenom: 'Alice', email: '', labo: 'LAB2', matchedBy: 'email', ldap: { uid: 'Dupont-A' } };
  const encode = fuzzyDateEncoderFor(null);

  it('lab guard (Grist): a row of another lab does not make a duplicate', () => {
    expect(computeLdapCandidatesDiffFrom({ proposals: [proposal] }, records).proposals[0].duplicateOf).toBeUndefined();
  });

  it('person guard (PostgreSQL): the holder in another lab is flagged and the attachment skipped', () => {
    const [p] = computeLdapCandidatesDiffFrom({ proposals: [proposal] }, records, 'person').proposals;
    expect(p.duplicateOf).toEqual({ gristRowId: 10, name: 'DUPONT A.', labo: 'LAB1' });
    const out = ldapCandidatePatches([{ gristRowId: 20, email: '', ldap: { uid: 'Dupont-A' } }] as any, records, '2026-12-09', encode, 'person');
    expect(out.patches).toEqual([]);
    expect(out.skippedDuplicates).toEqual([{ gristRowId: 20, uid: 'Dupont-A', existingRowId: 10 }]);
  });
});
