const express = require('express');

// Directory storage shared by /api/v1 and the routes below (server/apiV1.ts createServerStorage,
// docs/decisions/0001-postgresql-seul-stockage.md): set where /api/v1 is mounted. No route calls the Grist API itself.
let serverStorage = null;
const storage = () => {
  if (!serverStorage) throw new Error('Directory storage unavailable (server-api.cjs, DRUID_DATABASE_URL)');
  return serverStorage;
};
/** Tests only (scripts/tests/server-without-grist.cjs): the storage the routes use, without server-api.cjs. */
const useServerStorage = (s) => { serverStorage = s; };
// Tables of the directory read by the routes below (records of a key, labs, structures): the PostgreSQL tables seen as
// the former Grist document (lib/directory/pg/tableClient.ts, lot 6 f); the news items go through storage().publications.
const tables = () => storage().tables;
const session = require('express-session');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const fs = require('fs');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;

// Build identity (version, commit, date — scripts/build-info.cjs) and deployment environment
// (docs/exploitation/deploiement.md): `production` unless DRUID_ENV says
// otherwise (`test` for the test instance, which then shows a banner). Sent by /api/me.
const BUILD_INFO = require('./scripts/build-info.cjs').readBuildInfo(__dirname);
const DRUID_ENV = (process.env.DRUID_ENV || 'production').trim().toLowerCase() || 'production';
// A non-production instance (the test one) may hold a copy of the production data: it is reserved to
// super admins and shares nothing publicly (docs/exploitation/deploiement.md).
const ADMINS_ONLY = DRUID_ENV !== 'production';

// Access and audit logs (scripts/lib/activity_log.cjs, docs/exploitation/deploiement.md): JSON lines in
// DRUID_LOG_DIR (mounted outside the container, rotated by the host), stdout without it.
const { createActivityLog, auditEventOf, isQuietPath } = require('./scripts/lib/activity_log.cjs');
const activity = createActivityLog({ dir: process.env.DRUID_LOG_DIR || '', environment: DRUID_ENV });
// Service tokens (scripts/lib/service_tokens.cjs, docs/decisions/0001-postgresql-seul-stockage.md): machine clients
// reading the
// directory through /api/v1 without a session. Fingerprints only, in DRUID_SERVICE_TOKENS.
const serviceTokens = require('./scripts/lib/service_tokens.cjs');
const kcSessionTokens = require('./scripts/lib/kc_session_tokens.cjs');
const SERVICE_TOKENS = (() => {
  const { tokens, rejected } = serviceTokens.parseServiceTokens(process.env.DRUID_SERVICE_TOKENS);
  if (rejected.length) console.warn(`[Service tokens] DRUID_SERVICE_TOKENS: ignored ${rejected.join(', ')} (expected <name>:<sha256 hex>)`);
  if (tokens.length) console.log(`[Service tokens] ${tokens.map((t) => t.name).join(', ')}`);
  return tokens;
})();
// Client address behind the gateway: X-Forwarded-For is only believed from the proxies listed in TRUST_PROXY
// (the gateway network, e.g. 192.168.64.0/20) — otherwise req.ip is the direct peer.
if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY.split(',').map((s) => s.trim()).filter(Boolean));

// Keycloak / OAuth2 config (server-side — no Web Crypto needed)
// Deployment URLs come from the environment (druid.yaml for Nantes); the defaults suit local development.
const KEYCLOAK_URL = process.env.KEYCLOAK_URL || 'http://localhost:8080';
const KEYCLOAK_REALM = process.env.KEYCLOAK_REALM || 'crisalid-inst';
const KEYCLOAK_CLIENT_ID = process.env.KEYCLOAK_CLIENT_ID || 'druid';
const APP_URL = process.env.APP_URL || 'http://localhost:3006';
const KC_BASE = `${KEYCLOAK_URL}/realms/${KEYCLOAK_REALM}/protocol/openid-connect`;
const KC_ADMIN_BASE = `${KEYCLOAK_URL}/admin/realms/${KEYCLOAK_REALM}`;
const CALLBACK_URI = `${APP_URL}/auth/callback`;

// Rights management — CRISalid proposal (Keycloak group tree under the
// institution, leaf = role shared by all the apps:
// admin, dashboard_viewer, document_viewer…). Druid assigns no rights,
// it interprets the token's `groups` claim (full group path). See the session
// plan for details: https://crisalid-esr.github.io/SVP-mockups/fr/rights/.
const ESTABLISHMENT_GROUP = process.env.KEYCLOAK_ESTABLISHMENT_GROUP || 'NantesUniversite';
const KEYCLOAK_ADMIN_CLIENT_ID = process.env.KEYCLOAK_ADMIN_CLIENT_ID || '';
const KEYCLOAK_ADMIN_CLIENT_SECRET = process.env.KEYCLOAK_ADMIN_CLIENT_SECRET || '';
// « Generic » lab right (option 2 of the rights work, 2026-09-16): a single
// group `/NantesUniversite/labo_viewer` — the person's lab is not carried
// by Keycloak but derived from their Grist Annuaire record at login
// (resolveAnnuaireLabs: rows with uid_dyna = preferred_username). Coexists with
// the per-lab groups (`/NantesUniversite/<labo>/dashboard_viewer`).
// Since 2026-09-16 this right is also IMPLICIT: any logged-in user without
// any Druid right (neither institution nor lab group) is treated as
// labo_viewer — the LDAP federation imported the university's ~93,000 accounts
// into Keycloak; a default group would only have affected new accounts.
// The group is still accepted (readability) but does not need to be filled.
const LAB_VIEWER_GROUP = process.env.KEYCLOAK_LAB_VIEWER_GROUP || 'labo_viewer';

// Capabilities derived from the present config (docs/decisions/0013-configuration-par-instance-json.md) — replaces,
// on the Centrale side, the old single flag VITE_HIDE_NANTES_FEATURES with
// one flag per integration. Computed once at startup from the variables/volumes actually
// configured on THIS instance (not from the fallback defaults used further down for
// routing, which would hide the missing config). The Cloudflare counterpart
// (functions/api/me.js, Centrale repo) hard-codes everything to false: that runtime
// structurally cannot host these integrations (no LDAP, no child_process).
// Pages of the user help centre (help/src/content/docs, copied into the image by the Dockerfile):
// source of the « Aide Druid » assistant (/api/help-chat, help/README.md).
const HELP_DOCS_DIR = process.env.HELP_DOCS_DIR || path.join(__dirname, 'help', 'src', 'content', 'docs');
// Public URL of the help centre, for the links cited in the answers (same default as lib/helpLinks.ts).
const HELP_SITE_URL = (process.env.HELP_SITE_URL || 'https://druid-aide.guillaumegodet.workers.dev').replace(/\/+$/, '');

const CAPABILITIES = {
  HAS_LDAP: !!process.env.LDAP_URL,
  HAS_KEYCLOAK_ADMIN: !!(process.env.KEYCLOAK_ADMIN_CLIENT_ID && process.env.KEYCLOAK_ADMIN_CLIENT_SECRET),
  HAS_ETL_API: !!process.env.ETL_API_URL,
  // « Données CRISalid » tab of the assistant: CRISalid ≥ 1.7 agents chat API (user token forwarded, see /api/chat).
  HAS_PIPELINES_CHAT: !!process.env.CRISALID_CHAT_API_URL,
  // « Aide Druid » tab of the assistant: ILAAS answers from the help centre pages.
  HAS_HELP_CHAT: !!process.env.ILAAS_API_KEY && fs.existsSync(HELP_DOCS_DIR),
  // « Cette page » tab of the assistant: it acts on the screen on display through ILAAS tool calls (/api/page-chat,
  // scripts/lib/page_chat.cjs). PAGE_CHAT=off turns it off.
  HAS_PAGE_CHAT: !!process.env.ILAAS_API_KEY && process.env.PAGE_CHAT !== 'off',
  // Microphone of the « Cette page » mode (lib/voice/): the speech is transcribed on the device, never sent to a
  // service; opt-in with VOICE=on, which also lets the site ask for the microphone (Permissions-Policy below).
  HAS_VOICE: !!process.env.ILAAS_API_KEY && process.env.PAGE_CHAT !== 'off' && process.env.VOICE === 'on',
  HAS_SOVISU_EXPORT: fs.existsSync(path.dirname(process.env.CDB_STRUCT_PATH || '/cdb-data/structures.csv')),
  HAS_SERVER_JOBS: true,
  HAS_BENCHMARK: false,
  // Inter-lab mode of the « Réseau » tab (/api/network, docs/domaines/binomes-reseau.md): reads the
  // network.json files of druid-biblio — absent on Cloudflare Functions.
  HAS_NETWORK_API: true,
  HAS_QUALINKA: !!process.env.NEO4J_HTTP_URL,
  // Presence column, filters and membership confirmation: enabled by default here (Nantes); an instance that only
  // manages its internal staff disables it with HIDE_PRESENCE=true (see lib/auth.ts). HIDE_STATUS_VALIDATION: former
  // name, still read for one version.
  HAS_PRESENCE: (process.env.HIDE_PRESENCE ?? process.env.HIDE_STATUS_VALIDATION) !== 'true',
  // « À traiter › Tâches » (docs/domaines/taches-doublons.md): /api/tasks routes of this server — absent on
  // Cloudflare Functions (functions/api/me.js).
  HAS_TASKS: true,
  // « Calls for proposals » (docs/domaines/appels-financement.md): PostgreSQL tables of the calls, their matches and the
  // collectors — absent on Cloudflare Functions.
  HAS_CALLS: true,
  // « My project » assistant of the calls (lot 7): the passages of the open calls compared with a project (embedding
  // service, scripts/embed_calls.ts), the answer written by ILAAS.
  HAS_CALLS_CHAT: !!process.env.ILAAS_API_KEY && !!process.env.EMBEDDING_API_URL && !!process.env.EMBEDDING_API_MODEL,
  // Identifiers of the structures and their alignment (docs/domaines/saas.md): PostgreSQL tables.
  HAS_STRUCTURE_IDS: true,
  // Order of the sources of the fields merged by source (Administration › Record sources): PostgreSQL storage.
  HAS_FIELD_SOURCES: true,
  // Deletion of a record, restorable from the merge log (POST /api/v1/people/<id>/deletion): PostgreSQL storage.
  HAS_RECORD_DELETE: true,
  // Follow-up portfolio of the « Mon suivi » page (lab_follower, Administration › Access rights): PostgreSQL storage
  // of this server — false on Cloudflare Functions (functions/api/me.js).
  HAS_FOLLOW_UP: true,
  // Public read-only instance: Cloudflare only (functions/api/me.js, READ_ONLY=true) — the write
  // routes of this server are not guarded by it.
  READ_ONLY: false,
};

// Instance settings sent to the front by /api/me (lib/instanceRuntime.ts,
// docs/decisions/0013-configuration-par-instance-json.md) — same shape as
// functions/_lib/instance.js::publicInstanceInfo. The browser never talks to Grist: it reads and writes
// through the domain API (/api/v1).
const INSTANCE_INFO = {
  slug: process.env.DRUID_INSTANCE || 'nantes',
  label: process.env.INSTANCE_LABEL || 'Nantes Université',
  storage: 'postgres',
};

// Parses the token's `groups` claim into Druid access. An `admin` or
// `dashboard_viewer` leaf directly under /NantesUniversite opens every slug
// (+ super admin status for `admin`); a leaf at lab level
// (`/NantesUniversite/<labo>/dashboard_viewer`) only opens that lab. The
// intermediate levels (faculty/department) are not resolved: Druid has no
// structure hierarchy today (sous_structures is empty everywhere).
const parseDruidAccess = (groups) => {
  let isSuperAdmin = false;
  let isMediaAdmin = false;
  let isLabViewer = false;
  let allSlugs = false;
  const labAnchors = [];
  for (const g of groups || []) {
    const segments = String(g).split('/').filter(Boolean);
    if (segments.length < 2) continue;
    const role = segments[segments.length - 1];
    // media_admin: institution-wide leaf (communications officer —
    // administration of the media monitoring sources), independent of the
    // lab/dashboard scope resolved below for admin/dashboard_viewer.
    if (role === 'media_admin') {
      if (segments[segments.length - 2] === ESTABLISHMENT_GROUP) isMediaAdmin = true;
      continue;
    }
    if (role === LAB_VIEWER_GROUP) {
      if (segments[segments.length - 2] === ESTABLISHMENT_GROUP) isLabViewer = true;
      continue;
    }
    if (role !== 'admin' && role !== 'dashboard_viewer') continue;
    const anchor = segments[segments.length - 2];
    if (anchor === ESTABLISHMENT_GROUP) {
      allSlugs = true;
      if (role === 'admin') isSuperAdmin = true;
    } else {
      labAnchors.push(normalizeAcronym(anchor));
    }
  }
  // Implicit lab right (see LAB_VIEWER_GROUP): no explicit scope ⇒ the one from their Annuaire record.
  if (!allSlugs && labAnchors.length === 0) isLabViewer = true;
  return { isSuperAdmin, isMediaAdmin, isLabViewer, allSlugs, labAnchors, annuaireLabs: [] };
};

// Same rule as lib/normalize.ts normalizeAcronym (case, accents, punctuation)
// — scope anchors are compared on the frontend against normalizeAcronym(acronym).
const normalizeAcronym = (s) =>
  String(s).toLowerCase().split('\u00b2').join('2').normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]/g, '');

// ── Reduced-precision dates (server-side twin of lib/dates.ts, kept in sync by hand) ────────
// Canonical fuzzy date: `YYYY`, `YYYY-MM` or `YYYY-MM-DD`; a cell may still be an epoch (former Grist Date
// column). `''` when empty/unreadable.
const FUZZY_DATE_RE = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;
const normalizeFuzzyDate = (raw) => {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') return raw > 0 && Number.isFinite(raw) ? new Date(raw * 1000).toISOString().slice(0, 10) : '';
  if (typeof raw !== 'string') return '';
  const s = raw.trim();
  let m = /^(\d{4})(?:[-/.](\d{1,2})(?:[-/.](\d{1,2}))?)?(?:[T ].*)?$/.exec(s);
  if (m) return [m[1], m[2] && m[2].padStart(2, '0'), m[3] && m[3].padStart(2, '0')].filter(Boolean).join('-');
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = /^(\d{1,2})[-/.](\d{4})$/.exec(s);
  if (m) return `${m[2]}-${m[1].padStart(2, '0')}`;
  return '';
};
// Bounds of the period as full YYYY-MM-DD: 'start' → first day, 'end' → last day. '' when unknown.
const fuzzyDateBound = (raw, edge) => {
  const m = FUZZY_DATE_RE.exec(normalizeFuzzyDate(raw));
  if (!m) return '';
  const y = +m[1];
  const month = m[2] ? +m[2] : (edge === 'end' ? 12 : 1);
  if (month < 1 || month > 12) return '';
  const last = new Date(Date.UTC(y, month, 0)).getUTCDate();
  const day = m[3] ? +m[3] : (edge === 'end' ? last : 1);
  if (day < 1 || day > last) return '';
  return `${m[1]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};
// Whole period elapsed (an end date `2026` is past only from 2027-01-01 on).
const isFuzzyDatePast = (raw, todayIso) => { const u = fuzzyDateBound(raw, 'end'); return !!u && u < todayIso; };

// Labs of the user's Annuaire record (labo_viewer right): Grist rows whose
// uid_dyna = Keycloak identifier, excluding parking labs (zzz/empty,
// see lib/mergeProposal.PARKING_LABOS), HISTORIQUE affiliations and ended
// memberships (affiliation_end_date in the past). Returns the LABO acronyms
// as they are (display); the caller normalizes them for labAnchors.
const resolveAnnuaireLabs = async (username) => {
  if (!username) return [];
  const todayIso = new Date().toISOString().slice(0, 10);
  const labs = new Set();
  for (const r of await tables().records('Annuaire', { uid_dyna: [username] })) {
    const f = r.fields || {};
    const labo = String(f.LABO || '').trim();
    if (!labo || labo.toLowerCase() === 'zzz') continue;
    if (String(f.rattachement || '').toUpperCase() === 'HISTORIQUE') continue;
    if (isFuzzyDatePast(f.affiliation_end_date, todayIso)) continue;
    labs.add(labo);
  }
  return [...labs];
};

// Follow-up portfolio (« Mon suivi », lib/labFollowers.ts): a super admin names the person on labs, which join the
// scope like a lab right, and `access.follows` keeps the roles. Read at login only: a change applies at the next
// login. A storage failure does not block the login (empty portfolio).
const addFollowedLabs = async (access, username) => {
  access.follows = [];
  if (!username || !CAPABILITIES.HAS_FOLLOW_UP) return access;
  try {
    access.follows = (await storage().labFollowers.ofUser(username))
      .map(({ structureId, lab, name, roles }) => ({ structureId, lab, name, roles }));
  } catch (err) {
    console.error(`[Auth] follow-up portfolio unavailable for ${username}:`, err.message);
    return access;
  }
  if (!access.allSlugs) {
    for (const f of access.follows) {
      const a = normalizeAcronym(f.lab);
      if (a && !access.labAnchors.includes(a)) access.labAnchors.push(a);
    }
  }
  return access;
};

const canAccessSlug = (access, slug) =>
  !!access && (access.allSlugs || access.labAnchors.includes(normalizeAcronym(slug)));

// /api/sync-sovisuplus receives the full Annuaire serialized by the frontend (~11 MB for
// 8,000 records): above the global 10 MB cap, the sync answered 413 and cdb's
// people.csv stayed frozen (review of 2026-09-16, point 6). Dedicated parser mounted
// BEFORE the global parser (body-parser skips a request whose body is already read).
app.use('/api/sync-sovisuplus', express.json({ limit: '64mb' }));
app.use(express.json({ limit: '10mb' }));
// Express 5 leaves req.body undefined when no parser consumed the request (Express 4 gave {}). Keep the old
// contract for the handlers below, which read fields without re-checking the body.
app.use((req, _res, next) => { if (req.body === undefined) req.body = {}; next(); });

// Session. Fixed SESSION_SECRET (druid/.env): without it, random secret and every
// session is lost on each container restart.
if (!process.env.SESSION_SECRET) {
  console.warn('[Session] SESSION_SECRET missing: random secret, sessions lost at every restart');
}
const sessionMiddleware = session({
  secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  resave: false,
  saveUninitialized: false,
  // sameSite=lax: the cookie is not sent with cross-site requests (fetch or
  // form from another site), only with top-level GET navigations — including
  // the return from Keycloak on /auth/callback. GETs with side effects
  // (sync triggers) are covered by the anti-CSRF guard below.
  cookie: { secure: false, httpOnly: true, sameSite: 'lax', maxAge: 8 * 60 * 60 * 1000 },
});
app.use(sessionMiddleware);

// Security headers (docs/exploitation/deploiement.md), on every response. Framing is refused except for the
// embed pages, which are made to be shown in an <iframe> on other sites. No Strict-Transport-Security while the
// site is served over plain HTTP.
app.disable('x-powered-by');
// The microphone is allowed for the site itself, never for a framed page, and only when voice input is on.
const PERMISSIONS_POLICY = `camera=(), microphone=${CAPABILITIES.HAS_VOICE ? '(self)' : '()'}, geolocation=(), payment=()`;
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': PERMISSIONS_POLICY,
    'Cross-Origin-Opener-Policy': 'same-origin',
  });
  if (!req.path.startsWith('/embed')) res.set('X-Frame-Options', 'SAMEORIGIN');
  next();
});

// Liveness probe (Docker HEALTHCHECK, deployment smoke test): public, before the logger (one call
// every 30 s would flood the log) and before the auth guard. Answers that the process serves
// requests, nothing more — no version, no dependency check: the version is for signed-in users
// (/api/me) and for the operator (labels of the image).
app.get('/api/health', (req, res) => {
  res.set('Cache-Control', 'no-store').json({ status: 'ok' });
});

// Access log + audit events of each request, written when the response is sent (status known). Path
// without the query string; the user is the one of the session at that moment.
app.use((req, res, next) => {
  const started = process.hrtime.bigint();
  const id = crypto.randomBytes(6).toString('hex');
  res.set('X-Request-Id', id);
  res.on('finish', () => {
    const user = req.session?.user?.preferred_username || (req.service ? `service:${req.service.name}` : null);
    const base = { req: id, user, ip: req.ip, method: req.method, path: req.path, status: res.statusCode };
    if (!isQuietPath(req.path)) {
      activity.access({ ...base, ms: Number((process.hrtime.bigint() - started) / 1000000n),
        bytes: Number(res.get('Content-Length')) || undefined });
    }
    const event = auditEventOf({ method: req.method, path: req.path, status: res.statusCode, signedIn: !!user,
      service: !!req.service, serviceRefused: !!req.serviceRefused });
    if (event === 'api.write' && res.locals.apiAudit) {
      // Domain API (/api/v1): the Grist writes the command made (table, kind, rows, fields) — lib/directory/api.ts.
      activity.audit(event, { ...base, writes: res.locals.apiAudit });
    } else if (event) {
      activity.audit(event, base);
    }
  });
  next();
});

// ── Auth routes (public) ────────────────────────────────────────────────────

// Alias of the Keycloak identity provider for the Nantes Université SSO (CAS via
// idp-epe.univ-nantes.fr, see docs/domaines/auth-droits.md), once configured on the
// crisalid-inst realm. As long as the variable is absent, behavior is unchanged
// (native Keycloak login screen, backed by the federated LDAP).
const KEYCLOAK_IDP_HINT = process.env.KEYCLOAK_IDP_HINT || '';

// Page to come back to after the login (`?next=`, set by the auth guard): a local path
// only — no scheme, no `//host`, no backslash, never /auth/* — else open redirect or loop.
const safeReturnTo = (next) =>
  typeof next === 'string' && /^\/(?![\/\\])/.test(next) && !next.includes('\\') &&
  !next.startsWith('/auth/') && next.length <= 2000 ? next : '/';

app.get('/auth/login', (req, res) => {
  const state = crypto.randomBytes(16).toString('hex');
  req.session.oauthState = state;
  req.session.returnTo = safeReturnTo(req.query.next);
  const url = `${KC_BASE}/auth?response_type=code&client_id=${KEYCLOAK_CLIENT_ID}` +
    `&redirect_uri=${encodeURIComponent(CALLBACK_URI)}` +
    `&state=${state}&scope=openid%20profile%20email` +
    (KEYCLOAK_IDP_HINT ? `&kc_idp_hint=${encodeURIComponent(KEYCLOAK_IDP_HINT)}` : '');
  res.redirect(url);
});

app.get('/auth/callback', async (req, res) => {
  const { code, state } = req.query;
  // state AND oauthState must both exist: `undefined !== undefined` is false, so
  // a session without a login state (missing or expired cookie) accepted any
  // code — login forced via CSRF (review of 2026-09-16, point 2).
  const expected = req.session.oauthState;
  if (typeof code !== 'string' || !code || typeof state !== 'string' || !state || !expected || state !== expected) {
    // Callback already consumed, reached again through the browser history (back button,
    // restored tab): nothing to exchange, the session is valid → back into the application.
    if (req.session.user) return res.redirect('/');
    activity.audit('auth.login_failed', { ip: req.ip, reason: 'invalid_state' });
    return res.status(400).send('Invalid OAuth state — <a href="/auth/login">log in again</a>');
  }
  const returnTo = safeReturnTo(req.session.returnTo);
  try {
    const tokenRes = await fetch(`${KC_BASE}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: KEYCLOAK_CLIENT_ID,
        code,
        redirect_uri: CALLBACK_URI,
      }),
    });
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
      console.error('[Auth] Token exchange failed:', tokenData);
      activity.audit('auth.login_failed', { ip: req.ip, reason: 'token_exchange', error: String(tokenData.error || '') });
      return res.status(401).send('Authentication failed');
    }
    // Decode JWT payload (trusted source — Keycloak)
    const payload = JSON.parse(
      Buffer.from(tokenData.access_token.split('.')[1], 'base64url').toString()
    );
    const access = parseDruidAccess(payload.groups);
    // Generic lab right: scope derived from the Annuaire record (see LAB_VIEWER_GROUP).
    // A Grist failure does not block the login: empty scope, message on the frontend.
    if (access.isLabViewer && !access.allSlugs) {
      try {
        access.annuaireLabs = await resolveAnnuaireLabs(payload.preferred_username);
        for (const l of access.annuaireLabs) {
          const a = normalizeAcronym(l);
          if (a && !access.labAnchors.includes(a)) access.labAnchors.push(a);
        }
      } catch (err) {
        console.error(`[Auth] Annuaire lookup failed for ${payload.preferred_username}:`, err.message);
      }
    }
    await addFollowedLabs(access, payload.preferred_username);
    // New session at login (anti-fixation: the pre-login identifier, possibly
    // imposed by a third party, is never promoted).
    await new Promise((resolve, reject) => req.session.regenerate((e) => (e ? reject(e) : resolve())));
    req.session.user = {
      name: payload.name || payload.preferred_username || '',
      email: payload.email || '',
      preferred_username: payload.preferred_username || '',
      roles: payload.realm_access?.roles || [],
      access,
    };
    // Server-side only (never in /api/me): forwarded by /api/chat to the CRISalid agents chat API.
    req.session.kcTokens = kcSessionTokens.tokensFromResponse(tokenData);
    activity.audit('auth.login', {
      user: req.session.user.preferred_username, ip: req.ip, superAdmin: access.isSuperAdmin,
      scope: access.allSlugs ? 'all' : access.labAnchors, labViewer: access.isLabViewer,
      follows: access.follows.map((f) => `${f.lab}:${f.roles.join('+')}`),
    });
    console.log(`[Auth] Logged in: ${req.session.user.preferred_username}` +
      (access.isLabViewer ? ` (labo_viewer → ${access.annuaireLabs.join(', ') || 'aucun labo'})` : ''));
    res.redirect(returnTo);
  } catch (err) {
    console.error('[Auth] Callback error:', err);
    activity.audit('auth.login_failed', { ip: req.ip, reason: 'error' });
    res.status(500).send('Authentication error');
  }
});

app.get('/auth/logout', (req, res) => {
  activity.audit('auth.logout', { user: req.session?.user?.preferred_username || null, ip: req.ip });
  req.session.destroy(() => {
    const postLogout = encodeURIComponent(APP_URL);
    res.redirect(
      `${KC_BASE}/logout?client_id=${KEYCLOAK_CLIENT_ID}&post_logout_redirect_uri=${postLogout}`
    );
  });
});

// Current user info (used by frontend auth.ts)
// access.allowedSlugs carries the RAW lab anchors of the token ('all' for an
// institution right) — NOT intersected with the /biblio-data slugs: those only
// cover structures with a bibliometric dashboard, whereas allowedSlugs is
// also used to filter the Annuaire/Structures (every Grist lab, dashboard
// or not). The biblio-data intersection remains specific to
// /api/dashboard-structures (see getAllowedSlugs above).
// Non-production instance: a signed-in user who is not a super admin gets nothing but the logout. The
// auth routes and the liveness probe stay reachable; the anonymous case is left to the auth guard below.
const restrictToAdmins = (req, res, next) => {
  if (!ADMINS_ONLY || !req.session?.user || req.path.startsWith('/auth/') || req.path === '/api/health') return next();
  if (req.session.user.access?.isSuperAdmin) return next();
  if (req.path.startsWith('/api/')) return res.status(403).json({ error: 'This instance is reserved to administrators' });
  res.status(403).type('text/plain').send(
    `Druid ${DRUID_ENV} instance: reserved to administrators. Log out: /auth/logout`);
};
app.use(restrictToAdmins);

app.get('/api/me', (req, res) => {
  if (!req.session.user) return res.status(401).json({ error: 'Unauthorized' });
  const { name, email, preferred_username, roles, access } = req.session.user;
  res.json({
    name,
    email,
    preferred_username,
    roles,
    access: {
      isSuperAdmin: access?.isSuperAdmin ?? false,
      isMediaAdmin: access?.isMediaAdmin ?? false,
      isLabViewer: access?.isLabViewer ?? false,
      annuaireLabs: access?.annuaireLabs ?? [],
      allowedSlugs: access?.allSlugs ? 'all' : (access?.labAnchors ?? []),
      follows: access?.follows ?? [],
    },
    capabilities: CAPABILITIES,
    instance: INSTANCE_INFO,
    build: BUILD_INFO,
    environment: DRUID_ENV,
    // Session-based authentication: the front sends the open tabs back to the login on a 401 (lib/sessionGuard.ts).
    auth: 'session',
  });
});

// ── Service tokens ──────────────────────────────────────────────────────────
// A request with `Authorization: Bearer` is a machine client (druid-biblio…): authenticated by its token only (401,
// never the session as a fallback) and limited to a few directory reads (403). Browsers never send that header.
app.use(serviceTokens.serviceTokenGuard(SERVICE_TOKENS));

// ── Auth guard middleware ───────────────────────────────────────────────────
// Applied after auth routes so /auth/* is always reachable
app.use((req, res, next) => {
  const isPublic =
    req.path.startsWith('/auth/') ||
    req.path.startsWith('/assets/') ||
    req.path === '/favicon.ico' ||
    // Public sharing of the dashboard dataviz: embed page, bibliometric
    // data (derived from the open sources OpenAlex/BSO) and base map.
    // Everything else stays behind Keycloak.
    // Not on a non-production instance (reserved to administrators).
    (!ADMINS_ONLY && (req.path.startsWith('/embed') || req.path.startsWith('/api/public/'))) ||
    req.path === '/vendor/world.json';
  if (isPublic || req.session.user || req.service) return next();
  // API calls get 401, browser navigation gets redirect
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Unauthorized' });
  // Keep the requested page (?page=TASKS&tab=…) across the Keycloak round trip.
  res.redirect(req.method === 'GET' && req.originalUrl !== '/'
    ? `/auth/login?next=${encodeURIComponent(req.originalUrl)}` : '/auth/login');
});

// ── Anti-CSRF ───────────────────────────────────────────────────────────────
// sameSite=lax covers neither navigation GETs (booby-trapped link to
// /api/sync-ldap-trigger…) nor browsers that do not enforce it. Every
// authenticated request to /api/ (or non-GET elsewhere) must come from the
// application itself: Sec-Fetch-Site (sent by every recent browser) must be
// same-origin or none (typed URL); failing that, the Origin header, when
// present, must name the served host. Non-browser clients (curl, scripts)
// send neither and pass through. (Review of 2026-09-16, point 3.)
const rejectCrossSite = (req, res, next) => {
  const guarded = req.path.startsWith('/api/') || !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
  if (!guarded || req.path.startsWith('/api/public/')) return next();
  const site = req.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') {
    return res.status(403).json({ error: 'Cross-site request refused' });
  }
  const origin = req.get('origin');
  if (!site && origin) {
    let host = null;
    try { host = new URL(origin).host; } catch { /* invalid Origin → refused */ }
    if (host !== req.get('host')) return res.status(403).json({ error: 'Cross-site request refused' });
  }
  next();
};
app.use(rejectCrossSite);

// Exports made in the browser (lists, Excel, PDF, ABES file — lib/exportService.ts) reported for the audit log:
// the server never sees those files. Always 204; a malformed report is logged as it comes, truncated.
app.post('/api/audit/export', (req, res) => {
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  activity.audit('data.export', {
    user: req.session.user?.preferred_username || null, ip: req.ip,
    format: String(b.format || '').slice(0, 10), name: String(b.name || '').slice(0, 120),
    rows: Number.isFinite(b.rows) ? Math.max(0, Math.floor(b.rows)) : null,
  });
  res.status(204).end();
});

// ── Image proxy for anti-bot protected sources (e.g. IETR/Anubis) ────────────
// Some lab websites serve a "you're not a bot" challenge page to browser
// User-Agents (ietr.fr is behind Anubis): their photos then return HTML
// instead of the image and CANNOT be hotlinked in an <img>. We fetch them
// server-side with a non-browser UA (curl passes the challenge) and re-serve
// them same-origin. Public route (the photo is not sensitive) + strict host
// allowlist (anti-SSRF: no arbitrary URL).
const PHOTO_PROXY_HOSTS = new Set(['www.ietr.fr']);
const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const PHOTO_MAX_REDIRECTS = 3;
const photoUrlAllowed = (u) => u.protocol === 'https:' && PHOTO_PROXY_HOSTS.has(u.hostname);
app.get('/api/public/photo', async (req, res) => {
  let u;
  try { u = new URL(String(req.query.src || '')); } catch { return res.status(400).end('bad src'); }
  if (!photoUrlAllowed(u)) return res.status(403).end('host not allowed');
  try {
    // Redirects followed by hand, each hop re-checked against the allowlist
    // (with redirect:'follow', an upstream 302 to the docker network was relayed —
    // SSRF, review of 2026-09-16, point 5); body capped at PHOTO_MAX_BYTES.
    let upstream;
    for (let hop = 0; ; hop++) {
      upstream = await fetch(u.href, {
        headers: { 'User-Agent': 'curl/8.5.0', 'Accept': 'image/*' },
        redirect: 'manual',
        signal: AbortSignal.timeout(15000),
      });
      if (![301, 302, 303, 307, 308].includes(upstream.status)) break;
      const loc = upstream.headers.get('location');
      if (!loc || hop >= PHOTO_MAX_REDIRECTS) return res.status(502).end('too many redirects');
      u = new URL(loc, u);
      if (!photoUrlAllowed(u)) return res.status(403).end('redirect not allowed');
    }
    const ct = upstream.headers.get('content-type') || '';
    if (!upstream.ok || !ct.startsWith('image/')) return res.status(502).end('not an image');
    if (parseInt(upstream.headers.get('content-length') || '0', 10) > PHOTO_MAX_BYTES) {
      return res.status(502).end('too large');
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of upstream.body) {
      size += chunk.length;
      if (size > PHOTO_MAX_BYTES) return res.status(502).end('too large');
      chunks.push(chunk);
    }
    res.setHeader('Content-Type', ct);
    res.setHeader('Cache-Control', 'public, max-age=1209600');
    return res.end(Buffer.concat(chunks));
  } catch (e) {
    return res.status(502).end('fetch failed');
  }
});

// ── Conversational assistant (chat widget) ─────────────────────────────────
// Streaming relay to the OpenAI-compatible route of the CRISalid agents chat API (CRISalid ≥ 1.7: agent
// generic_agent → MCP toolbox → Neo4j). No shared key: the access token of the signed-in user is forwarded, so the
// agent queries the graph under the identity of the person. The Keycloak client of Druid must carry the
// crisalid-agents-audience scope and be listed in AGENT_ALLOW_LIST of the chat API. Access is protected by the
// Keycloak guard above. The frontend (ChatWidget.tsx) parses the OpenAI-format SSE as is.
const CRISALID_CHAT_API_URL = process.env.CRISALID_CHAT_API_URL || '';
const CHAT_MODEL = process.env.CHAT_MODEL || 'generic_agent';

const refreshKeycloakToken = async (refreshToken) => {
  const r = await fetch(`${KC_BASE}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: KEYCLOAK_CLIENT_ID, refresh_token: refreshToken }),
  });
  if (!r.ok) {
    console.error(`[Chat] Keycloak token refresh refused: ${r.status}`);
    return null;
  }
  return r.json();
};

