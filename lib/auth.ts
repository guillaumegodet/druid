import { normalizeAcronym } from './normalize';
import { purgeStoredDirectory } from './directoryStorage';
import { installReadOnlyFetchGuard } from './readOnly';
import { installSessionExpiryGuard } from './sessionGuard';
import { setInstanceInfo, type InstanceInfo } from './instanceRuntime';

/** Scope resolved server-side from the `groups` claim of the Keycloak token
 * (group tree institution > lab > role, see server.cjs parseDruidAccess)
 * — 'all' for an institution-level right. */
interface DruidAccess {
  isSuperAdmin: boolean;
  /** Cross-cutting `media_admin` role (communications officer): manages the
   * media monitoring sources, without the other super admin rights. */
  isMediaAdmin: boolean;
  /** Generic lab right (`/NantesUniversite/labo_viewer`): scope derived from the
   * user's Annuaire record at login (server.cjs resolveAnnuaireLabs). */
  isLabViewer: boolean;
  /** LABO acronyms found in the Annuaire for this account (generic lab right). */
  annuaireLabs: string[];
  allowedSlugs: 'all' | string[];
  /** Follow-up portfolio (« Mon suivi »): labs a super admin named the person on, with their roles there. Their labs
   * are in allowedSlugs. Absent where the instance has no portfolio (HAS_FOLLOW_UP). */
  follows?: { structureId: number; lab: string; name: string | null; roles: ('management' | 'identifiers')[] }[];
  /** « Mon suivi » shows the labs of `follows` even with an institution right: the anonymous visitor of the public demo
   * (functions/api/me.js), who reads every lab but follows a few, as a correspondent. Absent elsewhere. */
  followUpPortfolio?: boolean;
}

/** Capabilities derived from the config present on the instance (see
 * docs/decisions/0013-configuration-par-instance-json.md) — replace the former
 * single flag `VITE_HIDE_NANTES_FEATURES` (Centrale/Cloudflare) with one flag
 * per integration, computed server-side (server.cjs / functions/api/me.js)
 * from the environment variables/secrets actually configured. */
interface DruidCapabilities {
  /** Directory sync from the university LDAP. */
  HAS_LDAP: boolean;
  /** Administration section → « Gestion des droits » tab (Keycloak admin API). */
  HAS_KEYCLOAK_ADMIN: boolean;
  /** ETL console (druid-etl-api) and Python dataviz served by the server
   * (e.g. /api/structures-hierarchy.html) — unavailable on Cloudflare Functions. */
  HAS_ETL_API: boolean;
  /** Chat widget backed by Pipelines/ILAAS (CRISalid assistant). */
  HAS_PIPELINES_CHAT: boolean;
  /** « Aide Druid » tab of the assistant: answers from the help centre pages through ILAAS
   * (/api/help-chat, help/README.md). */
  HAS_HELP_CHAT: boolean;
  /** « Cette page » mode of the assistant: it acts on the screen on display (/api/page-chat, ILAAS with tool
   * calls; components/chat/PageChat.tsx). */
  HAS_PAGE_CHAT: boolean;
  /** Microphone of the « Cette page » mode: speech transcribed on the device (lib/voice/), VOICE=on. */
  HAS_VOICE: boolean;
  /** Export to the SoVisu+/cdb directory bridge (structures.csv, people.csv). */
  HAS_SOVISU_EXPORT: boolean;
  /** The server runtime can start long-running child scripts
   * (e.g. sync_idref.cjs triggered from /api/sync-idref-trigger) — true on
   * server.cjs/Docker, false on Cloudflare Pages Functions (no child_process). */
  HAS_SERVER_JOBS: boolean;
  /** Benchmark module (external collaboration) — not merged yet (lot 3 of the plan). */
  HAS_BENCHMARK: boolean;
  /** Inter-lab mode of the « Réseau » tab: /api/network of server.cjs, fed by the network.json of
   * druid-biblio (docs/domaines/binomes-reseau.md) — false on Cloudflare. */
  HAS_NETWORK_API: boolean;
  /** IdRef alignment enriched by the Neo4j context (scripts/sync_idref_qualinka.cjs,
   * `align` mode of /api/sync-idref-trigger) — without it, IdRef alignment remains available
   * through the generic Solr pipeline (scripts/sync_idref.cjs, search/verify modes). */
  HAS_QUALINKA: boolean;
  /** Presence derived from the sources and membership confirmation (« Presence » column of the list, filters,
   * confirmation panel of the record, import of a reliable list). False for an instance that only enters its internal
   * researchers (Centrale). */
  HAS_PRESENCE: boolean;
  /** « À traiter › Tâches » tab, « Report a correction » button
   * (docs/domaines/taches-doublons.md): /api/tasks routes of server.cjs — false on Cloudflare. */
  HAS_TASKS: boolean;
  /** « Calls for proposals » tab and its administration (docs/domaines/appels-financement.md): server.cjs — false on
   * Cloudflare. */
  HAS_CALLS: boolean;
  /** « My project » assistant of the calls (docs/domaines/appels-financement.md): PostgreSQL storage, a language model
   * (ILAAS_*) and an embedding service (EMBEDDING_API_*) on server.cjs — false elsewhere. */
  HAS_CALLS_CHAT: boolean;
  /** Identifiers of the structures and their alignment (« Structures » tab of the alignment page, « Identifiers »
   * tab of the structure record; docs/domaines/saas.md): PostgreSQL storage, every runtime. */
  HAS_STRUCTURE_IDS: boolean;
  /** Order of the sources of the fields merged by source (Administration › Record sources;
   * docs/decisions/0010-provenance-par-champ.md): PostgreSQL storage, every runtime. */
  HAS_FIELD_SOURCES: boolean;
  /** « Delete the record » on the record of a researcher (institution right), restorable from the merge log:
   * PostgreSQL storage, every runtime. */
  HAS_RECORD_DELETE: boolean;
  /** Follow-up portfolio of the « Mon suivi » page (Administration › Access rights › Lab follow-up): the lab_follower
   * table and the login of server.cjs — false on Cloudflare. */
  HAS_FOLLOW_UP: boolean;
  /** Public read-only instance (demo on Cloudflare, docs/decisions/0005-depot-public-et-garde.md):
   * the Grist proxy refuses every write and the UI hides editing. Unlike the HAS_* flags it
   * removes features; false everywhere except where READ_ONLY=true is configured. */
  READ_ONLY: boolean;
}

