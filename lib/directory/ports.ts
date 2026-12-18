// Ports of the directory domain (docs/decisions/0001-postgresql-seul-stockage.md): the interfaces the domain API
// (lib/directory/api.ts), the server, the Cloudflare Functions and the jobs program against. Their implementation is
// PostgreSQL (lib/directory/pg/*); the Grist one, kept since the migration
// (docs/decisions/0001-postgresql-seul-stockage.md), was
// removed with the Grist storage. Types only: no module imports an implementation through this file.
import type { FieldProvenance, FieldSourceDetail, IdentifierSourceDetail, MembershipConfirmation, MembershipListEntry, Researcher, Structure } from '../../types';
import type { DuplicatesDiff } from './duplicates';
import type { AbesExportMark, GristRecord, Institution, MergeLogEntry } from './gristMapping';
import type { AnnuaireColumnMeta } from './annuaireWrite';
import type { InstitutionInput } from './institutionWrite';
import type { LdapCandidatesDiff, LdapDiff, StructuresLdapDiff } from './ldap';
import type {
  AlignCandidate, AlignMode, IdrefCandidate, ReviewDecision, UnifiedAlignDiff, UnifiedAlignSource, UnifiedArbitrateDecision,
} from './alignments';
import type { LabQuality, MissingItem, ProposalField, ProposalGroup, UnconfirmedItem, UnknownField } from '../followUpQuality';
import type { MembershipType } from '../../types';
import type { AuditOrigin } from '../auditOrigin';
import type { HistoryEntry } from '../recordHistory';

/** Values of one membership a correspondent completes (« Mon suivi »); a field left out is not touched. */
export interface MembershipCompletion {
  membershipId: number;
  membershipType?: MembershipType;
  /** Fuzzy date (AAAA, AAAA-MM, AAAA-MM-JJ). */
  arrivalDate?: string;
  /** Label of a team of the membership's lab. */
  team?: string;
  /** Fields the lab does not know: recorded as « unknown », never with a value given in the same call. */
  unknown?: UnknownField[];
}

// ── Reading ──

/**
 * What the caller may read. `all`: institution right (every lab). Otherwise `labAnchors` = the
 * normalized acronyms (lib/normalize.normalizeAcronym) of the labs the user is entitled to.
 */
export interface DirectoryScope {
  all: boolean;
  labAnchors: string[];
  /** Labs whose alignment the caller may work on without the institution right: the labs it follows for the
   * identifiers in « Mon suivi » (normalized acronyms). Absent or empty: alignment refused. */
  alignLabs?: string[];
}

/** A list and the version of the data it was read from (PostgreSQL: the last audit log entry). */
export interface Versioned<T> {
  items: T[];
  updatedAt: string;
}

export interface DirectoryRepository {
  /** Researchers; with a lab scope, only the directory rows of those labs (`LABO` of the row). */
  people(scope: DirectoryScope): Promise<Versioned<Researcher>>;
  /** Structures. Not scoped: they hold no personal data and the lab views need the whole tree. */
  structures(): Promise<Versioned<Structure>>;
  /** Employing institutions. */
  institutions(): Promise<Versioned<Institution>>;
  /** Merge log, most recent first. Institution tool: not scoped. */
  merges(limit: number): Promise<Versioned<MergeLogEntry>>;
  /** Fingerprints of the records already exported to ABES, on the rows of the scope. */
  abesExports(scope: DirectoryScope): Promise<Versioned<AbesExportMark>>;
  /** Labs (LABO) of the directory rows carrying this uid, within the scope — duplicate warning of the creation form. */
  labsOfUid(uid: string, scope: DirectoryScope): Promise<string[]>;
  /** Duplicate groups (rows sharing a uid_dyna) among the rows of the scope — « Doublons » page (lot 2 c). */
  duplicates(scope: DirectoryScope): Promise<DuplicatesDiff>;
  /** Raw Annuaire rows (record fields) of the scope, read fresh — merge assistant (lot 2 c). */
  recordRows(ids: number[], scope: DirectoryScope): Promise<{ rowId: number; fields: Record<string, any> }[]>;
  /** Forgets the cached reads (called by the commands after a write). */
  invalidate(): void;
}