app.post('/api/chat', async (req, res) => {
  if (!CRISALID_CHAT_API_URL) return res.status(503).json({ error: 'Assistant not configured' });
  const fresh = await kcSessionTokens.freshAccessToken(req.session.kcTokens, refreshKeycloakToken);
  if (!fresh) {
    // Keycloak session over (or a session opened before the tokens were kept): the widget asks for a reload,
    // which goes back through the login once this session is gone.
    return req.session.destroy(() => res.status(401).json({ error: 'Unauthorized' }));
  }
  req.session.kcTokens = fresh.tokens;
  const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
  // Caps the relayed history (the agent needs no more, and it prevents the
  // LLM prompt from growing over a long conversation).
  const clean = messages
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .slice(-24)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 8000) }));
  if (!clean.length) return res.status(400).json({ error: 'messages[] required' });

  // http.request rather than fetch: Node's undici cuts the response body
  // after 300 s without a chunk (bodyTimeout), yet the agent may stay silent
  // longer during its tool calls. No implicit timeout here; the total
  // duration is explicitly capped below.
  const payload = JSON.stringify({ model: CHAT_MODEL, stream: true, messages: clean });
  let heartbeat;
  // The ping must never land in the middle of an upstream SSE line: it is
  // only sent if the last relayed chunk ended with a line break.
  let atLineBoundary = true;

  const endWithNotice = (msg) => {
    clearInterval(heartbeat);
    if (!res.headersSent) return res.status(502).json({ error: msg });
    if (res.writableEnded) return;
    if (atLineBoundary) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: `\n\n⚠️ ${msg}` } }] })}\n\n`);
      res.write('data: [DONE]\n\n');
    }
    res.end();
  };

  const upstreamReq = http.request(`${CRISALID_CHAT_API_URL}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload),
      Authorization: `Bearer ${fresh.accessToken}`,
    },
  }, (upstream) => {
    if (upstream.statusCode !== 200) {
      let detail = '';
      upstream.on('data', (c) => { detail += c; });
      upstream.on('end', () => {
        console.error(`[Chat] upstream ${upstream.statusCode}: ${detail.slice(0, 300)}`);
        if (!res.headersSent) res.status(502).json({ error: `Assistant unavailable: upstream ${upstream.statusCode}` });
      });
      return;
    }
    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no', // no buffering if an nginx sits in front
    });
    res.flushHeaders();
    // Heartbeat: intermediate proxies (nginx gateway) cut silent
    // connections; a periodic SSE comment keeps them open.
    // The widget's parser ignores lines without `data:`.
    heartbeat = setInterval(() => { if (atLineBoundary) res.write(': ping\n\n'); }, 15000);
    upstream.on('data', (chunk) => {
      atLineBoundary = chunk[chunk.length - 1] === 0x0a;
      res.write(chunk);
    });
    upstream.on('end', () => {
      clearInterval(heartbeat);
      res.end();
    });
    upstream.on('error', (err) => {
      console.error('[Chat] upstream stream error:', err.message);
      endWithNotice('Connexion à l’assistant interrompue — réessayez.');
    });
  });

  // Safety net: the agent may loop on an overly open question.
  const killer = setTimeout(() => {
    console.error('[Chat] response too long, giving up (10 min)');
    endWithNotice('L’assistant n’a pas abouti en 10 minutes — réessayez en précisant la question.');
    upstreamReq.destroy();
  }, 10 * 60 * 1000);
  upstreamReq.on('close', () => clearTimeout(killer));

  upstreamReq.on('error', (err) => {
    console.error('[Chat] relay error:', err.message);
    endWithNotice(`Assistant injoignable : ${err.message}`);
  });
  // Client gone (widget collapsed, page left, stop button) → cut the upstream
  res.on('close', () => {
    clearInterval(heartbeat);
    clearTimeout(killer);
    upstreamReq.destroy();
  });
  upstreamReq.end(payload);
});

