// Follow-up portfolio of the « Mon suivi » page (docs/domaines/taches-doublons.md): who follows which lab, and for
// what (`lab_follower`). The super admins set it in Administration › Access rights; the login reads it (server.cjs),
// so that the labs of the portfolio join the session's lab scope and `access.follows` names the roles.
import { sql, type Kysely } from 'kysely';
import type { DB } from './db/schema.gen';
import { FOLLOW_UP_AUDIENCES } from '../scripts/lib/follow_up.mjs';

/** Roles of a correspondent: the audiences of the tasks, without the central team's. */
export type FollowerRole = 'management' | 'identifiers';
export const FOLLOWER_ROLES: readonly FollowerRole[] = (FOLLOW_UP_AUDIENCES as readonly string[])
  .filter((a): a is FollowerRole => a !== 'central');

/** A lab of one's portfolio, with one's roles there. */
export interface FollowedLab {
  structureId: number;
  /** Acronym of the lab: the anchor of the session's scope. */
  lab: string;
  name: string | null;
  roles: FollowerRole[];
}

/** One person named on one lab for one role. */
export interface LabFollowerRow {
  username: string;
  /** Name of the person whose directory uid is the login, when there is one. */
  personName: string | null;
  structureId: number;
  lab: string | null;
  labName: string | null;
  role: FollowerRole;
  addedBy: string;
  addedAt: string;
}

/** A lab that may be followed: its current staff and its correspondents per role (none = « without follow-up »). */
export interface FollowableLab {
  structureId: number;
  lab: string;
  name: string | null;
  members: number;
  followers: Record<FollowerRole, string[]>;
}

// No parameter property: functions/api/me.js reaches this module, and the guards of the Functions run it with the type
// stripping of Node (scripts/tests/functions-guards.mjs).
class LabFollowerError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'LabFollowerError';
    this.status = status;
  }
}

const USERNAME_RE = /^[a-z0-9][a-z0-9._@-]{0,99}$/;

/** Login as stored: trimmed, lower case; throws on anything else than an account name. */
export const normalizeFollowerUsername = (raw: unknown): string => {
  const username = String(raw ?? '').trim().toLowerCase();
  if (!USERNAME_RE.test(username)) throw new LabFollowerError('Invalid username', 400);
  return username;
};

const checkRole = (raw: unknown): FollowerRole => {
  if (!FOLLOWER_ROLES.includes(raw as FollowerRole)) throw new LabFollowerError('Invalid role', 400);
  return raw as FollowerRole;
};

const checkStructureId = (raw: unknown): number => {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) throw new LabFollowerError('Invalid structure', 400);
  return id;
};

/** The labs of one's portfolio, roles merged (pure: rows as read). */
export const followedLabsOf = (rows: { structure_id: number; acronym: string | null; name: string | null; role: string }[]): FollowedLab[] => {
  const byLab = new Map<number, FollowedLab>();
  for (const r of rows) {
    if (!r.acronym) continue;
    const id = Number(r.structure_id);
    if (!byLab.has(id)) byLab.set(id, { structureId: id, lab: r.acronym, name: r.name, roles: [] });
    const lab = byLab.get(id)!;
    if (FOLLOWER_ROLES.includes(r.role as FollowerRole) && !lab.roles.includes(r.role as FollowerRole)) lab.roles.push(r.role as FollowerRole);
  }
  for (const lab of byLab.values()) lab.roles.sort((a, b) => FOLLOWER_ROLES.indexOf(a) - FOLLOWER_ROLES.indexOf(b));
  return [...byLab.values()].sort((a, b) => a.lab.localeCompare(b.lab));
};

