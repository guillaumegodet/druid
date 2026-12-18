// History of a researcher record, read from the PostgreSQL audit log (audit_log): who changed what and when, and
// whether the page assistant made the change (audit_log.origin). Pure: the server reads the rows
// (lib/directory/pg/recordHistory.ts), this module turns them into the entries the record shows. Field names only,
// never their values (a birth date, an e-mail): the record itself shows the current values.

import type { AuditOrigin } from './auditOrigin';

/** Tables of a person the history follows; the provenance tables (person_field_value, person_identifier_source) stay
 * in the panels of the fields and identifiers. */
export const HISTORY_TABLES = ['person', 'person_identifier', 'membership', 'membership_team', 'person_link', 'task'] as const;
export type HistoryTable = typeof HISTORY_TABLES[number];

/** One row of audit_log, as the server reads it. */
export interface AuditRow {
  id: number;
  at: string;
  table: string;
  action: 'insert' | 'update' | 'delete';
  actor: string | null;
  origin: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

export interface HistoryChange {
  table: HistoryTable;
  action: 'insert' | 'update' | 'delete';
  /** Columns changed by an update (bookkeeping columns left out). */
  fields: string[];
  /** What the row is about: identifier scheme, structure of a membership or a team, link kind, task type. */
  subject?: string;
  /** Status of a task after the change (a status code of lib/tasks.ts, never free text). */
  status?: string;
}

export interface HistoryEntry {
  at: string;
  /** Account or job; null = not named (old rows, the tables view). */
  actor: string | null;
  origin: AuditOrigin | null;
  changes: HistoryChange[];
}

/** Columns a change never shows: dates the rows keep for themselves, internal keys, merged copies. */
const IGNORED = new Set([
  'id', 'person_id', 'membership_id', 'created_at', 'updated_at', 'verified_at', 'checked_at', 'observed_at',
  'legacy_grist_id', 'start_lower', 'end_upper', 'employment_start_lower', 'employment_end_upper', 'sources', 'extra',
]);

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const changedFields = (before: Record<string, unknown> | null, after: Record<string, unknown> | null): string[] => {
  if (!before || !after) return [];
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter((k) => !IGNORED.has(k) && !same(before[k], after[k])).sort();
};

const str = (v: unknown): string | undefined => (v === null || v === undefined || v === '' ? undefined : String(v));

/** Subject of a row; `structureName` names a structure id (membership, team). */
const subjectOf = (table: HistoryTable, row: Record<string, unknown>, structureName: (id: string) => string | undefined): string | undefined => {
  switch (table) {
    case 'person_identifier': return str(row.scheme);
    case 'membership': {
      const id = str(row.structure_id);
      return (id && structureName(id)) || str(row.lab_label);
    }
    case 'membership_team': {
      const id = str(row.team_structure_id);
      return id ? structureName(id) : undefined;
    }
    case 'person_link': return str(row.kind);
    case 'task': return str(row.type);
    default: return undefined;
  }
};

/**
 * Entries of the history, most recent first, at most `limit`. The rows of one transaction (same date, author and
 * origin: PostgreSQL's now() is the start of the transaction) make one entry. An update that only touched ignored
 * columns is left out; a task shows when it is created, removed or changes status (the detection job updates its
 * other columns at every run).
 */
export const historyEntries = (rows: AuditRow[], structureName: (id: string) => string | undefined = () => undefined, limit = 50): HistoryEntry[] => {
  const entries: HistoryEntry[] = [];
  const sorted = [...rows].sort((a, b) => b.id - a.id);
  for (const r of sorted) {
    if (!(HISTORY_TABLES as readonly string[]).includes(r.table)) continue;
    const table = r.table as HistoryTable;
    const fields = r.action === 'update' ? changedFields(r.before, r.after) : [];
    if (r.action === 'update' && !fields.length) continue;
    if (table === 'task' && r.action === 'update' && !fields.includes('status')) continue;
    const change: HistoryChange = { table, action: r.action, fields: table === 'task' ? fields.filter((f) => f === 'status') : fields };
    const subject = subjectOf(table, (r.after ?? r.before ?? {}) as Record<string, unknown>, structureName);
    if (subject) change.subject = subject;
    if (table === 'task' && r.after && str(r.after.status)) change.status = str(r.after.status);
    const origin = r.origin === 'assistant' ? 'assistant' : null;
    const last = entries[entries.length - 1];
    if (last && last.at === r.at && last.actor === r.actor && last.origin === origin) {
      // Several updates of one row in a transaction (a record save writes the person in steps): one change.
      const twin = last.changes.find((c) => c.table === change.table && c.action === 'update' && change.action === 'update' && c.subject === change.subject);
      if (twin) twin.fields = [...new Set([...twin.fields, ...change.fields])].sort();
      else last.changes.push(change);
      continue;
    }
    if (entries.length >= limit) break;
    entries.push({ at: r.at, actor: r.actor, origin, changes: [change] });
  }
  // Read newest first; within a transaction, the changes in the order they were made.
  for (const e of entries) e.changes.reverse();
  return entries;
};
