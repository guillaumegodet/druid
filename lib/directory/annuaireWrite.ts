// Directory writes in the former Grist encoding of the Annuaire rows: membership row plan and qualification, date
// cells of the table view (lib/directory/pg/tableClient.ts) and of the LDAP review.
//
// Pure module shared by the browser and the PostgreSQL commands of the domain API (lib/directory/pg/commands.ts). The
// field builders of the Grist commands went with the Grist storage (druid-internal docs/plan-retrait-grist.md, lot 2).
import type { Affiliation } from '../../types';
import { normalizeFuzzyDate, fuzzyDateLowerBound, fuzzyDateUpperBound, isFuzzyDatePast } from '../dates';
import {
  AFFILIATION_END_COL, AFFILIATION_START_COL, BIRTH_DATE_COL, RattachementRole, fromGristFuzzyDate,
} from './gristMapping';

/** Converts 'YYYY-MM-DD' to an epoch timestamp (seconds, midnight UTC) for Grist Date columns. */
export const toGristEpoch = (ymd: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
  if (!m) return null;
  return Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 1000);
};

/** Metadata of an Annuaire column (for merging: never write a formula). */
export interface AnnuaireColumnMeta { id: string; label: string; type: string; isFormula: boolean }

/** Row plan of a record's memberships, the write-side counterpart of `groupQualifiedRows`. */
interface AffiliationRowPlan {
  /** Membership written on the record's own row (the PRINCIPAL one). */
  primary: Affiliation | undefined;
  /** `rattachement` of the record's row: PRINCIPAL when other rows exist, '' when the record is back to
   * a single row after carrying several, undefined = column left untouched. */
  mainRole: RattachementRole | '' | undefined;
  /** Existing qualified rows rewritten with a non-primary membership. */
  patches: { rowId: number; affiliation: Affiliation; role: RattachementRole }[];
  /** Non-primary memberships without a row to reuse → new Annuaire rows. */
  creates: { affiliation: Affiliation; role: RattachementRole }[];
  /** Qualified rows whose membership was removed from the record. */
  deletes: number[];
}

/** Role of a non-primary membership: HISTORIQUE once its end date is past, SECONDAIRE otherwise. */
const secondaryRoleOf = (endDate: string | undefined, todayIso: string): RattachementRole =>
  (isFuzzyDatePast(normalizeFuzzyDate(endDate) ?? '', todayIso) ? 'HISTORIQUE' : 'SECONDAIRE');

/**
 * Qualification of a membership added to a person who already has some (a record created with a uid already in the
 * directory): without it the person shows as two records, to qualify by hand before any edit. Returns the role of the
 * new membership and the roles to set on the existing ones:
 * - the existing memberships are qualified (one PRINCIPAL, a role on each) → the new one is SECONDAIRE / HISTORIQUE;
 * - a single existing membership without role, within the writer's scope → it becomes PRINCIPAL, the new one
 *   SECONDAIRE / HISTORIQUE;
 * - otherwise (several unqualified memberships, or one outside the scope) → nothing set: the detection rule
 *   `appartenance_a_qualifier` turns it into a task.
 */
export function qualifyAddedMembership(
  existing: { id: number; role: string | null; inScope: boolean }[], newEndDate: string | undefined, todayIso: string,
): { role: RattachementRole | null; patches: { id: number; role: RattachementRole }[] } {
  if (existing.length === 0) return { role: null, patches: [] };
  const newRole = secondaryRoleOf(newEndDate, todayIso);
  if (existing.every((m) => !!m.role) && existing.filter((m) => m.role === 'PRINCIPAL').length === 1) return { role: newRole, patches: [] };
  if (existing.length === 1 && !existing[0].role && existing[0].inScope) return { role: newRole, patches: [{ id: existing[0].id, role: 'PRINCIPAL' }] };
  return { role: null, patches: [] };
}

/**
 * Maps the memberships edited in a record onto Annuaire rows: the primary one on the record's row,
 * each other one on its own row (same uid_dyna), qualified HISTORIQUE when its end date is past,
 * SECONDAIRE otherwise. Rows are reused before any creation (a primary switch swaps the contents of
 * two rows instead of deleting + recreating), leftover qualified rows are deleted.
 * `qualifiedRowIds`: the person's other rows carrying a `rattachement` (excluding the record's row).
 */
export function planAffiliationRows(
  mainRowId: number, affiliations: Affiliation[], qualifiedRowIds: number[], todayIso: string,
): AffiliationRowPlan {
  const primary = affiliations.find((a) => a.isPrimary) ?? affiliations[0];
  const others = affiliations.filter((a) => a !== primary);
  const roleOf = (a: Affiliation): RattachementRole => secondaryRoleOf(a.endDate, todayIso);
  const pool = qualifiedRowIds.filter((id) => id !== mainRowId);
  const patches: AffiliationRowPlan['patches'] = [];
  const pending: Affiliation[] = [];
  for (const a of others) {
    const i = a.gristRowId ? pool.indexOf(a.gristRowId) : -1;
    if (i >= 0) patches.push({ rowId: pool.splice(i, 1)[0], affiliation: a, role: roleOf(a) });
    else pending.push(a);
  }
  const creates: AffiliationRowPlan['creates'] = [];
  for (const a of pending) {
    const rowId = pool.shift();
    if (rowId !== undefined) patches.push({ rowId, affiliation: a, role: roleOf(a) });
    else creates.push({ affiliation: a, role: roleOf(a) });
  }
  const mainRole = others.length > 0 ? 'PRINCIPAL' : qualifiedRowIds.length > 0 ? '' : undefined;
  return { primary, mainRole, patches, creates, deletes: pool };
}

/** The employment / membership / birth date columns holding reduced-precision dates (lib/dates.ts):
 * `YYYY`, `YYYY-MM` or `YYYY-MM-DD`. Text columns once scripts/migrate_fuzzy_dates.cjs has run on the
 * document; still Date (epoch) columns before that — both are read, the writer adapts (see
 * `fuzzyDateCellEncoder`; a Date column keeps the first day of a year or month only). */
const FUZZY_DATE_COLS = ['employment_start_date', 'employment_end_date', AFFILIATION_START_COL, AFFILIATION_END_COL, BIRTH_DATE_COL] as const;

/** Cell writer for the FUZZY_DATE_COLS, decided from the document's column types: Text column → canonical
 * fuzzy string; Date column (document not migrated yet) → epoch of the period bound (start columns: first day,
 * end columns: last day). Columns unknown → every column treated as Date, as before. Empty / unreadable → null. */
export type FuzzyDateEncoder = (col: string, value: any) => string | number | null;
export const fuzzyDateEncoderFor = (columns: AnnuaireColumnMeta[] | null): FuzzyDateEncoder => {
  const textCols = new Set((columns || [])
    .filter((c) => (FUZZY_DATE_COLS as readonly string[]).includes(c.id) && c.type === 'Text').map((c) => c.id));
  return (col, value) => {
    const d = fromGristFuzzyDate(value);
    if (!d) return null;
    if (textCols.has(col)) return d;
    return toGristEpoch(col.endsWith('_end_date') ? fuzzyDateUpperBound(d) : fuzzyDateLowerBound(d));
  };
};