interface UserInfo {
  name: string;
  email: string;
  preferred_username: string;
  roles: string[];
  access: DruidAccess;
  capabilities: DruidCapabilities;
  /** Settings of the instance (lib/instanceRuntime.ts, plan-architecture-multi-instances lot 6 a). */
  instance?: InstanceInfo;
  /** Deployment environment (server DRUID_ENV): `production`, `test`… Absent on Cloudflare = production. */
  environment?: string;
  /** `session` when the server authenticates by session cookie (server.cjs, tenant of a control plane). */
  auth?: 'session';
  /** Tenant of a multi-tenant deployment (functions/api/me.js, docs/domaines/saas.md): plan and
   * seats shown by the « My establishment » page; absent elsewhere. */
  tenant?: TenantInfo;
  /** Session opened by the DirlaData console as this member (docs/domaines/saas.md). */
  impersonatedBy?: string | null;
}

interface TenantInfo {
  slug: string;
  status: 'provisioning' | 'active' | 'suspended' | 'deleted';
  plan: { code: string; label: string; seats: number | null; historyYears: number | null; refresh: string; features: Record<string, unknown> } | null;
  members: number;
  mailDomains: string[];
  /** Role of the member (absent before lot 6 a-3). */
  role?: 'owner' | 'admin' | 'viewer' | 'lab' | null;
  /** Planned deletion (lot 6 a-3): the tenant is suspended until then. */
  deleteAfter?: string | null;
}

const EMPTY_ACCESS: DruidAccess = { isSuperAdmin: false, isMediaAdmin: false, isLabViewer: false, annuaireLabs: [], allowedSlugs: [] };
const EMPTY_CAPABILITIES: DruidCapabilities = {
  HAS_LDAP: false,
  HAS_KEYCLOAK_ADMIN: false,
  HAS_ETL_API: false,
  HAS_PIPELINES_CHAT: false,
  HAS_HELP_CHAT: false,
  HAS_PAGE_CHAT: false,
  HAS_VOICE: false,
  HAS_SOVISU_EXPORT: false,
  HAS_SERVER_JOBS: false,
  HAS_BENCHMARK: false,
  HAS_NETWORK_API: false,
  HAS_QUALINKA: false,
  HAS_PRESENCE: false,
  HAS_TASKS: false,
  HAS_CALLS: false,
  HAS_CALLS_CHAT: false,
  HAS_STRUCTURE_IDS: false,
  HAS_FIELD_SOURCES: false,
  HAS_RECORD_DELETE: false,
  HAS_FOLLOW_UP: false,
  READ_ONLY: false,
};