export function createLabFollowerStore(db: Kysely<DB>) {
  /** Labs followed by a login (the session at login). */
  const ofUser = async (rawUsername: string): Promise<FollowedLab[]> => {
    let username: string;
    try { username = normalizeFollowerUsername(rawUsername); } catch { return []; }
    const rows = await db.selectFrom('lab_follower as f').innerJoin('structure as s', 's.id', 'f.structure_id')
      .select(['f.structure_id', 's.acronym', 's.name', 'f.role'])
      .where('f.username', '=', username).execute();
    return followedLabsOf(rows.map((r) => ({ ...r, structure_id: Number(r.structure_id) })));
  };

  /** Every naming, with the person's name when the login is a directory uid. */
  const list = async (): Promise<LabFollowerRow[]> => {
    const rows = await db.selectFrom('lab_follower as f')
      .innerJoin('structure as s', 's.id', 'f.structure_id')
      .leftJoin('person as p', (j) => j.on(sql`lower(p.uid)`, '=', sql.ref('f.username')))
      .select(['f.username', 'f.structure_id', 's.acronym', 's.name as lab_name', 'f.role', 'f.added_by', 'f.added_at',
        'p.first_name', 'p.last_name'])
      .orderBy('f.username').orderBy('s.acronym').orderBy('f.role')
      .execute();
    return rows.map((r) => ({
      username: r.username,
      personName: r.last_name ? [r.first_name, r.last_name].filter(Boolean).join(' ') : null,
      structureId: Number(r.structure_id),
      lab: r.acronym,
      labName: r.lab_name,
      role: r.role as FollowerRole,
      addedBy: r.added_by,
      addedAt: new Date(r.added_at as unknown as string).toISOString(),
    }));
  };

  /**
   * Labs that may be followed — the labs (level 2) and any structure that holds memberships, except the parking
   * structure `zzz` — with their current staff and their correspondents.
   */
  const labs = async (): Promise<FollowableLab[]> => {
    const today = new Date().toISOString().slice(0, 10);
    const [structures, members, followers] = await Promise.all([
      db.selectFrom('structure').select(['id', 'acronym', 'name'])
        .where((eb) => eb.or([eb('level', '=', '2'), eb('id', 'in', eb.selectFrom('membership').select('structure_id').where('structure_id', 'is not', null))]))
        .where('acronym', 'is not', null).where(sql<boolean>`lower(acronym) <> 'zzz'`)
        .execute(),
      db.selectFrom('membership').select(['structure_id', sql<string>`count(DISTINCT person_id)`.as('n')])
        .where('structure_id', 'is not', null)
        .where((eb) => eb.or([eb('end_upper', 'is', null), eb('end_upper', '>=', today)]))
        .groupBy('structure_id').execute(),
      db.selectFrom('lab_follower').select(['structure_id', 'username', 'role']).orderBy('username').execute(),
    ]);
    const count = new Map(members.map((m) => [Number(m.structure_id), Number(m.n)]));
    const byLab = new Map<number, Record<FollowerRole, string[]>>();
    for (const f of followers) {
      const id = Number(f.structure_id);
      if (!byLab.has(id)) byLab.set(id, { management: [], identifiers: [] });
      byLab.get(id)![f.role as FollowerRole]?.push(f.username);
    }
    return structures
      .map((s) => ({
        structureId: Number(s.id), lab: s.acronym as string, name: s.name,
        members: count.get(Number(s.id)) ?? 0,
        followers: byLab.get(Number(s.id)) ?? { management: [], identifiers: [] },
      }))
      .sort((a, b) => a.lab.localeCompare(b.lab));
  };

  /** Names a person on a lab for a role; true when the naming is new. */
  const add = async (input: { username: unknown; structureId: unknown; role: unknown; addedBy: string }): Promise<boolean> => {
    const username = normalizeFollowerUsername(input.username);
    const role = checkRole(input.role);
    const structureId = checkStructureId(input.structureId);
    const structure = await db.selectFrom('structure').select('id').where('id', '=', String(structureId)).executeTakeFirst();
    if (!structure) throw new LabFollowerError('Unknown structure', 404);
    const inserted = await db.insertInto('lab_follower')
      .values({ username, structure_id: String(structureId), role, added_by: input.addedBy })
      .onConflict((oc) => oc.columns(['username', 'structure_id', 'role']).doNothing())
      .returning('id').executeTakeFirst();
    return !!inserted;
  };

  /** Withdraws a naming; true when there was one. */
  const remove = async (input: { username: unknown; structureId: unknown; role: unknown }): Promise<boolean> => {
    const username = normalizeFollowerUsername(input.username);
    const role = checkRole(input.role);
    const structureId = checkStructureId(input.structureId);
    const res = await db.deleteFrom('lab_follower')
      .where('username', '=', username).where('structure_id', '=', String(structureId)).where('role', '=', role)
      .executeTakeFirst();
    return Number(res.numDeletedRows) > 0;
  };

  return { ofUser, list, labs, add, remove };
}
