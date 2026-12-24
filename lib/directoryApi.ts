// Browser client of the directory domain API (/api/v1, docs/decisions/0001-postgresql-seul-stockage.md). The server
// reads the storage (Grist today, PostgreSQL later for the directory), maps it to the
// Druid model and keeps only what the user's rights allow: the browser no longer reads the raw rows.
import { t } from '@lingui/core/macro';
import type { FieldProvenance, FieldSourceDetail, IdentifierSourceDetail, MembershipListEntry, Researcher, Structure } from '../types';
import type { MembershipCompletion, SourceOrderEffectView, SourceOrders } from './directory/ports';
import type { AnnuaireColumnMeta } from './directory/annuaireWrite';
import type { InstitutionInput } from './directory/institutionWrite';
import type { DuplicatesDiff } from './directory/duplicates';
import type { LdapCandidatesDiff, LdapDiff, StructuresLdapDiff } from './directory/ldap';
import type { AlignCandidate, AlignMode, IdrefCandidate, ReviewDecision, UnifiedAlignDiff, UnifiedAlignSource, UnifiedArbitrateDecision } from './directory/alignments';
import type { AbesExportMark, Institution, MergeLogEntry } from './directory/gristMapping';
import type { NewsletterItem } from './publications/newsletter';
import type { NewsletterEditableField } from './publications/store';
import type { AxisReview, AxisReviewInput } from './publications/axisReviews';
import type { SiteImportPlan, SiteImportResult, SiteImportSelection } from './directory/siteImport';
import type { PeopleImportInput, PeopleImportPlan, PeopleImportResult, PeopleImportSelection } from './directory/peopleImport';
import type { StructureIdType, StructureIdentifier } from './structures/identifiers';
import type { StructureAlignOverview } from './structures/alignView';
import type { LabQuality, MissingItem, ProposalField, ProposalGroup, UnconfirmedItem, UnknownField } from './followUpQuality';
import { originHeaders, type AuditOrigin } from './auditOrigin';
import type { HistoryEntry } from './recordHistory';

const DIRECTORY_API_BASE = '/api/v1';

/** `GET /api/v1/<path>` → its `items` (envelope `{ items, updatedAt? }`). Throws on an HTTP error. */
async function fetchItems<T>(path: string): Promise<T[]> {
  const resp = await fetch(`${DIRECTORY_API_BASE}/${path}`, { headers: { Accept: 'application/json' } });
  const resource = path.split(/[/?]/)[0];
  if (!resp.ok) throw new Error(t`Directory unavailable (${resource}, HTTP ${resp.status}).`);
  const body = await resp.json();
  return Array.isArray(body?.items) ? body.items : [];
}

/** `GET /api/v1/<path>` → the JSON answer as is. Throws on an HTTP error. */
async function fetchJson<T>(path: string): Promise<T> {
  const resp = await fetch(`${DIRECTORY_API_BASE}/${path}`, { headers: { Accept: 'application/json' }, cache: 'no-store' });
  const resource = path.split(/[/?]/)[0];
  if (!resp.ok) throw new Error(t`Directory unavailable (${resource}, HTTP ${resp.status}).`);
  return resp.json();
}

/**
 * Write request (JSON body); an error answer throws its `error` text, translated by apiErrorText. `origin`: who makes
 * the write when it is not the person's own form (the page assistant), recorded in the audit log.
 */