let _userInfo: UserInfo | null = null;

/** Deployment shared by several instances (plan-architecture-multi-instances lot 6 b): /api/me answers 404
 * for a host that no instance declares. A redirection to /auth/login would loop, so the page says it
 * (plain text, before the language catalog is loaded). */
const showUnknownInstance = (): void => {
  const root = document.getElementById('root') ?? document.body;
  const p = document.createElement('p');
  p.style.cssText = 'font-family:sans-serif;max-width:40rem;margin:4rem auto;padding:0 1rem;line-height:1.5';
  p.textContent = `Aucune instance Druid n'est déclarée pour ${window.location.hostname}. — No Druid instance is declared for this address.`;
  root.replaceChildren(p);
};

/** Back to the login, then to the current page (server-side `?next=`). `replace`: the dead page
 *  leaves no history entry, so the back button never lands on the OAuth callback. */
export const redirectToLogin = (): void => {
  window.location.replace(`/auth/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
};

export const initKeycloak = (onAuthenticated: () => void): void => {
  fetch('/api/me')
    .then((res) => {
      if (res.status === 404) {
        showUnknownInstance();
        return null;
      }
      if (!res.ok) {
        redirectToLogin();
        return null;
      }
      return res.json() as Promise<UserInfo>;
    })
    .then((data) => {
      if (data) {
        _userInfo = data;
        setInstanceInfo(data.instance);
        // Read-only instance: reject every write before it leaves the browser (lib/readOnly.ts).
        if (data.capabilities?.READ_ONLY) installReadOnlyFetchGuard();
        // Server session lost (deployment, expiry): every /api/… 401 sends the tab back to the login.
        if (data.auth === 'session') installSessionExpiryGuard(redirectToLogin);
        onAuthenticated();
      }
    })
    .catch(() => {
      redirectToLogin();
    });
};

/** Deployment environment of the server (docs/exploitation/deploiement.md):
 *  anything but `production` shows the environment banner. */
export const getEnvironment = (): string => _userInfo?.environment || 'production';

export const isProductionEnvironment = (): boolean => getEnvironment() === 'production';

export const getRoles = (): string[] => _userInfo?.roles ?? [];

/** Tenant of the current deployment (null outside a control plane). */
export const getTenantInfo = (): TenantInfo | null => _userInfo?.tenant ?? null;
/** Console user who opened this session as the member (impersonation), or null. */
export const getImpersonator = (): string | null => _userInfo?.impersonatedBy ?? null;

/** Feature locked by the plan of the tenant (`plan.features.locked`, e.g. `reports`, `media`): the front shows the
 * entry with its upgrade note instead of hiding it. Never locked outside a tenant. */
export const isLockedByPlan = (feature: string): boolean => {
  const locked = getTenantInfo()?.plan?.features?.locked;
  return Array.isArray(locked) && locked.includes(feature);
};

export const hasRole = (role: string): boolean => getRoles().includes(role);

export const getUserInfo = (): UserInfo => _userInfo ?? {
  name: '',
  email: '',
  preferred_username: '',
  roles: [],
  access: EMPTY_ACCESS,
  capabilities: EMPTY_CAPABILITIES,
};

/** Capability of the current instance (independent of the user's rights,
 * see DruidCapabilities) — replaces the `import.meta.env.VITE_HIDE_NANTES_FEATURES` checks. */
export const hasCapability = (flag: keyof DruidCapabilities): boolean =>
  _userInfo?.capabilities?.[flag] ?? false;

/** False on a read-only instance (READ_ONLY capability, public demo): the edit entry points
 * (save, create, merge, validate…) are hidden. */
export const canWrite = (): boolean => !hasCapability('READ_ONLY');

/** Super admin: full access + « Gestion des droits » tab. */
export const isSuperAdmin = (): boolean => _userInfo?.access.isSuperAdmin ?? false;

/** media_admin role (communications officer): access to the media monitoring
 * Sources page, without the other super admin rights. */
const isMediaAdmin = (): boolean => _userInfo?.access.isMediaAdmin ?? false;

/** Right to manage the media monitoring sources (Sources page). */
const canAdminMediaSources = (): boolean => isSuperAdmin() || isMediaAdmin();

/** Tabs of the Administration section available to the user (display order). */
export type AdminTab = 'establishment' | 'console' | 'rights' | 'media' | 'institutions' | 'calls' | 'sources';
export const adminTabsFor = (): AdminTab[] => {
  const tabs: AdminTab[] = [];
  // « My institution » of a tenant (docs/domaines/saas.md): the owners manage it, the
  // admins read it.
  // A suspended tenant gives nobody the admin role, but its owners still export their data or cancel its deletion there.
  const tenant = getTenantInfo();
  if (tenant && (isSuperAdmin() || getRoles().includes('admin') || tenant.role === 'owner' || tenant.role === 'admin')) tabs.push('establishment');
  // console/rights assume a server (ETL relay, Keycloak admin API): absent on
  // Cloudflare Functions (Centrale) → tab removed rather than crashing on data that never
  // arrives (merge of the Centrale fork, 2026-09-18).
  if (getRoles().includes('admin') && hasCapability('HAS_ETL_API')) tabs.push('console');
  // Keycloak groups (read-only) and the follow-up portfolio of the « Mon suivi » page.
  if (isSuperAdmin() && (hasCapability('HAS_KEYCLOAK_ADMIN') || hasCapability('HAS_FOLLOW_UP'))) tabs.push('rights');
  if (canAdminMediaSources()) tabs.push('media');           // media monitoring sources
  if (canUseEstablishmentTools() && canWrite()) tabs.push('institutions');   // employing institutions (dropdown of the record form)
  if (canUseEstablishmentTools() && hasCapability('HAS_CALLS')) tabs.push('calls');
  // Order of the sources of the record fields (docs/decisions/0010-provenance-par-champ.md).
  if (canUseEstablishmentTools() && canWrite() && hasCapability('HAS_FIELD_SOURCES')) tabs.push('sources');   // programmes of the calls for proposals and their collections
  return tabs;
};
/** The « Administration » entry of the bar is visible as soon as one tab is available. */
export const canSeeAdmin = (): boolean => adminTabsFor().length > 0;

/** Generic lab right (lab derived from the Annuaire): for the welcome message. */
export const isLabViewer = (): boolean => _userInfo?.access.isLabViewer ?? false;

/** Institution-level right (or super admin): sees everything, unfiltered. */
export const hasFullAccess = (): boolean => _userInfo?.access.allowedSlugs === 'all';

/**
 * "Institution" tools: Structures tab, alignment tools (IdRef, ORCID, HAL,
 * OpenAlex, LDAP candidates) and the Synchroniser menu of the staff list.
 * Reserved to admins and to central services staff (SCD, DR, steering,
 * VP…), i.e. to rights carried at the institution level
 * (`/NantesUniversite/{admin,dashboard_viewer}`). A lab director or manager
 * (`/NantesUniversite/<labo>/dashboard_viewer`) only sees Staff and
 * Dashboard, filtered on their lab (see useDruidData, /api/dashboard-structures).
 */
export const canUseEstablishmentTools = (): boolean => hasFullAccess();

/** « Mon suivi » page: a correspondent of a lab (follow-up portfolio) or an institution right (every lab). */
export const canSeeFollowUp = (): boolean =>
  hasCapability('HAS_FOLLOW_UP') && (hasFullAccess() || (_userInfo?.access.follows?.length ?? 0) > 0);

/** « Mon suivi » for every lab (an institution right), unless the session is shown its portfolio (`followUpPortfolio`). */
export const followsEveryLab = (): boolean => hasFullAccess() && !_userInfo?.access.followUpPortfolio;

/** The session follows at least one lab for this role of « Mon suivi » (lab management, identifiers). */
export const followsRole = (role: 'management' | 'identifiers'): boolean =>
  hasCapability('HAS_FOLLOW_UP') && (_userInfo?.access.follows ?? []).some((f) => f.roles.includes(role));

/**
 * Effective scope: is the given acronym/slug visible to the user?
 * `allowedSlugs` holds the Keycloak group anchors (already lowercase, see
 * server.cjs parseDruidAccess); only the Grist acronym side is normalized
 * (accents/case/punctuation, see normalizeAcronym) before comparing.
 */
export const canSeeStructure = (acronymOrSlug: string): boolean => {
  const allowed = _userInfo?.access.allowedSlugs ?? [];
  if (allowed === 'all') return true;
  return allowed.includes(normalizeAcronym(acronymOrSlug));
};

export const logout = (): void => {
  purgeStoredDirectory();
  window.location.href = '/auth/logout';
};
