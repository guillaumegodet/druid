// Directory domain API, read side (druid-internal docs/plan-migration-postgresql.md, lot 1).
//
// One Hono application, runtime-agnostic (Web Request/Response only), served by server.cjs on Nantes
// (through the server-api.cjs bundle, see server/apiV1.ts) and by functions/api/v1 on Cloudflare. The host
// passes, per request, the stores of its instance and the scope of the authenticated user as Hono
// bindings: this module never reads a session, a header or an environment variable itself.
//
//   GET /api/v1/people[?lab=<acronym>]   → { items: Researcher[], updatedAt }   (rows of the user's labs; `lab`
//                                          narrows to one of them — 403 outside the scope, 400 when empty)
//   GET /api/v1/structures               → { items: Structure[], updatedAt }
//   GET /api/v1/institutions             → { items: Institution[], updatedAt }
//   GET /api/v1/abes-exports             → { items: AbesExportMark[], updatedAt } (rows of the user's labs)
//   GET /api/v1/merges?limit=50          → { items: MergeLogEntry[], updatedAt } (institution right only)
//   GET /api/v1/newsletter?slug=<slug>   → { items: NewsletterItem[] }         (structures of the user)
//   GET /api/v1/axis-corrections/<slug>  → { items: AxisCorrectionRow[] }      (every authenticated user)
//   GET /api/v1/people/columns           → { items: AnnuaireColumnMeta[] }
//   GET /api/v1/people/uid/<uid>/labs    → { items: string[] }                 (rows of the user's labs)
//
// Writes (lot 2 a, lib/directory/commands.ts — scope checked by the command):
//   POST  /api/v1/people                        Researcher            → 201 { recordId }
//   PUT   /api/v1/people/<recordId>             Researcher            → { ok: true }
//   PATCH /api/v1/people/groups                 { entries: [{ recordId, groups }] }
//   PATCH /api/v1/people/<recordId>/openalex-id { openalexId }
//   POST  /api/v1/people/validations            { entries: [{ recordId, validation }] } → { updated }
//   POST  /api/v1/abes-exports                  { entries: [{ recordId, hash }], date }  → { updated }
//   POST  /api/v1/structures                    Structure             → 201 { id: 'S-<rowId>' }   (lot 2 b)
//   PUT   /api/v1/structures/<recordId>         Structure             → { ok: true }
//   POST  /api/v1/institutions                  { name, label?, uai?, ror?, idref? } → 201 { id }   (institution right)
//   PUT   /api/v1/institutions/<recordId>       { name, label?, uai?, ror?, idref? } → { ok: true }
//   POST  /api/v1/duplicates/qualification      { rowIds, principalRowId?, mode, endDate?, author }  (lot 2 c)
//   POST  /api/v1/duplicates/unqualification    { rowIds }
//   POST  /api/v1/people/uid-switch             { fromUid, rowId?, toUid, author }
//   POST  /api/v1/merges                        { keepRowId, dropRowId, fields, author, note? } → 201 { logId }
//   POST  /api/v1/merges/<logId>/restore        → { restoredRowId }
//   POST  /api/v1/people/<recordId>/deletion    { author, note? } → { logIds, deletedRows }   (PostgreSQL, institution right)
//   POST  /api/v1/site-imports/preview          { document }             → SiteImportPlan        (lot 8 d)
//   POST  /api/v1/site-imports/apply            { document, selection }  → SiteImportResult
//   POST  /api/v1/people-imports/preview        { input }                → PeopleImportPlan      (SaaS lot 5 a)
//   POST  /api/v1/people-imports/apply          { input, selection }     → PeopleImportResult
// LDAP review (lot 2 d, Nantes only — no route without the `ldap` binding; institution right):
//   GET  /api/v1/ldap/diff | /ldap/candidates | /ldap/structures      diffs computed by the server
//   POST /api/v1/ldap/updates { ids }   /ldap/departures { uid, date, accountLabel }
//   POST /api/v1/ldap/candidates { entries: [{ gristRowId, uid }] }   /ldap/structures { updateIds, createKeys }
// Alignments (lot 2 e, institution right): GET /api/v1/alignments/unified?mode=&sources= (texts as tokens, see
// lib/directory/alignTexts.ts), POST /alignments/apply { mode, selected, chosen, decisions },
// POST /alignments/redirection { rowId, ppn }, POST /alignments/reject { source, row, candidate, … }.
// Structure identifiers (druid-internal docs/plan-druid-saas.md, lot 4; PostgreSQL storage only, institution right unless
// said otherwise): GET /api/v1/structures/alignment (overview of the « Structures » tab), GET /structures/identifiers (feed
// of the ETL: confirmed identifiers of every structure), GET /structures/<recordId>/identifiers (any authenticated user),
// POST /structures/alignment/accept { items: [{ structureId, type, candidateId }] }, POST /structures/alignment/reject
// { structureId, type, candidateId, note? }, POST /structures/<recordId>/identifiers { type, value, primary? } (rights of
// the structure), POST …/identifiers/remove { type, value, note? }, POST …/identifiers/primary { type, value }.
// Publications (lot 2 f, D10 — tables kept in Grist): PATCH /api/v1/newsletter/<id> { fields } (news item of one of
// the user's structures), PATCH /api/v1/axis-corrections/<slug>/<rowId> { axe } (structure of the user).
// Reads of lot 2 c: GET /api/v1/duplicates (DuplicatesDiff, rows of the scope), GET /api/v1/people/rows?ids=1,2
// (raw Annuaire rows of the scope, for the merge assistant).
// Every write answer carries an `X-Druid-Audit` header (JSON list of the Grist writes) that the host moves to
// its audit log and never forwards to the browser.
import { Hono } from 'hono';
import { z } from 'zod';
import { normalizeAcronym } from '../normalize';
import type { DirectoryRepository, DirectoryScope } from './repository';
import { DocumentNotAllowedError, PublicationsStore } from '../publications/store';
import { AXIS_REVIEW_DECISIONS, normalizeReviewInput } from '../publications/axisReviews';
import { AXES_GRIST } from '../publications/axes';
import type { CommandContext, DirectoryCommands, WriteAudit } from './commands';
import type { LdapCommands } from './ldapCommands';
import type { AlignCommands } from './alignCommands';
import type { StructureAlignCommands } from '../structures/pg/alignCommands';
import { STRUCTURE_ID_TYPES } from '../structures/identifiers';
import { UNIFIED_ALIGN_SOURCES, UnifiedAlignSource } from './alignments';
import { ApiError } from './errors';
import { isRetryableTransactionError } from '../db/retryable.ts';
import { applySiteImport, planSiteImport, SiteImportDocumentSchema, SiteImportSelectionSchema } from './siteImport';
import { applyPeopleImport, PeopleImportInputSchema, PeopleImportSelectionSchema, planPeopleImport } from './peopleImport';