/** LDAP status cache (ldap_status_cache.json, keyed by uid) and a version that changes with its content. */
export interface LdapCacheSnapshot {
  data: Record<string, any>;
  version: string;
}

/**
 * The directory and work tables seen as the former Grist document — table names, row ids and record fields (« table
 * view », lib/directory/pg/tableClient.ts). The sync and alignment scripts still read and write through it; it gives way
 * to the domain commands in a later step of the Grist removal (docs/decisions/0001-postgresql-seul-stockage.md).
 */
export interface TableClient {
  /** Version of the data (ISO), '' when unknown. */
  docUpdatedAt(): Promise<string>;
  /** Rows of a table; `filter` = column → accepted values. */
  records(table: string, filter?: Record<string, unknown[]>): Promise<GristRecord[]>;
  /** Identifiers of the tables. */
  tableIds(): Promise<string[]>;
  /** Columns of a table: id + fields (label, type, isFormula…). */
  columns(table: string): Promise<{ id: string; fields: Record<string, any> }[]>;
  addColumns(table: string, columns: { id: string; fields: Record<string, any> }[]): Promise<void>;
  /** Changes column settings (label, type, choices…). */
  updateColumns(table: string, columns: { id: string; fields: Record<string, any> }[]): Promise<void>;
  addTables(tables: { id: string; columns: { id: string; fields: Record<string, any> }[] }[]): Promise<void>;
  /** Creates rows, returns their ids. */
  addRecords(table: string, records: { fields: Record<string, any> }[]): Promise<number[]>;
  updateRecords(table: string, records: { id: number; fields: Record<string, any> }[]): Promise<void>;
  deleteRecords(table: string, ids: number[]): Promise<void>;
  /** Read-only SQL (parameterized). */
  sql(query: string, args: unknown[]): Promise<Record<string, any>[]>;
}

// ── Writing ──

/** What a write touched, for the audit log (`api.write` event): table, kind, rows and field names. */
export interface WriteAudit {
  table: string;
  kind: 'create' | 'update' | 'delete' | 'columns' | 'table';
  rows?: number[];
  fields?: string[];
  count: number;
}


export interface CommandContext {
  scope: DirectoryScope;
  /** Who writes (Keycloak user, Cloudflare Access e-mail, job name): the PostgreSQL audit log records it. */
  actor?: string;
  /** Origin of the writes (audit_log.origin): `assistant` when the page assistant makes them; absent otherwise. */
  origin?: AuditOrigin;
  /** Reported write (called once per written table and kind). */
  audit: (entry: WriteAudit) => void;
  /** Source of the identifiers this write brings (an import: `lab_file`, `site`…), lot 4 b. Absent = the record form
   * (`manual`); a removal is then a « Rejeté » decision the alignments respect. */
  identifierSource?: string;
  /**
   * Values a source reported for the fields merged by source (birth date, corps-grade) during this write — a file or
   * site import. They are stored under that source; the record's own value counts as a human choice only where it
   * changes what the record showed (lib/directory/pg/fieldValues.ts, writeMergedField).
   */
  fieldObservation?: { source: string; values: Partial<Record<'birth_date' | 'corps_grade' | 'civility' | 'employment_type' | 'employer_id' | 'employment_start' | 'employment_end' | 'no_research_duty', unknown>>; importBatchId?: string | null };
}

/** Order of the sources of the fields merged by source, and the starting profiles (lot 5). */
export interface SourceOrders {
  fields: { field: string; sources: { source: string; rank: number; customized: boolean }[]; unranked: string[] }[];
  profiles: Record<string, string[]>;
}
/** Effect of an order: persons with values, persons whose shown value changes (a few, with their name). */
export interface SourceOrderEffectView {
  persons: number;
  changed: number;
  examples: { name: string; before: string | null; after: string | null }[];
}

