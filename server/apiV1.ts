// Node host of the directory domain API (/api/v1) for server.cjs —
// docs/decisions/0001-postgresql-seul-stockage.md — and storage client of the Node jobs (lot 3: scripts/lib/storage.cjs).
//
// Bundled by `npm run build:server` (esbuild) into server-api.cjs, which server.cjs requires: the
// TypeScript domain code (lib/directory/*) then runs unchanged on Node and in the Cloudflare Functions.
// This file only adapts Express to the Web Request/Response of the Hono application and turns the
// Keycloak session into a DirectoryScope.
import fs from 'node:fs';
import path from 'node:path';
import { AUDIT_HEADER, createDirectoryApi } from '../lib/directory/api';
import { tokenAlignTexts } from '../lib/directory/alignTexts';
import { UNIFIED_ALIGN_SOURCES } from '../lib/directory/alignments';
import type { DirectoryScope } from '../lib/directory/ports';
import { normalizeAcronym } from '../lib/normalize';
import { createDb } from '../lib/db/client';
import { createPgLdapCommands } from '../lib/directory/pg/ldapCommands';
import { createPgStorage } from '../lib/directory/pg/storage';
import { createPgWorkPorts } from '../lib/work/pg/workPorts';
import { graphActionsOverview, recordPeopleCsvExport } from '../lib/graph/pg';
import { prepareGraphForPeopleCsv, type GraphActionsMode } from '../lib/graph/publisher';
import { inboundOverview } from '../lib/graph/inboundPg';
import { connectGraphBus } from '../lib/graph/bus';
import { createCallsStore } from '../lib/calls/pg';
import { createPairFeedbackStore } from '../lib/pairs/feedback';
import { createLabFollowerStore } from '../lib/labFollowers';
import { createFollowUpSummary } from '../lib/followUpSummary';
import { createThesisStore } from '../lib/thesisStore';
import { createEligibilityStore } from '../lib/calls/eligibilityStore';
import { createManualCallsStore } from '../lib/calls/manualStore';
import { extractCallFields, fetchCallDocument, htmlDocument, pdfDocument, textDocument, type CallDocument } from '../lib/calls/callDocument';
import { translatorFromEnv } from '../lib/calls/translate';
import { validateManualCall, type ManualCallInput } from '../lib/calls/manual';
import { embedderFromEnv } from '../lib/calls/embeddings';
import { createCallPassageStore } from '../lib/calls/passageStore';
import { createProjectChat } from '../lib/calls/projectChat';
import type { GraphIdentifier, GraphIdentifierType } from '../lib/graph/identifierActions';
import { ORIGIN_HEADER, originOfHeader, type AuditOrigin } from '../lib/auditOrigin';

/** The parts of an Express request / response used here (no dependency on the Express typings). */
interface NodeRequest {
  method: string;
  originalUrl: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  session?: { user?: { preferred_username?: string; access?: { allSlugs?: boolean; labAnchors?: string[]; follows?: { lab?: string; roles?: string[] }[] } } };
  /** Machine client authenticated by a service token (server.cjs, scripts/lib/service_tokens.cjs). */
  service?: { name: string };
}
interface NodeResponse {
  status(code: number): NodeResponse;
  setHeader(name: string, value: string): void;
  end(body?: Buffer): void;
  /** Express: the audit of the writes goes to res.locals.apiAudit, read by the activity log of server.cjs. */
  locals?: Record<string, unknown>;
}

import { observeLdapFields } from '../lib/directory/pg/ldapObserve';
import { createFieldConflictsStore } from '../lib/directory/pg/fieldConflicts';

