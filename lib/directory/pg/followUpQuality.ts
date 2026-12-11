// « Mon suivi » quality commands (docs/domaines/taches-doublons.md): indicators of the labs within the scope, batch
// confirmation of Druid's proposals, and the « unknown » answers (`membership_unknown`). Part of the PostgreSQL directory
// commands (lib/directory/pg/commands.ts): same transaction, audit and scope checks. A write needs the lab right of
// the membership (or the institution right); a correspondent's portfolio alone opens no write here.
import type { Transaction } from 'kysely';
import type { Researcher } from '../../../types';
import type { DB } from '../../db/schema.gen';
import type { Db } from '../../db/client';
import { ApiError } from '../errors';
import { normalizeAcronym } from '../../normalize';
import { isCurrentMembership } from '../../followUpSummary';
import { computeQuality, membershipIdOf, proposalFor, UNKNOWN_FIELDS, type UnknownAnswers, type UnknownField } from '../../followUpQuality';
import type { CommandContext, DirectoryCommands, DirectoryRepository, DirectoryScope } from '../ports';

interface FollowUpQualityDeps {
  db: Db;
  repository: DirectoryRepository;
  today: () => string;
  writing: <T>(ctx: CommandContext, fn: (trx: Transaction<DB>) => Promise<T>) => Promise<T>;
  membershipsInScope: (trx: Transaction<DB>, scope: DirectoryScope, ids: number[]) => Promise<{ id: string; type: string | null; start_date: string | null }[]>;
}

type QualityCommands = Pick<DirectoryCommands, 'followUpQuality' | 'confirmFollowUpProposals' | 'setMembershipUnknown'>;

/** Audited field of the record for each written membership field. */
const AUDIT_FIELD = { membership_type: 'membership_type', arrival_date: 'affiliation_start_date', team: 'team' } as const;

const readUnknown = async (db: Db): Promise<UnknownAnswers> => {
  const out: UnknownAnswers = new Map();
  for (const row of await db.selectFrom('membership_unknown').select(['membership_id', 'field']).execute()) {
    const id = Number(row.membership_id);
    if (!out.has(id)) out.set(id, new Set());
    out.get(id)!.add(row.field as UnknownField);
  }
  return out;
};

export const followUpQualityCommands = ({ db, repository, today, writing, membershipsInScope }: FollowUpQualityDeps): QualityCommands => ({
  followUpQuality: async (labs, ctx) => {
    const wanted = [...new Set(labs.map((l) => String(l ?? '').trim()).filter(Boolean))];
    if (!ctx.scope.all) {
      const anchors = new Set(ctx.scope.labAnchors);
      if (wanted.some((l) => !anchors.has(normalizeAcronym(l)))) throw new ApiError(403, 'Forbidden');
    }
    const [people, unknown] = await Promise.all([repository.people(ctx.scope), readUnknown(db)]);
    return computeQuality(people.items, unknown, wanted, today());
  },

  // The proposals are computed again from the records: an id whose proposal changed or vanished (written meanwhile,
  // another group) is skipped, never overwritten. The records are read BEFORE the transaction (pool of one connection
  // on Cloudflare, lib/directory/pg/commands.ts).
  confirmFollowUpProposals: async ({ field, group, membershipIds }, ctx) => {
    const people = (await repository.people(ctx.scope)).items;
    const day = today();
    const byId = new Map<number, { r: Researcher; a: Researcher['affiliations'][number] }>();
    for (const r of people) {
      for (const a of r.affiliations || []) {
        const id = membershipIdOf(r, a);
        if (id) byId.set(id, { r, a });
      }
    }
    const unique = [...new Set(membershipIds)];
    return writing(ctx, async (trx) => {
      const rows = new Map((await membershipsInScope(trx, ctx.scope, unique)).map((m) => [Number(m.id), m]));
      const written: number[] = [];
      for (const id of unique) {
        const e = byId.get(id);
        const row = rows.get(id);
        if (!e || !row || !isCurrentMembership(e.r, e.a, day)) continue;
        const proposal = proposalFor(field, e.r, e.a, day);
        if (!proposal || proposal.group !== group) continue;
        // The stored value must still be the one the proposal was made from.
        if (field === 'membership_type' ? !!row.type : (row.start_date ?? '') !== (e.a.startDate ?? '')) continue;
        await trx.updateTable('membership').set(field === 'membership_type' ? { type: proposal.value } : { start_date: proposal.value })
          .where('id', '=', String(id)).execute();
        await trx.deleteFrom('membership_unknown').where('membership_id', '=', String(id)).where('field', '=', field).execute();
        written.push(id);
      }
      if (written.length) ctx.audit({ table: 'Annuaire', kind: 'update', rows: written, fields: [AUDIT_FIELD[field]], count: written.length });
      return { updated: written.length, skipped: unique.length - written.length };
    });
  },

  setMembershipUnknown: ({ field, membershipIds, unknown }, ctx) => writing(ctx, async (trx) => {
    if (!(UNKNOWN_FIELDS as readonly string[]).includes(field)) throw new ApiError(400, 'Invalid field');
    const rows = await membershipsInScope(trx, ctx.scope, membershipIds);
    const ids = rows.map((m) => m.id);
    if (!ids.length) return { updated: 0 };
    const changed = unknown
      ? await trx.insertInto('membership_unknown').values(ids.map((id) => ({ membership_id: id, field, set_by: ctx.actor || 'unknown' })))
        .onConflict((oc) => oc.columns(['membership_id', 'field']).doNothing()).returning('membership_id').execute()
      : await trx.deleteFrom('membership_unknown').where('membership_id', 'in', ids).where('field', '=', field).returning('membership_id').execute();
    const written = changed.map((r) => Number(r.membership_id));
    if (written.length) ctx.audit({ table: 'Annuaire', kind: 'update', rows: written, fields: [`${AUDIT_FIELD[field]}_unknown`], count: written.length });
    return { updated: written.length };
  }),
});