export interface DirectoryCommands {
  /**
   * Opens the batch of a file or site import (`import_batch`, kind `import`); the values it observes for the fields
   * merged by source carry its id, so that « cancel an import » removes them together.
   */
  openImportBatch(source: string, label: string, ctx: CommandContext): Promise<string>;
  /** The sources of the fields merged by source of a record's person (docs/decisions/0010-provenance-par-champ.md),
   * each with its value. */
  fieldSources(recordId: number, ctx: CommandContext): Promise<Record<string, { value: string | null; source: string | null; sources: FieldSourceDetail[] }>>;
  /**
   * Institution scope: order of the sources of each field merged by source (lot 5 of
   * docs/decisions/0010-provenance-par-champ.md), what a new order would change, and setting it (recomputes the records).
   */
  sourceOrders(ctx: CommandContext): Promise<SourceOrders>;
  previewSourceOrder(field: string, order: unknown, ctx: CommandContext): Promise<SourceOrderEffectView>;
  setSourceOrder(field: string, order: unknown, ctx: CommandContext): Promise<SourceOrderEffectView>;
  /** Identifiers of a record's person with the sources that brought them and the values set aside (lot 4 b). */
  identifierSources(recordId: number, ctx: CommandContext): Promise<Record<string, IdentifierSourceDetail[]>>;
  /** Changes of a record's person, newest first (audit log): who, when, what, and whether the page assistant made them. */
  history(recordId: number, ctx: CommandContext): Promise<HistoryEntry[]>;
  /** « Back to the sources » — removes the manual correction of a merged field; returns the new provenance. */
  dropFieldCorrection(recordId: number, field: string, ctx: CommandContext): Promise<{ value: string | null; provenance: FieldProvenance }>;
  createPerson(researcher: Researcher, ctx: CommandContext): Promise<{ recordId: number }>;
  updatePerson(recordId: number, researcher: Researcher, ctx: CommandContext): Promise<void>;
  setGroups(entries: { recordId: number; groups: string[] }[], ctx: CommandContext): Promise<void>;
  /** « Sans obligation de recherche » ticked or unticked by hand on several records (one manual value per person). */
  setNoResearchDuty(recordIds: number[], value: boolean, ctx: CommandContext): Promise<{ updated: number }>;
  setOpenalexId(recordId: number, openalexId: string, ctx: CommandContext): Promise<void>;
  /** Writes what a reliable list says of memberships (`recordId` = the membership): a confirmation (`null` removes it,
   *  absent leaves it), and/or a membership end (fuzzy date: a departure from the lab). Returns the memberships written. */
  confirmMemberships(entries: MembershipListEntry[], ctx: CommandContext): Promise<number>;
  markAbesSent(entries: { recordId: number; hash: string }[], date: string, ctx: CommandContext): Promise<number>;
  // ── « Mon suivi » quality (docs/domaines/taches-doublons.md) ──
  /** Quality indicators of labs within the scope (403 outside), with Druid's proposals by group. */
  followUpQuality(labs: string[], ctx: CommandContext): Promise<LabQuality[]>;
  /** Current memberships of one lab within the scope (403 outside) missing one field, not answered « unknown ». */
  followUpMissing(input: { lab: string; field: UnknownField }, ctx: CommandContext): Promise<MissingItem[]>;
  /** Current memberships of one lab within the scope (403 outside) not confirmed, or to confirm again. */
  followUpUnconfirmed(input: { lab: string }, ctx: CommandContext): Promise<UnconfirmedItem[]>;
  /** Writes the value Druid proposes on memberships of one group (membership type, arrival date). A membership whose
   * proposal changed, or that left the group, is skipped. */
  confirmFollowUpProposals(input: { field: ProposalField; group: ProposalGroup; membershipIds: number[] }, ctx: CommandContext): Promise<{ updated: number; skipped: number }>;
  /** Records (or withdraws) the lab's « unknown » answer on memberships: the indicator stops asking for the value. */
  setMembershipUnknown(input: { field: UnknownField; membershipIds: number[]; unknown: boolean }, ctx: CommandContext): Promise<{ updated: number }>;
  /** Completes one membership of the scope (« new arrival to complete », LDAP arrival attached): membership type,
   * arrival date and team given, and the values the lab answers « unknown ». 403 outside the scope. */
  completeMembership(input: MembershipCompletion, ctx: CommandContext): Promise<{ updated: number }>;
  /** New structure (lot 2 b); returns its Druid id `S-<rowId>`. */
  createStructure(structure: Structure, ctx: CommandContext): Promise<{ id: string }>;
  updateStructure(recordId: number, structure: Structure, ctx: CommandContext): Promise<void>;
  /** Employing institutions (Administration › Institutions): institution right only; returns the row id. */
  createInstitution(input: InstitutionInput, ctx: CommandContext): Promise<{ id: number }>;
  updateInstitution(recordId: number, input: InstitutionInput, ctx: CommandContext): Promise<void>;
  // ── Duplicates and merges (lot 2 c) ──
  qualifyDuplicates(args: { rowIds: number[]; principalRowId?: number; mode: 'concomitant' | 'successif' | 'a_revoir'; endDate?: string; author: string },
    ctx: CommandContext): Promise<{ updated: number }>;
  unqualifyDuplicates(rowIds: number[], ctx: CommandContext): Promise<{ updated: number }>;
  switchUid(args: { fromUid: string; rowId?: number; toUid: string; author: string }, ctx: CommandContext): Promise<{ updated: number }>;
  mergeRows(args: { keepRowId: number; dropRowId: number; fields: Record<string, any>; author: string; note?: string },
    ctx: CommandContext): Promise<{ logId: number }>;
  restoreMerge(logId: number, ctx: CommandContext): Promise<{ restoredRowId: number }>;
  /** Institution right: deletes the record of the row — its person and every membership, each logged in the merge log
   * first (restorable there). */
  deletePerson(recordId: number, args: { author: string; note?: string }, ctx: CommandContext): Promise<{ logIds: number[]; deletedRows: number[] }>;
  /** Columns of the Annuaire (the record form shows the FTE fields only when they exist). */
  annuaireColumns(): Promise<AnnuaireColumnMeta[]>;
}

