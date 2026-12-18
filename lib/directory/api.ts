// Directory domain API (/api/v1).
//
// One Hono application, runtime-agnostic (Web Request/Response only), served by server.cjs on Nantes
// (through the server-api.cjs bundle, see server/apiV1.ts) and by functions/api/v1 on Cloudflare. The host
// passes, per request, the stores of its instance and the scope of the authenticated user as Hono
// bindings: this module never reads a session, a header or an environment variable itself.
//
// Routes: each one carries a comment just above it (what it does, its answer, the right it needs beyond the scope
// checked by the commands) and reads its body with one of the schemas of REQUEST_BODIES. scripts/docs/reference.ts
// gathers both into the reference of the API (docs/reference/routes.md, docs/reference/openapi.json), checked by the CI:
// a route without comment, or a body schema missing from REQUEST_BODIES, fails it.
// Every write answer carries an `X-Druid-Audit` header (JSON list of the writes) that the host moves to
// its audit log and never forwards to the browser.
import { Hono } from 'hono';
import { z } from 'zod';
import { normalizeAcronym } from '../normalize';
import type { DirectoryRepository, DirectoryScope } from './ports';
import type { PublicationsStore } from '../publications/store';
import { AXIS_REVIEW_DECISIONS, normalizeReviewInput } from '../publications/axisReviews';
import type { AlignCommands, CommandContext, DirectoryCommands, LdapCommands, WriteAudit } from './ports';
import type { StructureAlignCommands } from '../structures/pg/alignCommands';
import { STRUCTURE_ID_TYPES } from '../structures/identifiers';
import { UNIFIED_ALIGN_SOURCES, UnifiedAlignSource } from './alignments';
import { ApiError } from './errors';
import { isRetryableTransactionError } from '../db/retryable.ts';
import { applySiteImport, planSiteImport, SiteImportDocumentSchema, SiteImportSelectionSchema } from './siteImport';
import { UNKNOWN_FIELDS, type UnknownField } from '../followUpQuality';
import { applyPeopleImport, PeopleImportInputSchema, PeopleImportSelectionSchema, planPeopleImport } from './peopleImport';
import type { AuditOrigin } from '../auditOrigin';

interface DirectoryApiBindings {
  repository: DirectoryRepository;
  /** Publications side (D10): news items and axis reviews. */
  publications: PublicationsStore;
  /** Write commands; absent on a host without writes (tests of the read routes). */
  commands?: DirectoryCommands;
  /** Alignment commands (caches of the alignment scripts). */
  align?: AlignCommands;
  /** LDAP review commands; absent on an instance without LDAP (Cloudflare). */
  ldap?: LdapCommands;
  /** Identifiers of the structures and their alignment (PostgreSQL storage only, docs/domaines/saas.md). */
  structureAlign?: StructureAlignCommands;
  /** null = no authenticated user. */
  scope: DirectoryScope | null;
  /** Authenticated user, recorded as the author of the writes (PostgreSQL audit log). */
  actor?: string;
  /** Origin of the writes (audit_log.origin), from the request header X-Druid-Origin; absent = a form or a job. */
  origin?: AuditOrigin;
  /** Why this instance refuses every write (read-only demo, no Cloudflare Access identity), null = allowed. */
  writeRefusal?: { status: 403; error: string } | null;
}

type Env = { Bindings: DirectoryApiBindings; Variables: { audit: WriteAudit[] } };

export const AUDIT_HEADER = 'X-Druid-Audit';