async function send<T>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown, origin?: AuditOrigin): Promise<T> {
  const resp = await fetch(`${DIRECTORY_API_BASE}/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...originHeaders(origin) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const payload = await resp.json().catch(() => null);
  const resource = path.split(/[/?]/)[0];
  if (!resp.ok) {
    // Details of the answer (e.g. `updated`: rows already written when a batched write stopped) stay on the error.
    const error = new Error(payload?.error || t`Directory unavailable (${resource}, HTTP ${resp.status}).`);
    throw Object.assign(error, payload && typeof payload === 'object' ? { ...payload, message: error.message } : {});
  }
  return payload as T;
}

export const DirectoryApi = {
  people: (): Promise<Researcher[]> => fetchItems<Researcher>('people'),
  structures: (): Promise<Structure[]> => fetchItems<Structure>('structures'),
  institutions: (): Promise<Institution[]> => fetchItems<Institution>('institutions'),
  /** Quality indicators of the « Mon suivi » page for the labs given (lib/followUpQuality.ts). */
  followUpQuality: (labs: string[]): Promise<LabQuality[]> =>
    fetchItems<LabQuality>(`follow-up/quality?labs=${encodeURIComponent(labs.join(','))}`),
  /** Current memberships of one lab missing a field, not answered « unknown » (« Mon suivi » table entry). */
  followUpMissing: (lab: string, field: UnknownField): Promise<MissingItem[]> =>
    fetchItems<MissingItem>(`follow-up/missing?lab=${encodeURIComponent(lab)}&field=${field}`),
  /** Current memberships of one lab never confirmed or to confirm again (« Confirm my list »). */
  followUpUnconfirmed: (lab: string): Promise<UnconfirmedItem[]> =>
    fetchItems<UnconfirmedItem>(`follow-up/unconfirmed?lab=${encodeURIComponent(lab)}`),
  /** Confirms Druid's proposal of one group on the memberships chosen → { updated, skipped }. */
  confirmFollowUpProposals: (input: { field: ProposalField; group: ProposalGroup; membershipIds: number[] }, origin?: AuditOrigin): Promise<{ updated: number; skipped: number }> =>
    send('POST', 'follow-up/proposals', input, origin),
  /** Completes one membership (« Mon suivi »): type, arrival date, team, values answered « unknown ». */
  completeMembership: (input: MembershipCompletion, origin?: AuditOrigin): Promise<{ updated: number }> =>
    send('POST', 'follow-up/membership', input, origin),
  abesExports: (): Promise<AbesExportMark[]> => fetchItems<AbesExportMark>('abes-exports'),
  merges: (limit: number): Promise<MergeLogEntry[]> => fetchItems<MergeLogEntry>(`merges?limit=${limit}`),
  newsletter: (slug: string): Promise<NewsletterItem[]> =>
    fetchItems<NewsletterItem>(`newsletter?slug=${encodeURIComponent(slug)}`),
  /** Axis reviews of a structure (docs/domaines/tableau-de-bord.md); null on an instance without PostgreSQL (404). */
  axisReviews: async (slug: string): Promise<AxisReview[] | null> => {
    const resource = 'axis-reviews';
    const resp = await fetch(`${DIRECTORY_API_BASE}/${resource}/${encodeURIComponent(slug)}`, { headers: { Accept: 'application/json' }, cache: 'no-store' });
    if (resp.status === 404) return null;
    if (!resp.ok) throw new Error(t`Directory unavailable (${resource}, HTTP ${resp.status}).`);
    const body = await resp.json();
    return Array.isArray(body?.items) ? body.items : [];
  },
  annuaireColumns: (): Promise<AnnuaireColumnMeta[]> => fetchItems<AnnuaireColumnMeta>('people/columns'),
  /** Labs of the directory rows already carrying this uid (within the user's labs). */
  labsOfUid: (uid: string): Promise<string[]> => fetchItems<string>(`people/uid/${encodeURIComponent(uid)}/labs`),

  // ── Writes (lot 2 a) ───────────────────────────────────────────────────
  createPerson: (researcher: Researcher, origin?: AuditOrigin): Promise<{ recordId: number }> => send('POST', 'people', researcher, origin),
  updatePerson: (recordId: number, researcher: Researcher, origin?: AuditOrigin): Promise<unknown> =>
    send('PUT', `people/${recordId}`, researcher, origin),
  /** Sources of the fields merged by source of a record (PostgreSQL, docs/decisions/0010-provenance-par-champ.md). */
  fieldSources: (recordId: number) =>
    fetchJson<{ fields: Record<string, { value: string | null; source: string | null; sources: FieldSourceDetail[] }> }>(`people/${recordId}/field-sources`),
  /** Order of the sources of the record fields (PostgreSQL, institution right; lot 5). */
  sourceOrders: () => fetchJson<SourceOrders>('source-priorities'),
  previewSourceOrder: (field: string, order: string[]) => send<SourceOrderEffectView>('POST', `source-priorities/${encodeURIComponent(field)}/preview`, { order }),
  setSourceOrder: (field: string, order: string[]) => send<SourceOrderEffectView>('PUT', `source-priorities/${encodeURIComponent(field)}`, { order }),
  /** Identifiers of a record and the sources that brought them (PostgreSQL, lot 4 b). */
  identifierSources: (recordId: number) =>
    fetchJson<{ identifiers: Record<string, IdentifierSourceDetail[]> }>(`people/${recordId}/identifier-sources`),
  /** Changes of a record, newest first (PostgreSQL audit log); the page assistant's ones are marked. */
  history: (recordId: number) => fetchJson<{ entries: HistoryEntry[] }>(`people/${recordId}/history`).then((d) => d.entries),
  /** « Back to the sources »: removes the manual correction of a merged field (birth_date, corps_grade). */
  dropFieldCorrection: (recordId: number, field: string, origin?: AuditOrigin) =>
    send<{ value: string | null; provenance: FieldProvenance }>('POST', `people/${recordId}/field-sources/${encodeURIComponent(field)}/drop`, undefined, origin),
  setGroups: (entries: { recordId: number; groups: string[] }[], origin?: AuditOrigin): Promise<unknown> =>
    send('PATCH', 'people/groups', { entries }, origin),
  /** « Sans obligation de recherche » ticked (true) or unticked (false) by hand on several records → persons updated. */
  setNoResearchDuty: (recordIds: number[], value: boolean, origin?: AuditOrigin) =>
    send<{ updated: number }>('PATCH', 'people/no-research-duty', { recordIds, value }, origin),
  setOpenalexId: (recordId: number, openalexId: string, origin?: AuditOrigin): Promise<unknown> =>
    send('PATCH', `people/${recordId}/openalex-id`, { openalexId }, origin),
  confirmMemberships: async (entries: MembershipListEntry[], origin?: AuditOrigin): Promise<number> =>
    (await send<{ updated: number }>('POST', 'people/confirmations', { entries }, origin)).updated,
  markAbesSent: async (entries: { recordId: number; hash: string }[], date: string, origin?: AuditOrigin): Promise<number> =>
    (await send<{ updated: number }>('POST', 'abes-exports', { entries, date }, origin)).updated,
  duplicates: (): Promise<DuplicatesDiff> => fetchJson('duplicates'),
  recordRows: (ids: number[]): Promise<{ rowId: number; fields: Record<string, any> }[]> =>
    fetchItems(`people/rows?ids=${ids.join(',')}`),
  qualifyDuplicates: (args: { rowIds: number[]; principalRowId?: number; mode: 'concomitant' | 'successif' | 'a_revoir'; endDate?: string; author: string }, origin?: AuditOrigin) =>
    send<{ updated: number }>('POST', 'duplicates/qualification', args, origin),
  unqualifyDuplicates: (rowIds: number[]) => send<{ updated: number }>('POST', 'duplicates/unqualification', { rowIds }),
  switchUid: (args: { fromUid: string; rowId?: number; toUid: string; author: string }) =>
    send<{ updated: number }>('POST', 'people/uid-switch', args),
  mergeRows: (args: { keepRowId: number; dropRowId: number; fields: Record<string, any>; author: string; note?: string }) =>
    send<{ logId: number }>('POST', 'merges', args),
  restoreMerge: (logId: number) => send<{ restoredRowId: number }>('POST', `merges/${logId}/restore`, {}),
  deletePerson: (recordId: number, args: { author: string; note?: string }) =>
    send<{ logIds: number[]; deletedRows: number[] }>('POST', `people/${recordId}/deletion`, args),
  ldapDiff: (): Promise<LdapDiff> => fetchJson('ldap/diff'),
  ldapCandidates: (): Promise<LdapCandidatesDiff> => fetchJson('ldap/candidates'),
  ldapStructures: (): Promise<StructuresLdapDiff> => fetchJson('ldap/structures'),
  applyLdapUpdates: (ids: string[], origin?: AuditOrigin) => send<{ updated: number }>('POST', 'ldap/updates', { ids }, origin),
  markLdapDeparted: (uid: string, date: string, accountLabel: string, origin?: AuditOrigin) =>
    send<{ updated: number }>('POST', 'ldap/departures', { uid, date, accountLabel }, origin),
  applyLdapCandidates: (entries: { gristRowId: number; uid: string }[], origin?: AuditOrigin) =>
    send<{ updated: number; skippedDuplicates: { gristRowId: number; uid: string; existingRowId: number }[]; unknown: number }>(
      'POST', 'ldap/candidates', { entries }, origin),
  applyStructuresLdap: (updateIds: string[], createKeys: string[]) =>
    send<{ updated: number; created: number }>('POST', 'ldap/structures', { updateIds, createKeys }),
  // Structure identifiers and their alignment (docs/domaines/saas.md).
  structureAlignment: (): Promise<StructureAlignOverview> => fetchJson('structures/alignment'),
  structureIdentifiers: (recordId: number): Promise<StructureIdentifier[]> => fetchItems<StructureIdentifier>(`structures/${recordId}/identifiers`),
  acceptStructureCandidates: (items: { structureId: number; type: StructureIdType; candidateId: string }[], origin?: AuditOrigin) =>
    send<{ accepted: number }>('POST', 'structures/alignment/accept', { items }, origin),
  rejectStructureCandidate: (item: { structureId: number; type: StructureIdType; candidateId: string; note?: string | null }, origin?: AuditOrigin) =>
    send<{ rejected: number }>('POST', 'structures/alignment/reject', item, origin),
  addStructureIdentifier: async (recordId: number, type: StructureIdType, value: string, primary?: boolean, origin?: AuditOrigin): Promise<StructureIdentifier[]> =>
    (await send<{ items: StructureIdentifier[] }>('POST', `structures/${recordId}/identifiers`, { type, value, primary }, origin)).items,
  removeStructureIdentifier: async (recordId: number, type: StructureIdType, value: string, note?: string | null): Promise<StructureIdentifier[]> =>
    (await send<{ items: StructureIdentifier[] }>('POST', `structures/${recordId}/identifiers/remove`, { type, value, note })).items,
  setPrimaryStructureIdentifier: async (recordId: number, type: StructureIdType, value: string, origin?: AuditOrigin): Promise<StructureIdentifier[]> =>
    (await send<{ items: StructureIdentifier[] }>('POST', `structures/${recordId}/identifiers/primary`, { type, value }, origin)).items,
  alignmentsUnified: (sources: UnifiedAlignSource[], mode: AlignMode): Promise<UnifiedAlignDiff> =>
    fetchJson(`alignments/unified?mode=${mode}&sources=${sources.join(',')}`),
  applyAlignSelection: (selection: { mode: AlignMode; selected: string[]; chosen: Record<string, string>; decisions: Record<string, UnifiedArbitrateDecision> }, origin?: AuditOrigin) =>
    send<{ updated: number }>('POST', 'alignments/apply', selection, origin),
  applyIdrefRedirection: (rowId: string, ppn: string, origin?: AuditOrigin) => send<{ updated: number }>('POST', 'alignments/redirection', { rowId, ppn }, origin),
  rejectAlignCandidate: (rejection: {
    source: UnifiedAlignSource; row: { id: string; uid: string; displayName: string; labo?: string };
    candidate: AlignCandidate | IdrefCandidate; candidateCount: number; decision: ReviewDecision; note: string;
  }, origin?: AuditOrigin) => send<{ rejected: number; tableCreated: boolean }>('POST', 'alignments/reject', rejection, origin),
  updateNewsletterItem: (id: number, fields: Partial<Record<NewsletterEditableField, string>>, origin?: AuditOrigin) =>
    send<{ ok: true }>('PATCH', `newsletter/${id}`, { fields }, origin),
  /** Records the review of the current user on a publication (one per publication and structure). */
  saveAxisReview: async (slug: string, input: AxisReviewInput, origin?: AuditOrigin): Promise<AxisReview> =>
    (await send<{ item: AxisReview }>('PUT', `axis-reviews/${encodeURIComponent(slug)}`, input, origin)).item,
  deleteAxisReview: (slug: string, workKey: string, origin?: AuditOrigin) =>
    send<{ ok: true }>('DELETE', `axis-reviews/${encodeURIComponent(slug)}?workKey=${encodeURIComponent(workKey)}`, undefined, origin),
  createStructure: async (structure: Structure, origin?: AuditOrigin): Promise<string> => (await send<{ id: string }>('POST', 'structures', structure, origin)).id,
  updateStructure: (recordId: number, structure: Structure, origin?: AuditOrigin): Promise<unknown> => send('PUT', `structures/${recordId}`, structure, origin),
  // Employing institutions (Administration › Institutions): institution right.
  createInstitution: async (input: InstitutionInput, origin?: AuditOrigin): Promise<number> => (await send<{ id: number }>('POST', 'institutions', input, origin)).id,
  updateInstitution: (recordId: number, input: InstitutionInput, origin?: AuditOrigin): Promise<unknown> => send('PUT', `institutions/${recordId}`, input, origin),
  // Lab website directory import (lot 8 d): file exported by druid-biblio's sync-annuaire-site skill.
  siteImportPreview: (document: unknown): Promise<SiteImportPlan> => send('POST', 'site-imports/preview', { document }),
  siteImportApply: (document: unknown, selection: SiteImportSelection): Promise<SiteImportResult> =>
    send('POST', 'site-imports/apply', { document, selection }),
  // Spreadsheet of researchers (SaaS lot 5 a).
  peopleImportPreview: (input: PeopleImportInput): Promise<PeopleImportPlan> => send('POST', 'people-imports/preview', { input }),
  peopleImportApply: (input: PeopleImportInput, selection: PeopleImportSelection): Promise<PeopleImportResult> =>
    send('POST', 'people-imports/apply', { input, selection }),
};
