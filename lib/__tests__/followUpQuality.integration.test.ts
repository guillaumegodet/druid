// « Mon suivi » quality commands (lib/directory/pg/followUpQuality.ts): indicators within the scope, batch confirmation of
// the proposals, « unknown » answers. Needs DATABASE_URL (druid_owner); run by the « database » CI job and
// `npm run test:db`. Rolled back: nothing is left in the database.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { sql } from 'kysely';
import { createDb } from '../db/client';
import type { CommandContext, DirectoryScope } from '../directory/ports';
import { createPgDirectoryCommands } from '../directory/pg/commands';
import { createPgDirectoryRepository } from '../directory/pg/repository';
import { createPgTableClient } from '../directory/pg/tableClient';
import { transformDirectory } from '../seed/directory';
import { loadDirectory } from '../seed/load';
import { gristDirectoryFixture } from './fixtures/gristDirectory';

const url = process.env.DATABASE_URL;
const db = url ? createDb({ connectionString: url, max: 1 }) : null;
afterAll(async () => { await db?.destroy(); });
vi.setConfig({ testTimeout: 60000 });
class Rollback extends Error {}

const ALL: DirectoryScope = { all: true, labAnchors: [] };
const ctxOf = (scope: DirectoryScope = ALL, audits: unknown[] = []): CommandContext =>
  ({ scope, actor: 'alice', audit: (e) => audits.push(e) });
const lab = (anchor: string) => ctxOf({ all: false, labAnchors: [anchor] });
const attempt = (p: Promise<unknown>) => p.then((r) => r ?? 'ok', (e) => `${e.status} ${e.message}`);

