// Follow-up portfolio in PostgreSQL (lib/labFollowers.ts): naming and withdrawal, the labs of a login with their roles,
// the list with the person's name, the labs with their current staff and correspondents. Needs DATABASE_URL_APP:
// run by the « database » CI job and `npm run test:db`. Rolled back. Fictitious names.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { sql, Transaction } from 'kysely';
import { createDb, type DB } from '../db/client';
import { createLabFollowerStore } from '../labFollowers';

const url = process.env.DATABASE_URL_APP;
const db = url ? createDb({ connectionString: url, max: 1 }) : null;
afterAll(async () => { await db?.destroy(); });
vi.setConfig({ testTimeout: 30000 });

class Rollback extends Error {}
const inRollback = async (fn: (trx: Transaction<DB>) => Promise<void>) => {
  await expect(db!.transaction().execute(async (trx) => {
    await sql`SELECT pg_advisory_xact_lock(726109)`.execute(trx);
    await fn(trx);
    throw new Rollback();
  })).rejects.toBeInstanceOf(Rollback);
};

describe.skipIf(!url)('follow-up portfolio (PostgreSQL)', () => {
  it('names, lists and withdraws the correspondents of the labs', async () => {
    await inRollback(async (trx) => {
      const store = createLabFollowerStore(trx as never);
      const [alpha, beta] = await trx.insertInto('structure')
        .values([{ local_id: 'TEST-FA', acronym: 'TFALPHA', name: 'Test lab alpha', level: '2' }, { local_id: 'TEST-FB', acronym: 'TFBETA', name: 'Test lab beta', level: '2' }])
        .returning('id').execute();
      const ana = await trx.insertInto('person').values({ uid: 'Test-Rivet', first_name: 'Ana', last_name: 'Rivet' }).returning('id').executeTakeFirstOrThrow();
      const ben = await trx.insertInto('person').values({ uid: 'test-losier', first_name: 'Ben', last_name: 'Losier' }).returning('id').executeTakeFirstOrThrow();
      await trx.insertInto('membership').values([
        { person_id: ana.id, structure_id: alpha.id },
        { person_id: ben.id, structure_id: alpha.id, end_date: '2001' },
        { person_id: ben.id, structure_id: beta.id },
      ]).execute();

      // The login is stored in lower case; naming twice is harmless.
      expect(await store.add({ username: ' TEST-RIVET ', structureId: alpha.id, role: 'management', addedBy: 'test-admin' })).toBe(true);
      expect(await store.add({ username: 'test-rivet', structureId: alpha.id, role: 'management', addedBy: 'test-admin' })).toBe(false);
      await store.add({ username: 'test-rivet', structureId: alpha.id, role: 'identifiers', addedBy: 'test-admin' });
      await store.add({ username: 'test-rivet', structureId: beta.id, role: 'identifiers', addedBy: 'test-admin' });
      await store.add({ username: 'test-nobody', structureId: beta.id, role: 'management', addedBy: 'test-admin' });

      expect(await store.ofUser('Test-Rivet')).toEqual([
        { structureId: Number(alpha.id), lab: 'TFALPHA', name: 'Test lab alpha', roles: ['management', 'identifiers'] },
        { structureId: Number(beta.id), lab: 'TFBETA', name: 'Test lab beta', roles: ['identifiers'] },
      ]);
      expect(await store.ofUser('test-losier')).toEqual([]);
      expect(await store.ofUser('not a login!')).toEqual([]);

      const rows = (await store.list()).filter((r) => r.username.startsWith('test-'));
      expect(rows.map((r) => [r.username, r.personName, r.lab, r.role, r.addedBy])).toEqual([
        ['test-nobody', null, 'TFBETA', 'management', 'test-admin'],
        ['test-rivet', 'Ana Rivet', 'TFALPHA', 'identifiers', 'test-admin'],
        ['test-rivet', 'Ana Rivet', 'TFALPHA', 'management', 'test-admin'],
        ['test-rivet', 'Ana Rivet', 'TFBETA', 'identifiers', 'test-admin'],
      ]);
      expect(rows[0].addedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

      // Current staff only (Ben left alpha in 2001).
      const labs = (await store.labs()).filter((l) => l.lab.startsWith('TF'));
      expect(labs).toEqual([
        { structureId: Number(alpha.id), lab: 'TFALPHA', name: 'Test lab alpha', members: 1, followers: { management: ['test-rivet'], identifiers: ['test-rivet'] } },
        { structureId: Number(beta.id), lab: 'TFBETA', name: 'Test lab beta', members: 1, followers: { management: ['test-nobody'], identifiers: ['test-rivet'] } },
      ]);

      expect(await store.remove({ username: 'test-rivet', structureId: alpha.id, role: 'management' })).toBe(true);
      expect(await store.remove({ username: 'test-rivet', structureId: alpha.id, role: 'management' })).toBe(false);
      expect((await store.ofUser('test-rivet'))[0].roles).toEqual(['identifiers']);
    });
  });

  it('refuses an invalid login, role or structure', async () => {
    await inRollback(async (trx) => {
      const store = createLabFollowerStore(trx as never);
      const lab = await trx.insertInto('structure').values({ local_id: 'TEST-FC', acronym: 'TFGAMMA' }).returning('id').executeTakeFirstOrThrow();
      await expect(store.add({ username: '', structureId: lab.id, role: 'management', addedBy: 'a' })).rejects.toMatchObject({ status: 400, message: 'Invalid username' });
      await expect(store.add({ username: 'test-x', structureId: lab.id, role: 'central', addedBy: 'a' })).rejects.toMatchObject({ status: 400, message: 'Invalid role' });
      await expect(store.add({ username: 'test-x', structureId: 'S-1', role: 'management', addedBy: 'a' })).rejects.toMatchObject({ status: 400, message: 'Invalid structure' });
      await expect(store.add({ username: 'test-x', structureId: 999999999, role: 'management', addedBy: 'a' })).rejects.toMatchObject({ status: 404, message: 'Unknown structure' });
    });
  });
});