export interface ApiV1Options {
  /** Folder holding the caches of the sync scripts (ldap_status_cache.json…), dist/ being the fallback — same rule
   * as the cache routes of server.cjs. */
  appRoot: string;
  /** LDAP review routes (capability HAS_LDAP). */
  hasLdap?: boolean;
  /** Qualinka engine for the IdRef search (capability HAS_QUALINKA). */
  hasQualinka?: boolean;
  /** PostgreSQL of the instance (DRUID_DATABASE_URL, role druid_app): the directory and the work tables. */
  databaseUrl: string;
  /** Identifier removals sent to the CRISalid graph (DRUID_GRAPH_ACTIONS, lot 11 d): `on` makes the people.csv export
   * send the removals still to send first. */
  graphActions?: GraphActionsMode;
  graphAcceptedTypes?: GraphIdentifierType[];
  /** CRISalid bus (DRUID_AMQP_URL, DRUID_GRAPH_EXCHANGE). */
  amqpUrl?: string;
  graphExchange?: string;
  /** Staff accounts created since a day (scripts/lib/ldap_moves.cjs findLdapMoves, LDAP instances): the arrivals of
   * the « Mon suivi » summary. */
  ldapArrivals?: ((since: string) => Promise<{ uid: string; categorie: string; affectationCodes: string[]; affectationPrincipale: string }[]>) | null;
}

// Storage of the Node jobs (lot 3): taken from this bundle by scripts/lib/storage.cjs.
export {
  checkStorageEnv, jobStorageFromEnv, jobContext, tablesFromEnv, closeDatabases,
} from '../lib/directory/jobStorage';
export { acceptedTypesFromEnv, graphActionsModeFromEnv } from '../lib/graph/publisher';
/** Origin of a write request (header X-Druid-Origin), for the routes of server.cjs (tasks). */
export { originOfHeader } from '../lib/auditOrigin';

/**
 * Session access (server.cjs parseDruidAccess) → scope; null without an authenticated user. A service token reads the
 * institution-wide directory: server.cjs only lets it reach a few read routes (SERVICE_READ_ROUTES).
 */
export const scopeOfSession = (req: Pick<NodeRequest, 'session' | 'service'>): DirectoryScope | null => {
  if (req.service?.name) return { all: true, labAnchors: [] };
  const access = req.session?.user?.access;
  if (!req.session?.user || !access) return null;
  const scope: DirectoryScope = { all: !!access.allSlugs, labAnchors: Array.isArray(access.labAnchors) ? access.labAnchors : [] };
  // Labs followed for the identifiers in « Mon suivi » (server.cjs addFollowedLabs): their alignment is open.
  const alignLabs = (Array.isArray(access.follows) ? access.follows : [])
    .filter((f) => Array.isArray(f?.roles) && f.roles.includes('identifiers'))
    .map((f) => normalizeAcronym(String(f.lab || '')))
    .filter(Boolean);
  return alignLabs.length ? { ...scope, alignLabs } : scope;
};

/** Reads a JSON cache of the app root (dist/ being the fallback) again only when its modification time or size
 * changed — same rule as the cache routes of server.cjs. Missing or empty file → `empty`. */
const jsonFileLoader = <T>(appRoot: string, name: string, empty: T): (() => Promise<{ data: T; version: string }>) => {
  let last: { data: T; version: string } | null = null;
  return async () => {
    for (const file of [path.join(appRoot, name), path.join(appRoot, 'dist', name)]) {
      let stat: fs.Stats;
      try { stat = fs.statSync(file); } catch { continue; }
      if (stat.size === 0) continue;
      const version = `${file}:${stat.mtimeMs}:${stat.size}`;
      if (last?.version !== version) {
        try {
          last = { data: JSON.parse(fs.readFileSync(file, 'utf8')), version };
        } catch (err) {
          // A cache being rewritten by a sync: keep the previous content rather than failing the API.
          console.warn(`[api/v1] unreadable ${name}, previous version kept:`, (err as Error).message);
          return last ?? { data: empty, version: '' };
        }
      }
      return last!;
    }
    return { data: empty, version: '' };
  };
};

/** Date and size of a cache file at the app root (dist/ as fallback, as jsonFileLoader reads it); '' when absent. */
const fileStamp = (appRoot: string, name: string): string => {
  for (const file of [path.join(appRoot, name), path.join(appRoot, 'dist', name)]) {
    try {
      const stat = fs.statSync(file);
      return `${stat.mtimeMs}:${stat.size}`;
    } catch { /* next location */ }
  }
  return '';
};

/** Express request → Web Request (the JSON body already parsed by express.json is serialized again). */
const toWebRequest = (req: NodeRequest): Request => {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  const hasBody = !['GET', 'HEAD'].includes(req.method) && req.body !== undefined;
  if (hasBody) headers.set('content-type', 'application/json');
  headers.delete('content-length');
  return new Request(`http://${headers.get('host') || 'localhost'}${req.originalUrl}`, {
    method: req.method,
    headers,
    body: hasBody ? JSON.stringify(req.body) : undefined,
  });
};