describe.skipIf(!url)('« Mon suivi » quality commands', () => {
  it('proposes, confirms in one go, and records the « unknown » answers, within the lab right', async () => {
    const directory = transformDirectory(gristDirectoryFixture());
    const got: Record<string, unknown> = {};
    await expect(db!.transaction().execute(async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      await loadDirectory(trx, directory.rows, directory.report);
      const repo = createPgDirectoryRepository({ db: trx });
      const commands = createPgDirectoryCommands({ db: trx, repository: repo, today: () => '2026-12-11' });
      const create = async (uid: string, contractType: string, employmentStart: string, membershipStart: string) => (await commands.createPerson({
        uid, lastName: uid, firstName: 'Test', affiliations: [{ structureName: 'LAB2', isPrimary: true, startDate: membershipStart }],
        employment: { contractType, startDate: employmentStart }, identifiers: {}, socials: {}, profiles: {},
        validation: { validated: false, validationScope: [] },
      } as any, ctxOf())).recordId;
      const tenured = await create('q-tenured', 'TITULAIRE', '2023-02-01', '2023');
      const phd = await create('q-phd', 'DOCTORANT', '2025-10-01', '');
      const mine = new Set([tenured, phd]);
      got.ids = { tenured, phd };
      const quality = async () => {
        const [q] = await commands.followUpQuality(['LAB2'], ctxOf());
        const pick = (field: 'membership_type' | 'arrival_date') => (q.indicators[field]!.proposals ?? [])
          .map((p) => ({ group: p.group, ids: p.items.map((i) => i.membershipId).filter((id) => mine.has(id)).sort() }))
          .filter((p) => p.ids.length);
        return { type: pick('membership_type'), arrival: pick('arrival_date'), unknownArrival: q.indicators.arrival_date!.unknown };
      };
      got.before = await quality();

      // Lab right: its own lab only, for reading and writing.
      got.otherLab = [
        await attempt(commands.followUpQuality(['LAB2'], lab('lab1'))),
        await attempt(commands.confirmFollowUpProposals({ field: 'membership_type', group: 'tenured', membershipIds: [tenured] }, lab('lab1'))),
        await attempt(commands.setMembershipUnknown({ field: 'team', membershipIds: [tenured], unknown: true }, lab('lab1'))),
      ];

      // The PhD student is not in the « tenured » group: skipped, not written.
      const audits: any[] = [];
      got.confirmType = await commands.confirmFollowUpProposals({ field: 'membership_type', group: 'tenured', membershipIds: [tenured, phd] }, ctxOf(ALL, audits));
      got.confirmArrival = await commands.confirmFollowUpProposals({ field: 'arrival_date', group: 'employment_start', membershipIds: [tenured, phd] }, lab('lab2'));
      got.again = await commands.confirmFollowUpProposals({ field: 'membership_type', group: 'tenured', membershipIds: [tenured] }, ctxOf());
      got.rows = await trx.selectFrom('membership').select(['id', 'type', 'start_date']).where('id', 'in', [String(tenured), String(phd)]).orderBy('id').execute()
        .then((rows) => rows.map((r) => `${r.type ?? ''}|${r.start_date ?? ''}`));
      got.audit = audits.map((a) => ({ rows: a.rows, fields: a.fields }));

      got.unknown = [
        await commands.setMembershipUnknown({ field: 'team', membershipIds: [phd], unknown: true }, lab('lab2')),
        await commands.setMembershipUnknown({ field: 'team', membershipIds: [phd], unknown: true }, lab('lab2')),
      ];
      got.unknownRow = await trx.selectFrom('membership_unknown').select(['field', 'set_by']).where('membership_id', '=', String(phd)).execute();
      got.unknownAudited = Number((await trx.selectFrom('audit_log').select((eb) => eb.fn.countAll().as('n'))
        .where('table_name', '=', 'membership_unknown').where('actor', '=', 'alice').executeTakeFirstOrThrow()).n);
      // The jobs' view (scripts/sync_tasks.cjs): creation day and « unknown » answers of each membership.
      const follow = await createPgTableClient({ db: trx }).records('Appartenances_suivi', { id: [phd] });
      got.followUp = follow.map((r) => ({ id: r.id, unknown: r.fields.unknown, created: /^\d{4}-\d{2}-\d{2}$/.test(r.fields.created_on) }));
      got.withdrawn = await commands.setMembershipUnknown({ field: 'team', membershipIds: [phd], unknown: false }, ctxOf());
      got.after = await quality();
      throw new Rollback();
    })).rejects.toBeInstanceOf(Rollback);

    const { tenured, phd } = got.ids as { tenured: number; phd: number };
    expect(got).toEqual({
      ids: got.ids,
      before: {
        type: [{ group: 'tenured', ids: [tenured] }, { group: 'phd_student', ids: [phd] }],
        arrival: [{ group: 'employment_start', ids: [tenured, phd].sort() }],
        unknownArrival: 0,
      },
      otherLab: ['403 Forbidden', '403 Rows outside scope or unknown: Annuaire', '403 Rows outside scope or unknown: Annuaire'],
      confirmType: { updated: 1, skipped: 1 },
      confirmArrival: { updated: 2, skipped: 0 },
      again: { updated: 0, skipped: 1 },
      rows: ['stat_mmb|2023-02-01', '|2025-10-01'],
      audit: [{ rows: [tenured], fields: ['membership_type'] }],
      unknown: [{ updated: 1 }, { updated: 0 }],
      unknownRow: [{ field: 'team', set_by: 'alice' }],
      unknownAudited: 1,
      followUp: [{ id: phd, unknown: 'team', created: true }],
      withdrawn: { updated: 1 },
      after: { type: [{ group: 'phd_student', ids: [phd] }], arrival: [], unknownArrival: 0 },
    });
  });

  it('completes one membership of a new arrival: type, arrival date, team of its lab, « unknown » answers', async () => {
    const directory = transformDirectory(gristDirectoryFixture());
    const got: Record<string, unknown> = {};
    await expect(db!.transaction().execute(async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      await loadDirectory(trx, directory.rows, directory.report);
      const repo = createPgDirectoryRepository({ db: trx });
      const commands = createPgDirectoryCommands({ db: trx, repository: repo, today: () => '2026-12-12' });
      const id = (await commands.createPerson({
        uid: 'q-arrival', lastName: 'Arrival', firstName: 'Test', affiliations: [{ structureName: 'LAB2', isPrimary: true, startDate: '' }],
        employment: {}, identifiers: {}, socials: {}, profiles: {}, validation: { validated: false, validationScope: [] },
      } as any, ctxOf())).recordId;
      got.id = id;
      const complete = (input: Record<string, unknown>, ctx = lab('lab2')) => attempt(commands.completeMembership({ membershipId: id, ...input } as any, ctx));
      got.refused = [
        await complete({ membershipType: 'stat_mmb' }, lab('lab1')),
        await complete({ membershipType: 'chief' }),
        await complete({ arrivalDate: 'demain' }),
        await complete({ team: 'NOPE' }),
        await complete({ team: 'TEAMA', unknown: ['team'] }),
        await complete({}),
      ];
      // The table entry lists the membership while a field is missing, no more once completed or answered « unknown »;
      // a lab outside the scope is refused.
      const missing = async (field: string, ctx = lab('lab2')) => attempt(commands.followUpMissing({ lab: 'LAB2', field } as any, ctx)
        .then((items) => items.filter((x) => x.membershipId === id).length));
      got.missingBefore = [await missing('membership_type'), await missing('arrival_date'), await missing('team')];
      const audits: any[] = [];
      got.first = await complete({ membershipType: 'assoc_mmb', team: 'TEAMA', unknown: ['arrival_date'] }, ctxOf(ALL, audits));
      const state = async () => {
        const m = await trx.selectFrom('membership').select(['type', 'start_date', 'team_labels']).where('id', '=', String(id)).executeTakeFirstOrThrow();
        const teams = await trx.selectFrom('membership_team').innerJoin('structure', 'structure.id', 'membership_team.team_structure_id')
          .select('structure.local_id').where('membership_id', '=', String(id)).execute();
        const unknown = await trx.selectFrom('membership_unknown').select('field').where('membership_id', '=', String(id)).orderBy('field').execute();
        return { type: m.type, start: m.start_date ?? '', teams: teams.map((t) => t.local_id), unknown: unknown.map((u) => u.field) };
      };
      got.afterFirst = await state();
      got.missing = [
        await missing('membership_type'), await missing('arrival_date'), await missing('team'),
        await missing('team', lab('lab1')), await missing('employer'),
      ];
      got.second = await complete({ arrivalDate: '2024-9' });
      got.missingAfter = await missing('arrival_date');
      got.afterSecond = await state();
      got.audit = audits.map((a) => ({ rows: a.rows, fields: a.fields }));
      throw new Rollback();
    })).rejects.toBeInstanceOf(Rollback);

    expect(got).toEqual({
      id: got.id,
      refused: [
        '403 Rows outside scope or unknown: Annuaire', '400 Invalid membership type', '400 Invalid date', '400 Unknown team',
        '400 Invalid answer', '400 Nothing to update',
      ],
      first: { updated: 1 },
      afterFirst: { type: 'assoc_mmb', start: '', teams: ['U-LAB2-TEAMA'], unknown: ['arrival_date'] },
      missingBefore: [1, 1, 1],
      missing: [0, 0, 0, '403 Forbidden', '400 Invalid field'],
      second: { updated: 1 },
      missingAfter: 0,
      afterSecond: { type: 'assoc_mmb', start: '2024-09', teams: ['U-LAB2-TEAMA'], unknown: [] },
      audit: [{ rows: [got.id], fields: ['membership_type', 'team', 'affiliation_start_date_unknown'] }],
    });
  });

  it('« Confirm my list »: lists the memberships to confirm of one lab, until confirmed or ended', async () => {
    const directory = transformDirectory(gristDirectoryFixture());
    const got: Record<string, unknown> = {};
    await expect(db!.transaction().execute(async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      await loadDirectory(trx, directory.rows, directory.report);
      const repo = createPgDirectoryRepository({ db: trx });
      const commands = createPgDirectoryCommands({ db: trx, repository: repo, today: () => '2026-12-12' });
      const create = async (uid: string) => (await commands.createPerson({
        uid, lastName: uid, firstName: 'Test', affiliations: [{ structureName: 'LAB2', isPrimary: true, startDate: '2024' }],
        employment: {}, identifiers: {}, socials: {}, profiles: {}, validation: { validated: false, validationScope: [] },
      } as any, ctxOf())).recordId;
      const [a, b] = [await create('q-confirm-a'), await create('q-confirm-b')];
      const listed = async (ctx = lab('lab2')) => attempt(commands.followUpUnconfirmed({ lab: 'LAB2' }, ctx)
        .then((items) => items.filter((x) => x.membershipId === a || x.membershipId === b).map((x) => [x.membershipId === a ? 'a' : 'b', x.confirmedOn])));
      got.before = await listed();
      got.otherLab = await listed(lab('lab1'));
      // A confirmation of today takes `a` out; one older than 18 months puts `b` in « to confirm again ».
      got.confirmed = await commands.confirmMemberships([
        { recordId: a, confirmation: { date: '2026-12-12', source: 'Confirmed by the lab (Druid)' } },
        { recordId: b, confirmation: { date: '2025-01-10' } },
      ], lab('lab2'));
      got.afterConfirm = await listed();
      // A departure in the past ends the membership: no longer current, no longer to confirm.
      got.departed = await commands.confirmMemberships([{ recordId: b, endDate: '2026-11' }], lab('lab2'));
      got.afterDeparture = await listed();
      throw new Rollback();
    })).rejects.toBeInstanceOf(Rollback);

    expect(got).toEqual({
      before: [['a', null], ['b', null]],
      otherLab: '403 Forbidden',
      confirmed: 2,
      afterConfirm: [['b', '2025-01-10']],
      departed: 1,
      afterDeparture: [],
    });
  });
});