interface DirectoryApiBindings {
  repository: DirectoryRepository;
  /** Publications side (D10): tables that stay in Grist. */
  publications: PublicationsStore;
  /** Write commands; absent on a host without writes (tests of the read routes). */
  commands?: DirectoryCommands;
  /** Alignment commands (caches of the alignment scripts). */
  align?: AlignCommands;
  /** LDAP review commands; absent on an instance without LDAP (Cloudflare). */
  ldap?: LdapCommands;
  /** Identifiers of the structures and their alignment (PostgreSQL storage only, druid-internal plan SaaS lot 4). */
  structureAlign?: StructureAlignCommands;
  /** null = no authenticated user. */
  scope: DirectoryScope | null;
  /** Authenticated user, recorded as the author of the writes (PostgreSQL audit log). */
  actor?: string;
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
const AxisPatchBody = z.object({ axe: z.string().max(500) });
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
const ValidationsBody = z.object({ entries: z.array(z.object({ recordId: RecordId, validation: z.looseObject({}) })) });
const AbesBody = z.object({
  entries: z.array(z.object({ recordId: RecordId, hash: z.string().min(1) })),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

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
  app.get('/structures', async (c) => c.json(await c.env.repository.structures(), 200, NO_STORE));
  app.get('/structures/alignment', async (c) => {
    if (!c.env.structureAlign) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    return c.json(await c.env.structureAlign.overview(ctxOf(c as any)), 200, NO_STORE);
  });
  app.get('/structures/identifiers', async (c) => {
    if (!c.env.structureAlign) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    return c.json({ items: await c.env.structureAlign.feed(ctxOf(c as any)) }, 200, NO_STORE);
  });
  app.get('/structures/:recordId/identifiers', async (c) => {
    if (!c.env.structureAlign) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    const recordId = recordIdOf(c.req.param('recordId'));
    if (!recordId) return c.json({ error: 'Invalid id' }, 400, NO_STORE);
    return c.json({ items: await c.env.structureAlign.identifiers(recordId, ctxOf(c as any)) }, 200, NO_STORE);
  });
  app.get('/institutions', async (c) => c.json(await c.env.repository.institutions(), 200, NO_STORE));
  app.get('/abes-exports', async (c) => c.json(await c.env.repository.abesExports(c.env.scope!), 200, NO_STORE));

  // Merge history of the Merges tab (« À traiter », admins): institution tool, never for a lab right.
  app.get('/merges', async (c) => {
    if (!c.env.scope!.all) return c.json({ error: 'Forbidden' }, 403, NO_STORE);
    const limit = Math.min(Math.max(Number.parseInt(c.req.query('limit') || '50', 10) || 50, 1), MAX_MERGES);
    return c.json(await c.env.repository.merges(limit), 200, NO_STORE);
  });

  app.get('/newsletter', async (c) => {
    const slug = String(c.req.query('slug') || '').trim();
    if (!slug) return c.json({ error: 'Invalid slug' }, 400, NO_STORE);
    if (!scopeAllowsSlug(c.env.scope!, slug)) return c.json({ error: 'Forbidden' }, 403, NO_STORE);
    return c.json({ items: await c.env.publications.newsletter(slug) }, 200, NO_STORE);
  });

  // Classification of publications, no personal data: readable by every authenticated user, as through the
  // proxy — a report shared with a lab right must show the same axes as the Axes tab (ec-nantes dashboard).
  app.get('/axis-corrections/:slug', async (c) => {
    const slug = c.req.param('slug');
    const items = await c.env.publications.axisCorrections(slug);
    if (items === null) return c.json({ error: 'Not found' }, 404, NO_STORE);
    return c.json({ items }, 200, NO_STORE);
  });

  // Axis reviews (druid-internal docs/plan-axes-embeddings.md, lot 2): PostgreSQL instances only (404 elsewhere).
  // Reads open to every authenticated user, like the corrections; writes within the structure's own right.
  app.get('/axis-reviews/:slug', async (c) => {
    if (!c.env.publications.axisReviewsSupported) return c.json({ error: 'Not found' }, 404, NO_STORE);
    return c.json({ items: await c.env.publications.axisReviews(c.req.param('slug')) }, 200, NO_STORE);
  });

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
  app.get('/ldap/diff', async (c) => {
    const ldap = ldapOf(c);
    return ldap ? c.json(await ldap.diff(), 200, NO_STORE) : c.json({ error: 'Unknown API route' }, 404, NO_STORE);
  });
  app.get('/ldap/candidates', async (c) => {
    const ldap = ldapOf(c);
    return ldap ? c.json(await ldap.candidatesDiff(), 200, NO_STORE) : c.json({ error: 'Unknown API route' }, 404, NO_STORE);
  });
  app.get('/ldap/structures', async (c) => {
    const ldap = ldapOf(c);
    return ldap ? c.json(await ldap.structuresDiff(), 200, NO_STORE) : c.json({ error: 'Unknown API route' }, 404, NO_STORE);
  });
  app.get('/alignments/unified', async (c) => {
    if (!c.env.align) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    const mode = AlignMode.safeParse(c.req.query('mode') || 'search');
    const requested = String(c.req.query('sources') || '').split(',').filter(Boolean);
    const sources = (requested.length ? requested : UNIFIED_ALIGN_SOURCES) as UnifiedAlignSource[];
    if (!mode.success || !sources.every((s) => (UNIFIED_ALIGN_SOURCES as string[]).includes(s))) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.align.unifiedDiff(sources, mode.data, { scope: c.env.scope!, audit: () => {} }), 200, NO_STORE);
  });
  app.get('/duplicates', async (c) => c.json(await c.env.repository.duplicates(c.env.scope!), 200, NO_STORE));
  // Sources of the fields merged by source of a record (PostgreSQL; druid-internal `docs/plan-maj-chercheurs.md`).
  app.get('/people/:recordId/field-sources', async (c) => {
    const recordId = recordIdOf(c.req.param('recordId'));
    if (!recordId) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    if (!c.env.commands?.fieldSources) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    return c.json({ fields: await c.env.commands.fieldSources(recordId, ctxOf(c)) }, 200, NO_STORE);
  });
  // Identifiers of a record and the sources that brought them (PostgreSQL; lot 4 b of `docs/plan-maj-chercheurs.md`).
  app.get('/people/:recordId/identifier-sources', async (c) => {
    const recordId = recordIdOf(c.req.param('recordId'));
    if (!recordId) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    if (!c.env.commands?.identifierSources) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    return c.json({ identifiers: await c.env.commands.identifierSources(recordId, ctxOf(c)) }, 200, NO_STORE);
  });
  // Order of the sources of the record fields (PostgreSQL, institution right; lot 5 of `docs/plan-maj-chercheurs.md`).
  app.get('/source-priorities', async (c) => {
    if (!c.env.commands?.sourceOrders) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    return c.json(await c.env.commands.sourceOrders(ctxOf(c)), 200, NO_STORE);
  });
  app.get('/people/rows', async (c) => {
    const ids = String(c.req.query('ids') || '').split(',').filter(Boolean).map(Number);
    if (ids.length === 0 || ids.length > 500 || !ids.every((n) => Number.isInteger(n) && n > 0)) return c.json({ error: 'Invalid record identifiers' }, 400, NO_STORE);
    return c.json({ items: await c.env.repository.recordRows(ids, c.env.scope!) }, 200, NO_STORE);
  });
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
    ({ scope: c.env.scope!, actor: c.env.actor, audit: (entry) => c.get('audit').push(entry) });
  /** Parsed JSON body, or null when it does not match the schema. */
  const bodyOf = async <T>(c: { req: { json: () => Promise<unknown> } }, schema: z.ZodType<T>): Promise<T | null> => {
    const parsed = schema.safeParse(await c.req.json().catch(() => undefined));
    return parsed.success ? parsed.data : null;
  };
  const recordIdOf = (raw: string): number | null => (/^\d+$/.test(raw) && Number(raw) > 0 ? Number(raw) : null);

  writes.post('/people', async (c) => {
    const body = await bodyOf(c, ResearcherBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.commands!.createPerson(body as any, ctxOf(c)), 201, NO_STORE);
  });
  writes.patch('/people/groups', async (c) => {
    const body = await bodyOf(c, GroupsBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    await c.env.commands!.setGroups(body.entries, ctxOf(c));
    return c.json({ ok: true }, 200, NO_STORE);
  });
  writes.post('/people/validations', async (c) => {
    const body = await bodyOf(c, ValidationsBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json({ updated: await c.env.commands!.applyValidations(body.entries as any, ctxOf(c)) }, 200, NO_STORE);
  });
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
    if (!c.env.commands!.dropFieldCorrection) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    return c.json(await c.env.commands!.dropFieldCorrection(recordId, c.req.param('field'), ctxOf(c)), 200, NO_STORE);
  });
  // What a new order of sources would change (no write), then setting it (recomputes the records of the field).
  writes.post('/source-priorities/:field/preview', async (c) => {
    if (!c.env.commands!.previewSourceOrder) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    const body = await c.req.json().catch(() => null) as { order?: unknown } | null;
    return c.json(await c.env.commands!.previewSourceOrder(c.req.param('field'), body?.order, ctxOf(c)), 200, NO_STORE);
  });
  writes.put('/source-priorities/:field', async (c) => {
    if (!c.env.commands!.setSourceOrder) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    const body = await c.req.json().catch(() => null) as { order?: unknown } | null;
    return c.json(await c.env.commands!.setSourceOrder(c.req.param('field'), body?.order, ctxOf(c)), 200, NO_STORE);
  });
  writes.patch('/people/:recordId/openalex-id', async (c) => {
    const recordId = recordIdOf(c.req.param('recordId'));
    const body = await bodyOf(c, OpenalexBody);
    if (!recordId || !body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    await c.env.commands!.setOpenalexId(recordId, body.openalexId, ctxOf(c));
    return c.json({ ok: true }, 200, NO_STORE);
  });
  writes.post('/abes-exports', async (c) => {
    const body = await bodyOf(c, AbesBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json({ updated: await c.env.commands!.markAbesSent(body.entries, body.date, ctxOf(c)) }, 200, NO_STORE);
  });
  writes.post('/structures', async (c) => {
    const body = await bodyOf(c, StructureBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.commands!.createStructure(body as any, ctxOf(c)), 201, NO_STORE);
  });
  writes.post('/structures/alignment/accept', async (c) => {
    if (!c.env.structureAlign) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    const body = await bodyOf(c, StructureAcceptBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.structureAlign.accept(body.items, ctxOf(c)), 200, NO_STORE);
  });
  writes.post('/structures/alignment/reject', async (c) => {
    if (!c.env.structureAlign) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    const body = await bodyOf(c, StructureRejectBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.structureAlign.reject(body, ctxOf(c)), 200, NO_STORE);
  });
  writes.post('/structures/:recordId/identifiers', async (c) => {
    if (!c.env.structureAlign) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    const recordId = recordIdOf(c.req.param('recordId'));
    const body = await bodyOf(c, StructureIdentifierBody);
    if (!recordId || !body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json({ items: await c.env.structureAlign.add(recordId, body.type, body.value, body.primary, ctxOf(c)) }, 201, NO_STORE);
  });
  writes.post('/structures/:recordId/identifiers/remove', async (c) => {
    if (!c.env.structureAlign) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    const recordId = recordIdOf(c.req.param('recordId'));
    const body = await bodyOf(c, StructureIdentifierBody);
    if (!recordId || !body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json({ items: await c.env.structureAlign.remove(recordId, body.type, body.value, body.note ?? null, ctxOf(c)) }, 200, NO_STORE);
  });
  writes.post('/structures/:recordId/identifiers/primary', async (c) => {
    if (!c.env.structureAlign) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    const recordId = recordIdOf(c.req.param('recordId'));
    const body = await bodyOf(c, StructureIdentifierBody);
    if (!recordId || !body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json({ items: await c.env.structureAlign.setPrimary(recordId, body.type, body.value, ctxOf(c)) }, 200, NO_STORE);
  });
  writes.put('/structures/:recordId', async (c) => {
    const recordId = recordIdOf(c.req.param('recordId'));
    const body = await bodyOf(c, StructureBody);
    if (!recordId || !body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    await c.env.commands!.updateStructure(recordId, body as any, ctxOf(c));
    return c.json({ ok: true }, 200, NO_STORE);
  });
  writes.post('/institutions', async (c) => {
    const body = await bodyOf(c, InstitutionBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.commands!.createInstitution(body, ctxOf(c)), 201, NO_STORE);
  });
  writes.put('/institutions/:recordId', async (c) => {
    const recordId = recordIdOf(c.req.param('recordId'));
    const body = await bodyOf(c, InstitutionBody);
    if (!recordId || !body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    await c.env.commands!.updateInstitution(recordId, body, ctxOf(c));
    return c.json({ ok: true }, 200, NO_STORE);
  });
  writes.post('/duplicates/qualification', async (c) => {
    const body = await bodyOf(c, QualifyBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.commands!.qualifyDuplicates(body, ctxOf(c)), 200, NO_STORE);
  });
  writes.post('/duplicates/unqualification', async (c) => {
    const body = await bodyOf(c, UnqualifyBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.commands!.unqualifyDuplicates(body.rowIds, ctxOf(c)), 200, NO_STORE);
  });
  writes.post('/people/uid-switch', async (c) => {
    const body = await bodyOf(c, UidSwitchBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.commands!.switchUid(body, ctxOf(c)), 200, NO_STORE);
  });
  writes.post('/merges', async (c) => {
    const body = await bodyOf(c, MergeBody);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.commands!.mergeRows(body as any, ctxOf(c)), 201, NO_STORE);
  });
  writes.post('/people/:recordId/deletion', async (c) => {
    if (!c.env.commands?.deletePerson) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    const recordId = recordIdOf(c.req.param('recordId'));
    const body = await bodyOf(c, DeletionBody);
    if (!recordId || !body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.commands.deletePerson(recordId, body, ctxOf(c)), 200, NO_STORE);
  });
  writes.post('/merges/:logId/restore', async (c) => {
    const logId = recordIdOf(c.req.param('logId'));
    if (!logId) return c.json({ error: 'Invalid record identifiers' }, 400, NO_STORE);
    return c.json(await c.env.commands!.restoreMerge(logId, ctxOf(c)), 200, NO_STORE);
  });
  writes.post('/ldap/updates', async (c) => {
    const ldap = ldapOf(c);
    const body = await bodyOf(c, LdapIdsBody);
    if (!ldap) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await ldap.applyUpdates(body.ids, ctxOf(c)), 200, NO_STORE);
  });
  writes.post('/ldap/departures', async (c) => {
    const ldap = ldapOf(c);
    const body = await bodyOf(c, LdapDepartureBody);
    if (!ldap) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await ldap.markDeparted(body.uid, body.date, body.accountLabel, ctxOf(c)), 200, NO_STORE);
  });
  writes.post('/ldap/candidates', async (c) => {
    const ldap = ldapOf(c);
    const body = await bodyOf(c, LdapCandidatesBody);
    if (!ldap) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await ldap.applyCandidates(body.entries, ctxOf(c)), 200, NO_STORE);
  });
  writes.post('/ldap/structures', async (c) => {
    const ldap = ldapOf(c);
    const body = await bodyOf(c, LdapStructuresBody);
    if (!ldap) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await ldap.applyStructures(body.updateIds, body.createKeys, ctxOf(c)), 200, NO_STORE);
  });
  writes.post('/alignments/apply', async (c) => {
    const body = await bodyOf(c, AlignApplyBody);
    if (!c.env.align) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.align.applySelection(body, ctxOf(c)), 200, NO_STORE);
  });
  writes.post('/alignments/redirection', async (c) => {
    const body = await bodyOf(c, AlignRedirectionBody);
    if (!c.env.align) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.align.applyRedirection(body.rowId, body.ppn, ctxOf(c)), 200, NO_STORE);
  });
  writes.post('/alignments/reject', async (c) => {
    const body = await bodyOf(c, AlignRejectBody);
    if (!c.env.align) return c.json({ error: 'Unknown API route' }, 404, NO_STORE);
    if (!body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    return c.json(await c.env.align.reject(body as any, ctxOf(c)), 200, NO_STORE);
  });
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
  writes.patch('/axis-corrections/:slug/:rowId', async (c) => {
    const slug = c.req.param('slug');
    const rowId = recordIdOf(c.req.param('rowId'));
    const body = await bodyOf(c, AxisPatchBody);
    if (!rowId || !body) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    if (!AXES_GRIST[slug]) return c.json({ error: 'Not found' }, 404, NO_STORE);
    // Writing a correction: the structure's own right (or the institution one), as through the proxy.
    if (!scopeAllowsSlug(c.env.scope!, slug)) return c.json({ error: 'Forbidden' }, 403, NO_STORE);
    const { table } = await c.env.publications.updateAxisCorrection(slug, rowId, body.axe);
    c.get('audit').push({ table, kind: 'update', rows: [rowId], fields: [AXES_GRIST[slug].field], count: 1 });
    return c.json({ ok: true }, 200, NO_STORE);
  });
  writes.put('/axis-reviews/:slug', async (c) => {
    const slug = c.req.param('slug');
    if (!c.env.publications.axisReviewsSupported) return c.json({ error: 'Not found' }, 404, NO_STORE);
    const body = await bodyOf(c, AxisReviewBody);
    const input = body && normalizeReviewInput(body);
    if (!input) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    if (!scopeAllowsSlug(c.env.scope!, slug)) return c.json({ error: 'Forbidden' }, 403, NO_STORE);
    const review = await c.env.publications.saveAxisReview(slug, input, c.env.actor || 'druid');
    c.get('audit').push({ table: 'axis_review', kind: 'update', fields: ['decision', 'axes'], count: 1 });
    return c.json({ item: review }, 200, NO_STORE);
  });
  writes.delete('/axis-reviews/:slug', async (c) => {
    const slug = c.req.param('slug');
    if (!c.env.publications.axisReviewsSupported) return c.json({ error: 'Not found' }, 404, NO_STORE);
    const workKey = c.req.query('workKey') || '';
    if (!workKey) return c.json({ error: 'Invalid record' }, 400, NO_STORE);
    if (!scopeAllowsSlug(c.env.scope!, slug)) return c.json({ error: 'Forbidden' }, 403, NO_STORE);
    const deleted = await c.env.publications.deleteAxisReview(slug, workKey, c.env.actor || 'druid');
    if (!deleted) return c.json({ error: 'Not found' }, 404, NO_STORE);
    c.get('audit').push({ table: 'axis_review', kind: 'delete', count: 1 });
    return c.json({ ok: true }, 200, NO_STORE);
  });
  // Import of a lab website directory (lot 8 d): file exported by druid-biblio's sync-annuaire-grist skill. Institution
  // right only (the plan reads the whole directory: other labs, employers). Preview = the plan, nothing written;
  // apply = the plan computed again here and the rows the user kept written by the domain commands.
  writes.post('/site-imports/preview', async (c) => {
    if (!c.env.scope!.all) return c.json({ error: 'Forbidden' }, 403, NO_STORE);
    const body = await bodyOf(c, SiteImportPreviewBody);
    if (!body) return c.json({ error: 'Invalid import file' }, 400, NO_STORE);
    const [people, institutions, structures] = await Promise.all([
      c.env.repository.people(c.env.scope!), c.env.repository.institutions(), c.env.repository.structures(),
    ]);
    return c.json(planSiteImport(body.document, people.items, institutions.items, structures.items), 200, NO_STORE);
  });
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
  // Import of a spreadsheet of researchers (SaaS lot 5 a): same rights and same preview / apply split as the site import.
  writes.post('/people-imports/preview', async (c) => {
    if (!c.env.scope!.all) return c.json({ error: 'Forbidden' }, 403, NO_STORE);
    const body = await bodyOf(c, PeopleImportPreviewBody);
    if (!body) return c.json({ error: 'Invalid import file' }, 400, NO_STORE);
    const [people, institutions, structures] = await Promise.all([
      c.env.repository.people(c.env.scope!), c.env.repository.institutions(), c.env.repository.structures(),
    ]);
    return c.json(planPeopleImport(body.input, people.items, institutions.items, structures.items), 200, NO_STORE);
  });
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
    if (err instanceof DocumentNotAllowedError) return c.json({ error: 'Forbidden' }, 403, NO_STORE);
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