// ── LDAP review (Nantes, capability HAS_LDAP) ──

/** Caches written by the LDAP sync scripts (app root of the Nantes server). */
export interface LdapSource {
  status(): Promise<LdapCacheSnapshot>;
  candidates(): Promise<any>;
  structures(): Promise<Record<string, any>>;
}

export interface LdapCommands {
  diff(): Promise<LdapDiff>;
  applyUpdates(ids: string[], ctx: CommandContext): Promise<{ updated: number }>;
  markDeparted(uid: string, date: string, accountLabel: string, ctx: CommandContext): Promise<{ updated: number }>;
  candidatesDiff(): Promise<LdapCandidatesDiff>;
  /** Entries checked in the browser: record and LDAP uid; the LDAP data comes from the candidates cache. */
  applyCandidates(entries: { gristRowId: number; uid: string }[], ctx: CommandContext): Promise<{
    updated: number; skippedDuplicates: { gristRowId: number; uid: string; existingRowId: number }[]; unknown: number;
  }>;
  structuresDiff(): Promise<StructuresLdapDiff>;
  applyStructures(updateIds: string[], createKeys: string[], ctx: CommandContext): Promise<{ updated: number; created: number }>;
}

// ── Identifier alignments ──

/** Caches of the alignment scripts (`idref_align_cache`, `orcid_align_cache`…, `idref_align_qualinka_cache`). */
export interface AlignCacheSource {
  read(name: string): Promise<Record<string, any> | null>;
}

export interface AlignSelection {
  mode: AlignMode;
  selected: string[];
  chosen: Record<string, string>;
  decisions: Record<string, UnifiedArbitrateDecision>;
}

export interface AlignRejection {
  source: UnifiedAlignSource;
  row: { id: string; uid: string; displayName: string; labo?: string };
  candidate: AlignCandidate | IdrefCandidate;
  candidateCount?: number;
  decision: ReviewDecision;
  note: string;
}

export interface AlignCommands {
  unifiedDiff(sources: UnifiedAlignSource[], mode: AlignMode, ctx: CommandContext): Promise<UnifiedAlignDiff>;
  applySelection(selection: AlignSelection, ctx: CommandContext): Promise<{ updated: number }>;
  /** « Mettre à jour » of a replaced IdRef record (verify mode): writes the new PPN found by the run. */
  applyRedirection(rowId: string, ppn: string, ctx: CommandContext): Promise<{ updated: number }>;
  reject(rejection: AlignRejection, ctx: CommandContext): Promise<{ rejected: number; tableCreated: boolean }>;
}
