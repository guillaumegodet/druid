// Summary of « Mon suivi » in PostgreSQL (lib/followUpSummary.ts): open tasks per family and lab, for the viewer's
// roles only; tasks, alignment decisions and confirmations settled over 30 days; alignment and arrivals counted once
// and kept. The directory, the alignment diff and the LDAP are stubs. Needs DATABASE_URL_APP: run by the « database »
// CI job and `npm run test:db`. Rolled back. Fictitious names.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { sql, Transaction } from 'kysely';
import { createDb, type DB } from '../db/client';
import { Presence, StructureLevel } from '../../types';
import { createFollowUpSummary } from '../followUpSummary';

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

describe.skipIf(!url)('summary of the follow-up (PostgreSQL)', () => {
  it('counts the actions and what was settled, per lab and for the roles held', async () => {
    await inRollback(async (trx) => {
      const lab = await trx.insertInto('structure').values({ local_id: 'TEST-SUM', acronym: 'TSUMLAB', level: '2' }).returning('id').executeTakeFirstOrThrow();
      const ana = await trx.insertInto('person').values({ uid: 'test-sum-ana', last_name: 'Rivet' }).returning('id').executeTakeFirstOrThrow();
      await trx.insertInto('membership').values({ person_id: ana.id, structure_id: lab.id, confirmed_on: new Date().toISOString().slice(0, 10), confirmed_source: 'test' } as never).execute();
      const recent = new Date(Date.now() - 3 * 24 * 3600 * 1000);
      const old = new Date(Date.now() - 90 * 24 * 3600 * 1000);
      await trx.insertInto('task').values([
        { type: 'rh_depart', title: 't', lab: 'TSUMLAB' },
        { type: 'rh_retraite', title: 't', lab: 'tsumlab', status: 'en_cours' },
        { type: 'orcid_deux_ids', title: 't', lab: 'TSUMLAB' },
        { type: 'idref_fusionner', title: 't', lab: 'TSUMLAB' }, // central team
        { type: 'rh_depart', title: 't', lab: 'TSUMLAB', status: 'fait', done_at: recent },
        { type: 'rh_depart', title: 't', lab: 'TSUMLAB', status: 'resolue_auto', done_at: recent },
        { type: 'rh_depart', title: 't', lab: 'TSUMLAB', status: 'fait', done_at: old },
      ] as never).execute();
      await trx.insertInto('alignment_candidate').values({ person_id: ana.id, source: 'hal', candidate_id: 'test-1', decision: 'Rejeté', decided_at: recent } as never).execute();

      const unifiedDiff = vi.fn(async (_s: unknown, mode: string) => ({ rows: mode === 'search' ? [{ id: 'G-1', labo: 'TSUMLAB', sources: { orcid: { status: 'strong' } } }] : [] }));
      const ldapArrivals = vi.fn(async () => [{ uid: 'test-sum-new', categorie: 'TITULAIRE', affectationPrincipale: 'TEST-SUM', affectationCodes: [] }]);
      const people = [{ gristRowId: 1, uid: 'test-sum-ana', presence: Presence.PRESENT, affiliations: [{ structureName: 'TSUMLAB', startDate: '2010' }] }];
      let stamp = 'stamp-1';
      const store = createFollowUpSummary({
        db: trx as never,
        repository: {
          people: async () => ({ items: people as never, updatedAt: '' }),
          structures: async () => ({ items: [{ acronym: 'TSUMLAB', level: StructureLevel.ENTITE, localId: 'TEST-SUM' }] as never, updatedAt: '' }),
        },
        align: { unifiedDiff: unifiedDiff as never },
        alignStamp: () => stamp,
        ldapArrivals,
      });

      const both = await store.summary([{ lab: 'TSUMLAB', structureId: Number(lab.id), name: null, roles: ['management', 'identifiers'] }]);
      expect(both.labs[0].actions).toEqual({ departures: 2, contact: 1, proposed: 1, review: 0, arrivals: 1 });
      expect(both.labs[0].memberships).toEqual({ current: 1, notConfirmed: 1, toReconfirm: 0, recentNotConfirmed: 0 });
      expect(both.labs[0].settled).toEqual({ tasks: 1, tasksAuto: 1, alignment: 1, confirmations: 1 });
      expect(both.alignmentAt).toMatch(/^\d{4}-/);
      expect(both.arrivalsSince).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      // A management correspondent: no identifier family, no alignment count.
      const management = await store.summary([{ lab: 'TSUMLAB', structureId: Number(lab.id), name: null, roles: ['management'] }]);
      expect(management.labs[0].actions).toEqual({ departures: 2, arrivals: 1 });
      expect(management.labs[0].settled).toEqual({ tasks: 1, tasksAuto: 1, alignment: 0, confirmations: 1 });

      // An identifiers correspondent: no management family, no membership gauge.
      const identifiers = await store.summary([{ lab: 'TSUMLAB', structureId: Number(lab.id), name: null, roles: ['identifiers'] }]);
      expect(identifiers.labs[0].actions).toEqual({ contact: 1, proposed: 1, review: 0 });
      expect(identifiers.labs[0].memberships).toBeUndefined();
      expect(identifiers.labs[0].settled).toEqual({ tasks: 0, tasksAuto: 0, alignment: 1, confirmations: 0 });

      // Alignment and LDAP read once: the caches and the directory did not change.
      expect(unifiedDiff).toHaveBeenCalledTimes(2);
      expect(ldapArrivals).toHaveBeenCalledTimes(1);

      // A new alignment cache: the previous count is served while a new one runs in the background.
      stamp = 'stamp-2';
      const stale = await store.summary([{ lab: 'TSUMLAB', structureId: Number(lab.id), name: null, roles: ['identifiers'] }]);
      expect(stale.alignmentAt).toBe(both.alignmentAt);
      await vi.waitFor(() => expect(unifiedDiff).toHaveBeenCalledTimes(4));
    });
  });
});