const manualCallsOf = (db: Parameters<typeof createManualCallsStore>[0]) => {
  const llm = translatorFromEnv(process.env);
  return {
    ...createManualCallsStore(db),
    readUrl: (url: string) => fetchCallDocument(url),
    readPdf: (data: Uint8Array) => pdfDocument(data),
    /** A page saved by the person (a website the server cannot reach, such as an intranet) or a pasted text. */
    readHtml: (html: string) => htmlDocument(html),
    readText: (text: string) => textDocument(text),
    /** Whether the language model of the instance is configured (ILAAS_API_KEY). */
    canExtract: !!llm,
    extract: (doc: CallDocument) => (llm ? extractCallFields(doc, llm) : Promise.resolve(null)),
    validate: (input: ManualCallInput) => validateManualCall(input, new Date().toISOString().slice(0, 10)),
  };
};

const projectChatOf = (db: Parameters<typeof createCallPassageStore>[0]) => {
  const llm = translatorFromEnv(process.env);
  const embedder = embedderFromEnv(process.env);
  return llm && embedder ? createProjectChat({ store: createCallPassageStore(db), embedder, llm }) : null;
};

/**
 * Directory storage of the server: repository, publications store, domain commands and work ports on the PostgreSQL
 * database of the instance, created once and shared by `/api/v1` and the other routes of server.cjs (the Grist storage
 * was removed: docs/decisions/0001-postgresql-seul-stockage.md).
 */
