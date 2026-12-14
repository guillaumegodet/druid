// « Mon suivi » quality commands (docs/domaines/taches-doublons.md): indicators of the labs within the scope, batch
// confirmation of Druid's proposals, and the « unknown » answers (`membership_unknown`). Part of the PostgreSQL directory
// commands (lib/directory/pg/commands.ts): same transaction, audit and scope checks. A write needs the lab right of
// the membership (or the institution right); a correspondent's portfolio alone opens no write here.
import type { Transaction } from 'kysely';
import { MEMBERSHIP_TYPES, type Researcher } from '../../../types';
import type { DB } from '../../db/schema.gen';
import type { Db } from '../../db/client';
import { ApiError } from '../errors';
import { normalizeAcronym } from '../../normalize';
import { normalizeFuzzyDate } from '../../dates';
import { resolveStructures } from './recordFields';
import { observeGradeRule } from './fieldValues';
import { computeQuality, isCurrentMembership, membershipIdOf, missingMemberships, proposalFor, unconfirmedMemberships, UNKNOWN_FIELDS, type UnknownAnswers, type UnknownField } from '../../followUpQuality';
import type { CommandContext, DirectoryCommands, DirectoryRepository, DirectoryScope } from '../ports';

interface FollowUpQualityDeps {
  db: Db;
  repository: DirectoryRepository;
  today: () => string;
  writing: <T>(ctx: CommandContext, fn: (trx: Transaction<DB>) => Promise<T>) => Promise<T>;
  membershipsInScope: (trx: Transaction<DB>, scope: DirectoryScope, ids: number[]) => Promise<{ id: string; type: string | null; start_date: string | null; lab_label: string | null; person_id: string }[]>;
}

type QualityCommands = Pick<DirectoryCommands, 'followUpQuality' | 'followUpMissing' | 'followUpUnconfirmed' | 'confirmFollowUpProposals' | 'setMembershipUnknown' | 'completeMembership'>;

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

/** The labs asked for, all within the scope (403 otherwise). */
const labsInScope = (labs: string[], scope: DirectoryScope): string[] => {
  const wanted = [...new Set(labs.map((l) => String(l ?? '').trim()).filter(Boolean))];
  if (!scope.all) {
    const anchors = new Set(scope.labAnchors);
    if (wanted.some((l) => !anchors.has(normalizeAcronym(l)))) throw new ApiError(403, 'Forbidden');
  }
  return wanted;
};

export const followUpQualityCommands = ({ db, repository, today, writing, membershipsInScope }: FollowUpQualityDeps): QualityCommands => ({
  followUpQuality: async (labs, ctx) => {
    const wanted = labsInScope(labs, ctx.scope);
    const [people, unknown] = await Promise.all([repository.people(ctx.scope), readUnknown(db)]);
    return computeQuality(people.items, unknown, wanted, today());
  },

  followUpMissing: async ({ lab, field }, ctx) => {
    if (!(UNKNOWN_FIELDS as readonly string[]).includes(field)) throw new ApiError(400, 'Invalid field');
    const [wanted] = labsInScope([lab], ctx.scope);
    if (!wanted) throw new ApiError(400, 'Invalid labs');
    const [people, unknown] = await Promise.all([repository.people(ctx.scope), readUnknown(db)]);
    return missingMemberships(people.items, unknown, wanted, field, today());
  },

  followUpUnconfirmed: async ({ lab }, ctx) => {
    const [wanted] = labsInScope([lab], ctx.scope);
    if (!wanted) throw new ApiError(400, 'Invalid labs');
    return unconfirmedMemberships((await repository.people(ctx.scope)).items, wanted, today());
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

  // The team must be one of the lab's (resolved like the record's save, lib/directory/pg/recordFields.ts); a value
  // written withdraws its « unknown » answer.
  completeMembership: ({ membershipId, membershipType, arrivalDate, team, unknown = [] }, ctx) => writing(ctx, async (trx) => {
    const [row] = await membershipsInScope(trx, ctx.scope, [membershipId]);
    if (!row) throw new ApiError(404, 'Not found');
    const set: Record<string, unknown> = {};
    const given: UnknownField[] = [];
    let teamIds: string[] | null = null;
    if (membershipType !== undefined) {
      if (!MEMBERSHIP_TYPES.includes(membershipType)) throw new ApiError(400, 'Invalid membership type');
      set.type = membershipType;
      given.push('membership_type');
    }
    if (arrivalDate !== undefined) {
      const day = normalizeFuzzyDate(String(arrivalDate).trim());
      if (!day) throw new ApiError(400, 'Invalid date');
      set.start_date = day;
      given.push('arrival_date');
    }
    if (team !== undefined) {
      const links = await resolveStructures(trx, String(row.lab_label || ''), [String(team).trim()]);
      if (!String(team).trim() || links.structureId === null || !links.teamIds.length) throw new ApiError(400, 'Unknown team');
      set.team_labels = links.labels;
      teamIds = links.teamIds;
      given.push('team');
    }
    const unknownFields = [...new Set(unknown)];
    if (unknownFields.some((f) => !(UNKNOWN_FIELDS as readonly string[]).includes(f) || given.includes(f))) throw new ApiError(400, 'Invalid answer');
    if (!given.length && !unknownFields.length) throw new ApiError(400, 'Nothing to update');
    if (Object.keys(set).length) await trx.updateTable('membership').set(set as any).where('id', '=', row.id).execute();
    if (teamIds) {
      await trx.deleteFrom('membership_team').where('membership_id', '=', row.id).execute();
      await trx.insertInto('membership_team').values(teamIds.map((t) => ({ membership_id: row.id, team_structure_id: t }))).execute();
    }
    // The membership type settles « Sans obligation de recherche » of an associate without a corps.
    if (membershipType !== undefined && membershipType !== row.type) await observeGradeRule(trx, row.person_id);
    if (given.length) await trx.deleteFrom('membership_unknown').where('membership_id', '=', row.id).where('field', 'in', given).execute();
    if (unknownFields.length) {
      await trx.insertInto('membership_unknown').values(unknownFields.map((field) => ({ membership_id: row.id, field, set_by: ctx.actor || 'unknown' })))
        .onConflict((oc) => oc.columns(['membership_id', 'field']).doNothing()).execute();
    }
    ctx.audit({ table: 'Annuaire', kind: 'update', rows: [membershipId],
      fields: [...given.map((f) => AUDIT_FIELD[f]), ...unknownFields.map((f) => `${AUDIT_FIELD[f]}_unknown`)], count: 1 });
    return { updated: 1 };
  }),
});