// ── « Tableau de bord » section: structures that have a dashboard ──────────
// The data/ folder of druid-biblio (ETL) is mounted read-only (druid.yaml);
// a slug = a subfolder with a config.yaml. Used by the « Tableau de bord » button
// of the Structure records. In-memory cache, 5 min.
const BIBLIO_DATA_PATH = process.env.BIBLIO_DATA_PATH || '/biblio-data';
let dashboardSlugsCache = { at: 0, slugs: [], groups: [] };
// Forces a full recompute on the next getDashboardStructures() (at:0 → the 5 min delay
// is always exceeded) after a write that changes the list of structures/groups/hidden
// tabs. A single shape for the 4 invalidation sites (two of them omitted
// `groups`/`tabsHidden` before lot 2 — harmless as long as nothing reads the cache without
// going through getDashboardStructures(), but fragile).
const invalidateDashboardSlugsCache = () => { dashboardSlugsCache = { at: 0, slugs: [], groups: [], tabsHidden: {} }; };
// `druid_tabs_hidden:` list of a config.yaml (PyYAML « - item » block or « [a, b] » flow).
// Read live → the ETL console can hide tabs without regenerating the data.
const parseTabsHidden = (cfg) => {
  const after = cfg.split(/^druid_tabs_hidden:/m)[1];
  if (after === undefined) return [];
  const lines = after.split('\n');
  const inline = lines[0].match(/\[([^\]]*)\]/);
  if (inline) return inline[1].split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
  const hidden = [];
  for (const line of lines.slice(1)) {
    const m = line.match(/^\s*-\s*['"]?([\w-]+)['"]?\s*$/);
    if (m) hidden.push(m[1]);
    else if (line.trim()) break; // next key → end of block
  }
  return hidden;
};

// Refreshes/re-reads dashboardSlugsCache when needed and returns it (full list,
// not filtered by rights — per-user filtering is done by the caller).
const getDashboardStructures = () => {
  const now = Date.now();
  if (now - dashboardSlugsCache.at > 5 * 60 * 1000) {
    let slugs = [];
    const groups = [];
    const tabsHidden = {};
    try {
      slugs = fs.readdirSync(BIBLIO_DATA_PATH, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith('_')
          && fs.existsSync(path.join(BIBLIO_DATA_PATH, d.name, 'config.yaml')))
        .map((d) => d.name)
        .sort();
      // Druid groups (config `kind: group`) — the frontend shows them separately.
      for (const slug of slugs) {
        try {
          const cfg = fs.readFileSync(path.join(BIBLIO_DATA_PATH, slug, 'config.yaml'), 'utf8');
          if (/^kind:\s*group\b/m.test(cfg)) groups.push(slug);
          const hidden = parseTabsHidden(cfg);
          if (hidden.length) tabsHidden[slug] = hidden;
        } catch { /* unreadable config → treated as a lab */ }
      }
    } catch {
      // Volume not mounted (local dev…) → no buttons, no error.
    }
    dashboardSlugsCache = { at: now, slugs, groups, tabsHidden };
  }
  return dashboardSlugsCache;
};

// Rights management: intersects the access resolved from the token with the
// slugs actually available — 'all' if the user has an institution right.
const getAllowedSlugs = (access, allSlugs) => {
  if (!access) return [];
  if (access.allSlugs) return 'all';
  return allSlugs.filter((s) => access.labAnchors.includes(normalizeAcronym(s)));
};

app.get('/api/dashboard-structures', (req, res) => {
  const { slugs, groups, tabsHidden } = getDashboardStructures();
  const allowed = getAllowedSlugs(req.session.user?.access, slugs);
  const visibleSlugs = allowed === 'all' ? slugs : allowed;
  const visibleGroups = allowed === 'all' ? groups : groups.filter((g) => visibleSlugs.includes(g));
  res.json({ slugs: visibleSlugs, groups: visibleGroups, tabsHidden: tabsHidden || {} });
});

// ── Rights management (admin tab, read-only) ────────────────────────────────
// Browsing of the Keycloak group tree under the institution —
// NO write (assignment stays in the Keycloak console, see the session
// plan). Authenticated via the druid-rights-viewer service account
// (view-users/query-groups on realm-management), not via the user's
// session — Druid never exposes the visitor's credentials to Keycloak.
let kcAdminTokenCache = { token: '', exp: 0 };
const getKeycloakAdminToken = async () => {
  if (kcAdminTokenCache.token && Date.now() < kcAdminTokenCache.exp - 5000) return kcAdminTokenCache.token;
  if (!KEYCLOAK_ADMIN_CLIENT_ID || !KEYCLOAK_ADMIN_CLIENT_SECRET) {
    throw new Error('KEYCLOAK_ADMIN_CLIENT_ID/SECRET not configured');
  }
  const r = await fetch(`${KC_BASE}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: KEYCLOAK_ADMIN_CLIENT_ID,
      client_secret: KEYCLOAK_ADMIN_CLIENT_SECRET,
    }),
  });
  const data = await r.json();
  if (!data.access_token) throw new Error('Keycloak admin auth failed');
  kcAdminTokenCache = { token: data.access_token, exp: Date.now() + (data.expires_in || 60) * 1000 };
  return kcAdminTokenCache.token;
};

const kcAdminFetch = async (pathSuffix) => {
  const token = await getKeycloakAdminToken();
  const r = await fetch(`${KC_ADMIN_BASE}${pathSuffix}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`Keycloak admin API HTTP ${r.status}`);
  return r.json();
};

const ROLE_LEAF_NAMES = new Set(['admin', 'dashboard_viewer', LAB_VIEWER_GROUP]);

// Recursively walks down the group tree: the role leaves
// (admin/dashboard_viewer) carry their member list, the other levels
// (lab, faculty…) are just org-chart nodes.
const fetchGroupTree = async (groupId) => {
  const children = await kcAdminFetch(`/groups/${groupId}/children`);
  return Promise.all(children.map(async (child) => {
    const isRoleLeaf = ROLE_LEAF_NAMES.has(child.name);
    if (isRoleLeaf) {
      const members = await kcAdminFetch(`/groups/${child.id}/members?briefRepresentation=true`);
      return {
        id: child.id,
        name: child.name,
        path: child.path,
        isRoleLeaf: true,
        members: members.map((m) => ({
          id: m.id, username: m.username, email: m.email, firstName: m.firstName, lastName: m.lastName,
        })),
      };
    }
    return {
      id: child.id,
      name: child.name,
      path: child.path,
      isRoleLeaf: false,
      children: await fetchGroupTree(child.id),
    };
  }));
};

const flattenRoleLeaves = (tree) =>
  tree.flatMap((node) => (node.isRoleLeaf ? [node] : flattenRoleLeaves(node.children)));

const requireSuperAdmin = (req, res, next) => {
  if (!req.session.user?.access?.isSuperAdmin) return res.status(403).json({ error: 'Forbidden' });
  next();
};

// Media monitoring sources: super admin OR the media_admin shared role
// (communications officer, see parseDruidAccess) — no need to be super admin.
const requireMediaAdmin = (req, res, next) => {
  const access = req.session.user?.access;
  if (!access?.isSuperAdmin && !access?.isMediaAdmin) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  next();
};

// Alignment tools (IdRef, ORCID, HAL, OpenAlex, LDAP candidates): institution-wide
// operations, reserved to institution rights (admins, central
// services — `/NantesUniversite/{admin,dashboard_viewer}`), never to a lab
// right. Counterpart of the frontend hiding (lib/auth.canUseEstablishmentTools).
const requireEstablishmentScope = (req, res, next) => {
  if (!req.session.user?.access?.allSlugs) return res.status(403).json({ error: 'Forbidden' });
  next();
};

const getEstablishmentGroupTree = async () => {
  const roots = await kcAdminFetch(`/groups?search=${encodeURIComponent(ESTABLISHMENT_GROUP)}`);
  const root = roots.find((g) => g.name === ESTABLISHMENT_GROUP);
  if (!root) throw new Error('Establishment group not found');
  return { root, children: await fetchGroupTree(root.id) };
};

app.get('/api/admin/rights/groups', requireSuperAdmin, async (req, res) => {
  try {
    const { root, children } = await getEstablishmentGroupTree();
    res.json({ id: root.id, name: root.name, path: root.path, children });
  } catch (err) {
    console.error('[Rights] groups error:', err);
    res.status(502).json({ error: 'Keycloak admin API unreachable' });
  }
});

app.get('/api/admin/rights/users', requireSuperAdmin, async (req, res) => {
  try {
    const { children } = await getEstablishmentGroupTree();
    const byUser = new Map();
    for (const leaf of flattenRoleLeaves(children)) {
      for (const member of leaf.members) {
        if (!byUser.has(member.id)) byUser.set(member.id, { ...member, groups: [] });
        byUser.get(member.id).groups.push(leaf.path);
      }
    }
    res.json({ users: Array.from(byUser.values()) });
  } catch (err) {
    console.error('[Rights] users error:', err);
    res.status(502).json({ error: 'Keycloak admin API unreachable' });
  }
});

// ── Follow-up portfolio (« Mon suivi », lib/labFollowers.ts) ─────────────────
// The super admins name the correspondents of each lab, per role (Administration › Access rights › Lab follow-up).
// The person gets the labs at their next login (server.cjs /auth/callback).
const followUpRoute = (handler) => async (req, res) => {
  let store;
  try { store = storage().labFollowers; } catch { store = null; }
  if (!store) return res.status(503).json({ error: 'Follow-up portfolio unavailable' });
  res.set('Cache-Control', 'no-store');
  try {
    await handler(req, res, store);
  } catch (err) {
    if (err?.name === 'LabFollowerError') return res.status(err.status).json({ error: err.message });
    console.error('[follow-up] portfolio error:', err);
    res.status(500).json({ error: 'Follow-up portfolio unavailable' });
  }
};

app.get('/api/admin/follow-up', requireSuperAdmin, followUpRoute(async (req, res, store) => {
  const [followers, labs] = await Promise.all([store.list(), store.labs()]);
  res.json({ followers, labs });
}));

app.post('/api/admin/follow-up', requireSuperAdmin, followUpRoute(async (req, res, store) => {
  const { username, structureId, role } = req.body || {};
  const added = await store.add({ username, structureId, role, addedBy: req.session.user.preferred_username });
  activity.audit('follow_up.add', { user: req.session.user.preferred_username, follower: String(username), structureId, role, added });
  res.json({ added });
}));

app.post('/api/admin/follow-up/remove', requireSuperAdmin, followUpRoute(async (req, res, store) => {
  const { username, structureId, role } = req.body || {};
  const removed = await store.remove({ username, structureId, role });
  activity.audit('follow_up.remove', { user: req.session.user.preferred_username, follower: String(username), structureId, role, removed });
  res.json({ removed });
}));

// Summary of the « Mon suivi » page (lib/followUpSummary.ts): the labs of the session's portfolio with its roles there,
// or, for an institution right, every lab with staff and both roles. A session without a portfolio gets no lab.
app.get('/api/follow-up/summary', async (req, res) => {
  const access = req.session.user?.access;
  let store;
  try { store = storage().followUpSummary; } catch { store = null; }
  if (!store || !CAPABILITIES.HAS_FOLLOW_UP) return res.status(503).json({ error: 'Follow-up portfolio unavailable' });
  res.set('Cache-Control', 'private, no-store');
  try {
    const labs = access?.allSlugs
      ? (await storage().labFollowers.labs()).filter((l) => l.members > 0)
        .map(({ structureId, lab, name }) => ({ structureId, lab, name, roles: ['management', 'identifiers'] }))
      : (access?.follows ?? []).map(({ structureId, lab, name, roles }) => ({ structureId, lab, name: name ?? null, roles }));
    res.json(await store.summary(labs));
  } catch (err) {
    console.error('[follow-up] summary error:', err);
    res.status(500).json({ error: 'Follow-up portfolio unavailable' });
  }
});

// ── « Tableau de bord » section: publications of a structure (JSON) ────────
// Serves data/<slug>/dashboard.json, produced by the druid-biblio ETL
// (scripts/export_dashboard_json.py). Consumed by the native React dashboard
// (client-side aggregations). Protected by the Keycloak guard above.
const sendDashboardJson = (req, res, cacheControl, isPublic = false) => {
  const { slug } = req.params;
  if (!/^[a-z0-9_-]+$/.test(slug)) return res.status(400).json({ error: 'Invalid slug' });
  // Rights management: the private variant honors the scope resolved from the
  // token (see parseDruidAccess) — second line of defense behind the
  // filtering of /api/dashboard-structures (an unlisted slug could otherwise
  // be requested directly by guessing its name). The public variant
  // (/embed) deliberately stays open, by design.
  if (!isPublic && !canAccessSlug(req.session.user?.access, slug)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  // Public variant without the member list (staff = internal data);
  // fallback on the full file for exports that predate this variant.
  const publicFile = path.join(BIBLIO_DATA_PATH, slug, 'dashboard.public.json');
  const file = isPublic && fs.existsSync(publicFile)
    ? publicFile
    : path.join(BIBLIO_DATA_PATH, slug, 'dashboard.json');
  if (!fs.existsSync(file)) {
    return res.status(404).json({ error: 'No dashboard data for this structure' });
  }
  res.set('Cache-Control', cacheControl);
  res.set('Vary', 'Accept-Encoding');
  // Variant precompressed by the export (the univ-nantes corpus is ~55 MB uncompressed)
  const gz = `${file}.gz`;
  if (/\bgzip\b/.test(req.headers['accept-encoding'] || '') && fs.existsSync(gz)) {
    res.set('Content-Encoding', 'gzip');
    res.set('Content-Type', 'application/json; charset=utf-8');
    return res.sendFile(gz);
  }
  res.sendFile(file);
};

app.get('/api/dashboard/:slug/publications', (req, res) =>
  sendDashboardJson(req, res, 'private, max-age=300'));

// Public variant (/embed page: dataviz shared externally, without
// authentication). Same data — bibliometric corpus derived from open
// sources (OpenAlex, BSO). Longer public cache: content regenerated by the ETL.
app.get('/api/public/dashboard/:slug/publications', (req, res) =>
  sendDashboardJson(req, res, 'public, max-age=3600', true));

// ── « Réseau » tab, inter-lab mode (docs/domaines/binomes-reseau.md) ─────────
// Reads the network.json of a composite structure (druid-biblio biblio_etl/network_export.py):
// the structure's own file when it is a composite (univ-nantes, pole-st), otherwise the
// university-wide one (NETWORK_SOURCE_SLUG). Graph computed by scripts/lib/co_network.cjs.
// Rights (decision D1): a user limited to some labs sees their authors, and the authors of the
// other labs only when they co-signed with them; institution rights see everything.
const coNetwork = require('./scripts/lib/co_network.cjs');
const NETWORK_SOURCE_SLUG = process.env.NETWORK_SOURCE_SLUG || 'univ-nantes';
const networkCache = new Map(); // slug -> {mtimeMs, net}
const loadNetwork = (slug) => {
  const file = path.join(BIBLIO_DATA_PATH, slug, 'network.json');
  let stat;
  try { stat = fs.statSync(file); } catch { return null; }
  const cached = networkCache.get(slug);
  if (cached && cached.mtimeMs === stat.mtimeMs) return cached.net;
  const net = JSON.parse(fs.readFileSync(file, 'utf8'));
  networkCache.set(slug, { mtimeMs: stat.mtimeMs, net });
  return net;
};

// Resolves the network, the focus lab and the rights of a request, or answers the error itself.
const resolveNetworkRequest = (req, res) => {
  const { slug } = req.params;
  if (!/^[a-z0-9_-]+$/.test(slug)) { res.status(400).json({ error: 'Invalid slug' }); return null; }
  const access = req.session.user?.access;
  if (!canAccessSlug(access, slug)) { res.status(403).json({ error: 'Forbidden' }); return null; }
  let net;
  let source;
  try {
    net = loadNetwork(slug);
    source = slug;
    if (!net) { net = loadNetwork(NETWORK_SOURCE_SLUG); source = NETWORK_SOURCE_SLUG; }
  } catch (e) {
    console.error('[Network] unreadable network.json:', e.message);
    res.status(500).json({ error: 'Unreadable network data' });
    return null;
  }
  if (!net) { res.status(404).json({ error: 'No network data' }); return null; }
  const isComposite = source === slug;
  const focus = isComposite ? null : net.labs.find((l) => l.slug === slug)?.acronym ?? null;
  if (!isComposite && !focus) {
    res.status(404).json({ error: 'Structure not in the university network' });
    return null;
  }
  // null = no restriction; composite = its access was just checked on the slug itself.
  const visibleLabs = access.allSlugs || isComposite
    ? null
    : net.labs.filter((l) => l.slug && canAccessSlug(access, l.slug)).map((l) => l.acronym);
  const toAcronyms = (list) => String(list || '').split(',').map((x) => x.trim()).filter(Boolean)
    .map((x) => net.labs.find((l) => l.slug === x || l.acronym === x)?.acronym)
    .filter(Boolean);
  const intOr = (v, d) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : d);
  return { net, source, focus, visibleLabs, toAcronyms, intOr };
};

app.get('/api/network/:slug', (req, res) => {
  const r = resolveNetworkRequest(req, res);
  if (!r) return;
  const { net, source, focus, visibleLabs, toAcronyms, intOr } = r;
  const labs = [...new Set([...(focus ? [focus] : []), ...toAcronyms(req.query.labs)])];
  // meta=1: only the labs and the coverage (lab picker), no graph.
  const graph = labs.length && req.query.meta !== '1'
    ? coNetwork.buildInterLabNetwork(net, {
      labs,
      from: intOr(req.query.from, undefined),
      to: intOr(req.query.to, undefined),
      minPubs: intOr(req.query.minPubs, 1),
      maxAuthors: intOr(req.query.maxAuthors, null),
      crossOnly: req.query.crossOnly === '1',
      aggregateOthers: req.query.aggregateOthers === '1',
      visibleLabs,
      maxNodes: Math.min(intOr(req.query.maxNodes, 400), 1000),
    })
    : { nodes: [], links: [], categories: [], truncated: 0 };
  res.set('Cache-Control', 'private, max-age=300');
  res.json({
    source,
    generatedAt: net.generatedAt,
    focus,
    labs: net.labs,
    coverage: net.coverage,
    restricted: !!visibleLabs,
    ...graph,
  });
});

// The university-wide network for a composite that has its own file (pole-st): the researcher pairs and their
// publications (`source=university`) use its author ids. The composite's labs become the structure's labs.
const universityNetwork = (r) => {
  if (r.source === NETWORK_SOURCE_SLUG) return { net: r.net, source: r.source, structureLabs: r.focus ? [r.focus] : null };
  const university = loadNetwork(NETWORK_SOURCE_SLUG);
  if (!university) return { net: r.net, source: r.source, structureLabs: null };
  return { net: university, source: NETWORK_SOURCE_SLUG, structureLabs: r.net.labs.map((l) => l.acronym) };
};

app.get('/api/network/:slug/publications', (req, res) => {
  const r = resolveNetworkRequest(req, res);
  if (!r) return;
  const { visibleLabs, intOr } = r;
  const { net } = req.query.source === 'university' ? universityNetwork(r) : r;
  const nodeRe = /^(a:\d+|lab:[\w&.' -]+)$/;
  const { a, b } = req.query;
  if (!nodeRe.test(String(a || '')) || !nodeRe.test(String(b || ''))) {
    return res.status(400).json({ error: 'Invalid node ids' });
  }
  const publications = coNetwork.commonPublications(net, {
    a: String(a),
    b: String(b),
    from: intOr(req.query.from, null),
    to: intOr(req.query.to, null),
    maxAuthors: intOr(req.query.maxAuthors, null),
    requireLabs: visibleLabs,
  });
  res.set('Cache-Control', 'private, max-age=300');
  res.json({ publications: publications.slice(0, 200), total: publications.length });
});

// Researcher pairs (docs/domaines/binomes-reseau.md): the pairs always come from the
// university-wide file (universityNetwork), so that a pole sees its pairs with every lab of the university (D2);
// the structure's labs only scope them. Rights: those of the network (D1).
const PAIRS_MEMBERSHIP = new Set(['all', 'associates', 'members']);
const pairsCache = new Map(); // request key -> result (the network file's mtime is part of the key)
app.get('/api/network/:slug/pairs', (req, res) => {
  const r = resolveNetworkRequest(req, res);
  if (!r) return;
  const { visibleLabs, intOr } = r;
  const { net, source, structureLabs } = universityNetwork(r);
  const poles = String(req.query.poles || '').split(',').filter(Boolean);
  const labPair = String(req.query.labPair || '').split(',').filter(Boolean);
  const minDistance = Number(req.query.minDistance);
  const opts = {
    structureLabs,
    scope: req.query.scope === 'structure' ? 'structure' : 'all',
    from: intOr(req.query.from, undefined),
    to: intOr(req.query.to, undefined),
    minShared: intOr(req.query.minShared, 2),
    maxAuthors: intOr(req.query.maxAuthors, null),
    crossLab: req.query.crossLab !== '0',
    crossPole: req.query.crossPole === '1',
    poles: poles.length === 2 ? poles : null,
    labPair: labPair.length === 2 ? labPair : null,
    minDistance: Number.isFinite(minDistance) && req.query.minDistance !== '' ? minDistance : null,
    includePhd: req.query.phd !== '0',
    membership: PAIRS_MEMBERSHIP.has(req.query.membership) ? req.query.membership : 'all',
    visibleLabs,
    limit: Math.min(intOr(req.query.limit, 500), 2000),
  };
  const key = JSON.stringify([source, networkCache.get(source)?.mtimeMs, opts]);
  let result = pairsCache.get(key);
  if (!result) {
    result = coNetwork.rankPairs(net, opts);
    if (pairsCache.size >= 50) pairsCache.delete(pairsCache.keys().next().value);
    pairsCache.set(key, result);
  }
  res.set('Cache-Control', 'private, max-age=300');
  res.json({
    source,
    generatedAt: net.generatedAt,
    version: net.version ?? 1,
    structureLabs,
    poles: net.poles ?? [],
    coverage: net.coverage,
    restricted: !!visibleLabs,
    ...result,
  });
});

// Suggested connections (docs/domaines/binomes-reseau.md): researchers of different labs who
// never co-signed, scored by their common co-authors and their OpenAlex subfields over the period (suggestPairs).
// Same file, scope and rights as /pairs; a reader limited to a lab sees the researchers suggested to its members (D2).
const SUGGESTION_SIGNALS = new Set(['combined', 'triadic', 'topics', 'coupling', 'cites']);
const suggestionsCache = new Map();
app.get('/api/network/:slug/suggestions', async (req, res) => {
  const r = resolveNetworkRequest(req, res);
  if (!r) return;
  const { visibleLabs, intOr } = r;
  const { net, source, structureLabs } = universityNetwork(r);
  const poles = String(req.query.poles || '').split(',').filter(Boolean);
  const opts = {
    structureLabs,
    scope: req.query.scope === 'structure' ? 'structure' : 'all',
    from: intOr(req.query.from, undefined),
    to: intOr(req.query.to, undefined),
    maxAuthors: intOr(req.query.maxAuthors, null),
    crossPole: req.query.crossPole === '1',
    poles: poles.length === 2 ? poles : null,
    includePhd: req.query.phd === '1',
    membership: PAIRS_MEMBERSHIP.has(req.query.membership) ? req.query.membership : 'all',
    signal: SUGGESTION_SIGNALS.has(req.query.signal) ? req.query.signal : 'combined',
    quota: Math.min(Math.max(intOr(req.query.quota, 5), 1), 50),
    visibleLabs,
    limit: Math.min(intOr(req.query.limit, 200), 1000),
  };
  const key = JSON.stringify([source, networkCache.get(source)?.mtimeMs, opts]);
  let result = suggestionsCache.get(key);
  if (!result) {
    result = coNetwork.suggestPairs(net, opts);
    if (suggestionsCache.size >= 30) suggestionsCache.delete(suggestionsCache.keys().next().value);
    suggestionsCache.set(key, result);
  }
  // Opinions of the users (lot 4, PostgreSQL only): per viewer, so neither cached here nor by the browser.
  const feedback = storage().pairFeedback;
  let suggestions = result.suggestions;
  if (feedback) {
    try {
      suggestions = await feedback.annotate(suggestions, req.session.user.preferred_username);
    } catch (e) {
      console.error('[pairs] feedback unavailable:', e.message);
    }
  }
  res.set('Cache-Control', feedback ? 'private, no-cache' : 'private, max-age=300');
  res.json({
    source,
    generatedAt: net.generatedAt,
    version: net.version ?? 1,
    structureLabs,
    poles: net.poles ?? [],
    restricted: !!visibleLabs,
    feedback: !!feedback,
    ...result,
    suggestions,
  });
});

// Opinion of the viewer on a suggested connection (lot 4): the pair is given by the author ids of the current network
// and must be visible to the viewer (one researcher in their labs when restricted); the stable key, names and labs
// are read from the network. verdict null withdraws the opinion.
const PAIR_VERDICTS = new Set(['relevant', 'already_in_contact', 'not_relevant']);
app.post('/api/network/:slug/suggestions/feedback', async (req, res) => {
  const r = resolveNetworkRequest(req, res);
  if (!r) return;
  const store = storage().pairFeedback;
  if (!store) return res.status(501).json({ error: 'The opinions need the PostgreSQL storage' });
  const { a, b, verdict } = req.body || {};
  const comment = typeof req.body?.comment === 'string' ? req.body.comment.slice(0, 2000) : '';
  if (!Number.isInteger(a) || !Number.isInteger(b) || a === b) return res.status(400).json({ error: 'Invalid pair' });
  if (verdict !== null && !PAIR_VERDICTS.has(verdict)) return res.status(400).json({ error: 'Invalid verdict' });
  const { net } = universityNetwork(r);
  const byId = new Map(net.authors.map((x) => [x.id, x]));
  const x = byId.get(a);
  const y = byId.get(b);
  if (!x || !y) return res.status(404).json({ error: 'Unknown researcher' });
  if (r.visibleLabs && ![...x.labs, ...y.labs].some((l) => r.visibleLabs.includes(l))) return res.status(403).json({ error: 'Forbidden' });
  const author = req.session.user.preferred_username;
  try {
    const pairKey = store.pairKeyOf(x, y);
    if (verdict === null) await store.remove(pairKey, author);
    else await store.save({ pairKey, slug: req.params.slug, a: x, b: y, verdict, comment, author });
    res.json({ ok: true, pairKey });
  } catch (e) {
    console.error('[pairs] feedback not saved:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// Every opinion on the suggested connections, for their evaluation (institution right).
app.get('/api/network/suggestions/feedback.csv', requireEstablishmentScope, async (req, res) => {
  const store = storage().pairFeedback;
  if (!store) return res.status(501).json({ error: 'The opinions need the PostgreSQL storage' });
  try {
    const rows = await store.rows();
    const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const head = ['pair_key', 'slug', 'a_label', 'a_labs', 'b_label', 'b_labs', 'verdict', 'comment', 'author', 'created_at'];
    const lines = [head.join(';'), ...rows.map((row) => head.map((k) => cell(row[k])).join(';'))];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="pair-suggestions-feedback.csv"');
    res.send(`\ufeff${lines.join('\r\n')}\r\n`);
  } catch (e) {
    console.error('[pairs] feedback export failed:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// Pairs of one researcher (record page, docs/domaines/binomes-reseau.md): their most frequent
// co-authors (every lab, all years) and the researchers suggested to them over the last five years, from the
// university-wide network. Rights: a lab of the researcher readable by the viewer, or the researcher themself.
// `feedbackSlug`: lab slug through which the viewer gives an opinion (POST /api/network/:slug/suggestions/feedback).
const researcherPairsCache = new Map();
// Same bound as LARGE_COLLAB_MAX_AUTHORS (components/dashboard/interLabNetwork.ts): large collaborations are no pair.
const RECORD_PAIRS_MAX_AUTHORS = 50;
app.get('/api/researchers/:key/pairs', async (req, res) => {
  const access = req.session.user?.access;
  const key = String(req.params.key || '');
  const self = req.session.user?.preferred_username === key;
  if (!hasAnyRight(access) && !self) return res.status(403).json({ error: 'Forbidden' });
  let net;
  try {
    net = loadNetwork(NETWORK_SOURCE_SLUG);
  } catch (e) {
    console.error('[Network] unreadable network.json:', e.message);
    return res.status(500).json({ error: 'Unreadable network data' });
  }
  if (!net) return res.status(404).json({ error: 'No network data' });
  const author = net.authors.find((a) => a.uid === key);
  if (!author) return res.json({ found: false, observed: [], suggestions: [] });
  const labSlugs = net.labs.filter((l) => l.slug && author.labs.includes(l.acronym)).map((l) => l.slug);
  const readable = labSlugs.filter((slug) => canAccessSlug(access, slug));
  if (!self && !access?.allSlugs && !readable.length) return res.status(403).json({ error: 'Forbidden' });
  const lastYear = net.pubs.reduce((m, p) => Math.max(m, p.y), -Infinity);
  const cacheKey = JSON.stringify([networkCache.get(NETWORK_SOURCE_SLUG)?.mtimeMs, author.id]);
  let result = researcherPairsCache.get(cacheKey);
  if (!result) {
    const common = { authorId: author.id, maxAuthors: RECORD_PAIRS_MAX_AUTHORS };
    const observed = coNetwork.rankPairs(net, { ...common, crossLab: false, minShared: 2, limit: 24 });
    const suggested = coNetwork.suggestPairs(net, { ...common, from: lastYear - 4, to: lastYear, quota: null, limit: 12 });
    result = { observed: observed.pairs, refYear: observed.refYear, suggestions: suggested.suggestions, level: suggested.level, from: lastYear - 4, to: lastYear };
    if (researcherPairsCache.size >= 200) researcherPairsCache.delete(researcherPairsCache.keys().next().value);
    researcherPairsCache.set(cacheKey, result);
  }
  const feedback = storage().pairFeedback;
  const feedbackSlug = (access?.allSlugs ? labSlugs : readable)[0] ?? null;
  let suggestions = result.suggestions;
  if (feedback && feedbackSlug) {
    try {
      suggestions = await feedback.annotate(suggestions, req.session.user.preferred_username);
    } catch (e) {
      console.error('[pairs] feedback unavailable:', e.message);
    }
  }
  res.set('Cache-Control', 'private, no-cache');
  res.json({
    found: true,
    authorId: author.id,
    generatedAt: net.generatedAt,
    ...result,
    suggestions,
    feedback: !!feedback && !!feedbackSlug,
    feedbackSlug,
  });
});

// ── « Tableau de bord » section: monitoring of new publications ────────────
// « Veille » tab of the React dashboard: queries OpenAlex LIVE
// (most recent publications signed by the structure, sorted by descending
// publication date), unlike the other tabs which read the
// dashboard.json produced by the ETL. Ported from the prototype
// guillaumegodet/Dataviz studies/202604-centrale-research-news.
// Behind the Keycloak guard; in-memory cache, 1 h per structure/period.
const NEWS_CACHE_TTL = 60 * 60 * 1000;
const NEWS_MAX_WORKS = 600;
const newsCache = new Map();
// Premium OpenAlex key (subscription): priority rate limit for the live
// monitoring. Absent → fallback on the polite pool (mailto only).
const OPENALEX_API_KEY = process.env.OPENALEX_API_KEY || '';

// Minimal read of a druid-biblio config.yaml (flat fields + the groups'
// members list) — regex parsing, like the `kind: group` guard
// of /api/dashboard-structures, to avoid shipping a YAML lib.
const readStructConfig = (slug) => {
  const file = path.join(BIBLIO_DATA_PATH, slug, 'config.yaml');
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const get = (key) => {
    const m = raw.match(new RegExp(`^${key}:[ \\t]*(.*)$`, 'm'));
    return m ? m[1].trim().replace(/^['"]|['"]$/g, '') : '';
  };
  const cfg = {
    acronym: get('acronym'),
    openalexId: get('openalex_id'),
    mailto: get('mailto'),
    isGroup: /^kind:\s*group\b/m.test(raw),
    memberAuthors: [],
  };
  if (cfg.isGroup) {
    // `members:` block: `- nom: …` entries followed by indented fields,
    // ended by the next root key.
    const block = raw.split(/^members:\s*$/m)[1];
    if (block) {
      let cur = null;
      for (const line of block.split('\n')) {
        if (/^[a-z_]+:/i.test(line)) break; // next root key
        const item = line.match(/^-\s+(\w+):\s*(.*)$/);
        const field = line.match(/^\s+(\w+):\s*(.*)$/);
        if (item) {
          cur = {};
          cfg.memberAuthors.push(cur);
          cur[item[1]] = item[2].trim().replace(/^['"]|['"]$/g, '');
        } else if (field && cur) {
          cur[field[1]] = field[2].trim().replace(/^['"]|['"]$/g, '');
        }
      }
      cfg.memberAuthors = cfg.memberAuthors
        .map((m) => ({
          id: (m.openalex_author_id || '').replace(/^https?:\/\/openalex\.org\//, ''),
          name: [m.prenom, m.nom].filter(Boolean).join(' '),
          labo: m.labo || '',
        }))
        .filter((m) => /^A\d+$/.test(m.id));
    }
  }
  return cfg;
};

// OpenAlex institution id → acronym map, built from the structures' configs
// (same folders as /api/dashboard-structures). Used to identify the labs
// in the affiliations of OpenAlex works (Labo column/filter).
// Institution/pole-level structures are excluded (their id appears in the
// lineage of almost every work → noise in the Labo column).
const NEWS_INSTITUTION_SLUGS = new Set(['univ-nantes', 'ec-nantes', 'pole-st']);
let newsLabMapCache = { at: 0, map: {} };
const getNewsLabMap = () => {
  const now = Date.now();
  if (now - newsLabMapCache.at < NEWS_CACHE_TTL) return newsLabMapCache.map;
  const map = {};
  try {
    for (const d of fs.readdirSync(BIBLIO_DATA_PATH, { withFileTypes: true })) {
      if (!d.isDirectory() || d.name.startsWith('_') || NEWS_INSTITUTION_SLUGS.has(d.name)) continue;
      const cfg = readStructConfig(d.name);
      if (cfg && !cfg.isGroup && cfg.acronym && /^I\d+$/.test(cfg.openalexId)) {
        map[cfg.openalexId] = cfg.acronym;
      }
    }
  } catch { /* volume not mounted (local dev) → no lab mapping */ }
  newsLabMapCache = { at: now, map };
  return map;
};

const oaShortId = (u) => (u ? String(u).split('/').pop() : '');

// Flattens an OpenAlex work to the frontend's NewsItem contract (NewsTab).
const processNewsWork = (w, selfIds, labMap, groupAuthors) => {
  const structAuthors = new Set();
  const labs = new Set();
  const allAuthors = [];
  for (const a of w.authorships || []) {
    const name = a.author?.display_name || '';
    if (name) allAuthors.push(name);
    let matched = false;
    if (groupAuthors) {
      const g = groupAuthors.get(oaShortId(a.author?.id));
      if (g) {
        matched = true;
        if (g.labo) labs.add(g.labo);
      }
    }
    for (const inst of a.institutions || []) {
      const ids = [oaShortId(inst.id), ...(inst.lineage || []).map(oaShortId)];
      for (const id of ids) {
        if (selfIds.has(id)) matched = true;
        if (labMap[id]) {
          labs.add(labMap[id]);
          matched = true;
        }
      }
    }
    if (matched && name) structAuthors.add(name);
  }
  const src = w.primary_location?.source || null;
  return {
    id: oaShortId(w.id),
    title: w.title || null,
    date: w.publication_date || null,
    link: w.doi || w.primary_location?.landing_page_url || w.id || null,
    doi: w.doi ? w.doi.replace(/^https?:\/\/doi\.org\//, '') : null,
    workType: w.type || null,
    sourceName: src?.display_name || null,
    sourceType: src?.type || null,
    issn: src?.issn_l || null,
    isOa: !!w.open_access?.is_oa,
    oaStatus: w.open_access?.oa_status || null,
    citedByCount: w.cited_by_count || 0,
    authors: [...structAuthors],
    allAuthors: allAuthors.slice(0, 8),
    authorsTotal: allAuthors.length,
    labs: [...labs].sort(),
    topics: (w.topics || []).map((t) => t.display_name).filter(Boolean).slice(0, 5),
    subfields: [...new Set((w.topics || []).map((t) => t.subfield?.display_name).filter(Boolean))],
    keywords: (w.keywords || []).map((k) => k.display_name).filter(Boolean),
  };
};

app.get('/api/news/:slug', async (req, res) => {
  const { slug } = req.params;
  if (!/^[a-z0-9_-]+$/.test(slug)) return res.status(400).json({ error: 'Invalid slug' });
  // Same scope as /api/dashboard/:slug (OpenAlex quota, consistency with the newsletter).
  if (!canAccessSlug(req.session.user?.access, slug)) return res.status(403).json({ error: 'Forbidden' });
  const days = Math.min(365, Math.max(7, parseInt(req.query.days, 10) || 30));
  const cacheKey = `${slug}:${days}`;
  const cached = newsCache.get(cacheKey);
  if (cached && Date.now() - cached.at < NEWS_CACHE_TTL) return res.json(cached.payload);

  const cfg = readStructConfig(slug);
  if (!cfg) return res.status(404).json({ error: 'Unknown structure' });
  const from = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  let filter;
  let groupAuthors = null;
  const selfIds = new Set(cfg.openalexId.split('|').filter((id) => /^I\d+$/.test(id)));
  if (selfIds.size > 0) {
    // Single or multiple openalex_id (« I…|I… », e.g. pole-st) — the OpenAlex
    // filter natively accepts the union via « | ».
    filter = `institutions.id:${[...selfIds].join('|')},from_publication_date:${from}`;
  } else if (cfg.isGroup && cfg.memberAuthors.length > 0) {
    // Druid groups: no OpenAlex institution → filter by authors (100 max per request).
    groupAuthors = new Map(cfg.memberAuthors.map((m) => [m.id, m]));
    filter = `author.id:${cfg.memberAuthors.slice(0, 100).map((m) => m.id).join('|')},from_publication_date:${from}`;
  } else {
    return res.status(422).json({ error: 'No OpenAlex identifier configured for this structure' });
  }

  try {
    const labMap = getNewsLabMap();
    const works = [];
    let total = 0;
    for (let page = 1; works.length < NEWS_MAX_WORKS; page += 1) {
      const url =
        `https://api.openalex.org/works?filter=${encodeURIComponent(filter)}` +
        `&sort=publication_date:desc&per-page=200&page=${page}` +
        (cfg.mailto ? `&mailto=${encodeURIComponent(cfg.mailto)}` : '') +
        (OPENALEX_API_KEY ? `&api_key=${encodeURIComponent(OPENALEX_API_KEY)}` : '');
      const r = await fetch(url);
      if (!r.ok) throw new Error(`OpenAlex HTTP ${r.status}`);
      const data = await r.json();
      total = data.meta?.count ?? 0;
      const results = data.results || [];
      works.push(...results);
      if (results.length < 200 || works.length >= total) break;
    }
    const items = works
      .slice(0, NEWS_MAX_WORKS)
      .map((w) => processNewsWork(w, selfIds, labMap, groupAuthors));
    const payload = {
      slug,
      days,
      fetchedAt: new Date().toISOString(),
      total,
      truncated: items.length < total,
      items,
    };
    newsCache.set(cacheKey, { at: Date.now(), payload });
    if (newsCache.size > 200) newsCache.delete(newsCache.keys().next().value);
    res.json(payload);
  } catch (err) {
    console.error('[News] OpenAlex error:', err);
    res.status(502).json({ error: `OpenAlex unreachable: ${err.message}` });
  }
});

// ── General-public newsletter: brief generation (POST /api/newsletter/generate) ──────
// Ported from Druid Centrale (Cloudflare Pages Function) to this Express server.
// OpenAlex articles from the last `days` days (type « article ») are
// popularized in French by the ILAAS LLM (hook + brief) then stored in
// the Grist table `Newsletter` (status « genere »). The associated researcher = first
// staff member of the structure found in the Annuaire (normalized name → Email).
// The call is BATCHED (at most `limit` briefs per invocation): the response reports
// `remaining` and the UI (NewsletterPanel) calls the endpoint again until nothing is left.
// Behind the Keycloak guard (mounted after the auth middleware).
const ILAAS_API_KEY = process.env.ILAAS_API_KEY || '';
const ILAAS_API_BASE = (process.env.ILAAS_API_BASE || 'https://llm.ilaas.fr/v1').replace(/\/$/, '');
const ILAAS_MODEL = process.env.ILAAS_MODEL || 'mistral-small-4-119b';

// ── « Aide Druid » assistant (help/README.md) ─────────────────
// Retrieval over the help centre pages (scripts/lib/help_search.cjs, BM25 by section), then ILAAS
// answers from the retrieved excerpts only and cites them; the list of the pages consulted is
// always appended to the stream, so the sources show even if the model forgets to cite them.
// Same OpenAI-format SSE as /api/chat, so the ChatWidget reads both the same way.
// One index per language: the interface language picks it (English pages under en/, falling back to
// French when they are absent — help/README.md).
const helpSearch = require('./scripts/lib/help_search.cjs');
const helpIndexes = {};
const getHelpIndex = (lang) => {
  if (!helpIndexes[lang]) {
    helpIndexes[lang] = helpSearch.loadHelpIndex(HELP_DOCS_DIR, lang);
    const { docs, pageCount } = helpIndexes[lang];
    console.log(`[HelpChat] help index (${lang}): ${docs.length} sections, ${pageCount} pages`);
  }
  return helpIndexes[lang];
};

app.post('/api/help-chat', async (req, res) => {
  if (!CAPABILITIES.HAS_HELP_CHAT) return res.status(503).json({ error: 'Help assistant not configured' });
  const messages = (Array.isArray(req.body?.messages) ? req.body.messages : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .slice(-8)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  const userTurns = messages.filter((m) => m.role === 'user');
  if (!userTurns.length) return res.status(400).json({ error: 'messages[] required' });
  const lang = req.body?.lang === 'en' && fs.existsSync(path.join(HELP_DOCS_DIR, 'en')) ? 'en' : 'fr';

  let hits;
  try {
    // The previous question gives context to a short follow-up (« et pour un doublon ? »).
    const query = userTurns.slice(-2).map((m) => m.content).join('\n');
    hits = helpSearch.searchHelp(getHelpIndex(lang), query, 6);
  } catch (err) {
    console.error('[HelpChat] help index unavailable:', err.message);
    return res.status(503).json({ error: 'Help assistant not configured' });
  }

  const controller = new AbortController();
  const killer = setTimeout(() => controller.abort(), 120000);
  res.on('close', () => { if (!res.writableEnded) controller.abort(); });
  try {
    const upstream = await fetch(`${ILAAS_API_BASE}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ILAAS_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: ILAAS_MODEL,
        stream: true,
        temperature: 0.2,
        messages: [{ role: 'system', content: helpSearch.buildHelpSystemPrompt(hits, HELP_SITE_URL, undefined, lang) }, ...messages],
      }),
      signal: controller.signal,
    });
    if (!upstream.ok || !upstream.body) {
      console.error(`[HelpChat] ILAAS HTTP ${upstream.status}`);
      return res.status(502).json({ error: `Assistant unavailable: upstream ${upstream.status}` });
    }
    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    const decoder = new TextDecoder();
    let buffer = '';
    for await (const chunk of upstream.body) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      // Everything but the terminator is relayed; [DONE] is sent after the sources.
      for (const line of lines) if (line.trim() !== 'data: [DONE]') res.write(`${line}\n`);
    }
    const pages = [];
    for (const h of hits) {
      const pageUrl = h.url.split('#')[0];
      if (!pages.some((p) => p.pageUrl === pageUrl)) pages.push({ pageUrl, url: h.url, title: h.pageTitle });
      if (pages.length === 3) break;
    }
    if (pages.length) {
      const list = pages.map((p) => `[${p.title}](${HELP_SITE_URL}${p.url})`).join(' · ');
      const label = lang === 'en' ? 'Help pages consulted:' : 'Pages de l’aide consultées :';
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: `\n\n*${label} ${list}*` } }] })}\n\n`);
    }
    res.write('data: [DONE]\n\n');
    res.end();
  } catch (err) {
    if (!res.headersSent) return res.status(502).json({ error: `Assistant unavailable: ${err.message}` });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '\n\n⚠️ Réponse interrompue — réessayez.' } }] })}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
  } finally {
    clearTimeout(killer);
  }
});

// ── « Cette page » assistant (scripts/lib/page_chat.cjs) ─────────────────
// The browser sends the history, a summary of the screen and the actions it offers (OpenAI tools); ILAAS answers
// with text and tool calls, relayed as they come (OpenAI-format SSE, `delta.tool_calls`). The browser runs the calls
// (lib/pageChat.ts) with the rights of the screen and sends their results back in a new request: this route runs
// nothing and keeps no state. The log keeps the user, the screen, the actions called and the duration — never the
// content of the messages. PAGE_CHAT_MODEL picks the model (gemma-4-31b by default: fastest and most exact in our
// tests with tool calls).
const pageChat = require('./scripts/lib/page_chat.cjs');
const PAGE_CHAT_MODEL = process.env.PAGE_CHAT_MODEL || 'gemma-4-31b';
const pageChatAllowed = pageChat.createRateLimiter();

app.post('/api/page-chat', async (req, res) => {
  if (!CAPABILITIES.HAS_PAGE_CHAT) return res.status(503).json({ error: 'Page assistant not configured' });
  const user = req.session?.user?.preferred_username || 'anonymous';
  if (!pageChatAllowed(user)) return res.status(429).json({ error: 'Too many requests to the assistant — wait a minute.' });
  const parsed = pageChat.parsePageChatRequest(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const { messages, context, tools, lang } = parsed.value;
  const screen = typeof context.screen === 'string' ? context.screen.slice(0, 40) : '-';

  const started = Date.now();
  const called = [];
  const controller = new AbortController();
  const killer = setTimeout(() => controller.abort(), 120000);
  res.on('close', () => { if (!res.writableEnded) controller.abort(); });
  try {
    const upstream = await fetch(`${ILAAS_API_BASE}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ILAAS_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: PAGE_CHAT_MODEL,
        stream: true,
        temperature: 0,
        messages: [{ role: 'system', content: pageChat.buildPageSystemPrompt(context, lang, { dataTab: CAPABILITIES.HAS_PIPELINES_CHAT }) }, ...messages],
        ...(tools.length ? { tools, tool_choice: 'auto' } : {}),
      }),
      signal: controller.signal,
    });
    if (!upstream.ok || !upstream.body) {
      console.error(`[PageChat] ILAAS HTTP ${upstream.status} (user=${user}, screen=${screen})`);
      return res.status(502).json({ error: `Assistant unavailable: upstream ${upstream.status}` });
    }
    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    const decoder = new TextDecoder();
    let buffer = '';
    const relay = (line) => {
      const payload = line.trim().startsWith('data:') ? line.trim().slice(5).trim() : '';
      if (payload === '[DONE]') return; // sent once, at the end
      if (payload) {
        try {
          for (const tc of JSON.parse(payload)?.choices?.[0]?.delta?.tool_calls ?? []) {
            if (tc?.function?.name) called.push(tc.function.name);
          }
        } catch { /* relayed as is */ }
      }
      res.write(`${line}\n`);
    };
    for await (const chunk of upstream.body) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      lines.forEach(relay);
    }
    if (buffer.trim()) relay(buffer);
    res.write('\ndata: [DONE]\n\n');
    res.end();
    console.log(`[PageChat] user=${user} screen=${screen} tools=${tools.length} called=${called.join(',') || '-'} ${Date.now() - started} ms`);
  } catch (err) {
    console.error(`[PageChat] ${err.name === 'AbortError' ? 'aborted' : err.message} (user=${user}, screen=${screen})`);
    if (!res.headersSent) return res.status(502).json({ error: `Assistant unavailable: ${err.message}` });
    const notice = lang === 'en' ? '\n\n⚠️ Answer interrupted — try again.' : '\n\n⚠️ Réponse interrompue — réessayez.';
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: notice } }] })}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
  } finally {
    clearTimeout(killer);
  }
});

/** Rebuilds the abstract from the OpenAlex abstract_inverted_index. */
const abstractOf = (w, maxLen = 1600) => {
  const inv = w.abstract_inverted_index;
  if (!inv) return '';
  const words = [];
  for (const [word, positions] of Object.entries(inv)) {
    for (const p of positions) words[p] = word;
  }
  return words.join(' ').slice(0, maxLen);
};

/** Normalized name for Annuaire matching (accent- and case-insensitive). */
const normName = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[-']/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .join(' ');

/** Authors affiliated with the structure + identified labs (as in the Veille tab). */
const structAuthorsOf = (w, selfIds, labMap) => {
  const authors = [];
  const labs = new Set();
  for (const a of w.authorships || []) {
    const name = a.author?.display_name || '';
    let matched = false;
    for (const inst of a.institutions || []) {
      const ids = [oaShortId(inst.id), ...(inst.lineage || []).map(oaShortId)];
      for (const id of ids) {
        if (selfIds.has(id)) matched = true;
        if (labMap[id]) { labs.add(labMap[id]); matched = true; }
      }
    }
    if (matched && name) authors.push(name);
  }
  return { authors, labs: [...labs].sort() };
};

/** From a LinkedIn profile URL, a pseudo-handle « @vanity » (the /in/<vanity>
 *  segment) to identify the person when publishing. LinkedIn does not tag by
 *  vanity, but it is the public identifier closest to an @mention. */
const linkedinMention = (url) => {
  const u = String(url || '').trim();
  if (!u) return '';
  const m = u.match(/linkedin\.com\/(?:in|pub)\/([^/?#]+)/i);
  let vanity = m ? m[1] : u.replace(/^https?:\/\//, '').replace(/\/+$/, '').split('/').pop();
  try { vanity = decodeURIComponent(vanity || ''); } catch { /* keep as is */ }
  return vanity ? `@${vanity}` : '';
};

/** Resolves (OpenAlex) author names to the LinkedIn accounts declared in the
 *  Annuaire → [{ name, url, handle }] (LinkedIn column of the profile record). */
const resolveAuthorMentions = async (authorNames) => {
  const names = (Array.isArray(authorNames) ? authorNames : []).filter(Boolean);
  if (names.length === 0) return [];
  try {
    const byName = new Map();
    for (const r of await tables().records('Annuaire')) {
      const f = r.fields || {};
      const linkedin = String(f.LinkedIn || '').trim();
      if (!linkedin) continue;
      const full = `${f.Prenom || ''} ${f.Nom || ''}`.trim();
      const entry = { name: full, url: linkedin, handle: linkedinMention(linkedin) };
      byName.set(normName(full), entry);
      byName.set(normName(`${f.Nom || ''} ${f.Prenom || ''}`), entry);
    }
    const out = [];
    const seen = new Set();
    for (const n of names) {
      const e = byName.get(normName(n));
      if (e && e.handle && !seen.has(e.name)) { seen.add(e.name); out.push(e); }
    }
    return out;
  } catch { return []; }
};

/** ILAAS call: hook + general-public brief, JSON output. */
const generateBreve = async (title, abstract, chars) => {
  const target = Math.min(1000, Math.max(300, parseInt(chars, 10) || 300));
  const nPhrases = Math.max(2, Math.round(target / 130));
  const system =
    "Tu écris des brèves de vulgarisation scientifique en français pour la newsletter " +
    "grand public d'un établissement de recherche. Réponds UNIQUEMENT en JSON : " +
    '{"accroche": "...", "resume": "..."}. ' +
    "L'accroche : une question ou une phrase courte et concrète, précédée d'un emoji " +
    `pertinent. Le resume : environ ${target} caractères (${nPhrases} phrases), ` +
    "accessibles et rigoureuses, sans jargon, sans superlatifs marketing, qui " +
    "expliquent l'apport concret du travail.";
  const user =
    `Titre : ${title}\n` +
    (abstract ? `Résumé (langue d'origine) : ${abstract}\n` : '(pas de résumé disponible — appuie-toi sur le titre)\n') +
    '\nÉcris la brève.';
  const r = await fetch(`${ILAAS_API_BASE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ILAAS_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: ILAAS_MODEL,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      max_tokens: Math.max(400, Math.round(target / 2) + 200),
      temperature: 0.4,
    }),
  });
  if (!r.ok) throw new Error(`ILAAS HTTP ${r.status}`);
  const data = await r.json();
  const content = data.choices?.[0]?.message?.content || '';
  const m = content.match(/\{[\s\S]*\}/);
  if (m) {
    try {
      const parsed = JSON.parse(m[0]);
      if (parsed.resume) {
        return { accroche: String(parsed.accroche || ''), resume: String(parsed.resume), raw: content };
      }
    } catch { /* fallback: raw text */ }
  }
  return { accroche: '', resume: content.trim(), raw: content };
};

app.post('/api/newsletter/generate', async (req, res) => {
  if (!ILAAS_API_KEY) {
    return res.status(500).json({ error: 'ILAAS_API_KEY not configured (druid service env)' });
  }
  const body = req.body || {};
  const slug = String(body.slug || '');
  if (!/^[a-z0-9_-]+$/.test(slug)) return res.status(400).json({ error: 'Invalid slug' });
  // Scope: a lab right only generates (Newsletter rows, ILAAS quota) for its
  // own structures (review of 2026-09-16, point 8).
  if (!canAccessSlug(req.session.user?.access, slug)) return res.status(403).json({ error: 'Forbidden' });
  const cfg = readStructConfig(slug);
  if (!cfg) return res.status(404).json({ error: 'Unknown structure' });
  const selfIds = new Set(cfg.openalexId.split('|').filter((id) => /^I\d+$/.test(id)));
  if (selfIds.size === 0) {
    return res.status(422).json({ error: 'The newsletter is only available for structures with an OpenAlex identifier (not groups)' });
  }
  const days = Math.min(90, Math.max(7, parseInt(body.days, 10) || 30));
  const limit = Math.min(6, Math.max(1, parseInt(body.limit, 10) || 4));
  const chars = Math.min(1000, Math.max(300, parseInt(body.chars, 10) || 300));

  try {
    // News items: PostgreSQL table newsletter_item (publications store, lot 14 a).
    const publications = storage().publications;
    const actor = req.session.user?.preferred_username || 'druid';
    // 1. Briefs already in the table (any status) → a work_id is never regenerated.
    const existing = await publications.newsletterWorkIds(slug);

    // 2. OpenAlex articles of the period (type article only).
    const from = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    const filter = `institutions.id:${[...selfIds].join('|')},from_publication_date:${from},type:article`;
    const oaUrl =
      `https://api.openalex.org/works?filter=${encodeURIComponent(filter)}` +
      '&sort=publication_date:desc&per-page=100' +
      '&select=id,title,doi,publication_date,authorships,primary_location,abstract_inverted_index' +
      (cfg.mailto ? `&mailto=${encodeURIComponent(cfg.mailto)}` : '') +
      (OPENALEX_API_KEY ? `&api_key=${encodeURIComponent(OPENALEX_API_KEY)}` : '');
    const oaResp = await fetch(oaUrl);
    if (!oaResp.ok) throw new Error(`OpenAlex HTTP ${oaResp.status}`);
    const worksAll = ((await oaResp.json()).results || []).filter(
      (w) => !existing.has(oaShortId(w.id)),
    );

    // 3. Annuaire: normalized name → { nom, email, photo, url }. Scope =
    //    lab (LABO column = the structure's acronym), except institution/pole.
    const labos = NEWS_INSTITUTION_SLUGS.has(slug) || !cfg.acronym
      ? null
      : [cfg.acronym.toUpperCase()];
    // An unreadable Annuaire leaves the briefs without researcher, as before.
    // (Read through `grist` from lot 14 a on, a variable that no longer existed: the generation failed with a 500.)
    const annuaireRows = await tables().records('Annuaire').catch(() => null);
    const byName = new Map();
    if (annuaireRows) {
      for (const r of annuaireRows) {
        const f = r.fields || {};
        if (labos && !labos.includes(String(f.LABO || '').toUpperCase())) continue;
        const full = `${f.Prenom || ''} ${f.Nom || ''}`.trim();
        if (!full) continue;
        const entry = {
          nom: full,
          email: String(f.Email || ''),
          photo: String(f.photo_url || ''),
          url: String(f.annuaire_url || ''),
        };
        byName.set(normName(full), entry);
        byName.set(normName(`${f.Nom || ''} ${f.Prenom || ''}`), entry);
      }
    }

    // Restrict to staff: only articles carried by at least one researcher from
    // the directory are popularized (unfiltered fallback if the directory is empty).
    const effectifsOf = (w) => {
      const seen = new Set();
      const out = [];
      for (const a of w.authorships || []) {
        const entry = byName.get(normName(a.author?.display_name || ''));
        if (entry && !seen.has(entry.nom)) { seen.add(entry.nom); out.push(entry); }
      }
      return out;
    };
    const works = byName.size ? worksAll.filter((w) => effectifsOf(w).length > 0) : worksAll;

    if (works.length === 0) return res.json({ created: [], skipped: existing.size, remaining: 0 });

    // 4. LLM generation, at most `limit` per invocation.
    const numero = new Date().toISOString().slice(0, 7); // YYYY-MM
    const now = new Date().toISOString();
    const labMap = getNewsLabMap();
    const created = [];
    for (const w of works.slice(0, limit)) {
      const title = w.title || '(sans titre)';
      const { authors, labs } = structAuthorsOf(w, selfIds, labMap);
      let breve;
      try {
        breve = await generateBreve(title, abstractOf(w), chars);
      } catch (e) {
        return res.status(created.length ? 200 : 502).json({
          created,
          skipped: existing.size,
          remaining: works.length - created.length,
          error: `Generation interrupted: ${e.message}`,
        });
      }
      const matches = effectifsOf(w);
      const researcher = matches.find((r) => r.email) || matches.find((r) => r.photo) || matches[0];
      const fields = {
        work_id: oaShortId(w.id),
        slug,
        numero,
        titre: title,
        doi: w.doi ? String(w.doi).replace(/^https?:\/\/doi\.org\//, '') : '',
        date_publication: w.publication_date || '',
        journal: w.primary_location?.source?.display_name || '',
        auteurs: authors.join(', '),
        labs: labs.join(', '),
        accroche: breve.accroche,
        resume: breve.resume,
        resume_genere: breve.raw,
        statut: 'genere',
        chercheur_nom: researcher?.nom || '',
        chercheur_email: researcher?.email || '',
        chercheur_photo: researcher?.photo || '',
        chercheur_url: researcher?.url || '',
        genere_le: now,
        valide_le: '',
        valide_par: '',
        commentaire: '',
      };
      const id = await publications.addNewsletterItem(fields, actor);
      created.push({ id, fields });
    }

    return res.json({ created, skipped: existing.size, remaining: works.length - created.length });
  } catch (err) {
    console.error('[Newsletter] error:', err);
    return res.status(502).json({ error: err.message });
  }
});

/** ILAAS call: social media post draft (LinkedIn / X) tailored to the
 *  article's content (same engine as the briefs). Returns ready-to-paste
 *  text (no JSON). */
const generateSocialPost = async ({ title, abstract, authors, labs, journal, link, structName, topics, mentions }) => {
  const system =
    "Tu es chargé·e de communication d'un établissement de recherche. Rédige un " +
    "brouillon de post pour les réseaux sociaux (LinkedIn / X) annonçant une nouvelle " +
    "publication scientifique, en français. Ton chaleureux mais rigoureux, sans " +
    "superlatifs marketing ni jargon. Structure : une accroche avec un emoji pertinent, " +
    "2 à 4 phrases qui expliquent concrètement l'apport de l'article pour le grand " +
    "public, la mention des auteur·rices et du laboratoire, le lien de lecture, puis " +
    "3 à 5 hashtags pertinents. Quand des comptes LinkedIn d'auteur·rices sont fournis, " +
    "mentionne-les avec leur handle « @… » pour inviter à interagir avec elles/eux. " +
    "Réponds UNIQUEMENT avec le texte du post (pas de préambule ni de guillemets englobants).";
  const mentionsLine = (mentions || []).filter((m) => m && m.handle).length
    ? `Comptes LinkedIn des auteur·rices (à mentionner, ex. « @vanity », pour les taguer) : ${
        mentions.filter((m) => m && m.handle).map((m) => `${m.name} ${m.handle}`).join(', ')
      }\n`
    : '';
  const user =
    `Établissement : ${structName}\n` +
    `Titre de l'article : ${title}\n` +
    (authors ? `Auteur·rices : ${authors}\n` : '') +
    mentionsLine +
    (labs ? `Laboratoire(s) : ${labs}\n` : '') +
    (journal ? `Revue : ${journal}\n` : '') +
    (topics && topics.length ? `Thématiques : ${topics.join(', ')}\n` : '') +
    (link ? `Lien de lecture : ${link}\n` : '') +
    (abstract ? `\nRésumé (langue d'origine) :\n${abstract}\n` : '\n(pas de résumé disponible — appuie-toi sur le titre)\n') +
    '\nRédige le post.';
  const r = await fetch(`${ILAAS_API_BASE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ILAAS_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: ILAAS_MODEL,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      max_tokens: 500,
      temperature: 0.6,
    }),
  });
  if (!r.ok) throw new Error(`ILAAS HTTP ${r.status}`);
  const data = await r.json();
  return (data.choices?.[0]?.message?.content || '').trim();
};

// Social media post draft tailored to the article (button of the Veille tab).
// The Veille feed does not carry the abstract in each item (lighter payload) →
// it is fetched on demand from OpenAlex by work_id, then generated via ILAAS.
app.post('/api/newsletter/post', async (req, res) => {
  if (!ILAAS_API_KEY) {
    return res.status(500).json({ error: 'ILAAS_API_KEY not configured (druid service env)' });
  }
  const body = req.body || {};
  const workId = String(body.workId || '');
  const slug = String(body.slug || '');
  if (!/^[a-z0-9_-]+$/.test(slug)) return res.status(400).json({ error: 'Invalid slug' });
  if (!canAccessSlug(req.session.user?.access, slug)) return res.status(403).json({ error: 'Forbidden' });
  const cfg = readStructConfig(slug);
  try {
    let abstract = '';
    if (/^W\d+$/.test(workId)) {
      const url =
        `https://api.openalex.org/works/${workId}?select=abstract_inverted_index` +
        (cfg?.mailto ? `&mailto=${encodeURIComponent(cfg.mailto)}` : '') +
        (OPENALEX_API_KEY ? `&api_key=${encodeURIComponent(OPENALEX_API_KEY)}` : '');
      const r = await fetch(url);
      if (r.ok) abstract = abstractOf(await r.json());
    }
    // Authors' LinkedIn accounts (Annuaire profile record) → @vanity mentions.
    const mentions = await resolveAuthorMentions(body.authorNames);
    const post = await generateSocialPost({
      title: String(body.title || ''),
      abstract,
      authors: String(body.authors || ''),
      labs: Array.isArray(body.labs) ? body.labs.join(', ') : String(body.labs || ''),
      journal: String(body.journal || ''),
      link: String(body.link || ''),
      structName: String(body.structName || ''),
      topics: Array.isArray(body.topics) ? body.topics : [],
      mentions,
    });
    return res.json({ post, mentions });
  } catch (e) {
    console.error('[Newsletter post] error:', e);
    return res.status(502).json({ error: `Generation failed: ${e.message}` });
  }
});

// ── Thematic analysis of collaborations (LLM) ───────────────────────────────
// Phase 0 of the « analyse IA des thématiques de collaboration » scenario
// (Druid conversation, 2026-09-03), upstream of the partner institution
// picker (PartnerBilanSection). Principle: the LLM never computes nor
// selects the final list of publications — step 1, it chooses ONLY
// among the domains/subfields/topics actually present in the corpus
// already filtered client-side (institution(s) + period); step 2, it
// writes a synthesis from a shortlist of publications already filtered
// deterministically client-side (composition of buildPartnerMatcher +
// topics kept at step 1, see collabAggregates.ts). Any LLM output that
// does not exactly match an item supplied as input is discarded before
// returning to the client (anti-hallucination guard, see the false positives
// observed on the manual Edinburgh analysis of 2026-09-03).

const MAX_THEME_TOPICS = 60; // items offered as input to step 1 (domains+subfields+topics)
const MAX_THEME_PUBLICATIONS = 80; // publications sent at step 2

/** Step 1: match a free-text theme to OpenAlex domains/subfields/topics
 * taken from a CLOSED list supplied by the client. */
const selectThemeTopics = async (theme, { domains, subfields, topics }) => {
  const system =
    "Tu aides à explorer un corpus de publications scientifiques. On te donne une " +
    "thématique décrite librement par l'utilisateur et une liste FERMÉE de domaines, " +
    "sous-disciplines et sujets (topics) OpenAlex réellement présents dans le corpus. " +
    "Choisis UNIQUEMENT parmi les libellés fournis ceux qui correspondent à la " +
    "thématique — n'invente aucun libellé, ne reformule rien, recopie-les à l'identique. " +
    "Si rien ne correspond, réponds avec des listes vides plutôt que de forcer un lien. " +
    'Réponds UNIQUEMENT en JSON : {"domains": [...], "subfields": [...], "topics": [...]}.';
  const user =
    `Thématique recherchée : ${theme}\n\n` +
    `Domaines disponibles : ${domains.join(' | ') || '(aucun)'}\n` +
    `Sous-disciplines disponibles : ${subfields.join(' | ') || '(aucune)'}\n` +
    `Topics disponibles : ${topics.join(' | ') || '(aucun)'}\n`;
  const r = await fetch(`${ILAAS_API_BASE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ILAAS_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: ILAAS_MODEL,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      max_tokens: 600,
      temperature: 0.1,
    }),
  });
  if (!r.ok) throw new Error(`ILAAS HTTP ${r.status}`);
  const data = await r.json();
  const content = data.choices?.[0]?.message?.content || '';
  const m = content.match(/\{[\s\S]*\}/);
  let parsed = {};
  if (m) {
    try { parsed = JSON.parse(m[0]); } catch { /* fallback: empty lists */ }
  }
  // Anti-hallucination guard: only return labels that are actually present
  // in the input lists.
  const keep = (arr, allowed) => {
    const allowedSet = new Set(allowed);
    return (Array.isArray(arr) ? arr : []).filter((v) => allowedSet.has(v));
  };
  return {
    domains: keep(parsed.domains, domains),
    subfields: keep(parsed.subfields, subfields),
    topics: keep(parsed.topics, topics),
  };
};

app.post('/api/collab-theme/select-topics', async (req, res) => {
  if (!ILAAS_API_KEY) {
    return res.status(500).json({ error: 'ILAAS_API_KEY not configured (druid service env)' });
  }
  const body = req.body || {};
  const theme = String(body.theme || '').trim().slice(0, 300);
  if (!theme) return res.status(400).json({ error: 'Missing theme' });
  const clip = (arr) => (Array.isArray(arr) ? arr : []).map(String).slice(0, MAX_THEME_TOPICS);
  const domains = clip(body.domains);
  const subfields = clip(body.subfields);
  const topics = clip(body.topics);
  try {
    const selection = await selectThemeTopics(theme, { domains, subfields, topics });
    return res.json(selection);
  } catch (e) {
    console.error('[Collab theme] select-topics error:', e);
    return res.status(502).json({ error: `Analysis failed: ${e.message}` });
  }
});

/** Step 2: write a synthesis from a shortlist of publications already filtered
 * client-side (selected institution(s) + topics kept at step 1). The LLM
 * can only highlight researchers/titles present in the supplied list —
 * checked afterwards, as in step 1. */
const synthesizeThemeAnalysis = async (theme, institutionLabel, publications, topResearchers) => {
  const system =
    "Tu es analyste bibliométrique pour un établissement de recherche. On te fournit " +
    "une thématique, le nom d'un ou plusieurs partenaires de collaboration, une liste " +
    "de publications communes (titre, année, sous-discipline/topic, auteur·rices " +
    "internes) et les chercheur·euses internes les plus impliqué·es. Rédige une courte " +
    "synthèse en français (2 paragraphes maximum, sobre, sans superlatif) qui décrit la " +
    "nature de cette collaboration sur cette thématique, et mets en avant 2 à 4 " +
    "chercheur·euses ou publications À CITER EXACTEMENT COMME FOURNIS (ne modifie ni " +
    "n'invente aucun nom ni titre). Si la liste de publications est mince ou hors " +
    "sujet par rapport à la thématique demandée, dis-le honnêtement plutôt que " +
    'd\'inventer un lien. Réponds UNIQUEMENT en JSON : {"synthesis": "...", ' +
    '"highlightedResearchers": ["..."], "highlightedTitles": ["..."]}.';
  const pubLines = publications
    .map((p) => {
      const themes = [...(p.subfields || []), ...(p.topics || [])].join(', ');
      return `- [${p.year ?? '?'}] ${p.title || '(sans titre)'} — ${themes} — ${(p.authors || []).join(', ')}`;
    })
    .join('\n');
  const researchersLine = topResearchers.map((r) => `${r.label} (${r.count})`).join(', ');
  const user =
    `Thématique : ${theme}\n` +
    `Partenaire(s) : ${institutionLabel || '(non précisé)'}\n` +
    `Chercheur·euses internes les plus impliqué·es : ${researchersLine || '(aucun)'}\n\n` +
    `Publications (${publications.length}) :\n${pubLines || '(aucune)'}\n`;
  const r = await fetch(`${ILAAS_API_BASE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ILAAS_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: ILAAS_MODEL,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      max_tokens: 900,
      temperature: 0.3,
    }),
  });
  if (!r.ok) throw new Error(`ILAAS HTTP ${r.status}`);
  const data = await r.json();
  const content = data.choices?.[0]?.message?.content || '';
  const m = content.match(/\{[\s\S]*\}/);
  let parsed = {};
  if (m) {
    try { parsed = JSON.parse(m[0]); } catch { /* fallback: raw text */ }
  }
  const allowedResearchers = new Set(topResearchers.map((r) => r.label));
  const allowedTitles = new Set(publications.map((p) => p.title).filter(Boolean));
  const keep = (arr, allowed) => (Array.isArray(arr) ? arr : []).filter((v) => allowed.has(v));
  return {
    synthesis: String(parsed.synthesis || content).trim(),
    highlightedResearchers: keep(parsed.highlightedResearchers, allowedResearchers),
    highlightedTitles: keep(parsed.highlightedTitles, allowedTitles),
  };
};

app.post('/api/collab-theme/synthesize', async (req, res) => {
  if (!ILAAS_API_KEY) {
    return res.status(500).json({ error: 'ILAAS_API_KEY not configured (druid service env)' });
  }
  const body = req.body || {};
  const theme = String(body.theme || '').trim().slice(0, 300);
  const institutionLabel = String(body.institutionLabel || '').trim().slice(0, 300);
  if (!theme) return res.status(400).json({ error: 'Missing theme' });
  const publications = (Array.isArray(body.publications) ? body.publications : [])
    .slice(0, MAX_THEME_PUBLICATIONS)
    .map((p) => ({
      title: String(p?.title || '').slice(0, 300),
      year: Number.isFinite(p?.year) ? p.year : null,
      subfields: Array.isArray(p?.subfields) ? p.subfields.slice(0, 5).map(String) : [],
      topics: Array.isArray(p?.topics) ? p.topics.slice(0, 5).map(String) : [],
      authors: Array.isArray(p?.authors) ? p.authors.slice(0, 10).map(String) : [],
    }));
  const topResearchers = (Array.isArray(body.topResearchers) ? body.topResearchers : [])
    .slice(0, 20)
    .map((r) => ({ label: String(r?.label || ''), count: Number(r?.count) || 0 }))
    .filter((r) => r.label);
  if (publications.length === 0) {
    return res.status(400).json({ error: 'No publication to analyze' });
  }
  try {
    const result = await synthesizeThemeAnalysis(theme, institutionLabel, publications, topResearchers);
    return res.json(result);
  } catch (e) {
    console.error('[Collab theme] synthesize error:', e);
    return res.status(502).json({ error: `Analysis failed: ${e.message}` });
  }
});

// ── Secret shared with druid-etl-api (X-Druid-Dash-Secret header) ──────────
// The API only accepts calls relayed by Druid (Keycloak session). The
// ETL console (admin role) has been the native EtlConsolePage since
// 2026-09-10; the /dashboard proxy to the Streamlit console was removed
// (docs/decisions/0014-tableau-de-bord-sur-exports.md).
const DASHBOARD_SHARED_SECRET = process.env.DASHBOARD_SHARED_SECRET || '';
const isDashboardAdmin = (req) => (req.session?.user?.roles || []).includes('admin');

// ── Group dashboards: relay to the druid-etl-api API ───────────────────────
// Generation/refresh of a Druid group's dashboard (ETL by OpenAlex
// authors, scripts/group_api.py on the druid-biblio side). Behind the
// Keycloak guard — open to any logged-in user (decision by the product owner);
// the upstream API only accepts the shared secret.
const ETL_API_URL = process.env.ETL_API_URL || 'http://druid-etl-api:8600';
const GROUP_SLUG_RE = /^groupe-[a-z0-9_-]+$/;

const relayGroupApi = async (res, method, apiPath, body) => {
  try {
    const r = await fetch(`${ETL_API_URL}${apiPath}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Druid-Dash-Secret': DASHBOARD_SHARED_SECRET,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    res.status(r.status).type('application/json').send(await r.text());
  } catch (e) {
    res.status(502).json({ error: `ETL API (druid-etl-api) unreachable: ${e.message}` });
  }
};
const requireGroupSlug = (req, res) => {
  if (GROUP_SLUG_RE.test(req.params.slug)) return true;
  res.status(400).json({ error: 'Invalid group slug (expected: groupe-…)' });
  return false;
};

// Group dashboards (list, creation, ETL runs, deletion, author search): managed from the Groups page, which is
// reserved to super admins — the server now enforces it too (docs/exploitation/deploiement.md; before,
// any signed-in account could create a group and start an ETL run).
app.use('/api/groups', requireSuperAdmin);
app.get('/api/groups/dashboards', (req, res) =>
  relayGroupApi(res, 'GET', '/api/groups'));
app.post('/api/groups/dashboards', (req, res) => {
  // Creation clears the slugs cache: the new group must show up without
  // waiting for the 5 min of the /api/dashboard-structures cache.
  invalidateDashboardSlugsCache();
  relayGroupApi(res, 'POST', '/api/groups', req.body);
});
app.post('/api/groups/dashboards/:slug/etl', (req, res) => {
  if (!requireGroupSlug(req, res)) return;
  relayGroupApi(res, 'POST', `/api/groups/${req.params.slug}/etl`);
});
app.get('/api/groups/dashboards/:slug/status', (req, res) => {
  if (!requireGroupSlug(req, res)) return;
  relayGroupApi(res, 'GET', `/api/groups/${req.params.slug}/status`);
});
app.delete('/api/groups/dashboards/:slug', (req, res) => {
  if (!requireGroupSlug(req, res)) return;
  invalidateDashboardSlugsCache();
  relayGroupApi(res, 'DELETE', `/api/groups/${req.params.slug}`);
});
// OpenAlex author candidates for a member without ORCID (human confirmation).
app.post('/api/groups/authors-search', (req, res) =>
  relayGroupApi(res, 'POST', '/api/authors/search', req.body));

// OpenAlex Topic distribution of a chosen peer group (Benchmark tab,
// truly peer-relative disciplinary signature — phase 7 of the follow-up plan given to
// the benchmark review, the benchmark action plan). Synchronous call,
// capped on the druid-etl-api side (group_api.py, MAX_PEER_TOPIC_RORS).
app.post('/api/benchmark/topic-distribution', (req, res) =>
  relayGroupApi(res, 'POST', '/api/benchmark/topic-distribution', req.body));
// Same for the UN Sustainable Development Goals of the peers (« Sustainable Development Goals » view,
// docs/domaines/tableau-de-bord.md): one OpenAlex group_by per institution, cached 180 days.
app.post('/api/benchmark/sdg-distribution', (req, res) =>
  relayGroupApi(res, 'POST', '/api/benchmark/sdg-distribution', req.body));

// ── Native ETL console (structures): relay to druid-etl-api ────────────────
// Replaces the Streamlit admin page (biblio_etl/admin.py): structure
// config, regeneration, Grist staff, affiliation corrections.
// API-side contract: biblio_etl/structures_api.py; plan: docs/decisions/0014-tableau-de-bord-sur-exports.md.
// Reserved to the admin role (same rule as the old /dashboard proxy).
const requireDashboardAdmin = (req, res, next) => {
  if (!isDashboardAdmin(req)) return res.status(403).json({ error: 'Administrators only' });
  next();
};
const STRUCTURE_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const requireStructureSlug = (req, res) => {
  const s = req.params.slug;
  if (STRUCTURE_SLUG_RE.test(s) && !s.startsWith('groupe-') && !s.startsWith('_')) return true;
  res.status(400).json({ error: 'Invalid structure slug' });
  return false;
};
const etlStructures = express.Router();
etlStructures.use(requireDashboardAdmin);
etlStructures.get('/', (req, res) => relayGroupApi(res, 'GET', '/api/structures'));
etlStructures.get('/meta', (req, res) => relayGroupApi(res, 'GET', '/api/structures/meta'));
etlStructures.post('/', (req, res) => {
  invalidateDashboardSlugsCache(); // new structure visible without waiting
  relayGroupApi(res, 'POST', '/api/structures', req.body);
});
etlStructures.get('/:slug', (req, res) => {
  if (!requireStructureSlug(req, res)) return;
  relayGroupApi(res, 'GET', `/api/structures/${req.params.slug}`);
});
etlStructures.post('/:slug/config', (req, res) => {
  if (!requireStructureSlug(req, res)) return;
  invalidateDashboardSlugsCache(); // hidden tabs/identity re-read
  relayGroupApi(res, 'POST', `/api/structures/${req.params.slug}/config`, req.body);
});
etlStructures.post('/:slug/etl', (req, res) => {
  if (!requireStructureSlug(req, res)) return;
  relayGroupApi(res, 'POST', `/api/structures/${req.params.slug}/etl`, req.body || {});
});
for (const sub of ['status', 'teams', 'effectifs', 'corrections']) {
  etlStructures.get(`/:slug/${sub}`, (req, res) => {
    if (!requireStructureSlug(req, res)) return;
    relayGroupApi(res, 'GET', `/api/structures/${req.params.slug}/${sub}`);
  });
}
etlStructures.post('/:slug/effectifs/sync', (req, res) => {
  if (!requireStructureSlug(req, res)) return;
  relayGroupApi(res, 'POST', `/api/structures/${req.params.slug}/effectifs/sync`, {});
});
etlStructures.post('/:slug/affiliations/detect', (req, res) => {
  if (!requireStructureSlug(req, res)) return;
  relayGroupApi(res, 'POST', `/api/structures/${req.params.slug}/affiliations/detect`, {});
});
etlStructures.post('/:slug/corrections/:id', (req, res) => {
  if (!requireStructureSlug(req, res)) return;
  if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
  relayGroupApi(res, 'POST', `/api/structures/${req.params.slug}/corrections/${req.params.id}`, req.body);
});
app.use('/api/etl/structures', etlStructures);

// ── Work tables: tasks, import arbitrations, peer lists, reports ───────────
// docs/decisions/0001-postgresql-seul-stockage.md: the « À traiter » routes go through the services of
// scripts/lib/work_services.cjs, the peer lists and the reports through storage ports (lib/work/pg in server-api.cjs).
// Ports per request: the PostgreSQL writes are audited under the user.
const workServices = require('./scripts/lib/work_services.cjs');
const tasksSchema = require('./scripts/lib/tasks_schema.cjs');
const importConflicts = require('./scripts/lib/import_conflicts.cjs');
const taskAuthor = (req) => req.session.user.preferred_username || req.session.user.email || req.session.user.name || 'druid';
/** Origin a request names for its writes (header X-Druid-Origin): `assistant` only, as lib/auditOrigin.ts reads it. */
const originOfRequest = (req) => (String(req.get('x-druid-origin') || '').trim().toLowerCase() === 'assistant' ? 'assistant' : undefined);
/** Ports of the request: PostgreSQL, writes audited under the user and the origin its header names (page assistant). */
const workPorts = (req) => storage().workPorts(taskAuthor(req), originOfRequest(req));
/** Task routes: the service of the request's ports; errors answered with their status (input → 400, storage → 502). */
const withTasks = (handler) => async (req, res) => {
  try {
    await handler(req, res, workServices.createTasksService(workPorts(req).tasks));
  } catch (e) {
    res.status(workServices.workErrorStatus(e)).json({ error: e.message });
  }
};
const parseTaskId = (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id <= 0) { res.status(400).json({ error: 'Invalid id' }); return null; }
  return id;
};

// People a task can be assigned to: the super admins, i.e. the enabled members of the
// /<ESTABLISHMENT_GROUP>/admin group — the right the task routes require. Read through the rights
// service account (getKeycloakAdminToken), cached a few minutes; null when that account is not
// configured or Keycloak is unreachable: the front then falls back to a free username.
const TASK_ASSIGNEES_TTL_MS = 5 * 60 * 1000;
let taskAssigneesCache = { list: null, exp: 0 };
const getTaskAssignees = async () => {
  if (!CAPABILITIES.HAS_KEYCLOAK_ADMIN) return null;
  if (taskAssigneesCache.list && Date.now() < taskAssigneesCache.exp) return taskAssigneesCache.list;
  try {
    const roots = await kcAdminFetch(`/groups?search=${encodeURIComponent(ESTABLISHMENT_GROUP)}`);
    const root = roots.find((g) => g.name === ESTABLISHMENT_GROUP);
    if (!root) throw new Error('Establishment group not found');
    const adminGroup = (await kcAdminFetch(`/groups/${root.id}/children?max=1000`)).find((g) => g.name === 'admin');
    const members = adminGroup
      ? await kcAdminFetch(`/groups/${adminGroup.id}/members?briefRepresentation=true&max=1000`)
      : [];
    const list = members
      .filter((m) => m.username && m.enabled !== false)
      .map((m) => ({ username: m.username, name: [m.firstName, m.lastName].filter(Boolean).join(' ') }))
      .sort((a, b) => (a.name || a.username).localeCompare(b.name || b.username, 'fr'));
    taskAssigneesCache = { list, exp: Date.now() + TASK_ASSIGNEES_TTL_MS };
    return list;
  } catch (e) {
    console.error('[Tasks] assignees:', e.message);
    return null;
  }
};
/** Refuses (400) an assignee who is not an administrator; empty value (unassign) and oneself always pass. */
const checkTaskAssignee = async (req, res) => {
  const assignee = typeof req.body?.assignee === 'string' ? req.body.assignee.trim() : '';
  if (!assignee || assignee === taskAuthor(req)) return true;
  const list = await getTaskAssignees();
  if (!list || list.some((u) => u.username === assignee)) return true;
  res.status(400).json({ error: 'Tasks can only be assigned to an administrator' });
  return false;
};

// Saved Benchmark peer lists (Benchmark tab). Unlike the Euniwell group (a fixed institutional fact, hard-coded in
// benchmarkAggregates.ts), a list is a *personal* preference tied to the Keycloak profile (owner =
// req.session.user.preferred_username, never the request body — otherwise any caller could read or overwrite
// someone else's lists) rather than to the browser's localStorage like the rest of the tab.
app.get('/api/benchmark/peer-groups', async (req, res) => {
  try {
    res.json({ groups: await workPorts(req).peerGroups.list(req.session.user.preferred_username) });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

app.post('/api/benchmark/peer-groups', async (req, res) => {
  const owner = req.session.user.preferred_username;
  const name = String(req.body?.name || '').trim();
  const rors = Array.isArray(req.body?.rors) ? req.body.rors.filter((r) => typeof r === 'string' && r) : [];
  if (!name) return res.status(400).json({ error: 'Name required' });
  if (rors.length === 0) return res.status(400).json({ error: 'Empty list' });
  try {
    const id = await workPorts(req).peerGroups.save(owner, name, rors);
    res.json({ id, name, rors });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

app.delete('/api/benchmark/peer-groups/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid id' });
  try {
    if (!(await workPorts(req).peerGroups.remove(req.session.user.preferred_username, id))) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

// ── « Mes rapports » (docs/domaines/rapports.md) ──────────────────────
// Reports, shares and generation history in the report tables (work ports, PostgreSQL). Routing,
// access control and validation live in scripts/lib/reports_store.cjs, shared with the
// Cloudflare Pages Function functions/api/reports/[[path]].js. Every authenticated user may
// create reports (decision R9); the rights on the data themselves stay those of each reader.
const reportsStore = require('./scripts/lib/reports_store.cjs');
// Archived PDFs (lot 9): a directory of the container volume (druid.yaml mounts it on the host).
const { fsBlobs } = require('./scripts/lib/reports_blobs_fs.cjs');
const REPORT_PDF_DIR = process.env.REPORT_PDF_DIR || path.join(__dirname, 'report-pdfs');
const reportBlobs = fsBlobs(REPORT_PDF_DIR);
app.all(
  ['/api/reports', '/api/reports/*splat'],
  // PDF upload of a generation: raw bytes (the JSON parser leaves them aside).
  express.raw({ type: 'application/pdf', limit: reportsStore.LIMITS.maxPdfBytes }),
  async (req, res) => {
    const sessionUser = req.session.user;
    if (!sessionUser?.preferred_username) return res.status(401).json({ error: 'Unauthorized' });
    const store = reportsStore.createReportsStore(workPorts(req).reports, { blobs: reportBlobs });
    const user = { id: sessionUser.preferred_username, isSuperAdmin: !!sessionUser.access?.isSuperAdmin };
    const out = await reportsStore.routeReports(store, user, {
      method: req.method,
      segments: req.path.replace(/^\/api\/reports\/?/, '').split('/'),
      body: Buffer.isBuffer(req.body) ? new Uint8Array(req.body) : req.body,
    });
    if (out.binary) {
      return res.status(out.status)
        .type('application/pdf')
        .set('Content-Disposition', `attachment; filename="${out.filename}"`)
        .set('Cache-Control', 'private, no-store')
        .send(Buffer.from(out.binary));
    }
    res.status(out.status).json(out.body);
  },
);

// AI texts of the reports (plan-mes-rapports lot 8): ILAAS writes, the client computes the figures.
// Same module on Cloudflare (functions/api/report-ai.js).
const reportsAi = require('./scripts/lib/reports_ai.cjs');
app.post('/api/report-ai', async (req, res) => {
  if (!ILAAS_API_KEY) return res.status(500).json({ error: 'ILAAS_API_KEY not configured (druid service env)' });
  const ai = reportsAi.createReportAi({ apiBase: ILAAS_API_BASE, apiKey: ILAAS_API_KEY, model: ILAAS_MODEL });
  const out = await ai.run(req.body || {});
  if (out.status >= 500) console.error('[Report AI]', out.body.error);
  res.status(out.status).json(out.body);
});

// Detection rules (docs/domaines/taches-doublons.md): scripts/sync_tasks.cjs reads the
// alignment caches + the Annuaire and creates / verifies / auto-resolves the rule-generated
// tasks. Same background-run contract as the alignments (progress file, 409 while running).
// Also scheduled daily by ofelia (docker/ofelia/config.ini, job druid-tasks-detect).
const TASKS_DETECT_PROGRESS = 'tasks_detect_progress.json';
app.get('/api/tasks/detect/trigger', requireSuperAdmin, (req, res) => {
  const running = runningProgress(TASKS_DETECT_PROGRESS);
  if (running) return res.status(409).json({ error: 'Task detection already running', progress: running });
  try {
    console.log('[Sync] Triggering task detection rules...');
    startBackgroundRun('Tasks', TASKS_DETECT_PROGRESS, {}, ['scripts/sync_tasks.cjs', '--apply']);
    res.json({ started: true });
  } catch (err) {
    console.error('[Sync Tasks Error]', err);
    res.status(500).json({ error: err.message });
  }
});
app.get('/api/tasks/detect/progress', requireSuperAdmin, (req, res) => {
  try {
    if (!fs.existsSync(TASKS_DETECT_PROGRESS)) return res.json({ running: false });
    res.json(JSON.parse(fs.readFileSync(TASKS_DETECT_PROGRESS, 'utf8')));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ABES export marked as sent (docs/domaines/taches-doublons.md): closes the open `lot_abes`
// tasks covered by the exported rows. Body { date, items: [{ rowId, uid, types }] } built by
// AbesExportModal from lib/abesExport.ts abesTaskTypes; matching in tasks_schema.abesSentPatches.
app.post('/api/tasks/abes-sent', requireSuperAdmin, withTasks(async (req, res, tasks) => {
  res.json(await tasks.abesSent(req.body, taskAuthor(req)));
}));

// « À traiter › Conflits annuaire <source> »: arbitration of the conflicts left by a directory import
// (scripts/lib/import_conflicts.cjs). Admin-only, like the other « À traiter » tabs; every choice is written with the
// author of the Keycloak session.
const withConflicts = (handler) => async (req, res) => {
  try {
    await handler(req, res, workServices.createConflictsService(workPorts(req).conflicts));
  } catch (e) {
    res.status(workServices.workErrorStatus(e)).json({ error: e.message });
  }
};

// « To process › Source conflicts » (docs/decisions/0010-provenance-par-champ.md): manual corrections that a
// source contradicts since they were made. PostgreSQL only: elsewhere the list is empty and the tab stays hidden.
app.get('/api/field-conflicts', requireSuperAdmin, async (req, res) => {
  const store = storage().fieldConflicts;
  if (!store) return res.json({ available: false, items: [], identifiers: [] });
  try {
    const [items, identifiers] = await Promise.all([store.list(), store.identifierConflicts()]);
    res.json({ available: true, items, identifiers });
  } catch (e) {
    console.error('[field-conflicts] list failed:', e.message);
    res.status(500).json({ error: e.message });
  }
});
app.post('/api/field-conflicts/resolve', requireSuperAdmin, async (req, res) => {
  const store = storage().fieldConflicts;
  if (!store) return res.status(501).json({ error: 'Source conflicts need the PostgreSQL storage' });
  try {
    await store.resolve(req.body || {}, req.session.user.preferred_username, originOfRequest(req));
    res.json({ ok: true });
  } catch (e) {
    if (!e.status) console.error('[field-conflicts] resolve failed:', e.message);
    res.status(e.status || 500).json({ error: e.message });
  }
});

// Identifier set aside but brought again or still shown: keep the rejection or accept the value (lot 4 b).
app.post('/api/field-conflicts/identifier', requireSuperAdmin, async (req, res) => {
  const store = storage().fieldConflicts;
  if (!store) return res.status(501).json({ error: 'Source conflicts need the PostgreSQL storage' });
  try {
    await store.resolveIdentifier(req.body || {}, req.session.user.preferred_username, originOfRequest(req));
    res.json({ ok: true });
  } catch (e) {
    if (!e.status) console.error('[field-conflicts] identifier failed:', e.message);
    res.status(e.status || 500).json({ error: e.message });
  }
});

// File and site imports and « cancel an import » (docs/decisions/0010-provenance-par-champ.md).
app.get('/api/field-imports', requireSuperAdmin, async (req, res) => {
  const store = storage().fieldConflicts;
  if (!store) return res.json({ available: false, items: [] });
  try {
    res.json({ available: true, items: await store.imports() });
  } catch (e) {
    console.error('[field-imports] list failed:', e.message);
    res.status(500).json({ error: e.message });
  }
});
app.post('/api/field-imports/:id/undo', requireSuperAdmin, async (req, res) => {
  const store = storage().fieldConflicts;
  if (!store) return res.status(501).json({ error: 'Source conflicts need the PostgreSQL storage' });
  try {
    res.json(await store.undoImport(req.params.id, req.session.user.preferred_username));
  } catch (e) {
    if (!e.status) console.error('[field-imports] undo failed:', e.message);
    res.status(e.status || 500).json({ error: e.message });
  }
});

// Tables with their number of actionable conflicts (tab + counter; a settled table stays listed with 0).
app.get('/api/import-conflicts', requireSuperAdmin, withConflicts(async (req, res, conflicts) => {
  res.json({ tables: await conflicts.tables() });
}));

app.get('/api/import-conflicts/:table', requireSuperAdmin, withConflicts(async (req, res, conflicts) => {
  res.json(await conflicts.conflicts(req.params.table));
}));

// Body: { decisions: [{ id, choice: 'import'|'current'|'other', value? }] } (≤ 500 per call).
app.post('/api/import-conflicts/:table/resolve', requireSuperAdmin, withConflicts(async (req, res, conflicts) => {
  res.json(await conflicts.resolve(req.params.table, req.body?.decisions, taskAuthor(req)));
}));

// Tasks a session may see and handle (scripts/lib/follow_up.mjs taskAccessOf): every task for a super admin; for a
// correspondent of « Mon suivi », the tasks of its audiences in the labs it follows (an institution right: every lab);
// never the central team's. Creating, editing, assigning and the detection stay with the super admins.
const { taskAccessOf } = require('./scripts/lib/follow_up.mjs');
const requireTaskAccess = (req, res, next) => {
  const access = req.session.user?.access;
  const can = access?.isSuperAdmin ? () => true : CAPABILITIES.HAS_FOLLOW_UP ? taskAccessOf(access, normalizeAcronym) : null;
  if (!can) return res.status(403).json({ error: 'Forbidden' });
  req.taskAccess = can;
  next();
};
/** The task of the route, when the session may handle it; otherwise answers 404 (an unseen task does not exist). */
const taskInAccess = async (req, res, tasks) => {
  const id = parseTaskId(req, res);
  if (id === null) return null;
  const task = await tasks.get(id);
  if (!req.taskAccess(task)) { res.status(404).json({ error: 'Task not found' }); return null; }
  return id;
};

// List (all statuses: the client filters, the table stays small), within the session's access.
app.get('/api/tasks', requireTaskAccess, withTasks(async (req, res, tasks) => {
  res.json({ tasks: (await tasks.list()).filter(req.taskAccess) });
}));

app.get('/api/tasks/:id/events', requireTaskAccess, withTasks(async (req, res, tasks) => {
  const id = await taskInAccess(req, res, tasks);
  if (id === null) return;
  res.json({ events: await tasks.events(id) });
}));

// Administrators a task can be assigned to (picker of the form and of the detail); null = free username.
app.get('/api/tasks/assignees', requireSuperAdmin, async (req, res) => {
  res.json({ assignees: await getTaskAssignees() });
});

app.post('/api/tasks', requireSuperAdmin, withTasks(async (req, res, tasks) => {
  if (!(await checkTaskAssignee(req, res))) return;
  res.json({ task: await tasks.create(req.body, taskAuthor(req)) });
}));

// Editable fields only (assignee, priorite, canal, description, titre, lien).
app.patch('/api/tasks/:id', requireSuperAdmin, withTasks(async (req, res, tasks) => {
  const id = parseTaskId(req, res);
  if (id === null) return;
  if (!(await checkTaskAssignee(req, res))) return;
  res.json({ task: await tasks.patch(id, req.body, taskAuthor(req)) });
}));

// Workflow: { statut, motif?, resolution? } — transitions checked server-side.
app.post('/api/tasks/:id/transition', requireTaskAccess, withTasks(async (req, res, tasks) => {
  const id = await taskInAccess(req, res, tasks);
  if (id === null) return;
  res.json({ task: await tasks.transition(id, req.body, taskAuthor(req)) });
}));

// « I don't know » of a correspondent of « Mon suivi »: { note? } sends the task to the central team,
// which then alone sees it; { back: true } (super admin) hands it back to the lab.
app.post('/api/tasks/:id/handover', requireTaskAccess, withTasks(async (req, res, tasks) => {
  if (req.body?.back && !req.session.user?.access?.isSuperAdmin) return res.status(403).json({ error: 'Forbidden' });
  const id = await taskInAccess(req, res, tasks);
  if (id === null) return;
  res.json({ task: await tasks.handOver(id, req.body, taskAuthor(req)) });
}));

// Free events: comment, or « email prepared » (lot 3: copied / opened in the mail client).
app.post('/api/tasks/:id/events', requireTaskAccess, withTasks(async (req, res, tasks) => {
  const id = await taskInAccess(req, res, tasks);
  if (id === null) return;
  res.json({ event: await tasks.addEvent(id, req.body, taskAuthor(req)) });
}));

// ── Media monitoring (media_watch): press/video/radio/podcast mentions ──────
// Read-only (phase 1). Collection and matching on the druid-biblio side
// (media_watch/run.py, nightly cron in druid-etl-api); here a simple authenticated relay.
app.get('/api/mentions', (req, res) => {
  const qs = new URLSearchParams(req.query).toString();
  relayGroupApi(res, 'GET', `/api/mentions${qs ? `?${qs}` : ''}`);
});
// Validation of a mention (« À valider » queue of the « Médias » tab). Open to
// any logged-in user (same decision as the group dashboards);
// the Keycloak identity is recorded in review_by, and the decision is
// propagated to the Grist Mentions table by the upstream API (write-through).
app.post('/api/mentions/:id/review', (req, res) => {
  if (!/^[0-9a-f]{40}$/.test(req.params.id)) {
    return res.status(400).json({ error: 'Invalid mention identifier' });
  }
  relayGroupApi(res, 'POST', `/api/mentions/${req.params.id}/review`, {
    ...req.body,
    reviewer: req.session?.user?.preferred_username || 'druid',
  });
});

// ── « Calls for proposals » tab (docs/domaines/appels-financement.md) ──────────────
// Calls of the funding programmes (Horizon Europe topics first) matched to the researchers by the engines of
// crisalid-agents, imported by scripts/import_calls.ts (PostgreSQL only, storage().calls). Reads are open to any
// logged-in user within their scope: a lab scope only sees the matches of the directory records of its labs (the
// calls themselves are public data). The feedback goes back to the engines for their evaluation (CSV, establishment).
const CALL_FEEDBACK_VERDICTS = ['relevant', 'not_relevant', 'already_applying'];
const CALL_ID = /^[A-Za-z0-9._-]{1,120}$/;
const withCalls = (handler) => async (req, res) => {
  const store = storage().calls;
  if (!store) return res.status(501).json({ error: 'The calls for proposals need the PostgreSQL storage' });
  try {
    await handler(req, res, store);
  } catch (e) {
    console.error('[calls]', e.message);
    res.status(500).json({ error: e.message });
  }
};
/** Directory uids the session may see: undefined = every match (institution scope), [] = none. */
const callsUidsOf = async (req) => {
  const access = req.session?.user?.access;
  if (!access) return [];
  if (access.allSlugs) return undefined;
  if (!Array.isArray(access.labAnchors) || !access.labAnchors.length) return [];
  const { items } = await storage().repository.people({ all: false, labAnchors: access.labAnchors });
  // Matches name a person by its key in CRISalid: uid, else UUID (scripts/lib/crisalid_key.mjs).
  return items.map((r) => r.uid || r.personId).filter(Boolean);
};
app.get('/api/calls/overview', withCalls(async (req, res, store) => res.json(await store.overview())));
app.get('/api/calls/programmes', withCalls(async (req, res, store) => res.json({ items: await store.programmes() })));
app.get('/api/calls/calls', withCalls(async (req, res, store) => res.json({ items: await store.calls(), perimeters: await store.perimeters() })));
app.get('/api/calls/matches', withCalls(async (req, res, store) => {
  const callId = typeof req.query.call === 'string' ? req.query.call : undefined;
  if (callId && !CALL_ID.test(callId)) return res.status(400).json({ error: 'Invalid call id' });
  const uids = await callsUidsOf(req);
  res.json({ items: await store.matches({ uids, callId, viewer: req.session.user.preferred_username }) });
}));
app.post('/api/calls/feedback', withCalls(async (req, res, store) => {
  const { pairId, verdict } = req.body || {};
  const comment = typeof req.body?.comment === 'string' ? req.body.comment.slice(0, 2000) : '';
  if (typeof pairId !== 'string' || !/^[A-Za-z0-9._-]{1,120}\|[^|]{1,200}$/.test(pairId)) return res.status(400).json({ error: 'Invalid pair id' });
  if (!CALL_FEEDBACK_VERDICTS.includes(verdict)) return res.status(400).json({ error: 'Invalid verdict' });
  // The pair must be visible to its author (same rule as the reads).
  const uids = await callsUidsOf(req);
  const graphUid = pairId.split('|')[1];
  const uid = crisalidKey.personKeyOfCrisalidUid(graphUid) || graphUid;
  if (uids && !uids.includes(uid)) return res.status(403).json({ error: 'Forbidden' });
  const saved = await store.saveFeedback({ pairId, author: req.session.user.preferred_username, verdict, comment });
  if (!saved) return res.status(404).json({ error: 'Unknown pair' });
  res.json({ ok: true });
}));
app.get('/api/calls/feedback.csv', requireEstablishmentScope, withCalls(async (req, res, store) => {
  const rows = await store.feedbackRows();
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['pair_id', 'programme_id', 'engine', 'call_id', 'person_uid', 'overall', 'score', 'verdict', 'comment', 'author', 'created_at'];
  const lines = [head.join(';'), ...rows.map((r) => head.map((k) => cell(r[k])).join(';'))];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="calls-feedback.csv"');
  res.send(`\ufeff${lines.join('\r\n')}\r\n`);
}));

// Candidates of the calls reserved by career stage (docs/domaines/appels-financement.md): the rule each call
// states and the researchers it makes eligible, computed by scripts/compute_eligibility.cjs. Institution right only:
// a career-based list is not shown to the lab rights.
const withEligibility = (handler) => async (req, res) => {
  const store = storage().eligibility;
  if (!store) return res.status(501).json({ error: 'The calls for proposals need the PostgreSQL storage' });
  try {
    await handler(req, res, store);
  } catch (e) {
    console.error('[eligibility]', e.message);
    res.status(500).json({ error: e.message });
  }
};
app.get('/api/calls/eligibility', requireEstablishmentScope, withEligibility(async (req, res, store) => {
  res.json({ rules: await store.rules() });
}));
app.get('/api/calls/eligibility/:callId', requireEstablishmentScope, withEligibility(async (req, res, store) => {
  const callId = String(req.params.callId || '');
  if (!/^[A-Za-z0-9._-]{1,120}$/.test(callId)) return res.status(400).json({ error: 'Invalid call id' });
  const rule = (await store.rules()).find((r) => r.callId === callId);
  if (!rule) return res.status(404).json({ error: 'Unknown call' });
  const candidates = await store.candidates(callId);
  if (req.query.format === 'csv') {
    const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const head = ['call_id', 'uid', 'name', 'units', 'grade', 'phd', 'verdict', 'reasons'];
    const lines = [head.join(';'), ...candidates.map((c) => [c.callId, c.uid, c.personName, c.units.join(' | '), c.grade, c.phdOn, c.verdict, c.reasons.join(' ')].map(cell).join(';'))];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="candidates-${callId.toLowerCase()}.csv"`);
    return res.send(`\ufeff${lines.join('\r\n')}\r\n`);
  }
  res.json({ rule, candidates });
}));

// « My project » assistant (docs/domaines/appels-financement.md): the project described by the user is compared with the
// passages of the open calls (storage().projectChat: queries written by ILAAS, bge-m3 vectors, rank fusion), then ILAAS
// presents the calls that fit from the calls found only. Same OpenAI-format SSE as /api/help-chat, so the ChatWidget
// reads it the same way; the calls examined are appended to the stream, with a link to their page.
app.post('/api/calls/project-chat', async (req, res) => {
  const chat = CAPABILITIES.HAS_CALLS_CHAT ? storage().projectChat : null;
  if (!chat) return res.status(503).json({ error: 'Project assistant not configured' });
  if (!hasAnyRight(req.session.user?.access)) return res.status(403).json({ error: 'Forbidden' });
  const messages = (Array.isArray(req.body?.messages) ? req.body.messages : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .slice(-8)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  if (!messages.some((m) => m.role === 'user')) return res.status(400).json({ error: 'messages[] required' });
  const lang = req.body?.lang === 'en' ? 'en' : 'fr';

  let found;
  try {
    found = await chat.search(messages, lang);
  } catch (err) {
    console.error('[ProjectChat] search:', err.message);
    return res.status(502).json({ error: `Assistant unavailable: ${err.message}` });
  }

  const controller = new AbortController();
  const killer = setTimeout(() => controller.abort(), 120000);
  res.on('close', () => { if (!res.writableEnded) controller.abort(); });
  try {
    // ILAAS closes a connection now and then: one more attempt while nothing has been sent to the browser.
    const ask = () => fetch(`${ILAAS_API_BASE}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ILAAS_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: ILAAS_MODEL,
        stream: true,
        temperature: 0.2,
        messages: [{ role: 'system', content: found.system }, ...messages],
      }),
      signal: controller.signal,
    });
    let upstream;
    try {
      upstream = await ask();
    } catch (err) {
      if (controller.signal.aborted) throw err;
      console.error('[ProjectChat] ILAAS retried:', err.message);
      upstream = await ask();
    }
    if (!upstream.ok || !upstream.body) {
      console.error(`[ProjectChat] ILAAS HTTP ${upstream.status}`);
      return res.status(502).json({ error: `Assistant unavailable: upstream ${upstream.status}` });
    }
    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    const decoder = new TextDecoder();
    let buffer = '';
    for await (const chunk of upstream.body) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      // Everything but the terminator is relayed; [DONE] is sent after the calls examined.
      for (const line of lines) if (line.trim() !== 'data: [DONE]') res.write(`${line}\n`);
    }
    if (found.hits.length) {
      const title = (h) => (lang === 'fr' && h.titleFr ? h.titleFr : h.title).replace(/[[\]]/g, '');
      const list = found.hits.map((h) => (h.url ? `[${title(h)}](${h.url})` : title(h))).join(' · ');
      const label = lang === 'en' ? 'Calls examined:' : 'Appels examinés :';
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: `\n\n*${label} ${list}*` } }] })}\n\n`);
    }
    res.write('data: [DONE]\n\n');
    res.end();
  } catch (err) {
    if (!res.headersSent) return res.status(502).json({ error: `Assistant unavailable: ${err.message}` });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '\n\n⚠️ Réponse interrompue — réessayez.' } }] })}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
  } finally {
    clearTimeout(killer);
  }
});

// Administration › Calls for proposals (docs/domaines/appels-financement.md): programmes of the collectors (activate /
// deactivate) and the log of the collections. Institution right, like the other administration tabs; the programmes
// declared in the code are aligned with the table on each read, so that a new release shows its new programmes.
app.get('/api/calls/admin/programmes', requireEstablishmentScope, withCalls(async (req, res, store) => {
  await store.syncProgrammes();
  res.json({ items: await store.programmesAdmin(), collections: await store.collections(20) });
}));
app.post('/api/calls/admin/programmes/:id', requireEstablishmentScope, withCalls(async (req, res, store) => {
  const id = String(req.params.id || '');
  if (!/^[a-z0-9-]{1,60}$/.test(id)) return res.status(400).json({ error: 'Invalid programme id' });
  if (typeof req.body?.active !== 'boolean') return res.status(400).json({ error: 'Invalid programme state' });
  if (!(await store.setProgrammeActive(id, req.body.active))) return res.status(404).json({ error: 'Unknown programme' });
  res.json({ ok: true });
}));

// Calls added by hand (docs/domaines/appels-financement.md): the research office gives the URL or the PDF of a call that no
// collector reads (Region, foundations, other France 2030 operators…), the server reads its text and the language model
// of the instance proposes the fields; the person reviews them and saves the call, validated or waiting for a
// validation (only validated calls reach the tab). A catalogue (CSV or spreadsheet, read by the browser) is imported the
// same way, previewed first. Institution right, like the rest of the administration of the calls.
const withManualCalls = (handler) => async (req, res) => {
  const store = storage().manualCalls;
  if (!store) return res.status(501).json({ error: 'The calls for proposals need the PostgreSQL storage' });
  try {
    await handler(req, res, store);
  } catch (e) {
    // ManualCallError / CallDocumentError carry the HTTP status of their cause (unknown programme, page not found…).
    if (typeof e?.status === 'number' && e.status >= 400 && e.status < 600) return res.status(e.status).json({ error: e.message });
    console.error('[calls/manual]', e.message);
    res.status(500).json({ error: e.message });
  }
};
const MANUAL_REVIEW_STATUSES = ['to_validate', 'validated', 'rejected'];
app.get('/api/calls/admin/manual', requireEstablishmentScope, withManualCalls(async (req, res, store) => {
  res.json({ items: await store.list(), programmes: await store.programmes(), funders: await store.funders(), canExtract: store.canExtract });
}));
// Text of a call → proposed fields: JSON { url } or { text } (pasted), or the bytes of a PDF (application/pdf) or of a
// page saved from a website the server cannot reach, such as the intranet (text/html).
app.post('/api/calls/admin/manual/read', requireEstablishmentScope,
  express.raw({ type: ['application/pdf', 'text/html'], limit: '15mb' }),
  withManualCalls(async (req, res, store) => {
    let doc;
    if (Buffer.isBuffer(req.body)) {
      doc = /pdf/i.test(req.get('content-type') || '') ? await store.readPdf(new Uint8Array(req.body)) : store.readHtml(req.body.toString('utf8'));
    } else if (typeof req.body?.text === 'string' && req.body.text.trim()) {
      doc = store.readText(req.body.text.slice(0, 200000));
    } else if (typeof req.body?.url === 'string' && req.body.url.trim()) {
      doc = await store.readUrl(req.body.url.trim().slice(0, 1000));
    } else {
      return res.status(400).json({ error: 'Give the URL of the call or its PDF' });
    }
    const extracted = await store.extract(doc);
    res.json({
      document: { kind: doc.kind, url: doc.url, chars: doc.text.length },
      extracted: !!extracted,
      draft: extracted ?? { title: doc.title },
      duplicates: await store.duplicatesOf(doc.url),
    });
  }));
// Saves a call (new, or edited with callId): { call, callId?, validate, force? }. A new call whose URL is already known
// is refused (409, the duplicates in the answer) unless `force`.
app.post('/api/calls/admin/manual', requireEstablishmentScope, withManualCalls(async (req, res, store) => {
  const body = req.body || {};
  const callId = typeof body.callId === 'string' && body.callId ? body.callId : undefined;
  if (callId && !CALL_ID.test(callId)) return res.status(400).json({ error: 'Invalid call id' });
  const { call, errors } = store.validate(body.call || {});
  if (!call) return res.status(400).json({ error: errors[0], errors });
  if (!body.force && call.url) {
    const duplicates = await store.duplicatesOf(call.url, callId);
    if (duplicates.length) return res.status(409).json({ error: 'A call with this URL is already known', duplicates });
  }
  const saved = await store.save(call, { callId, reviewStatus: body.validate ? 'validated' : 'to_validate', user: req.session.user.preferred_username });
  res.json(saved);
}));
app.post('/api/calls/admin/manual/:id/review', requireEstablishmentScope, withManualCalls(async (req, res, store) => {
  const callId = String(req.params.id || '');
  if (!CALL_ID.test(callId)) return res.status(400).json({ error: 'Invalid call id' });
  if (!MANUAL_REVIEW_STATUSES.includes(req.body?.status)) return res.status(400).json({ error: 'Invalid review status' });
  if (!(await store.setReview(callId, req.body.status, req.session.user.preferred_username))) return res.status(404).json({ error: 'Unknown call' });
  res.json({ ok: true });
}));
app.delete('/api/calls/admin/manual/:id', requireEstablishmentScope, withManualCalls(async (req, res, store) => {
  const callId = String(req.params.id || '');
  if (!CALL_ID.test(callId)) return res.status(400).json({ error: 'Invalid call id' });
  const result = await store.remove(callId);
  if (result === 'unknown') return res.status(404).json({ error: 'Unknown call' });
  if (result === 'matched') return res.status(409).json({ error: 'Researchers were matched to this call: reject it instead' });
  res.json({ ok: true });
}));
// Catalogue: { headers, rows, apply, validate } — rows as the spreadsheet reader of the browser gives them.
app.post('/api/calls/admin/manual/catalogue', requireEstablishmentScope, withManualCalls(async (req, res, store) => {
  const { headers, rows } = req.body || {};
  if (!Array.isArray(headers) || !Array.isArray(rows) || headers.some((h) => typeof h !== 'string') || rows.some((r) => !r || typeof r !== 'object')) {
    return res.status(400).json({ error: 'Invalid catalogue' });
  }
  res.json(await store.importCatalogue(rows, headers, {
    apply: !!req.body.apply, validate: !!req.body.validate, user: req.session.user.preferred_username, today: new Date().toISOString().slice(0, 10),
  }));
}));

// ── Administration of the media monitoring sources (Sources page of the
// « Veille > Médias » tab) — media_admin role or super admin, NOT open to any
// logged-in user like /api/mentions above: it writes to the registry of
// collected feeds and publishes mentions without going through the
// automatic matching (see group_api.py::_add_manual_mention, lot 2).
app.get('/api/media-sources', requireMediaAdmin, (req, res) =>
  relayGroupApi(res, 'GET', '/api/media-sources'));
app.post('/api/media-sources', requireMediaAdmin, (req, res) => {
  relayGroupApi(res, 'POST', '/api/media-sources', {
    ...req.body,
    added_by: req.session?.user?.preferred_username || 'druid',
  });
});
app.delete('/api/media-sources/:id', requireMediaAdmin, (req, res) => {
  if (!/^[0-9a-f]{6,32}$/.test(req.params.id)) {
    return res.status(400).json({ error: 'Invalid source identifier' });
  }
  relayGroupApi(res, 'DELETE', `/api/media-sources/${req.params.id}`);
});
app.post('/api/media-mentions/manual', requireMediaAdmin, (req, res) => {
  relayGroupApi(res, 'POST', '/api/media-mentions/manual', {
    ...req.body,
    added_by: req.session?.user?.preferred_username || 'druid',
  });
});

// ── SoVisu+ sync (people.csv write) ────────────────────────────────────────
const CSV_PATH = process.env.CDB_DATA_PATH || '/cdb-data/people.csv';
const crisalidKey = require('./scripts/lib/crisalid_key.mjs');
// Records without uid in people.csv (keyed by the UUID of their person) when they carry a harvestable identifier:
// `former` (default) those that lost a uid CRISalid knows, `on` all of them once their duplicates are settled, `off`
// none (docs/domaines/graphe-crisalid.md). An unknown value stops the server.
const CRISALID_EXPORT_NO_UID = crisalidKey.exportNoUidMode(process.env.CRISALID_EXPORT_NO_UID);
const CSV_HEADERS = [
  'first_names', 'last_name', 'main_research_structure', 'tracking_id', 'local',
  'eppn', 'idhals', 'idhali', 'orcid', 'idref', 'scopus', 'openalex',
  'institution_identifier', 'institution_id_nomenclature', 'position',
  'employment_start_date', 'employment_end_date', 'hdr',
  // Membership of the primary structure (cdb format: membership_*), distinct from employment —
  // Annuaire columns affiliation_start/end_date + membership_type (stat_mmb / assoc_mmb / second_mmb /
  // visit_mmb, empty ⇒ cdb default stat_mmb), added on 2026-09-14.
  'membership_start_date', 'membership_end_date', 'membership_type',
];

function csvEscape(value) {
  const str = (value ?? '').toString();
  // \r included: a lone CR broke the record for pandas on the cdb side (review of 2026-09-16, point 10).
  if (/[,"\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

// cdb wants full ISO dates: a fuzzy Druid date (`2026`, `2026-06`) is expanded to the bound of
// its period — start dates to the first day, end dates to the last day (lib/dates.ts).
const isoDate = (v, edge = 'start') => fuzzyDateBound(v, edge);

/**
 * Builds the people.csv CSV (cdb) from the researchers/structures serialized by the
 * frontend — pure (no I/O), extracted from the Express handler to be testable without req/res mocks
 * (docs/decisions/0013-configuration-par-instance-json.md). One row per person: qualified
 * multi-affiliations already arrive grouped (record carried by the PRINCIPAL
 * row); unqualified duplicates are deduplicated on the key (1st occurrence). A person is keyed by its uid, else by the
 * UUID of its person (`personId`), and exported when entersCrisalid says so (scripts/lib/crisalid_key.mjs): always with
 * a uid, without one with a harvestable identifier according to `exportNoUid` (`off`, `former`, `on`). `skipped`
 * counts the others.
 * `keep` (graph publisher, docs/decisions/0001-postgresql-seul-stockage.md): identifiers {uid, type, value}
 * written instead of the directory value — those whose removal from the graph the IKG refuses yet. Returns also the
 * exported uids and identifiers (graph types), which become the state of the graph once cdb has loaded the file.
 */
function buildPeopleCsv(researchers, structures, { keep = [], exportNoUid = 'off' } = {}) {
  const kept = new Map(keep.map((k) => [`${k.uid}\u0000${k.type}`, k.value]));
  const identifier = (uid, type, value) => (kept.has(`${uid}\u0000${type}`) ? kept.get(`${uid}\u0000${type}`) : value || '');
  const exportedUids = [];
  const exported = [];
  const structureByAcronym = {};
  for (const s of structures) {
    if (s.acronym) structureByAcronym[s.acronym.toUpperCase().trim()] = s;
  }

  const rows = [CSV_HEADERS.join(',')];
  let skipped = 0;
  const seenKeys = new Set();
  let dedup = 0;
  for (const r of researchers) {
    const key = String(r.uid || r.personId || '').trim();
    if (!key || !crisalidKey.entersCrisalid(r, { exportNoUid })) { skipped++; continue; }
    if (seenKeys.has(key)) { dedup++; continue; }
    seenKeys.add(key);
    const primary = (r.affiliations || []).find((a) => a && a.isPrimary) || r.affiliations?.[0];
    const labName = primary?.structureName || '';
    const struct = structureByAcronym[labName.toUpperCase().trim()];
    // main_research_structure = the structure's local_id (= supannCodeEntite; used to
    // build the Neo4j uid local-<local_id>). The local_id is now the only structure pivot.
    const mainResearchStructure = struct?.localId || '';
    const uai = r.employment?.institutionId || '';
    const ids = {
      idhals: identifier(key, 'idhals', r.identifiers?.halId),
      idhali: identifier(key, 'idhali', r.identifiers?.halIdNum),
      orcid: identifier(key, 'orcid', r.identifiers?.orcid),
      idref: identifier(key, 'idref', r.identifiers?.idref),
      scopus: identifier(key, 'scopus', r.identifiers?.scopusId),
    };
    exportedUids.push(key);
    for (const [type, value] of Object.entries(ids)) if (String(value).trim()) exported.push({ uid: key, type, value: String(value) });

    const row = [
      r.firstName || '',
      r.lastName || '',
      mainResearchStructure,
      key,                                          // tracking_id, local: the IKG names the person local-<key>
      key,
      r.eppn || '',
      ids.idhals,
      ids.idhali,                                   // idhali = Annuaire column IdHAL_i (HAL alignment)
      ids.orcid,
      ids.idref,
      ids.scopus,
      // openalex = Annuaire column OpenAlex_ids (OpenAlex alignment, pipe-separated A-ids). Harmless
      // today: cdb / the IKG ignore an unknown identifier type (« Unknown identifier type »)
      // and keep only one value per type — no effect until the consortium issues A1/A2 are
      // delivered (docs/domaines/alignements.md).
      r.identifiers?.openalexIds || '',
      uai,
      uai ? 'UAI' : '',
      r.employment?.grade || '',
      isoDate(r.employment?.startDate, 'start'),
      isoDate(r.employment?.endDate, 'end'),
      // cdb (convert_spreadsheet_people.extract_employment_hdr) only accepts yes/no; empty = unknown.
      r.nuFields?.hdr ? 'yes' : '',
      isoDate(primary?.startDate, 'start'),
      isoDate(primary?.endDate, 'end'),
      ['stat_mmb', 'assoc_mmb', 'second_mmb', 'visit_mmb'].includes(primary?.membershipType) ? primary.membershipType : '',
    ].map(csvEscape);

    rows.push(row.join(','));
  }

  return { csv: rows.join('\n') + '\n', count: rows.length - 1, skipped, dedup, exportedUids, exported };
}

app.post('/api/sync-sovisuplus', requireEstablishmentScope, async (req, res) => {
  const body = req.body;
  if (!body || !Array.isArray(body.researchers) || !Array.isArray(body.structures)) {
    return res.status(400).json({ error: 'researchers and structures arrays required' });
  }
  // Graph publisher on (lot 11 d): people.csv drops an identifier from the person of the graph without cleaning up the
  // publications harvested with it, so the removals still to send leave first (one publisher pass), then the file.
  const graph = serverStorage?.graph || null;
  let keep = [];
  if (graph) {
    let prepared;
    try {
      prepared = await graph.prepareGraphForPeopleCsv();
    } catch (err) {
      console.error('[SoVisu+] graph removals error:', err);
      return res.status(500).json({ error: 'Cannot send the identifier removals to the CRISalid graph' });
    }
    const { pass, refused, toSend } = prepared;
    if (pass?.sent.length) console.log(`[SoVisu+] graph removals sent before people.csv: ${pass.sent.join(', ')}`);
    for (const f of pass?.failed || []) console.log(`[SoVisu+] graph removal failed ${f.action}: ${f.error}`);
    if (refused) {
      return res.status(409).json({ error: `Too many identifier removals to send to the CRISalid graph at once, an administrator must check them: ${refused}` });
    }
    if (toSend > 0) {
      return res.status(409).json({ error: `Identifier removals could not be sent to the CRISalid graph, try again later: ${toSend}` });
    }
    keep = prepared.keep;
  }
  const { csv, count, skipped, dedup, exportedUids, exported } = buildPeopleCsv(body.researchers, body.structures,
    { keep, exportNoUid: CRISALID_EXPORT_NO_UID });
  try {
    fs.writeFileSync(CSV_PATH, csv, 'utf8');
    console.log(`[SoVisu+] people.csv written: ${count} rows, ${skipped} skipped (no uid, CRISALID_EXPORT_NO_UID=${CRISALID_EXPORT_NO_UID}), ${dedup} duplicate rows dropped`
      + (keep.length ? `, ${keep.length} identifiers kept for the graph (removal refused by the IKG yet)` : ''));
  } catch (err) {
    console.error('[SoVisu+] Write error:', err);
    return res.status(500).json({ error: `Cannot write ${CSV_PATH}: ${err.message}` });
  }
  if (graph) {
    // The file is written: a failure here only leaves the state behind, the next graph snapshot sets it right.
    await graph.recordPeopleCsvExport(exportedUids, exported).catch((err) => console.error('[SoVisu+] graph state update error:', err));
  }
  res.json({ success: true, count, skipped, dedup });
});

// ── structures.csv generation (from Grist, for cdb) ────────────────────────
// Structures counterpart of the people.csv generation: Druid (re)produces the
// directory bridge's source file. The Grist « Structures » table maps 1:1 onto the 24
// columns of structures.csv → the Grist values are dumped directly (faithful,
// preserves generic_type / tracking_id / inclusions / participations…).
const STRUCT_CSV_PATH = process.env.CDB_STRUCT_PATH || '/cdb-data/structures.csv';
const STRUCT_HEADERS = [
  'generic_type', 'type', 'local_types', 'main_mission', 'secondary_missions',
  'local_id', 'tracking_id', 'short_labels', 'long_labels', 'descriptions',
  'inclusions', 'participations', 'uai', 'nns', 'ror', 'isni', 'wikidata',
  'scopus', 'erc_research_field', 'hceres_research_areas', 'hal_collection',
  'web', 'signature', 'campus',
];

// Grist returns null for empty cells, 0 for an empty Numeric (e.g. scopus),
// and ["L", ...] for ChoiceLists.
function gristCell(v) {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.filter((x) => x !== 'L').join('|');
  if (typeof v === 'number') return v === 0 ? '' : String(v);
  return String(v);
}

/** Builds the structures.csv CSV (cdb) from the Grist Structures records —
 * pure (no network or file access), extracted from the Express handler (lot 2). */
function buildStructuresCsv(records) {
  const rows = [STRUCT_HEADERS.join(',')];
  for (const rec of records || []) {
    const f = rec.fields || {};
    rows.push(STRUCT_HEADERS.map((h) => csvEscape(gristCell(f[h]))).join(','));
  }
  return { csv: rows.join('\n') + '\n', count: rows.length - 1 };
}

app.post('/api/sync-structures-csv', requireEstablishmentScope, async (req, res) => {
  try {
    const records = await tables().records('Structures');
    const { csv, count } = buildStructuresCsv(records);
    fs.writeFileSync(STRUCT_CSV_PATH, csv, 'utf8');
    console.log(`[cdb] structures.csv written: ${count} rows`);
    res.json({ success: true, count });
  } catch (err) {
    console.error('[cdb] structures.csv write error:', err);
    res.status(500).json({ error: `Cannot write ${STRUCT_CSV_PATH}: ${err.message}` });
  }
});

// ── SoVisu+ export status (Administration) ─────────────────────────────────
// Last generation date and record count of the two cdb files, shown under the
// « Synchronise with SoVisu+ » button so a stale file is visible at a glance
// (structures.csv had not been regenerated since June as of 2026-09-29).

/** Counts the CSV records (header excluded), honouring quoted cells that span
 * several lines (descriptions) — pure. */
function countCsvRecords(text) {
  let records = 0, inQuotes = false, rowHasContent = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') inQuotes = !inQuotes;
    if (c === '\n' && !inQuotes) {
      if (rowHasContent) records++;
      rowHasContent = false;
    } else if (c !== '\r') {
      rowHasContent = true;
    }
  }
  if (rowHasContent) records++;
  return Math.max(0, records - 1);
}

function cdbFileStatus(file) {
  if (!fs.existsSync(file)) return null;
  return {
    updatedAt: fs.statSync(file).mtime.toISOString(),
    count: countCsvRecords(fs.readFileSync(file, 'utf8')),
  };
}

app.get('/api/sovisu-export-status', requireEstablishmentScope, (req, res) => {
  try {
    res.json({ structures: cdbFileStatus(STRUCT_CSV_PATH), people: cdbFileStatus(CSV_PATH) });
  } catch (err) {
    console.error('[cdb] status error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Identifier removals sent to the CRISalid graph (docs/decisions/0001-postgresql-seul-stockage.md):
// outbox by status, what the next pass would queue, persons of the graph without a record, known state. Same audience
// as the SoVisu+ export. `available: false` when the publisher is off or the instance is not on PostgreSQL.
app.get('/api/graph-actions-status', requireEstablishmentScope, async (req, res) => {
  const overview = serverStorage?.graphOverview || null;
  if (!overview) return res.json({ available: false });
  try {
    res.json({ available: true, mode: serverStorage.graphMode, ...(await overview()) });
  } catch (err) {
    console.error('[graph] status error:', err);
    res.status(500).json({ error: 'Cannot read the removals sent to the CRISalid graph' });
  }
});

// Identifier actions received from SoVisu+ (consumer and nightly reconciliation,
// docs/domaines/graphe-crisalid.md): `available: false` before any message.
app.get('/api/graph-inbound-status', requireEstablishmentScope, async (req, res) => {
  const overview = serverStorage?.inboundOverview || null;
  if (!overview) return res.json({ available: false });
  try {
    const data = await overview();
    res.json(data ? { available: true, ...data } : { available: false });
  } catch (err) {
    console.error('[graph] inbound status error:', err);
    res.status(500).json({ error: 'Cannot read the identifier actions received from SoVisu+' });
  }
});

// ── Structures hierarchy dataviz (vendored crisalid-directory-bridge tool) ───
// Runs scripts/structures-viz/visualize_structures.py on the current structures.csv
// (/cdb-data/structures.csv) and returns the standalone HTML (Cytoscape.js). Shown in
// the « Dataviz » tab of the Structures page via an <iframe>. Light mtime-based cache.
const STRUCT_VIZ_SCRIPT = path.join(__dirname, 'scripts', 'structures-viz', 'visualize_structures.py');
const STRUCT_VIZ_OUT = '/tmp/structures-hierarchy.html';
app.get('/api/structures-hierarchy.html', (req, res) => {
  try {
    if (!fs.existsSync(STRUCT_CSV_PATH)) {
      return res.status(404).type('text/plain').send(
        "structures.csv introuvable — génère-le d'abord via Administration → « Synchroniser avec SoVisu+ »."
      );
    }
    // Regenerate only if the CSV is newer than the HTML already produced.
    const fresh = !req.query.force && fs.existsSync(STRUCT_VIZ_OUT)
      && fs.statSync(STRUCT_VIZ_OUT).mtimeMs >= fs.statSync(STRUCT_CSV_PATH).mtimeMs;
    if (fresh) return res.sendFile(STRUCT_VIZ_OUT);

    let done = false;
    const fail = (msg) => { if (!done) { done = true; res.status(500).type('text/plain').send(msg); } };
    const child = spawn('python3', [STRUCT_VIZ_SCRIPT, STRUCT_CSV_PATH, STRUCT_VIZ_OUT]);
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (err) => { console.error('[viz] spawn error', err); fail('python3 indisponible : ' + err.message); });
    child.on('close', (code) => {
      if (done) return;
      if (code !== 0 || !fs.existsSync(STRUCT_VIZ_OUT)) {
        console.error('[viz] script failed code=', code, stderr);
        return fail(`Échec génération hiérarchie (code ${code}).\n${stderr}`);
      }
      done = true;
      res.sendFile(STRUCT_VIZ_OUT);
    });
  } catch (err) {
    console.error('[viz] error', err);
    res.status(500).type('text/plain').send('Erreur: ' + err.message);
  }
});

// ── Directory domain API (/api/v1) ─────────────────────────────────────────
// docs/decisions/0001-postgresql-seul-stockage.md: the front reads the people, structures and
// institutions mapped and scoped by the server (lib/directory/*, Hono application shared with the
// Cloudflare Functions) instead of the raw Grist rows. TypeScript bundled by `npm run build:server`
// into server-api.cjs (Dockerfile). Behind the session guard and the anti-CSRF check above.
let apiV1Handler = null;
try {
  const apiV1 = require('./server-api.cjs');
  // Directory and work tables in PostgreSQL (docs/decisions/0001-postgresql-seul-stockage.md).
  apiV1.checkStorageEnv(process.env);
  serverStorage = apiV1.createServerStorage({
    databaseUrl: process.env.DRUID_DATABASE_URL || '',
    // Identifier removals sent to the CRISalid graph (lot 11 d): `on` makes the people.csv export send them first.
    graphActions: apiV1.graphActionsModeFromEnv(process.env),
    graphAcceptedTypes: apiV1.acceptedTypesFromEnv(process.env),
    amqpUrl: process.env.DRUID_AMQP_URL || '',
    graphExchange: process.env.DRUID_GRAPH_EXCHANGE || 'graph',
    appRoot: __dirname,
    hasLdap: CAPABILITIES.HAS_LDAP,
    hasQualinka: CAPABILITIES.HAS_QUALINKA,
    // Arrivals of the « Mon suivi » summary: live LDAP searches (same configuration as /api/ldap/moves).
    ldapArrivals: process.env.LDAP_URL && process.env.LDAP_BIND_DN && process.env.LDAP_BIND_PASSWORD
      ? async (since) => (await require('./scripts/lib/ldap_moves.cjs').findLdapMoves(since)).arrivals
      : null,
  });
  apiV1Handler = apiV1.createApiV1Handler(serverStorage);
} catch (err) {
  // Bundle missing (run `npm run build:server`) or configuration error (no DRUID_DATABASE_URL).
  console.error('[api/v1] unavailable:', err.message);
}
app.all('/api/v1/*splat', (req, res, next) => {
  if (!apiV1Handler) return res.status(503).json({ error: 'API v1 unavailable' });
  apiV1Handler(req, res).catch(next);
});

// The Grist proxy of the browser is closed (docs/decisions/0001-postgresql-seul-stockage.md): every read and
// write goes through the domain API above. An explicit answer, so that a stale client never gets the SPA page instead.
app.all('/api/grist/*splat', (req, res) => res.status(410).json({ error: 'Grist proxy removed: use /api/v1' }));

// ── LDAP sync ──────────────────────────────────────────────────────────────
// docs/decisions/0013-configuration-par-instance-json.md: formerly execSync (blocking —
// the whole Druid stack, all institutions together, was frozen for the duration of the
// search over ~93,000 accounts). Aligned with the background-job pattern already in place
// for IdRef/ORCID/HAL/OpenAlex/LDAP candidates (startBackgroundRun + polled progress).
const LDAP_PROGRESS_PATH = 'ldap_status_progress.json';
const STRUCT_LDAP_PROGRESS_PATH = 'structures_ldap_progress.json';

// Storage of the LDAP values in the records after a sync (observeLdapFields, ~40 s on PostgreSQL): the sync counts as
// running until it ends. An apply sent from « Check the existing » during it locked the same people in another order:
// deadlock, the apply failed (2026-12-09). Start date while it runs, null otherwise.
let ldapFieldsSince = null;
const ldapFieldsProgress = (p) => (ldapFieldsSince ? { ...p, running: true, phase: 'fields', since: ldapFieldsSince } : p);

app.get('/api/sync-ldap-trigger', requireEstablishmentScope, (req, res) => {
  const running = runningProgress(LDAP_PROGRESS_PATH);
  if (running) return res.status(409).json({ error: 'An LDAP synchronization is already running', progress: running });
  if (ldapFieldsSince) return res.status(409).json({ error: 'An LDAP synchronization is already running', progress: ldapFieldsProgress({}) });
  try {
    console.log('[Sync] Triggering LDAP sync...');
    const child = startBackgroundRun('LDAP', LDAP_PROGRESS_PATH, {}, ['scripts/sync_ldap.cjs', `--progress=${LDAP_PROGRESS_PATH}`]);
    // PostgreSQL: the birth date and grade of the fresh cache stored as the `ldap` source of the fields merged by
    // source, which replace the display overlay (docs/decisions/0010-provenance-par-champ.md).
    if (serverStorage?.observeLdapFields) ldapFieldsSince = new Date().toISOString();
    child.on('exit', (code) => {
      if (code !== 0 || !serverStorage?.observeLdapFields) { ldapFieldsSince = null; return; }
      serverStorage.observeLdapFields()
        .then((s) => console.log('[Sync LDAP] merged fields', JSON.stringify(s)))
        .catch((err) => console.error('[Sync LDAP] merged fields failed:', err.message))
        .finally(() => { ldapFieldsSince = null; });
    });
    res.json({ started: true });
  } catch (err) {
    console.error('[Sync Error]', err);
    res.status(500).json({ error: err.message });
  }
});
app.get('/api/sync-ldap-progress', requireEstablishmentScope, (req, res) => {
  try {
    if (!fs.existsSync(LDAP_PROGRESS_PATH)) return res.json(ldapFieldsProgress({ running: false }));
    const p = JSON.parse(fs.readFileSync(LDAP_PROGRESS_PATH, 'utf8'));
    // Cache copied into dist/ only once the run has finished without error (see the old
    // execSync behavior, kept for deployments that still serve dist/).
    if (!p.running && !p.error && fs.existsSync('ldap_status_cache.json')) {
      try { fs.copyFileSync('ldap_status_cache.json', 'dist/ldap_status_cache.json'); } catch (e) { /* noop */ }
    }
    // The child has finished, the values are still being stored: running until then (an error of the run wins).
    res.json(p.running || p.error ? p : ldapFieldsProgress(p));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const { accountInLabs, followedLabsOf } = require('./scripts/lib/follow_up.mjs');
/** Supann code of each lab (structures of level « entité ») → normalized lab key. */
const labOfStructureCode = async () => {
  const out = new Map();
  for (const s of (await storage().repository.structures()).items) {
    const name = s.acronym || s.officialName;
    if (String(s.level) === '2' && s.localId && name) out.set(String(s.localId), normalizeAcronym(name));
  }
  return out;
};

// ── Single-person LDAP lookup (researcher creation form) ─────────────────────
// « Fill from LDAP » button and « Attach the arrival » of « Mon suivi »: live search by uid (scripts/lib/ldap_person.cjs).
// Directory lookup of ANY university account by uid: institution right (docs/exploitation/deploiement.md — it was open
// to every lab right, i.e. to any signed-in account through the implicit right). A « Mon suivi » correspondent for the
// lab management reads the accounts assigned to the labs it follows only (same rule as /api/ldap/moves): 404 otherwise.
app.get('/api/ldap/person/:uid', async (req, res) => {
  const access = req.session.user?.access;
  const labs = access?.allSlugs ? null : CAPABILITIES.HAS_FOLLOW_UP ? followedLabsOf(access, 'management', normalizeAcronym) : new Set();
  if (labs && !labs.size) return res.status(403).json({ error: 'Forbidden' });
  if (!process.env.LDAP_URL || !process.env.LDAP_BIND_DN || !process.env.LDAP_BIND_PASSWORD) {
    return res.status(404).json({ error: 'LDAP not configured on this instance' });
  }
  const { lookupLdapPerson, isValidUid } = require('./scripts/lib/ldap_person.cjs');
  const uid = String(req.params.uid || '').trim();
  if (!isValidUid(uid)) return res.status(400).json({ error: 'Invalid uid' });
  try {
    const person = await lookupLdapPerson(uid);
    if (!person || (labs && !accountInLabs(person, labs, await labOfStructureCode()))) {
      return res.status(404).json({ error: 'No LDAP entry for this uid' });
    }
    res.json(person);
  } catch (err) {
    console.error('[LDAP lookup]', err.message);
    res.status(502).json({ error: 'LDAP directory unreachable' });
  }
});

// « Arrivals and departures » tab of the LDAP alignment page: staff accounts created / left since
// ?since=AAAA-MM-JJ (scripts/lib/ldap_moves.cjs). Live search. Institution tools; a « Mon suivi » correspondent for
// the lab management gets the accounts assigned to the labs it follows only.
app.get('/api/ldap/moves', async (req, res) => {
  const access = req.session.user?.access;
  const labs = access?.allSlugs ? null : CAPABILITIES.HAS_FOLLOW_UP ? followedLabsOf(access, 'management', normalizeAcronym) : new Set();
  if (labs && !labs.size) return res.status(403).json({ error: 'Forbidden' });
  if (!process.env.LDAP_URL || !process.env.LDAP_BIND_DN || !process.env.LDAP_BIND_PASSWORD) {
    return res.status(404).json({ error: 'LDAP not configured on this instance' });
  }
  const { findLdapMoves, toLdapDay } = require('./scripts/lib/ldap_moves.cjs');
  const since = String(req.query.since || '').trim();
  if (!toLdapDay(since)) return res.status(400).json({ error: 'Invalid date' });
  try {
    const moves = await findLdapMoves(since);
    if (!labs) return res.json(moves);
    const labOfCode = await labOfStructureCode();
    const mine = (p) => accountInLabs(p, labs, labOfCode);
    res.json({ ...moves, arrivals: moves.arrivals.filter(mine), departures: moves.departures.filter(mine) });
  } catch (err) {
    console.error('[LDAP moves]', err.message);
    res.status(502).json({ error: 'LDAP directory unreachable' });
  }
});

// ── Career path of a researcher (docs/domaines/binomes-reseau.md) ──────
// Output of scripts/sync_affiliation_history.cjs (weekly ofelia job): one file per person in
// AFFILIATION_HISTORY_DIR (bind-mounted cache-data/affiliation_history). Reading follows the record's
// scope (every authenticated right reads the Annuaire); a live refresh calls the external APIs
// (quotas), so it needs the institution scope or a lab right on the record's lab.
const AH_STORE = require('./scripts/lib/affiliation_history_store.cjs');
const AFFILIATION_HISTORY_DIR = process.env.AFFILIATION_HISTORY_DIR || path.join(__dirname, 'affiliation_history');
const AH_REFRESH_TIMEOUT_MS = 120000;
const AH_MAX_PARALLEL_REFRESH = 2;
const ahRefreshing = new Map();   // key → Promise of the running one-person job
const hasAnyRight = (access) => !!(access?.allSlugs || access?.labAnchors?.length || access?.annuaireLabs?.length);
const ahRunInfo = () => {
  const p = AH_STORE.readProgress(AFFILIATION_HISTORY_DIR);
  return p ? { running: !!p.running, done: p.done || 0, total: p.total || 0, startedAt: p.startedAt || null } : null;
};
/** LABO values of the Annuaire rows of a person key (uid_dyna, or g<rowId> for records without uid). */
const annuaireLabosOf = async (key) => {
  const byRow = /^g(\d+)$/.exec(key);
  const rows = byRow
    ? await tables().sql('SELECT "LABO" AS v FROM "Annuaire" WHERE id = ?', [Number(byRow[1])])
    : await tables().sql('SELECT "LABO" AS v FROM "Annuaire" WHERE "uid_dyna" = ?', [key]);
  return rows.map((row) => row.v || '');
};
/** Runs the job for ONE person (index merged on write, full-run progress untouched). */
const refreshAffiliationHistory = (key) => new Promise((resolve, reject) => {
  const child = spawn('node', [path.join(__dirname, 'scripts/sync_affiliation_history.cjs'), `--uid=${key}`, '--force', `--dir=${AFFILIATION_HISTORY_DIR}`],
    { cwd: __dirname, stdio: ['ignore', 'pipe', 'pipe'] });
  let tail = '';
  const keep = (b) => { tail = (tail + b.toString()).slice(-2000); };
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  const timer = setTimeout(() => child.kill('SIGTERM'), AH_REFRESH_TIMEOUT_MS);
  child.on('error', (err) => { clearTimeout(timer); reject(err); });
  child.on('exit', (code, signal) => {
    clearTimeout(timer);
    if (code === 0) resolve();
    else reject(new Error(`job ended with ${code ?? signal}: ${tail.split('\n').filter(Boolean).slice(-2).join(' | ')}`));
  });
});

app.get('/api/researchers/:key/affiliation-history', async (req, res) => {
  if (!hasAnyRight(req.session.user?.access)) return res.status(403).json({ error: 'Forbidden' });
  const key = String(req.params.key || '');
  if (!AH_STORE.isValidKey(key)) return res.status(400).json({ error: 'Invalid record key' });
  let entry = AH_STORE.readEntry(AFFILIATION_HISTORY_DIR, key);
  // A record without uid is keyed by the UUID of its person since lot 2 of the plan on records without an LDAP
  // account; an entry computed before is still filed under the ext_ uid it lost or one of its rows (g<row id>) until
  // the next run.
  if (!entry && require('./scripts/lib/person_key.mjs').isPersonUuid(key)) {
    const { legacyKeysOf } = require('./scripts/lib/person_key.mjs');
    const rows = await annuaireRowsForKey(key).catch(() => []);
    for (const legacy of rows.flatMap((row) => legacyKeysOf({ id: row.id, fields: row }))) {
      entry = AH_STORE.readEntry(AFFILIATION_HISTORY_DIR, legacy);
      if (entry) break;
    }
  }
  if (!entry) return res.status(404).json({ error: 'Career path not computed yet for this record', run: ahRunInfo() });
  res.json({ entry, run: ahRunInfo() });
});

// Signals of every record for the researcher list (filter « Parcours », lot 4): the index written by the
// job, reduced to the signal types; re-read only when the file changes (≈ 1 MB, 7 000 records).
const AH_LIST_SIGNALS = new Set(['depart_confirme', 'depart_declare', 'nouveau_poste_declare', 'depart_observe', 'scopus_courante_non_locale', 'statut_incoherent', 'identifiant_suspect']);
let ahSignalsCache = { mtimeMs: 0, body: null };
app.get('/api/affiliation-history/signals', (req, res) => {
  if (!hasAnyRight(req.session.user?.access)) return res.status(403).json({ error: 'Forbidden' });
  const file = AH_STORE.indexFile(AFFILIATION_HISTORY_DIR);
  let mtimeMs = 0;
  try { mtimeMs = fs.statSync(file).mtimeMs; } catch { return res.json({ byKey: {}, run: ahRunInfo() }); }
  if (ahSignalsCache.mtimeMs !== mtimeMs) {
    const index = AH_STORE.readJson(file, {});
    const byKey = {};
    for (const [key, line] of Object.entries(index)) {
      const types = [...new Set((line.signals || []).map((s) => s.type).filter((t) => AH_LIST_SIGNALS.has(t)))];
      if (types.length) byKey[key] = types;
    }
    ahSignalsCache = { mtimeMs, body: { byKey } };
  }
  res.json({ ...ahSignalsCache.body, run: ahRunInfo() });
});

app.post('/api/researchers/:key/affiliation-history/refresh', async (req, res) => {
  const access = req.session.user?.access;
  if (!hasAnyRight(access)) return res.status(403).json({ error: 'Forbidden' });
  const key = String(req.params.key || '');
  if (!AH_STORE.isValidKey(key)) return res.status(400).json({ error: 'Invalid record key' });
  let labos;
  try { labos = await annuaireLabosOf(key); }
  catch (err) { console.error('[affiliation-history] Grist', err.message); return res.status(502).json({ error: 'Directory unreachable' }); }
  if (!labos.length) return res.status(404).json({ error: 'No Annuaire record for this key' });
  if (!AH_STORE.canRefresh(access, labos, normalizeAcronym)) return res.status(403).json({ error: 'Refresh outside your scope' });
  let job = ahRefreshing.get(key);
  if (!job) {
    if (ahRefreshing.size >= AH_MAX_PARALLEL_REFRESH) return res.status(429).json({ error: 'Too many refreshes in progress, retry in a minute' });
    job = refreshAffiliationHistory(key).finally(() => ahRefreshing.delete(key));
    ahRefreshing.set(key, job);
  }
  try { await job; }
  catch (err) { console.error('[affiliation-history] refresh', key, err.message); return res.status(502).json({ error: 'Career-path computation failed' }); }
  const entry = AH_STORE.readEntry(AFFILIATION_HISTORY_DIR, key);
  if (!entry) return res.status(404).json({ error: 'No usable identifier for this record' });
  res.json({ entry, run: ahRunInfo() });
});

// ── Doctoral theses of a researcher (docs/domaines/appels-financement.md) ──────────────────────────
// Read from theses.fr by scripts/sync_theses.cjs (weekly job), PostgreSQL only; every authenticated right reads them,
// as the record. The key is the directory uid; a record without uid is found by one of its directory rows (by-row).
const sendTheses = (lookup) => async (req, res) => {
  if (!hasAnyRight(req.session.user?.access)) return res.status(403).json({ error: 'Forbidden' });
  const store = storage().theses;
  if (!store) return res.status(501).json({ error: 'The theses need the PostgreSQL storage' });
  try {
    const found = await lookup(req, res, store);
    if (found === undefined) return;
    if (!found) return res.status(404).json({ error: 'No person with this uid' });
    res.json(found);
  } catch (e) {
    console.error('[theses]', e.message);
    res.status(500).json({ error: e.message });
  }
};
app.get('/api/researchers/:key/theses', sendTheses(async (req, res, store) => {
  const key = String(req.params.key || '');
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(key)) { res.status(400).json({ error: 'Invalid record key' }); return undefined; }
  return store.thesesOfUid(key);
}));
app.get('/api/researchers/by-row/:rowId/theses', sendTheses(async (req, res, store) => {
  const rowId = Number(req.params.rowId);
  if (!Number.isInteger(rowId) || rowId <= 0) { res.status(400).json({ error: 'Invalid record key' }); return undefined; }
  return store.thesesOfRow(rowId);
}));

// ── Calls for proposals of a researcher (docs/domaines/appels-financement.md) ───────────────────────────
// Block of the record: the calls where the engines retained the person (same rule as the tab: a lab scope sees the
// matches of its labs' records, the researcher their own) and, for the institution right only (D5), the calls their
// career makes them eligible to. The key is the directory uid, or g<rowId> for a record without uid (never matched:
// the matches carry the uid; their eligibility is found by the membership).
app.get('/api/researchers/:key/calls', withCalls(async (req, res, store) => {
  const access = req.session.user?.access;
  if (!hasAnyRight(access)) return res.status(403).json({ error: 'Forbidden' });
  const key = String(req.params.key || '');
  if (!AH_STORE.isValidKey(key)) return res.status(400).json({ error: 'Invalid record key' });
  const byRow = /^g(\d+)$/.exec(key);
  const uids = byRow ? [] : await callsUidsOf(req);
  const matches = byRow || (uids && !uids.includes(key)) ? [] : await store.matches({ uids: [key], viewer: req.session.user.preferred_username });
  const eligibilityStore = access.allSlugs ? storage().eligibility : null;
  const eligibility = eligibilityStore ? await eligibilityStore.ofPerson(byRow ? { rowId: Number(byRow[1]) } : { uid: key }) : null;
  const callIds = new Set(matches.map((m) => m.callId));
  res.json({
    calls: callIds.size ? (await store.calls()).filter((c) => callIds.has(c.callId)) : [],
    programmes: await store.programmes(),
    matches,
    eligibility,
  });
}));

// ── « Suggestions de l'établissement » of a record (docs/domaines/binomes-reseau.md) ─────
// Computed server-side by scripts/lib/suggestions.cjs from the Annuaire rows, the career-path entry, the
// alignment caches (bind-mounted at the app root), the detection rules of sync_tasks.cjs and the tasks
// of the person. Read: every right that reads the record (the researcher on their own record included,
// decision S1); « Create a task » / « Hide »: administrators (the « À traiter » tasks are theirs).
const SUGG = require('./scripts/lib/suggestions.cjs');
const alignCacheMemo = {};
const readAlignCache = (name) => {
  const file = path.join(__dirname, name);
  let mtimeMs = 0;
  try { mtimeMs = fs.statSync(file).mtimeMs; } catch { return {}; }
  const memo = alignCacheMemo[name];
  if (memo && memo.mtimeMs === mtimeMs) return memo.data;
  const data = AH_STORE.readJson(file, {});
  alignCacheMemo[name] = { mtimeMs, data };
  return data;
};
let suggestionInstitution = null;
/** Name + ROR of the institution (ROR of the career-path configuration, D2). */
const institutionForSuggestions = () => {
  if (suggestionInstitution) return suggestionInstitution;
  let ror = '';
  try {
    const raw = JSON.parse(fs.readFileSync(process.env.AFFILIATION_HISTORY_CONFIG || '', 'utf8'));
    ror = ((raw.affiliationHistory || raw).local?.ids?.ror || [])[0] || '';
  } catch { /* no configuration: no ROR in the ORCID suggestion */ }
  suggestionInstitution = { name: INSTANCE_INFO.label, ror };
  return suggestionInstitution;
};
const gristSqlRows = (sql, args) => tables().sql(sql, args);
const isPersonUuidKey = (key) => require('./scripts/lib/person_key.mjs').isPersonUuid(key);
/** Annuaire rows of a person key (scripts/lib/person_key.mjs): uid, UUID of the person, or a former g<row id>. */
const annuaireRowsForKey = (key) => {
  const { isPersonUuid, LEGACY_ROW_KEY_RE } = require('./scripts/lib/person_key.mjs');
  const byRow = LEGACY_ROW_KEY_RE.exec(key);
  if (byRow) return gristSqlRows('SELECT * FROM "Annuaire" WHERE id = ?', [Number(byRow[1])]);
  if (isPersonUuid(key)) return gristSqlRows('SELECT * FROM "Annuaire" WHERE "person_key" = ?', [key]);
  return gristSqlRows('SELECT * FROM "Annuaire" WHERE "uid_dyna" = ?', [key]);
};
const splitIdList = (v) => String(v || '').split(/[|,;\s]+/).map((x) => x.trim()).filter(Boolean);
let institutionRowIds = null;   // Etablissements rows of the institution itself (Employeur reference)
const institutionEmployerIds = async () => {
  if (institutionRowIds) return institutionRowIds;
  const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const rows = await gristSqlRows('SELECT id, "Employeur", "Libelle" FROM "Etablissements"', []);
  institutionRowIds = new Set(rows.filter((r) => [r.Employeur, r.Libelle].some((v) => norm(v) === norm(INSTANCE_INFO.label))).map((r) => r.id));
  return institutionRowIds;
};
/** The record's employment is over (end date passed, or every membership ended in the past). */
const recordEnded = (rows, todayIso) => rows.some((f) => isFuzzyDatePast(gristDateText(f.employment_end_date), todayIso))
  || (rows.length > 0 && rows.every((f) => isFuzzyDatePast(gristDateText(f.affiliation_end_date), todayIso)));
const gristDateText = (v) => (typeof v === 'number' && v ? new Date(v * 1000).toISOString().slice(0, 10) : String(v || '').trim());

app.get('/api/researchers/:key/suggestions', async (req, res) => {
  const access = req.session.user?.access;
  if (!hasAnyRight(access)) return res.status(403).json({ error: 'Forbidden' });
  const key = String(req.params.key || '');
  if (!AH_STORE.isValidKey(key)) return res.status(400).json({ error: 'Invalid record key' });
  let rows;
  try { rows = await annuaireRowsForKey(key); }
  catch (err) { console.error('[suggestions] Grist', err.message); return res.status(502).json({ error: 'Directory unreachable' }); }
  if (!rows.length) return res.status(404).json({ error: 'No Annuaire record for this key' });
  const { RULES } = require('./scripts/sync_tasks.cjs');
  const { isHorsRechercheEmployment } = require('./scripts/lib/align_common.cjs');
  const todayIso = new Date().toISOString().slice(0, 10);
  const f0 = rows[0];
  const pick = (col) => rows.map((f) => String(f[col] || '').trim()).find(Boolean) || '';
  const orcid = pick('ORCID').replace(/^https?:\/\/orcid\.org\//i, '').toUpperCase();
  const record = {
    key,
    orcid,
    idhal: pick('IdHAL') || pick('IdHAL_i'),
    scopus: [...new Set(rows.flatMap((f) => splitIdList(f.ID_SCOPUS)).filter((x) => /^\d+$/.test(x)))],
    openalex: [...new Set(rows.flatMap((f) => splitIdList(f.OpenAlex_ids)).filter((x) => /^A\d+$/i.test(x)))],
    employmentStart: rows.map((f) => gristDateText(f.employment_start_date)).filter(Boolean).sort()[0] || '',
    ended: recordEnded(rows, todayIso),
    horsRecherche: rows.every((f) => isHorsRechercheEmployment({ noResearchDuty: f.no_research_duty === true })),
    member: rows.some((f) => String(f.LABO || '').trim()),
  };
  // Employed by the institution: its Employeur reference, or no employer and an uid of the LDAP directory.
  try {
    const own = await institutionEmployerIds();
    record.employedHere = rows.some((f) => own.has(f.Employeur) || (!f.Employeur && !!f.uid_dyna && !String(f.uid_dyna).startsWith('ext_')));
  } catch { record.employedHere = false; }
  // Caches and career path still filed under a former key for a record without uid (g<row>, ext_ uid it lost: computed
  // before its key became the UUID of its person, scripts/lib/person_key.mjs): read under the current key until their
  // next run.
  const { entryOf } = require('./scripts/lib/person_key.mjs');
  const entryFor = (map) => rows.map((f) => entryOf(map, key, f.id, f.former_uid)).find((e) => e !== undefined);
  const cacheFor = (file) => { const e = entryFor(readAlignCache(file)); return e === undefined ? {} : { [key]: e }; };
  const orcidEntry = cacheFor('orcid_align_cache.json')[key];
  const orcidEmpty = !!(orcid && orcidEntry && orcidEntry.mode === 'verify' && orcidEntry.candidate?.emptyRecord
    && String(orcidEntry.candidate.orcid || orcidEntry.orcid || '').toUpperCase().includes(orcid));
  // Detection rules of « À traiter » applied to this person only (same code as the 5 a.m. job).
  const ctx = {
    annuaire: rows.map((f) => ({ id: f.id, key, fields: f })),
    hal: cacheFor('hal_align_cache.json'), idref: cacheFor('idref_align_cache.json'),
    scopus: cacheFor('scopus_align_cache.json'), orcid: cacheFor('orcid_align_cache.json'),
  };
  const ruleHit = (name) => { try { return RULES[name].detect(ctx)[0]?.description || null; } catch { return null; } };
  let tasks = [];
  try {
    tasks = await workServices.createTasksService(workPorts(req).tasks).ofUid(key);
  } catch { /* no task table yet: nothing hidden */ }
  const { suggestions, hidden } = SUGG.computeSuggestions({
    record, orcidEmpty,
    entry: AH_STORE.readEntry(AFFILIATION_HISTORY_DIR, key)
      || rows.map((f) => (isPersonUuidKey(key) ? AH_STORE.readEntry(AFFILIATION_HISTORY_DIR, `g${f.id}`) : null)).find(Boolean) || null,
    ruleHits: { hal_deux_idhal: ruleHit('hal_deux_idhal'), scopus_deux_ids: ruleHit('scopus_deux_ids') },
    tasks, institution: institutionForSuggestions(),
  });
  const canAct = !!access?.isSuperAdmin;
  res.json({
    suggestions: suggestions.map((sg) => (canAct ? sg : { ...sg, task: sg.task ? { statut: sg.task.statut } : null })),
    hidden,
    viewer: { self: !!f0.uid_dyna && req.session.user?.preferred_username === f0.uid_dyna, canAct },
  });
});

// « Create a task » (action: task) or « Hide » (action: dismiss, with a reason) — decision S2: both are
// tasks keyed `suggestion:<id>:<key>`; a hidden suggestion is an « abandonnee » task with its reason.
app.post('/api/researchers/:key/suggestions/:id/task', requireSuperAdmin, withTasks(async (req, res, tasks) => {
  const key = String(req.params.key || '');
  const id = String(req.params.id || '');
  if (!AH_STORE.isValidKey(key)) return res.status(400).json({ error: 'Invalid record key' });
  if (!Object.prototype.hasOwnProperty.call(SUGG.SUGGESTION_TASK_TYPES, id)) return res.status(400).json({ error: 'Unknown suggestion' });
  const dismiss = req.body?.action === 'dismiss';
  const rows = await annuaireRowsForKey(key);
  if (!rows.length) return res.status(404).json({ error: 'No Annuaire record for this key' });
  const f = rows[0];
  const author = taskAuthor(req);
  const nowIso = new Date().toISOString();
  const fields = tasksSchema.normalizeCreate({
    type: SUGG.SUGGESTION_TASK_TYPES[id] || 'autre',
    description: String(req.body?.description || '').slice(0, 4000),
    lien: `/?page=RESEARCHER_DETAIL&id=${encodeURIComponent(key)}`,
    chercheurRowId: f.id, uid_dyna: key, nom: `${String(f.Nom || '').toUpperCase()} ${f.Prenom || ''}`.trim(), labo: f.LABO || '',
  }, { author, nowIso, origine: `suggestion:${id}` });
  fields.cle = `suggestion:${id}:${key}`;
  const reason = String(req.body?.reason || '').trim().slice(0, 500);
  if (dismiss) Object.assign(fields, { statut: 'abandonnee', fait_par: author, fait_le: nowIso, resolution: reason || 'Suggestion masquée' });
  const events = [{ date: nowIso, auteur: author, action: 'creation', detail: `Suggestion « ${id} » de la fiche` }];
  if (dismiss) events.push({ date: nowIso, auteur: author, action: 'abandon', detail: reason || 'Suggestion masquée' });
  res.json({ task: await tasks.insert(fields, events) });
}));

// ── LDAP Structures sync ────────────────────────────────────────────────────
app.get('/api/sync-structures-ldap-trigger', requireEstablishmentScope, (req, res) => {
  const running = runningProgress(STRUCT_LDAP_PROGRESS_PATH);
  if (running) return res.status(409).json({ error: 'An LDAP structures synchronization is already running', progress: running });
  try {
    console.log('[Sync] Triggering LDAP structures sync...');
    startBackgroundRun('LDAP structures', STRUCT_LDAP_PROGRESS_PATH, {}, ['scripts/sync_structures_ldap.cjs', `--progress=${STRUCT_LDAP_PROGRESS_PATH}`]);
    res.json({ started: true });
  } catch (err) {
    console.error('[Sync Error]', err);
    res.status(500).json({ error: err.message });
  }
});
app.get('/api/sync-structures-ldap-progress', requireEstablishmentScope, (req, res) => {
  try {
    if (!fs.existsSync(STRUCT_LDAP_PROGRESS_PATH)) return res.json({ running: false });
    const p = JSON.parse(fs.readFileSync(STRUCT_LDAP_PROGRESS_PATH, 'utf8'));
    if (!p.running && !p.error && fs.existsSync('structures_ldap_cache.json')) {
      try { fs.copyFileSync('structures_ldap_cache.json', 'dist/structures_ldap_cache.json'); } catch (e) { /* noop */ }
    }
    res.json(p);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── IdRef alignment ──────────────────────────────────────────────────────────
// Searches/verifies IdRef identifiers on ABES. Long (thousands of HTTP calls) →
// run in the background; the UI tracks progress via /api/sync-idref-progress and then reads
// the static cache /idref_align_cache.json (copied into dist/ by the script).
const IDREF_PROGRESS_PATH = 'idref_align_progress.json';

// Background runs (IdRef, ORCID/HAL/OpenAlex, LDAP candidates) and their progress
// file. The server writes running:true before the spawn; if the child dies
// without ever rewriting the file (missing LDAP password, crash at startup)
// or if the container restarts mid-run, it stayed at running:true ⇒ permanent
// 409 (review of 2026-09-16, point 7). A file still « running » is therefore
// closed when the child exits (below) and at server startup (at the bottom).
const readProgress = (progressPath) => {
  try { return JSON.parse(fs.readFileSync(progressPath, 'utf8')) || null; } catch { return null; }
};
const runningProgress = (progressPath) => {
  const p = readProgress(progressPath);
  return p && p.running ? p : null;
};
const settleProgress = (progressPath, error) => {
  const p = readProgress(progressPath);
  if (!p || !p.running) return false;
  fs.writeFileSync(progressPath, JSON.stringify({ ...p, running: false, error, finishedAt: new Date().toISOString() }));
  return true;
};
/** Background runs in progress, by progress file — for the « Stop » button (lost on a server
 * restart: the run then goes on to its end). */
const runningChildren = new Map();
const startBackgroundRun = (label, progressPath, initial, args) => {
  fs.writeFileSync(progressPath, JSON.stringify({ running: true, total: 0, done: 0, ...initial, startedAt: new Date().toISOString() }));
  const child = spawn('node', args, { stdio: 'inherit' });
  runningChildren.set(progressPath, child);
  child.on('error', (err) => {
    console.error(`[Sync ${label}] spawn error`, err);
    settleProgress(progressPath, `Lancement impossible : ${err.message}`);
  });
  child.on('exit', (code, signal) => {
    if (runningChildren.get(progressPath) === child) runningChildren.delete(progressPath);
    const why = code === 0 ? 'Script terminé sans clore sa progression' : `Script interrompu (code ${code ?? signal})`;
    if (settleProgress(progressPath, why)) console.error(`[Sync ${label}] ${why}`);
  });
  child.unref();
  return child;
};
/**
 * Asks a background run to stop (SIGTERM): the alignment scripts finish the records in progress,
 * save their cache and close their progress with `stopped: true` (scripts/lib/align_common.cjs).
 * false when no run of this progress file was started by this server process.
 */
const stopBackgroundRun = (label, progressPath) => {
  const child = runningChildren.get(progressPath);
  if (!child || child.exitCode !== null) return false;
  console.log(`[Sync ${label}] stop requested`);
  child.kill('SIGTERM');
  return true;
};

// Groups of the alignment pages (« Personnel de recherche » / « Doctorants » / « Sans obligation de recherche » tabs) —
// same list as scripts/lib/align_common.cjs::ALIGN_GROUPS and lib/gristService.ts::AlignGroup.
const ALIGN_GROUPS = ['personnel', 'doctorants', 'hors_recherche'];

// The IdRef search and check open to a correspondent with the identifiers role like the other sources (alignRunScope
// below: one lab it follows, incremental only), the unified page's Qualinka search (mode=align) included. What is done
// in IdRef itself (create a record, add an ORCID…) stays with the central team (idref_* tasks).
app.get('/api/sync-idref-trigger', (req, res) => {
  const scope = alignRunScope(req, res);
  if (!scope) return;
  // 'align' = Qualinka prototype (disambiguation scoring); otherwise search/verify (sync_idref.cjs).
  const mode = ['verify', 'align'].includes(req.query.mode) ? req.query.mode : 'search';
  // `?labo=ACRONYM`: run restricted to one structure (`LABO` column) — lab by lab, much shorter
  // than a global run.
  const labo = String(req.query.labo || '').trim().slice(0, 120);
  // ?group=personnel|doctorants|hors_recherche: scopes the active tab of the IdRef alignment page —
  // « Doctorants » (TYPE_EMPLOI=DOCTORANT) and « Sans obligation de recherche » (the box of the record,
  // person.no_research_duty) are isolated low priorities;
  // « Personnel de recherche » = the rest. Incremental whatever the scope (decision D2 of 2026-09-30,
  // docs/domaines/alignements.md): ?force=1 to reprocess the cached records.
  const group = ALIGN_GROUPS.includes(req.query.group) ? req.query.group : '';
  const forced = req.query.force === '1' || req.query.force === 'true';
  if (!scope.all && (forced || (parseInt(req.query.limit, 10) || 0) > 0 || (parseInt(req.query.record, 10) || 0) > 0 || !scope.labOf(labo))) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  // Refuse if a run is already in progress (unreadable progress: start anyway)
  const running = runningProgress(IDREF_PROGRESS_PATH);
  if (running) return res.status(409).json({ error: 'An IdRef alignment is already running', progress: running });

  try {
    console.log(`[Sync] Triggering IdRef alignment (mode=${mode}${labo ? `, labo=${labo}` : ''}${group ? `, group=${group}` : ''})...`);
    // align prototype: processes ALL records without IdRef, but INCREMENTALLY (the script resumes
    // from its cache → only new/unprocessed records are queried on subsequent runs).
    // ?limit=N caps the number of NEW records in a run (tests); ?force=1 reprocesses everything.
    const alignArgs = ['scripts/sync_idref_qualinka.cjs', '--mode=search', '--neo4j', '--labos', `--progress=${IDREF_PROGRESS_PATH}`];
    const alignLimit = Math.max(0, parseInt(req.query.limit, 10) || 0);
    if (alignLimit > 0) alignArgs.push(`--limit=${alignLimit}`);
    if (forced) alignArgs.push('--force');
    // ?record=<Grist row>: one record, searched again from its drawer (lot 3 of the controlled search plan).
    const alignRecord = parseInt(req.query.record, 10) || 0;
    if (alignRecord > 0) alignArgs.push(`--record=${alignRecord}`);
    if (labo) alignArgs.push(`--labo=${labo}`);
    if (group) alignArgs.push(`--group=${group}`);
    const searchArgs = ['scripts/sync_idref.cjs', `--mode=${mode}`];
    if (labo) searchArgs.push(`--labo=${labo}`);
    if (group) searchArgs.push(`--group=${group}`);
    startBackgroundRun('IdRef', IDREF_PROGRESS_PATH, { mode, labo: labo || undefined, group: group || undefined },
      mode === 'align' ? alignArgs : searchArgs);
    res.json({ started: true, mode, labo: labo || undefined, group: group || undefined });
  } catch (err) {
    console.error('[Sync IdRef Error]', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/sync-idref-stop', (req, res) => {
  const scope = alignRunScope(req, res);
  if (!scope) return;
  if (!scope.all && !scope.labOf(String(readProgress(IDREF_PROGRESS_PATH)?.labo || ''))) return res.status(404).json({ error: 'No alignment running' });
  if (!stopBackgroundRun('IdRef', IDREF_PROGRESS_PATH)) return res.status(404).json({ error: 'No alignment running' });
  res.json({ stopping: true });
});

app.get('/api/sync-idref-progress', (req, res) => {
  const scope = alignRunScope(req, res);
  if (!scope) return;
  try {
    if (!fs.existsSync(IDREF_PROGRESS_PATH)) return res.json({ running: false, total: 0, done: 0 });
    res.json(progressFor(scope, JSON.parse(fs.readFileSync(IDREF_PROGRESS_PATH, 'utf8'))));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── ORCID / HAL / OpenAlex / Scopus alignments (scripts/sync_orcid.cjs, sync_hal.cjs, sync_openalex.cjs, sync_scopus.cjs — base scripts/lib/align_common.cjs) ──
// Same contract as IdRef: background run, progress in <source>_align_progress.json,
// cache <source>_align_cache.json served from the app root (see static routes below), suggestions
// pushed to the Grist tables Alignement_ORCID / Alignement_HAL / Alignement_OpenAlex / Alignement_Scopus.
// mode=push = re-pushes the cache without API calls (« Envoyer en revue Grist » button). See
// docs/domaines/alignements.md.
/**
 * Who may launch, follow and stop the alignment runs (decision D5 of « Mon suivi »): the institution right, anything; a
 * correspondent with the identifiers role, the IdRef / ORCID / HAL / OpenAlex / Scopus searches and checks of one lab it follows,
 * incremental only (no --force, --limit, --record or push), one run at a time per source (409 below). Answers
 * { all: true }, or { labOf(labo) → the lab as given when it is followed, else null }; null after a 403.
 */
const alignRunScope = (req, res) => {
  const access = req.session.user?.access;
  if (access?.allSlugs) return { all: true };
  const labs = CAPABILITIES.HAS_FOLLOW_UP ? followedLabsOf(access, 'identifiers', normalizeAcronym) : new Set();
  if (!labs.size) { res.status(403).json({ error: 'Forbidden' }); return null; }
  return { all: false, labOf: (labo) => (labo && labs.has(normalizeAcronym(labo)) ? labo : null) };
};
/** Progress of a run as a correspondent may see it: the whole of a run on one of its labs, otherwise only that one runs. */
const progressFor = (scope, progress) => (scope.all || scope.labOf(String(progress?.labo || ''))
  ? progress : { running: !!progress?.running, total: 0, done: 0 });
const ALIGN_SOURCES = {
  orcid: { script: 'scripts/sync_orcid.cjs', progress: 'orcid_align_progress.json', label: 'ORCID' },
  hal: { script: 'scripts/sync_hal.cjs', progress: 'hal_align_progress.json', label: 'HAL' },
  openalex: { script: 'scripts/sync_openalex.cjs', progress: 'openalex_align_progress.json', label: 'OpenAlex' },
  scopus: { script: 'scripts/sync_scopus.cjs', progress: 'scopus_align_progress.json', label: 'Scopus' },
};
app.get('/api/align/:source/trigger', (req, res) => {
  const scope = alignRunScope(req, res);
  if (!scope) return;
  const src = ALIGN_SOURCES[req.params.source];
  if (!src) return res.status(404).json({ error: `Unknown alignment source: ${req.params.source}` });
  const mode = ['search', 'verify', 'push'].includes(req.query.mode) ? req.query.mode : 'search';
  const labo = String(req.query.labo || '').trim().slice(0, 120);
  const group = ALIGN_GROUPS.includes(req.query.group) ? req.query.group : '';
  const limit = Math.max(0, parseInt(req.query.limit, 10) || 0);
  // Incremental by default, lab and secondary groups included (decision D2 of 2026-09-30).
  const force = req.query.force === '1' || req.query.force === 'true';
  // ?record=<Grist row>: one record, searched again from its drawer (lot 3 of the controlled search plan).
  const record = parseInt(req.query.record, 10) || 0;
  if (!scope.all && (mode === 'push' || force || limit > 0 || record > 0 || !scope.labOf(labo))) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const running = runningProgress(src.progress);
  if (running) return res.status(409).json({ error: `Alignment already running: ${src.label}`, progress: running });
  try {
    console.log(`[Sync] Triggering ${src.label} alignment (mode=${mode}${labo ? `, labo=${labo}` : ''}${group ? `, group=${group}` : ''})...`);
    const args = [src.script, `--mode=${mode}`];
    if (labo) args.push(`--labo=${labo}`);
    if (group) args.push(`--group=${group}`);
    if (limit > 0) args.push(`--limit=${limit}`);
    if (force) args.push('--force');
    if (record > 0) args.push(`--record=${record}`);
    startBackgroundRun(src.label, src.progress, { mode, labo: labo || undefined, group: group || undefined, record: record || undefined }, args);
    res.json({ started: true, source: req.params.source, mode, labo: labo || undefined, group: group || undefined });
  } catch (err) {
    console.error(`[Sync ${src.label} Error]`, err);
    res.status(500).json({ error: err.message });
  }
});
// Launch window of the unified alignment page (docs/domaines/alignements.md):
// per source, records of the scope lacking (search) or carrying (verify) the identifier, of which
// never processed; cost per record; for Scopus, the Elsevier calls the alignment may still spend this
// week (key 1 keeps its share for the SoVisu+ harvester). Same selection as the scripts
// (scripts/lib/align_targets.cjs). The Annuaire read is kept one minute (window reopened, scope changed).
const alignTargets = require('./scripts/lib/align_targets.cjs');
const alignEstimate = require('./scripts/lib/align_estimate.cjs');
let estimateAnnuaire = { at: 0, rows: null };
app.get('/api/align/estimate', async (req, res) => {
  const scope = alignRunScope(req, res);
  if (!scope) return;
  const mode = req.query.mode === 'verify' ? 'verify' : 'search';
  const labo = String(req.query.labo || '').trim().toUpperCase().slice(0, 120);
  if (!scope.all && !scope.labOf(labo)) return res.status(403).json({ error: 'Forbidden' });
  const group = ALIGN_GROUPS.includes(req.query.group) ? req.query.group : '';
  try {
    if (!estimateAnnuaire.rows || Date.now() - estimateAnnuaire.at > 60000) {
      estimateAnnuaire = { at: Date.now(), rows: await require('./scripts/lib/align_common.cjs').fetchAnnuaire() };
    }
    const sources = {};
    for (const [src, spec] of Object.entries(alignTargets.TARGET_SOURCES)) {
      if (!spec.modes.includes(mode)) continue;
      const cache = readProgress(spec.cachePath) || {};
      const sel = alignTargets.selectTargets(src, estimateAnnuaire.rows, cache, { mode, labo, group });
      sources[src] = { eligible: sel.eligible.length, pending: sel.pending.length, unit: alignEstimate.ALIGN_COST[src][mode] || {} };
    }
    const keyCount = [process.env.SCOPUS_API_KEY, process.env.SCOPUS_API_KEY_2].filter((k) => String(k || '').trim()).length;
    // Same share as scripts/sync_scopus.cjs (SCOPUS_KEY1_RESERVE, 30 % by default).
    const reserve1 = Math.min(0.9, Math.max(0, parseFloat(process.env.SCOPUS_KEY1_RESERVE ?? '0.3') || 0));
    const budget = alignEstimate.scopusBudget({
      snapshots: [readProgress(ALIGN_SOURCES.scopus.progress), AH_STORE.readProgress(AFFILIATION_HISTORY_DIR)],
      keyCount, reserve1,
    });
    const affordable = alignEstimate.affordable(budget, mode);
    res.json({ mode, labo, group, sources, scopus: { ...budget, affordable: Number.isFinite(affordable) ? affordable : null } });
  } catch (e) {
    console.error('[align] estimate failed', e);
    res.status(500).json({ error: e.message });
  }
});

// « Stop » button of the unified alignment page (docs/domaines/alignements.md).
app.post('/api/align/:source/stop', (req, res) => {
  const scope = alignRunScope(req, res);
  if (!scope) return;
  const src = ALIGN_SOURCES[req.params.source];
  if (!src) return res.status(404).json({ error: `Unknown alignment source: ${req.params.source}` });
  // A correspondent stops a run on one of its labs only.
  if (!scope.all && !scope.labOf(String(readProgress(src.progress)?.labo || ''))) return res.status(404).json({ error: 'No alignment running' });
  if (!stopBackgroundRun(src.label, src.progress)) return res.status(404).json({ error: 'No alignment running' });
  res.json({ stopping: true });
});

app.get('/api/align/:source/progress', (req, res) => {
  const scope = alignRunScope(req, res);
  if (!scope) return;
  const src = ALIGN_SOURCES[req.params.source];
  if (!src) return res.status(404).json({ error: `Unknown alignment source: ${req.params.source}` });
  try {
    if (!fs.existsSync(src.progress)) return res.json({ running: false, total: 0, done: 0 });
    res.json(progressFor(scope, JSON.parse(fs.readFileSync(src.progress, 'utf8'))));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Structure identifiers alignment (scripts/align_structures.ts → scripts/.build/align_structures.cjs) ────────────
// Same contract as the people alignments: background run, progress in structures_align_progress.json, « Stop » = SIGTERM.
// The results go to PostgreSQL (structure_alignment_candidate), read by /api/v1/structures/alignment —
// docs/domaines/saas.md.
const STRUCTURES_ALIGN_PROGRESS_PATH = 'structures_align_progress.json';
app.get('/api/structures-align/trigger', requireEstablishmentScope, (req, res) => {
  const mode = req.query.mode === 'verify' ? 'verify' : 'search';
  const types = String(req.query.types || '').split(',').map((t) => t.trim()).filter((t) => /^[a-z_]+$/.test(t)).join(',');
  const only = String(req.query.only || '').split(',').map((t) => t.trim()).filter((t) => /^[A-Za-z0-9_.-]{1,64}$/.test(t)).join(',');
  const force = req.query.force === '1' || req.query.force === 'true';
  const limit = Math.max(0, parseInt(req.query.limit, 10) || 0);
  const running = runningProgress(STRUCTURES_ALIGN_PROGRESS_PATH);
  if (running) return res.status(409).json({ error: 'Structure alignment already running', progress: running });
  try {
    console.log(`[Sync] Triggering structure alignment (mode=${mode}${types ? `, types=${types}` : ''}${only ? `, only=${only}` : ''})...`);
    const args = ['scripts/.build/align_structures.cjs', `--mode=${mode}`, `--progress=${STRUCTURES_ALIGN_PROGRESS_PATH}`];
    if (types) args.push(`--types=${types}`);
    if (only) args.push(`--only=${only}`);
    if (force) args.push('--force');
    if (limit > 0) args.push(`--limit=${limit}`);
    startBackgroundRun('Structures', STRUCTURES_ALIGN_PROGRESS_PATH, { mode, types: types || undefined, only: only || undefined }, args);
    res.json({ started: true, mode, types: types || undefined, only: only || undefined });
  } catch (err) {
    console.error('[Sync Structures Error]', err);
    res.status(500).json({ error: err.message });
  }
});
app.post('/api/structures-align/stop', requireEstablishmentScope, (req, res) => {
  if (!stopBackgroundRun('Structures', STRUCTURES_ALIGN_PROGRESS_PATH)) return res.status(404).json({ error: 'No alignment running' });
  res.json({ stopping: true });
});
app.get('/api/structures-align/progress', requireEstablishmentScope, (req, res) => {
  try {
    if (!fs.existsSync(STRUCTURES_ALIGN_PROGRESS_PATH)) return res.json({ running: false, total: 0, done: 0 });
    res.json(JSON.parse(fs.readFileSync(STRUCTURES_ALIGN_PROGRESS_PATH, 'utf8')));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── LDAP candidate search (affiliation of records without uid) ──────────────
// Matches Annuaire records without uid_dyna to LDAP staff by email, and
// writes a cache of proposals (Grist read-only). Tracked via
// /api/sync-ldap-candidates-progress, cache served statically.
const LDAP_CAND_PROGRESS_PATH = 'ldap_candidates_progress.json';

app.get('/api/sync-ldap-candidates-trigger', requireEstablishmentScope, (req, res) => {
  const running = runningProgress(LDAP_CAND_PROGRESS_PATH);
  if (running) return res.status(409).json({ error: 'An LDAP search is already running', progress: running });

  try {
    console.log('[Sync] Triggering LDAP candidate search...');
    startBackgroundRun('LDAP cand', LDAP_CAND_PROGRESS_PATH, { matched: 0 }, ['scripts/sync_ldap_candidates.cjs']);
    res.json({ started: true });
  } catch (err) {
    console.error('[Sync LDAP cand Error]', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/sync-ldap-candidates-progress', requireEstablishmentScope, (req, res) => {
  try {
    if (!fs.existsSync(LDAP_CAND_PROGRESS_PATH)) return res.json({ running: false, total: 0, done: 0, matched: 0 });
    res.json(JSON.parse(fs.readFileSync(LDAP_CAND_PROGRESS_PATH, 'utf8')));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// uid_dyna of the directory rows of the given labs (LABO anchors), from Grist; one read per 5 minutes.
let labUidsCache = { at: 0, rows: null };
const labUidsOf = async (anchors) => {
  if (!anchors.length) return new Set();
  if (!labUidsCache.rows || Date.now() - labUidsCache.at > 5 * 60 * 1000) {
    labUidsCache = { at: Date.now(), rows: await tables().sql('SELECT uid_dyna AS uid, LABO AS labo FROM Annuaire', []) };
  }
  const anchorOf = (v) => normalizeAcronym(String(v || ''));   // lab of an Annuaire row (LABO), as the API scope
  return new Set(labUidsCache.rows.filter((x) => x.uid && anchors.includes(anchorOf(x.labo))).map((x) => String(x.uid)));
};
/** Entries of an object keyed by uid, restricted to the given uids. Pure. */
const pickKeys = (obj, keys) => Object.fromEntries(Object.entries(obj || {}).filter(([k]) => keys.has(k)));

// ── Static + SPA fallback ──────────────────────────────────────────────────
// Caches produced by the scripts (LDAP, IdRef, Qualinka, structures): served from the app
// root (bind-mounted files, see druid.yaml) and not from dist/ — after an image rebuild,
// dist/ starts empty again and the UI showed « 0 à renseigner » until the next run
// (see the 2026-09-09 incident). Fallback on dist/ if the root file does not exist.
// Access (docs/exploitation/deploiement.md): these files hold personal data of the whole university
// (the LDAP cache: birth date, grade, status of ~16,000 staff). The institution right gets them whole; a lab right
// only gets the LDAP statuses of the people of its labs (the staff list needs them), nothing else.
for (const cacheFile of ['ldap_status_cache.json', 'ldap_candidates_cache.json', 'structures_ldap_cache.json', 'idref_align_cache.json', 'idref_align_qualinka_cache.json', 'orcid_align_cache.json', 'hal_align_cache.json', 'openalex_align_cache.json', 'scopus_align_cache.json']) {
  app.get(`/${cacheFile}`, async (req, res) => {
    const access = req.session.user?.access;
    const full = !!access?.allSlugs;
    if (!full && cacheFile !== 'ldap_status_cache.json') return res.status(403).json({ error: 'Forbidden' });
    const root = path.join(__dirname, cacheFile);
    const dist = path.join(__dirname, 'dist', cacheFile);
    const file = (fs.existsSync(root) && fs.statSync(root).size > 0) ? root : (fs.existsSync(dist) ? dist : null);
    if (!file) return res.status(404).json({ error: `No run yet: ${cacheFile} missing` });
    res.set('Cache-Control', 'no-store');
    if (full) return res.sendFile(file);
    try {
      const uids = await labUidsOf(access?.labAnchors || []);
      res.json(pickKeys(JSON.parse(fs.readFileSync(file, 'utf8')), uids));
    } catch (err) {
      console.error('[Cache] lab-scoped LDAP cache:', err.message);
      res.status(502).json({ error: 'Scope check failed' });
    }
  });
}
// Voice input through Whisper in the browser (lib/voice/whisperSpeech.ts): the models and the WebAssembly runtime,
// downloaded once by scripts/voice/fetch_voice_models.cjs, served only when HAS_VOICE is on. A missing file answers 404,
// never the application page.
const VOICE_MODELS_DIR = path.resolve(process.env.VOICE_MODELS_DIR || path.join(__dirname, 'voice-models'));
app.use('/voice-models', CAPABILITIES.HAS_VOICE && fs.existsSync(VOICE_MODELS_DIR)
  ? express.static(VOICE_MODELS_DIR, {
    maxAge: '30d',
    fallthrough: false,
    setHeaders: (res, file) => { if (path.basename(file) === 'manifest.json') res.set('Cache-Control', 'no-cache'); },
  })
  : (req, res) => res.sendStatus(404));
// Phonemes of an answer read aloud by the Piper voice (lib/voice/piperSpeech.ts): the browser cannot run espeak-ng,
// whose phonemes the voices were trained on; it turns them into sound on the device. The text, an answer this server
// already relayed, is neither kept nor logged. Answers 400 on a bad request, 503 without espeak-ng.
const voicePhonemes = require('./scripts/lib/voice_phonemes.cjs');
const voicePhonemesAllowed = pageChat.createRateLimiter({ limit: 60 });
app.post('/api/voice/phonemes', async (req, res) => {
  if (!CAPABILITIES.HAS_VOICE) return res.sendStatus(404);
  if (!voicePhonemesAllowed(req.session?.user?.preferred_username || 'anonymous')) return res.sendStatus(429);
  const parsed = voicePhonemes.parsePhonemesRequest(req.body);
  if (parsed.error) return res.sendStatus(400);
  try {
    res.json({ sentences: await voicePhonemes.phonemize(parsed.value) });
  } catch (err) {
    console.error(`[Voice] phonemes: ${err.message}`);
    res.sendStatus(503);
  }
});
app.use(express.static(path.join(__dirname, 'dist')));

app.get('/{*splat}', (req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

// Error handler — always return JSON (catches 413 PayloadTooLarge, etc.)
app.use((err, req, res, _next) => {
  const status = err.status || err.statusCode || 500;
  console.error(`[Error] ${status} ${err.message}`);
  res.status(status).json({ error: err.message || 'Internal server error' });
});

// Loaded by `node server.cjs`: listens. Loaded by require() (tests): exposes
// the app and the guards/helpers tested by scripts/tests/*.cjs without opening a port.
if (require.main === module) {
  // Runs interrupted by a restart (the child dies with the container): their
  // progress file, left at running:true, would block any new run (409).
  for (const f of [IDREF_PROGRESS_PATH, LDAP_CAND_PROGRESS_PATH, LDAP_PROGRESS_PATH, STRUCT_LDAP_PROGRESS_PATH, STRUCTURES_ALIGN_PROGRESS_PATH, ...Object.values(ALIGN_SOURCES).map((s) => s.progress)]) {
    if (settleProgress(f, 'Interrompu par un redémarrage du serveur')) console.warn(`[Sync] ${f}: run interrupted, file closed`);
  }
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Druid ${BUILD_INFO.version} (${BUILD_INFO.sha || 'unknown commit'}, built ${BUILD_INFO.builtAt}) `
      + `running on http://0.0.0.0:${PORT} — environment: ${DRUID_ENV}`);
  });

  // Log files reopened after a rotation by the host (logrotate postrotate: docker kill -s HUP <container>).
  process.on('SIGHUP', () => activity.reopen());

  // No WebSocket is served (the Streamlit /dashboard upgrade went away
  // with the native ETL console): every upgrade is refused.
  server.on('upgrade', (req, socket) => socket.destroy());
}

module.exports = {
  app, activity, restrictToAdmins, pickKeys, rejectCrossSite, canAccessSlug, safeReturnTo, csvEscape, runningProgress, settleProgress, startBackgroundRun,
  buildPeopleCsv, buildStructuresCsv, gristCell, countCsvRecords, normalizeFuzzyDate, fuzzyDateBound, isFuzzyDatePast,
  CAPABILITIES, resolveAnnuaireLabs, resolveAuthorMentions, useServerStorage, addFollowedLabs,
};