export const createServerStorage = (options: ApiV1Options) => {
  if (!options.databaseUrl) throw new Error('The directory storage needs DRUID_DATABASE_URL');
  const ldapStatus = jsonFileLoader<Record<string, any>>(options.appRoot, 'ldap_status_cache.json', {});
  const ldapCandidates = jsonFileLoader<any>(options.appRoot, 'ldap_candidates_cache.json', { proposals: [], ambiguous: [] });
  const ldapStructures = jsonFileLoader<Record<string, any>>(options.appRoot, 'structures_ldap_cache.json', {});
  const ldapSource = { status: ldapStatus, candidates: async () => (await ldapCandidates()).data, structures: async () => (await ldapStructures()).data };
  // Alignment caches written by the scripts at the app root (idref_align_cache.json…), re-read when they change.
  const alignLoaders = new Map<string, () => Promise<{ data: Record<string, any> | null; version: string }>>();
  const caches = {
    read: async (name: string) => {
      if (!alignLoaders.has(name)) alignLoaders.set(name, jsonFileLoader<Record<string, any> | null>(options.appRoot, `${name}.json`, null));
      return (await alignLoaders.get(name)!()).data;
    },
  };
  const hasQualinka = !!options.hasQualinka;

  const db = createDb({ connectionString: options.databaseUrl, max: 8 });
  // Same assembly as the Cloudflare Functions (lib/directory/pg/storage.ts, lot 10 a).
  const { repository, commands, publications, tables, align, structureAlign } = createPgStorage({
    db, loadLdapCache: ldapStatus, tablesActor: 'server',
    align: { caches, texts: tokenAlignTexts, hasQualinka },
  });
  return {
    publications, repository, commands, tables,
    ldap: options.hasLdap ? createPgLdapCommands({ db, repository, ldap: ldapSource }) : undefined,
    /** After each LDAP sync (server.cjs): LDAP values of the fields merged by source, stored as the `ldap` source
     * (docs/decisions/0010-provenance-par-champ.md). */
    observeLdapFields: options.hasLdap ? async () => {
      const summary = await observeLdapFields(db, (await ldapStatus()).data || {});
      repository.invalidate();
      return summary;
    } : null,
    /** « To process › Source conflicts » (docs/decisions/0010-provenance-par-champ.md), PostgreSQL only. */
    fieldConflicts: createFieldConflictsStore(db),
    align: align!,
    structureAlign,
    /** Ports of the work routes (tasks, arbitrations, peer lists, reports), writes audited under `actor`. */
    workPorts: (actor: string, origin?: AuditOrigin) => createPgWorkPorts({ db, actor, origin }),
    /** Removals sent before the people.csv export and state update after it, while the graph publisher is on (lot 11 d). */
    graph: options.graphActions === 'on' ? {
      prepareGraphForPeopleCsv: () => prepareGraphForPeopleCsv({
        db, accepted: options.graphAcceptedTypes,
        openBus: async () => {
          if (!options.amqpUrl) throw new Error('DRUID_AMQP_URL is not set');
          return connectGraphBus(options.amqpUrl, options.graphExchange || 'graph');
        },
      }),
      recordPeopleCsvExport: (uids: string[], identifiers: GraphIdentifier[]) => recordPeopleCsvExport(db, uids, identifiers),
    } : null,
    /** Follow-up of the removals sent to the graph (Administration, lot 11 e), from `dry-run` on. */
    graphOverview: options.graphActions && options.graphActions !== 'off'
      ? () => graphActionsOverview(db, options.graphAcceptedTypes) : null,
    graphMode: options.graphActions || 'off',
    /** Identifier actions received from SoVisu+ (Administration,
     * docs/domaines/graphe-crisalid.md): null until the consumer received a message. */
    inboundOverview: () => inboundOverview(db),
    /** « Calls for proposals » tab: calls of the funding programmes matched to the researchers
     * (docs/domaines/appels-financement.md), PostgreSQL only. */
    calls: createCallsStore(db),
    /** Opinions on the suggested connections between researchers (docs/domaines/binomes-reseau.md), PostgreSQL only. */
    pairFeedback: createPairFeedbackStore(db),
    /** Follow-up portfolio of the « Mon suivi » page: who follows which lab, and for what (Administration › Access
     * rights, login). PostgreSQL only. */
    labFollowers: createLabFollowerStore(db),
    /** Summary of the « Mon suivi » page: actions per lab and family (lib/followUpSummary.ts). The alignment count is
     * kept until an alignment cache file changes (or the directory, a few minutes later). */
    followUpSummary: createFollowUpSummary({
      db, repository, align,
      alignStamp: () => [...UNIFIED_ALIGN_SOURCES.map((src) => `${src}_align_cache`), 'idref_align_qualinka_cache']
        .map((name) => fileStamp(options.appRoot, `${name}.json`)).join(';'),
      ldapArrivals: options.ldapArrivals ?? null,
    }),
    /** Doctoral theses of the researchers, read from theses.fr (scripts/sync_theses.ts, plan-funding-calls lot 5). */
    theses: createThesisStore(db),
    /** Candidates of the calls reserved by career stage (lib/calls/eligibility.ts), institution right only. */
    eligibility: createEligibilityStore(db),
    /** Calls added by hand (plan-funding-calls lot 6): store, reading of a URL or a PDF, fields proposed by ILaaS. */
    manualCalls: manualCallsOf(db),
    /** « My project » assistant (plan-funding-calls lot 7): null without an embedding service or a language model. */
    projectChat: projectChatOf(db),
  };
};
export type ServerStorage = ReturnType<typeof createServerStorage>;

/** Express handler of `/api/v1/*`. */
export const createApiV1Handler = (storage: ServerStorage) => {
  const api = createDirectoryApi();
  return async (req: NodeRequest, res: NodeResponse): Promise<void> => {
    const response = await api.fetch(toWebRequest(req), {
      ...storage, scope: scopeOfSession(req),
      actor: req.service?.name ? `service:${req.service.name}` : req.session?.user?.preferred_username, writeRefusal: null,
      // A machine client has no assistant: only a signed-in person's request may name the origin of its writes.
      origin: req.service ? undefined : originOfHeader(req.headers?.[ORIGIN_HEADER.toLowerCase()]),
    });
    res.status(response.status);
    const audit = response.headers.get(AUDIT_HEADER);
    if (audit && res.locals) {
      try { res.locals.apiAudit = JSON.parse(audit); } catch { /* malformed: not logged */ }
    }
    response.headers.forEach((value, name) => { if (name.toLowerCase() !== AUDIT_HEADER.toLowerCase()) res.setHeader(name, value); });
    res.end(Buffer.from(await response.arrayBuffer()));
  };
};