// Request bodies: structure only (the record itself is the client's Researcher object, mapped field by field
// by lib/directory/annuaireWrite.ts; unknown keys are kept).
const RecordId = z.number().int().positive();
const ResearcherBody = z.object({
  lastName: z.string(),
  firstName: z.string(),
  affiliations: z.array(z.looseObject({})),
  employment: z.looseObject({}),
  identifiers: z.looseObject({}),
}).loose();
const StructureBody = z.looseObject({ acronym: z.string().optional(), level: z.union([z.string(), z.number()]).optional() });
const RowIds = z.array(RecordId).min(1).max(500);
const InstitutionBody = z.object({
  name: z.string(), label: z.string().optional(), uai: z.string().optional(), ror: z.string().optional(), idref: z.string().optional(),
});
const QualifyBody = z.object({
  rowIds: RowIds, principalRowId: RecordId.optional(), mode: z.enum(['concomitant', 'successif', 'a_revoir']),
  endDate: z.string().optional(), author: z.string(),
});
const UnqualifyBody = z.object({ rowIds: RowIds });
const UidSwitchBody = z.object({ fromUid: z.string(), rowId: RecordId.optional(), toUid: z.string(), author: z.string() });
const MergeBody = z.object({ keepRowId: RecordId, dropRowId: RecordId, fields: z.record(z.string(), z.unknown()), author: z.string(), note: z.string().optional() });
const DeletionBody = z.object({ author: z.string().max(200), note: z.string().max(2000).optional() });
const LdapIdsBody = z.object({ ids: z.array(z.string()).max(20000) });
const LdapDepartureBody = z.object({ uid: z.string().min(1), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), accountLabel: z.string() });
const LdapCandidatesBody = z.object({ entries: z.array(z.object({ gristRowId: RecordId, uid: z.string().min(1) })).max(20000) });
const LdapStructuresBody = z.object({ updateIds: z.array(z.string()), createKeys: z.array(z.string()) });
const AlignMode = z.enum(['search', 'verify']);
const AlignSourceEnum = z.enum(['idref', 'orcid', 'hal', 'openalex', 'scopus']);
const AlignApplyBody = z.object({
  mode: AlignMode, selected: z.array(z.string()).max(50000),
  chosen: z.record(z.string(), z.string()), decisions: z.record(z.string(), z.enum(['confirm', 'detach', 'ignore'])),
});
const AlignRedirectionBody = z.object({ rowId: z.string().regex(/^G-\d+$/), ppn: z.string().min(1) });
const StructureIdTypeEnum = z.enum(STRUCTURE_ID_TYPES);
const StructureCandidateRef = z.object({ structureId: RecordId, type: StructureIdTypeEnum, candidateId: z.string().min(1).max(200) });
const StructureAcceptBody = z.object({ items: z.array(StructureCandidateRef).min(1).max(2000) });
const StructureRejectBody = StructureCandidateRef.extend({ note: z.string().max(2000).optional().nullable() });
const StructureIdentifierBody = z.object({ type: StructureIdTypeEnum, value: z.string().min(1).max(200), primary: z.boolean().optional(), note: z.string().max(2000).optional().nullable() });
const AlignRejectBody = z.object({
  source: AlignSourceEnum,
  row: z.object({ id: z.string().regex(/^G-\d+$/), uid: z.string(), displayName: z.string(), labo: z.string().optional() }),
  candidate: z.looseObject({}).refine((c: any) => typeof c.id === 'string' || typeof c.ppn === 'string'),
  candidateCount: z.number().int().min(0).optional(),
  decision: z.enum(['Rejeté', 'Identité mêlée']),
  note: z.string().max(2000).default(''),
});
const NewsletterPatchBody = z.object({
  fields: z.object({
    statut: z.enum(['genere', 'envoye', 'valide', 'rejete', 'publie']).optional(),
    accroche: z.string().max(5000).optional(), resume: z.string().max(20000).optional(),
    valide_le: z.string().max(40).optional(), valide_par: z.string().max(200).optional(),
  }).strict().refine((f) => Object.keys(f).length > 0),
});
const AxisReviewBody = z.object({
  workKey: z.string().min(1).max(600), doi: z.string().max(300).optional(), title: z.string().max(2000).optional(),
  decision: z.enum(AXIS_REVIEW_DECISIONS), axes: z.array(z.string().max(300)).max(10).optional(),
  autoAxis: z.string().max(300).optional(), autoConfidence: z.number().min(0).max(1).nullable().optional(), note: z.string().max(2000).optional(),
});
const SiteImportPreviewBody = z.object({ document: SiteImportDocumentSchema });
const SiteImportApplyBody = z.object({ document: SiteImportDocumentSchema, selection: SiteImportSelectionSchema });
const PeopleImportPreviewBody = z.object({ input: PeopleImportInputSchema });
const PeopleImportApplyBody = z.object({ input: PeopleImportInputSchema, selection: PeopleImportSelectionSchema });
const GroupsBody = z.object({ entries: z.array(z.object({ recordId: RecordId, groups: z.array(z.string()) })) });
const OpenalexBody = z.object({ openalexId: z.string() });
const NoResearchDutyBody = z.object({ recordIds: z.array(RecordId).min(1).max(5000), value: z.boolean() });
const ConfirmationsBody = z.object({
  entries: z.array(z.object({
    recordId: RecordId,
    confirmation: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), source: z.string().optional(), by: z.string().optional() }).nullable().optional(),
    endDate: z.string().regex(/^\d{4}(-\d{2}(-\d{2})?)?$/).optional(),
    clearEmploymentEnd: z.boolean().optional(),
  })),
});
const FollowUpProposalsBody = z.object({
  field: z.enum(['membership_type', 'arrival_date']),
  group: z.enum(['tenured', 'phd_student', 'partner', 'employment_start']),
  membershipIds: z.array(RecordId).min(1).max(5000),
});
const FollowUpUnknownBody = z.object({
  field: z.enum(UNKNOWN_FIELDS),
  membershipIds: z.array(RecordId).min(1).max(5000),
  unknown: z.boolean(),
});
const FollowUpMembershipBody = z.object({
  membershipId: RecordId,
  membershipType: z.enum(['stat_mmb', 'assoc_mmb', 'second_mmb', 'visit_mmb']).optional(),
  arrivalDate: z.string().max(20).optional(),
  team: z.string().max(200).optional(),
  unknown: z.array(z.enum(UNKNOWN_FIELDS)).max(3).optional(),
});
const AbesBody = z.object({
  entries: z.array(z.object({ recordId: RecordId, hash: z.string().min(1) })),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
/** Request bodies by name: the OpenAPI document describes each route with the schema its handler reads. */
export const REQUEST_BODIES = {
  AbesBody,
  AlignApplyBody,
  AlignRedirectionBody,
  AlignRejectBody,
  AxisReviewBody,
  ConfirmationsBody,
  DeletionBody,
  FollowUpMembershipBody,
  FollowUpProposalsBody,
  FollowUpUnknownBody,
  GroupsBody,
  InstitutionBody,
  LdapCandidatesBody,
  LdapDepartureBody,
  LdapIdsBody,
  LdapStructuresBody,
  MergeBody,
  NewsletterPatchBody,
  NoResearchDutyBody,
  OpenalexBody,
  PeopleImportApplyBody,
  PeopleImportPreviewBody,
  QualifyBody,
  ResearcherBody,
  SiteImportApplyBody,
  SiteImportPreviewBody,
  StructureAcceptBody,
  StructureBody,
  StructureIdentifierBody,
  StructureRejectBody,
  UidSwitchBody,
  UnqualifyBody,
} as const;

const NO_STORE = { 'Cache-Control': 'no-store' };
const MAX_MERGES = 500;

/** Same rule as server.cjs canAccessSlug: institution right, or one of the user's labs. */
export const scopeAllowsSlug = (scope: DirectoryScope, slug: string): boolean =>
  scope.all || scope.labAnchors.includes(normalizeAcronym(slug));

export const createDirectoryApi = (): Hono<Env> => {
  const app = new Hono<Env>().basePath('/api/v1');

  app.use('*', async (c, next) => {
    if (!c.env?.scope) return c.json({ error: 'Unauthorized' }, 401, NO_STORE);
    await next();
  });

  // Researchers of the user's labs ({ items, updatedAt }); `?lab=<acronym>` narrows to one of them (403 outside the scope).
  app.get('/people', async (c) => {
    // `?lab=`: the rows of one lab only (a client rebuilding a lab's staff must not load the whole directory), with the
    // same lab rule as the scope (normalized LABO of the row).
    const lab = c.req.query('lab');
    if (lab === undefined) return c.json(await c.env.repository.people(c.env.scope!), 200, NO_STORE);
    const anchor = normalizeAcronym(lab);
    if (!anchor) return c.json({ error: 'Invalid lab' }, 400, NO_STORE);
    if (!scopeAllowsSlug(c.env.scope!, anchor)) return c.json({ error: 'Forbidden' }, 403, NO_STORE);
    return c.json(await c.env.repository.people({ all: false, labAnchors: [anchor] }), 200, NO_STORE);
  });
  // Every structure ({ items, updatedAt }).
  app.get('/structures', async (c) => c.json(await c.env.repository.structures(), 200, NO_STORE));
  // Overview of the « Structures » alignment tab (institution right).
  app.get('/structures/alignment', async (c) => {
    if (!c.env.structureAlign) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    return c.json(await c.env.structureAlign.overview(ctxOf(c as any)), 200, NO_STORE);
  });
  // Confirmed identifiers of every structure: the feed of the ETL.
  app.get('/structures/identifiers', async (c) => {
    if (!c.env.structureAlign) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    return c.json({ items: await c.env.structureAlign.feed(ctxOf(c as any)) }, 200, NO_STORE);
  });
  // Identifiers of one structure, every status (any authenticated user).
  app.get('/structures/:recordId/identifiers', async (c) => {
    if (!c.env.structureAlign) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    const recordId = recordIdOf(c.req.param('recordId'));
    if (!recordId) return c.json({ error: 'Invalid id' }, 400, NO_STORE);
    return c.json({ items: await c.env.structureAlign.identifiers(recordId, ctxOf(c as any)) }, 200, NO_STORE);
  });
  // Every institution (employers and supervising bodies) ({ items, updatedAt }).
  app.get('/institutions', async (c) => c.json(await c.env.repository.institutions(), 200, NO_STORE));
  // Records of the user's labs already sent to the ABES, with the hash of what was sent.
  app.get('/abes-exports', async (c) => c.json(await c.env.repository.abesExports(c.env.scope!), 200, NO_STORE));

  // Merge history of the Merges tab (« À traiter », admins): institution tool, never for a lab right.
  app.get('/merges', async (c) => {
    if (!c.env.scope!.all) return c.json({ error: 'Forbidden' }, 403, NO_STORE);
    const limit = Math.min(Math.max(Number.parseInt(c.req.query('limit') || '50', 10) || 50, 1), MAX_MERGES);
    return c.json(await c.env.repository.merges(limit), 200, NO_STORE);
  });

  // News items of a structure of the user (`?slug=<slug>`).
  app.get('/newsletter', async (c) => {
    const slug = String(c.req.query('slug') || '').trim();
    if (!slug) return c.json({ error: 'Invalid slug' }, 400, NO_STORE);
    if (!scopeAllowsSlug(c.env.scope!, slug)) return c.json({ error: 'Forbidden' }, 403, NO_STORE);
    return c.json({ items: await c.env.publications.newsletter(slug) }, 200, NO_STORE);
  });

  // Decisions of the users on the axes of the publications of a structure ({ items }). Classification of publications,
  // no personal data: reads open to every authenticated user (a report shared with a lab right shows the same axes as
  // the Axes tab); writes within the structure's own right.
  app.get('/axis-reviews/:slug', async (c) => c.json({ items: await c.env.publications.axisReviews(c.req.param('slug')) }, 200, NO_STORE));

  // Columns of the directory record, with their type, for the table view and the imports.
  app.get('/people/columns', async (c) => {
    if (!c.env.commands) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    return c.json({ items: await c.env.commands.annuaireColumns() }, 200, NO_STORE);
  });
  // LDAP review: institution tools (the caches hold the LDAP data of the whole university).
  const ldapOf = (c: { env: DirectoryApiBindings }) => {
    if (!c.env.ldap) return null;
    if (!c.env.scope!.all) throw new ApiError(403, 'Forbidden');
    return c.env.ldap;
  };
  // LDAP review: differences between the LDAP cache and the directory (institution right; LDAP instances only).
  app.get('/ldap/diff', async (c) => {
    const ldap = ldapOf(c);
    return ldap ? c.json(await ldap.diff(), 200, NO_STORE) : c.json({ error: 'Unknown API route' }, 404, NO_STORE);
  });
  // LDAP review: records without uid that an LDAP account could match (institution right; LDAP instances only).
  app.get('/ldap/candidates', async (c) => {
    const ldap = ldapOf(c);
    return ldap ? c.json(await ldap.candidatesDiff(), 200, NO_STORE) : c.json({ error: 'Unknown API route' }, 404, NO_STORE);
  });
  // LDAP review: structures of the LDAP missing or different in the directory (institution right; LDAP instances only).
  app.get('/ldap/structures', async (c) => {
    const ldap = ldapOf(c);
    return ldap ? c.json(await ldap.structuresDiff(), 200, NO_STORE) : c.json({ error: 'Unknown API route' }, 404, NO_STORE);
  });
  // Unified alignment page: records with something to decide, by source (`?mode=search|verify&sources=idref,orcid,…`); institution
  // right, or a correspondent for the identifiers (the records of its labs: lib/directory/pg/alignCommands.ts).
  app.get('/alignments/unified', async (c) => {
    if (!c.env.align) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    const mode = AlignMode.safeParse(c.req.query('mode') || 'search');
    const requested = String(c.req.query('sources') || '').split(',').filter(Boolean);
    const sources = (requested.length ? requested : UNIFIED_ALIGN_SOURCES) as UnifiedAlignSource[];
    if (!mode.success || !sources.every((s) => (UNIFIED_ALIGN_SOURCES as string[]).includes(s))) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.align.unifiedDiff(sources, mode.data, { scope: c.env.scope!, audit: () => {} }), 200, NO_STORE);
  });
  // Duplicate groups among the records of the user's labs (DuplicatesDiff).
  app.get('/duplicates', async (c) => c.json(await c.env.repository.duplicates(c.env.scope!), 200, NO_STORE));
  // Sources of the fields merged by source of a record, with their values and conflicts.
  app.get('/people/:recordId/field-sources', async (c) => {
    const recordId = recordIdOf(c.req.param('recordId'));
    if (!recordId) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    if (!c.env.commands) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    return c.json({ fields: await c.env.commands.fieldSources(recordId, ctxOf(c)) }, 200, NO_STORE);
  });
  // Identifiers of a record and the sources that brought them.
  app.get('/people/:recordId/identifier-sources', async (c) => {
    const recordId = recordIdOf(c.req.param('recordId'));
    if (!recordId) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    if (!c.env.commands) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    return c.json({ identifiers: await c.env.commands.identifierSources(recordId, ctxOf(c)) }, 200, NO_STORE);
  });
  // Changes of a record (audit log), newest first.
  app.get('/people/:recordId/history', async (c) => {
    const recordId = recordIdOf(c.req.param('recordId'));
    if (!recordId) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    if (!c.env.commands) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    return c.json({ entries: await c.env.commands.history(recordId, ctxOf(c)) }, 200, NO_STORE);
  });
  // Order of the sources of each merged field of the records (institution right).
  app.get('/source-priorities', async (c) => {
    if (!c.env.commands) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    return c.json(await c.env.commands.sourceOrders(ctxOf(c)), 200, NO_STORE);
  });
  // Raw directory rows of the scope (`?ids=1,2`, at most 500), for the merge assistant.
  app.get('/people/rows', async (c) => {
    const ids = String(c.req.query('ids') || '').split(',').filter(Boolean).map(Number);
    if (ids.length === 0 || ids.length > 500 || !ids.every((n) => Number.isInteger(n) && n > 0)) return c.json({ error: 'Invalid record identifiers' }, 400, NO_STORE);
    return c.json({ items: await c.env.repository.recordRows(ids, c.env.scope!) }, 200, NO_STORE);
  });
  // Labs of the records carrying this uid, within the user's labs.
  app.get('/people/uid/:uid/labs', async (c) =>
    c.json({ items: await c.env.repository.labsOfUid(c.req.param('uid'), c.env.scope!) }, 200, NO_STORE));

  // ── Writes ──────────────────────────────────────────────────────────────
  const writes = new Hono<Env>();
  writes.use('*', async (c, next) => {
    if (c.req.method === 'GET' || c.req.method === 'HEAD') return next();
    if (c.env.writeRefusal) return c.json({ error: c.env.writeRefusal.error }, c.env.writeRefusal.status, NO_STORE);
    if (!c.env.commands) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    c.set('audit', []);
    await next();
    const audit = c.get('audit');
    if (audit.length) c.res.headers.set(AUDIT_HEADER, JSON.stringify(audit));
  });
  const ctxOf = (c: { env: DirectoryApiBindings; get: (k: 'audit') => WriteAudit[] }): CommandContext =>
    ({ scope: c.env.scope!, actor: c.env.actor, origin: c.env.origin, audit: (entry) => c.get('audit').push(entry) });
  /** Parsed JSON body, or null when it does not match the schema. */
  const bodyOf = async <T>(c: { req: { json: () => Promise<unknown> } }, schema: z.ZodType<T>): Promise<T | null> => {
    const parsed = schema.safeParse(await c.req.json().catch(() => undefined));
    return parsed.success ? parsed.data : null;
  };
  const recordIdOf = (raw: string): number | null => (/^\d+$/.test(raw) && Number(raw) > 0 ? Number(raw) : null);

  // Creates a record (Researcher) → 201 { recordId }; the scope is checked by the command.
  writes.post('/people', async (c) => {
    const body = await bodyOf(c, ResearcherBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.commands!.createPerson(body as any, ctxOf(c)), 201, NO_STORE);
  });
  // Sets the groups of several records ({ entries: [{ recordId, groups }] }).
  writes.patch('/people/groups', async (c) => {
    const body = await bodyOf(c, GroupsBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    await c.env.commands!.setGroups(body.entries, ctxOf(c));
    return c.json({ ok: true }, 200, NO_STORE);
  });
  // Ticks or unticks « Sans obligation de recherche » on several records ({ recordIds, value }) → { updated } persons.
  writes.patch('/people/no-research-duty', async (c) => {
    const body = await bodyOf(c, NoResearchDutyBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.commands!.setNoResearchDuty(body.recordIds, body.value, ctxOf(c)), 200, NO_STORE);
  });
  // What a reliable list says of memberships: confirmation (`null` removes it) and/or membership end → { updated }.
  writes.post('/people/confirmations', async (c) => {
    const body = await bodyOf(c, ConfirmationsBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json({ updated: await c.env.commands!.confirmMemberships(body.entries, ctxOf(c)) }, 200, NO_STORE);
  });
  // « Mon suivi » quality indicators of labs (`?labs=A,B`) within the user's scope ({ items }): filled values per field
  // and lab, against their threshold, with Druid's proposals by group.
  writes.get('/follow-up/quality', async (c) => {
    const labs = String(c.req.query('labs') || '').split(',').map((l) => l.trim()).filter(Boolean);
    if (!c.env.commands) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    if (!labs.length || labs.length > 200) return c.json({ error: 'Invalid labs' }, 400, NO_STORE);
    return c.json({ items: await c.env.commands!.followUpQuality(labs, ctxOf(c)) }, 200, NO_STORE);
  });
  // « Mon suivi » table entry: current memberships of one lab of the user's scope (`?lab=&field=membership_type|arrival_date|team`)
  // missing that field and not answered « unknown », the latest arrivals first ({ items }).
  writes.get('/follow-up/missing', async (c) => {
    const lab = String(c.req.query('lab') || '').trim();
    const field = String(c.req.query('field') || '');
    if (!c.env.commands) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    if (!lab) return c.json({ error: 'Invalid labs' }, 400, NO_STORE);
    if (!(UNKNOWN_FIELDS as readonly string[]).includes(field)) return c.json({ error: 'Invalid field' }, 400, NO_STORE);
    return c.json({ items: await c.env.commands!.followUpMissing({ lab, field: field as UnknownField }, ctxOf(c)) }, 200, NO_STORE);
  });
  // « Confirm my list »: current memberships of one lab of the user's scope (`?lab=`) never confirmed or confirmed more
  // than 18 months ago, never confirmed first ({ items }). The confirmation itself goes through POST people/confirmations.
  writes.get('/follow-up/unconfirmed', async (c) => {
    const lab = String(c.req.query('lab') || '').trim();
    if (!c.env.commands) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    if (!lab) return c.json({ error: 'Invalid labs' }, 400, NO_STORE);
    return c.json({ items: await c.env.commands!.followUpUnconfirmed({ lab }, ctxOf(c)) }, 200, NO_STORE);
  });
  // Confirms Druid's proposal of one group on memberships of the user's labs (membership type, arrival date)
  // → { updated, skipped }: a membership whose proposal changed meanwhile is skipped.
  writes.post('/follow-up/proposals', async (c) => {
    const body = await bodyOf(c, FollowUpProposalsBody);
    const fieldOf = { membership_type: ['tenured', 'phd_student', 'partner'], arrival_date: ['employment_start'] };
    if (!body || !fieldOf[body.field].includes(body.group)) return c.json({ error: 'Invalid proposal' }, 400, NO_STORE);
    return c.json(await c.env.commands!.confirmFollowUpProposals(body as any, ctxOf(c)), 200, NO_STORE);
  });
  // Records (`unknown: true`) or withdraws the lab's « unknown » answer on memberships of the user's labs → { updated }.
  writes.post('/follow-up/unknown', async (c) => {
    const body = await bodyOf(c, FollowUpUnknownBody);
    if (!body) return c.json({ error: 'Invalid answer' }, 400, NO_STORE);
    return c.json(await c.env.commands!.setMembershipUnknown(body, ctxOf(c)), 200, NO_STORE);
  });
  // Completes one membership of the user's labs (« Mon suivi »: new arrival, LDAP arrival attached): membership type,
  // arrival date, team, and the values answered « unknown » → { updated }.
  writes.post('/follow-up/membership', async (c) => {
    const body = await bodyOf(c, FollowUpMembershipBody);
    if (!body) return c.json({ error: 'Invalid answer' }, 400, NO_STORE);
    return c.json(await c.env.commands!.completeMembership(body, ctxOf(c)), 200, NO_STORE);
  });
  // Updates a record (the full Researcher object; fields merged by source become manual corrections).
  writes.put('/people/:recordId', async (c) => {
    const recordId = recordIdOf(c.req.param('recordId'));
    const body = await bodyOf(c, ResearcherBody);
    if (!recordId || !body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    await c.env.commands!.updatePerson(recordId, body as any, ctxOf(c));
    return c.json({ ok: true }, 200, NO_STORE);
  });
  // « Back to the sources »: removes the manual correction of a merged field of the record.
  writes.post('/people/:recordId/field-sources/:field/drop', async (c) => {
    const recordId = recordIdOf(c.req.param('recordId'));
    if (!recordId) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.commands!.dropFieldCorrection(recordId, c.req.param('field'), ctxOf(c)), 200, NO_STORE);
  });
  // What a new order of the sources of a field would change ({ order: string[] }), without writing (institution right).
  writes.post('/source-priorities/:field/preview', async (c) => {
    const body = await c.req.json().catch(() => null) as { order?: unknown } | null;
    return c.json(await c.env.commands!.previewSourceOrder(c.req.param('field'), body?.order, ctxOf(c)), 200, NO_STORE);
  });
  // Sets the order of the sources of a field ({ order: string[] }) and recomputes its records (institution right).
  writes.put('/source-priorities/:field', async (c) => {
    const body = await c.req.json().catch(() => null) as { order?: unknown } | null;
    return c.json(await c.env.commands!.setSourceOrder(c.req.param('field'), body?.order, ctxOf(c)), 200, NO_STORE);
  });
  // Sets the OpenAlex author id of a record.
  writes.patch('/people/:recordId/openalex-id', async (c) => {
    const recordId = recordIdOf(c.req.param('recordId'));
    const body = await bodyOf(c, OpenalexBody);
    if (!recordId || !body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    await c.env.commands!.setOpenalexId(recordId, body.openalexId, ctxOf(c));
    return c.json({ ok: true }, 200, NO_STORE);
  });
  // Marks records as sent to the ABES on a date ({ entries: [{ recordId, hash }], date }) → { updated }.
  writes.post('/abes-exports', async (c) => {
    const body = await bodyOf(c, AbesBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json({ updated: await c.env.commands!.markAbesSent(body.entries, body.date, ctxOf(c)) }, 200, NO_STORE);
  });
  // Creates a structure → 201 { id: 'S-<rowId>' }.
  writes.post('/structures', async (c) => {
    const body = await bodyOf(c, StructureBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.commands!.createStructure(body as any, ctxOf(c)), 201, NO_STORE);
  });
  // Accepts identifier candidates of structures (institution right).
  writes.post('/structures/alignment/accept', async (c) => {
    if (!c.env.structureAlign) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    const body = await bodyOf(c, StructureAcceptBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.structureAlign.accept(body.items, ctxOf(c)), 200, NO_STORE);
  });
  // Rejects an identifier candidate of a structure: never proposed again (institution right).
  writes.post('/structures/alignment/reject', async (c) => {
    if (!c.env.structureAlign) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    const body = await bodyOf(c, StructureRejectBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.structureAlign.reject(body, ctxOf(c)), 200, NO_STORE);
  });
  // Adds an identifier to a structure → 201 { items } (rights of the structure).
  writes.post('/structures/:recordId/identifiers', async (c) => {
    if (!c.env.structureAlign) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    const recordId = recordIdOf(c.req.param('recordId'));
    const body = await bodyOf(c, StructureIdentifierBody);
    if (!recordId || !body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json({ items: await c.env.structureAlign.add(recordId, body.type, body.value, body.primary, ctxOf(c)) }, 201, NO_STORE);
  });
  // Removes an identifier of a structure (kept as rejected, with the note).
  writes.post('/structures/:recordId/identifiers/remove', async (c) => {
    if (!c.env.structureAlign) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    const recordId = recordIdOf(c.req.param('recordId'));
    const body = await bodyOf(c, StructureIdentifierBody);
    if (!recordId || !body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json({ items: await c.env.structureAlign.remove(recordId, body.type, body.value, body.note ?? null, ctxOf(c)) }, 200, NO_STORE);
  });
  // Makes an identifier the primary one of its type.
  writes.post('/structures/:recordId/identifiers/primary', async (c) => {
    if (!c.env.structureAlign) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    const recordId = recordIdOf(c.req.param('recordId'));
    const body = await bodyOf(c, StructureIdentifierBody);
    if (!recordId || !body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json({ items: await c.env.structureAlign.setPrimary(recordId, body.type, body.value, ctxOf(c)) }, 200, NO_STORE);
  });
  // Updates a structure.
  writes.put('/structures/:recordId', async (c) => {
    const recordId = recordIdOf(c.req.param('recordId'));
    const body = await bodyOf(c, StructureBody);
    if (!recordId || !body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    await c.env.commands!.updateStructure(recordId, body as any, ctxOf(c));
    return c.json({ ok: true }, 200, NO_STORE);
  });
  // Creates an institution → 201 { id } (institution right).
  writes.post('/institutions', async (c) => {
    const body = await bodyOf(c, InstitutionBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.commands!.createInstitution(body, ctxOf(c)), 201, NO_STORE);
  });
  // Updates an institution (institution right).
  writes.put('/institutions/:recordId', async (c) => {
    const recordId = recordIdOf(c.req.param('recordId'));
    const body = await bodyOf(c, InstitutionBody);
    if (!recordId || !body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    await c.env.commands!.updateInstitution(recordId, body, ctxOf(c));
    return c.json({ ok: true }, 200, NO_STORE);
  });
  // Qualifies a duplicate group: concomitant, successive or to review (with the principal row and an end date).
  writes.post('/duplicates/qualification', async (c) => {
    const body = await bodyOf(c, QualifyBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.commands!.qualifyDuplicates(body, ctxOf(c)), 200, NO_STORE);
  });
  // Removes the qualification of a duplicate group.
  writes.post('/duplicates/unqualification', async (c) => {
    const body = await bodyOf(c, UnqualifyBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.commands!.unqualifyDuplicates(body.rowIds, ctxOf(c)), 200, NO_STORE);
  });
  // Moves the records of a uid to another uid (an ext_ record that got an LDAP account).
  writes.post('/people/uid-switch', async (c) => {
    const body = await bodyOf(c, UidSwitchBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.commands!.switchUid(body, ctxOf(c)), 200, NO_STORE);
  });
  // Merges two records: keeps one, drops the other, logs both → 201 { logId }.
  writes.post('/merges', async (c) => {
    const body = await bodyOf(c, MergeBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.commands!.mergeRows(body as any, ctxOf(c)), 201, NO_STORE);
  });
  // Deletes a record, restorable from the merge log → { logIds, deletedRows } (institution right).
  writes.post('/people/:recordId/deletion', async (c) => {
    const recordId = recordIdOf(c.req.param('recordId'));
    const body = await bodyOf(c, DeletionBody);
    if (!recordId || !body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.commands!.deletePerson(recordId, body, ctxOf(c)), 200, NO_STORE);
  });
  // Undoes a merge or a deletion of the merge log → { restoredRowId }.
  writes.post('/merges/:logId/restore', async (c) => {
    const logId = recordIdOf(c.req.param('logId'));
    if (!logId) return c.json({ error: 'Invalid record identifiers' }, 400, NO_STORE);
    return c.json(await c.env.commands!.restoreMerge(logId, ctxOf(c)), 200, NO_STORE);
  });
  // LDAP review: applies the selected differences ({ ids }) (institution right).
  writes.post('/ldap/updates', async (c) => {
    const ldap = ldapOf(c);
    const body = await bodyOf(c, LdapIdsBody);
    if (!ldap) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await ldap.applyUpdates(body.ids, ctxOf(c)), 200, NO_STORE);
  });
  // LDAP review: records the departure of a person whose LDAP account closed (institution right).
  writes.post('/ldap/departures', async (c) => {
    const ldap = ldapOf(c);
    const body = await bodyOf(c, LdapDepartureBody);
    if (!ldap) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await ldap.markDeparted(body.uid, body.date, body.accountLabel, ctxOf(c)), 200, NO_STORE);
  });
  // LDAP review: gives their LDAP uid to records without one (institution right).
  writes.post('/ldap/candidates', async (c) => {
    const ldap = ldapOf(c);
    const body = await bodyOf(c, LdapCandidatesBody);
    if (!ldap) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await ldap.applyCandidates(body.entries, ctxOf(c)), 200, NO_STORE);
  });
  // LDAP review: updates or creates the selected structures (institution right).
  writes.post('/ldap/structures', async (c) => {
    const ldap = ldapOf(c);
    const body = await bodyOf(c, LdapStructuresBody);
    if (!ldap) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await ldap.applyStructures(body.updateIds, body.createKeys, ctxOf(c)), 200, NO_STORE);
  });
  // Unified alignment page: applies the selected candidates and decisions (institution right, or a correspondent for its labs).
  writes.post('/alignments/apply', async (c) => {
    const body = await bodyOf(c, AlignApplyBody);
    if (!c.env.align) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.align.applySelection(body, ctxOf(c)), 200, NO_STORE);
  });
  // Replaces the IdRef of a record by the record its old one redirects to (institution right).
  writes.post('/alignments/redirection', async (c) => {
    const body = await bodyOf(c, AlignRedirectionBody);
    if (!c.env.align) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.align.applyRedirection(body.rowId, body.ppn, ctxOf(c)), 200, NO_STORE);
  });
  // Rejects a candidate of a source, or marks it as a mixed identity: never proposed again (institution right, or a
  // correspondent for the records of its labs).
  writes.post('/alignments/reject', async (c) => {
    const body = await bodyOf(c, AlignRejectBody);
    if (!c.env.align) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.align.reject(body as any, ctxOf(c)), 200, NO_STORE);
  });
  // Edits a news item of one of the user's structures ({ fields }).
  writes.patch('/newsletter/:id', async (c) => {
    const id = recordIdOf(c.req.param('id'));
    const body = await bodyOf(c, NewsletterPatchBody);
    if (!id || !body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    const slug = await c.env.publications.newsletterSlugOf(id);
    if (slug === null) return c.json({ error: 'Not found' }, 404, NO_STORE);
    if (!scopeAllowsSlug(c.env.scope!, slug)) return c.json({ error: 'Forbidden' }, 403, NO_STORE);
    await c.env.publications.updateNewsletterItem(id, body.fields, c.env.actor);
    c.get('audit').push({ table: 'Newsletter', kind: 'update', rows: [id], fields: Object.keys(body.fields), count: 1 });
    return c.json({ ok: true }, 200, NO_STORE);
  });
  // Records the decision of the user on the axes of a publication → { item } (structure of the user).
  writes.put('/axis-reviews/:slug', async (c) => {
    const slug = c.req.param('slug');
    const body = await bodyOf(c, AxisReviewBody);
    const input = body && normalizeReviewInput(body);
    if (!input) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    if (!scopeAllowsSlug(c.env.scope!, slug)) return c.json({ error: 'Forbidden' }, 403, NO_STORE);
    const review = await c.env.publications.saveAxisReview(slug, input, c.env.actor || 'druid');
    c.get('audit').push({ table: 'axis_review', kind: 'update', fields: ['decision', 'axes'], count: 1 });
    return c.json({ item: review }, 200, NO_STORE);
  });
  // Removes the decision on a publication (`?workKey=`) (structure of the user).
  writes.delete('/axis-reviews/:slug', async (c) => {
    const slug = c.req.param('slug');
    const workKey = c.req.query('workKey') || '';
    if (!workKey) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    if (!scopeAllowsSlug(c.env.scope!, slug)) return c.json({ error: 'Forbidden' }, 403, NO_STORE);
    const deleted = await c.env.publications.deleteAxisReview(slug, workKey, c.env.actor || 'druid');
    if (!deleted) return c.json({ error: 'Not found' }, 404, NO_STORE);
    c.get('audit').push({ table: 'axis_review', kind: 'delete', count: 1 });
    return c.json({ ok: true }, 200, NO_STORE);
  });
  // Import of a lab website directory, preview: the plan of the changes → SiteImportPlan, nothing written. The file is
  // exported by druid-biblio. Institution right only (the plan reads the whole directory: other labs, employers); the
  // apply route computes the plan again and writes the rows the user kept through the domain commands.
  writes.post('/site-imports/preview', async (c) => {
    if (!c.env.scope!.all) return c.json({ error: 'Forbidden' }, 403, NO_STORE);
    const body = await bodyOf(c, SiteImportPreviewBody);
    if (!body) return c.json({ error: 'Invalid import file' }, 400, NO_STORE);
    const [people, institutions, structures] = await Promise.all([
      c.env.repository.people(c.env.scope!), c.env.repository.institutions(), c.env.repository.structures(),
    ]);
    return c.json(planSiteImport(body.document, people.items, institutions.items, structures.items), 200, NO_STORE);
  });
  // Applies the rows of the import plan the user kept → SiteImportResult (institution right).
  writes.post('/site-imports/apply', async (c) => {
    if (!c.env.scope!.all) return c.json({ error: 'Forbidden' }, 403, NO_STORE);
    const body = await bodyOf(c, SiteImportApplyBody);
    if (!body) return c.json({ error: 'Invalid import file' }, 400, NO_STORE);
    const [people, institutions, structures] = await Promise.all([
      c.env.repository.people(c.env.scope!), c.env.repository.institutions(), c.env.repository.structures(),
    ]);
    const result = await applySiteImport({
      doc: body.document, selection: body.selection, people: people.items, institutions: institutions.items, structures: structures.items,
      commands: c.env.commands!, ctx: ctxOf(c), today: new Date().toISOString().slice(0, 10), actor: c.env.actor || 'druid',
    });
    return c.json(result, 200, NO_STORE);
  });
  // Import of a spreadsheet of researchers, preview: the plan of the changes → PeopleImportPlan, nothing written
  // (institution right; same preview / apply split as the site import).
  writes.post('/people-imports/preview', async (c) => {
    if (!c.env.scope!.all) return c.json({ error: 'Forbidden' }, 403, NO_STORE);
    const body = await bodyOf(c, PeopleImportPreviewBody);
    if (!body) return c.json({ error: 'Invalid import file' }, 400, NO_STORE);
    const [people, institutions, structures] = await Promise.all([
      c.env.repository.people(c.env.scope!), c.env.repository.institutions(), c.env.repository.structures(),
    ]);
    return c.json(planPeopleImport(body.input, people.items, institutions.items, structures.items), 200, NO_STORE);
  });
  // Applies the rows of the spreadsheet the user kept → PeopleImportResult (institution right).
  writes.post('/people-imports/apply', async (c) => {
    if (!c.env.scope!.all) return c.json({ error: 'Forbidden' }, 403, NO_STORE);
    const body = await bodyOf(c, PeopleImportApplyBody);
    if (!body) return c.json({ error: 'Invalid import file' }, 400, NO_STORE);
    const [people, institutions, structures] = await Promise.all([
      c.env.repository.people(c.env.scope!), c.env.repository.institutions(), c.env.repository.structures(),
    ]);
    const result = await applyPeopleImport({
      input: body.input, selection: body.selection, people: people.items, institutions: institutions.items, structures: structures.items,
      commands: c.env.commands!, ctx: ctxOf(c), today: new Date().toISOString().slice(0, 10), actor: c.env.actor || 'druid',
    });
    return c.json(result, 200, NO_STORE);
  });

  app.route('/', writes);

  app.notFound((c) => c.json({ error: 'Unknown API route' }, 404, NO_STORE));
  app.onError((err, c) => {
    // A command refused or failed after some writes: the audit of what was written still goes out.
    const audit = (c as any).get?.('audit') as WriteAudit[] | undefined;
    const headers: Record<string, string> = { ...NO_STORE, ...(audit?.length ? { [AUDIT_HEADER]: JSON.stringify(audit) } : {}) };
    if (err instanceof ApiError) return c.json({ ...err.details, error: err.message }, err.status, headers);
    // PostgreSQL: a value another record already holds (uid…) — a conflict to resolve, not a storage failure.
    if ((err as { code?: string }).code === '23505') {
      console.warn('[api/v1]', c.req.method, c.req.path, (err as { detail?: string }).detail || err.message);
      return c.json({ error: 'Another record already holds this value' }, 409, headers);
    }
    // PostgreSQL: a deadlock or serialization failure still there after the attempts of transactionWithRetry (another
    // write on the same people) — nothing was written, the user tries again; not a storage failure.
    if (isRetryableTransactionError(err)) {
      console.warn('[api/v1]', c.req.method, c.req.path, (err as Error).message);
      return c.json({ error: 'Another write on the same records is in progress: try again in a moment' }, 409, headers);
    }
    console.error('[api/v1]', c.req.method, c.req.path, err);
    return c.json({ error: 'Directory storage unavailable' }, 502, headers);
  });
  return app;
};
