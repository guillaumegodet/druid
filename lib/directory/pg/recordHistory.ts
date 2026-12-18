// History of a researcher record (GET /api/v1/people/:recordId/history): the audit_log rows of the person, of its
// identifiers, memberships, team links, links and tasks, turned into entries by lib/recordHistory.ts. The indexes
// audit_log_person and audit_log_membership_team (migration 20261218090000) serve the two lookups.
import { sql, type Kysely, type Transaction } from 'kysely';
import type { DB } from '../../db/schema.gen';
import { HISTORY_TABLES, historyEntries, type AuditRow, type HistoryEntry } from '../../recordHistory';

type Conn = Kysely<DB> | Transaction<DB>;

/** Rows read at most: enough for `limit` entries of a busy record (a save writes several rows). */
const ROWS = 400;

const personKey = sql<string>`COALESCE(after ->> 'person_id', before ->> 'person_id')`;
const membershipKey = sql<string>`COALESCE(after ->> 'membership_id', before ->> 'membership_id')`;

export const readRecordHistory = async (db: Conn, personId: string, limit = 50): Promise<HistoryEntry[]> => {
  // Memberships the person ever had (deleted ones included): their team links carry only membership_id.
  const memberships = (await db.selectFrom('audit_log').select('row_id').distinct()
    .where('table_name', '=', 'membership').where(personKey, '=', personId).execute())
    .map((r) => r.row_id).filter((id): id is string => !!id);
  const rows = await db.selectFrom('audit_log')
    .select(['id', 'at', 'table_name', 'action', 'actor', 'origin', 'before', 'after'])
    .where('table_name', 'in', [...HISTORY_TABLES])
    .where((eb) => eb.or([
      eb.and([eb('table_name', '=', 'person'), eb('row_id', '=', personId)]),
      eb(personKey, '=', personId),
      ...(memberships.length ? [eb.and([eb('table_name', '=', 'membership_team'), eb(membershipKey, 'in', memberships)])] : []),
    ]))
    .orderBy('id', 'desc').limit(ROWS).execute();
  const auditRows: AuditRow[] = rows.map((r) => ({
    id: Number(r.id), at: new Date(r.at as any).toISOString(), table: r.table_name, action: r.action as AuditRow['action'],
    actor: r.actor, origin: r.origin, before: r.before as AuditRow['before'], after: r.after as AuditRow['after'],
  }));
  // Names of the structures of the memberships and teams, current ones (a removed structure keeps its label).
  const structureIds = new Set<string>();
  for (const r of auditRows) {
    for (const img of [r.before, r.after]) {
      if (r.table === 'membership' && img?.structure_id) structureIds.add(String(img.structure_id));
      if (r.table === 'membership_team' && img?.team_structure_id) structureIds.add(String(img.team_structure_id));
    }
  }
  const names = new Map<string, string>();
  const ids = [...structureIds].filter((id) => /^\d+$/.test(id));
  if (ids.length) {
    const found = await db.selectFrom('structure').select(['id', 'acronym', 'name']).where('id', 'in', ids).execute();
    for (const s of found) names.set(String(s.id), s.acronym || s.name || '');
  }
  return historyEntries(auditRows, (id) => names.get(id) || undefined, limit);
};
