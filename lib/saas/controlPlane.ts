/**
 * @file controlPlane.ts
 * @description Control plane of a multi-tenant Druid deployment (docs/domaines/saas.md):
 * the `saas` schema (db/saas/migrations) read by the Cloudflare Functions and by the jobs — tenants and their hosts,
 * plans, members, magic links and sessions. Pure helpers (host → schema name, member → rights, plan → capabilities)
 * live here too, so that the same rules apply to every runtime and can be unit-tested without a database.
 *
 * The tables of a tenant live in its own schema (`schema_name`, migrated from db/migrations); this module never reads
 * them — lib/db/core.ts opens a client on that schema for the directory repository.
 */
import type { Generated, Kysely, Selectable } from 'kysely';
import { sql } from 'kysely';

// ── Tables of the saas schema ─────────────────────────────────────────────────────────────────────────────────────────
export type TenantStatus = 'provisioning' | 'active' | 'suspended' | 'deleted';
export type MemberRole = 'owner' | 'admin' | 'viewer' | 'lab';
type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface PlanTable {
  code: string;
  label: string;
  seats: number | null;
  history_years: number | null;
  refresh: 'monthly' | 'weekly' | 'daily';
  capabilities: Record<string, boolean>;
  features: Record<string, unknown>;
  created_at: Generated<string>;
}
export interface TenantTable {
  id: Generated<string>;
  slug: string;
  label: string;
  schema_name: string;
  status: Generated<TenantStatus>;
  plan_code: Generated<string>;
  ror: string | null;
  uai: string | null;
  country: string | null;
  mail_domains: Generated<string[]>;
  settings: Generated<Record<string, unknown>>;
  /** Establishment and labs entered on the portal (lib/saas/onboarding.ts OnboardingPayload), seeded by the job. */
  onboarding: Record<string, unknown> | null;
  created_by: string | null;
  created_at: Generated<string>;
  updated_at: Generated<string>;
  /** Deletion asked by the owner (lot 6 a-3): suspended until `delete_after`, then dropped by the runner. */
  delete_requested_at: string | null;
  delete_requested_by: string | null;
  delete_after: string | null;
  /** Status a cancelled deletion gives back. */
  status_before_delete: 'active' | 'suspended' | null;
  /** Owners last told that nobody signed in for 90 days (lot 6 d, lib/saas/notices.ts). */
  inactivity_notified_at: string | null;
}
interface TenantHostTable {
  host: string;
  tenant_id: string;
  is_primary: Generated<boolean>;
  created_at: Generated<string>;
}
export interface MemberTable {
  id: Generated<string>;
  tenant_id: string;
  email: string;
  role: MemberRole;
  lab_scope: Generated<string[]>;
  invited_by: string | null;
  created_at: Generated<string>;
  last_login_at: string | null;
}
interface MagicLinkTable {
  id: Generated<string>;
  email: string;
  tenant_id: string | null;
  token_hash: string;
  next_path: string | null;
  expires_at: string;
  consumed_at: string | null;
  created_at: Generated<string>;
  /** `console`: a link of the DirlaData console (lot 6 c). */
  kind: Generated<SessionKind>;
  /** Console user opening a tenant session as a member (impersonation, lot 6 c). */
  impersonated_by: string | null;
}
type SessionKind = 'user' | 'console';
interface SessionTable {
  id: Generated<string>;
  email: string;
  tenant_id: string | null;
  expires_at: string;
  created_at: Generated<string>;
  last_seen_at: Generated<string>;
  user_agent: string | null;
  kind: Generated<SessionKind>;
  impersonated_by: string | null;
}
interface ConsoleEventTable {
  id: Generated<string>;
  at: Generated<string>;
  actor: string;
  action: string;
  tenant_id: string | null;
  details: Generated<Record<string, unknown>>;
}
export interface JobTable {
  id: Generated<string>;
  tenant_id: string;
  type: string;
  /** What a live job excludes for its tenant (lib/saas/jobs.ts jobKeyOf): the type, or `people.align:<source>`. */
  key: string;
  params: Generated<Record<string, unknown>>;
  status: Generated<JobStatus>;
  progress: Generated<Record<string, unknown>>;
  log: string | null;
  attempts: Generated<number>;
  created_by: string | null;
  created_at: Generated<string>;
  started_at: string | null;
  finished_at: string | null;
  /** « Stop » asked by the UI (lot 3 a): the runner ends the child process, the job ends `cancelled`. */
  cancel_requested_at: string | null;
  runner: string | null;
}
interface TenantSecretTable {
  tenant_id: string;
  name: string;
  ciphertext: string;
  iv: string;
  updated_at: Generated<string>;
}
interface TenantKeyCheckTable {
  tenant_id: string;
  key_group: string;
  checked_at: Generated<string>;
  ok: boolean;
  code: string;
  message: string | null;
  checked_by: string | null;
}
interface AccessRequestTable {
  id: Generated<string>;
  tenant_id: string;
  email: string;
  note: string | null;
  created_at: Generated<string>;
  handled_at: string | null;
}
interface QuoteRequestTable {
  id: Generated<string>;
  tenant_id: string;
  email: string;
  plan_code: string;
  researchers: number | null;
  accounts: number | null;
  message: string | null;
  feature: string | null;
  created_at: Generated<string>;
  handled_at: string | null;
}
export interface SaasDB {
  access_request: AccessRequestTable;
  quote_request: QuoteRequestTable;
  console_event: ConsoleEventTable;
  plan: PlanTable;
  tenant: TenantTable;
  tenant_host: TenantHostTable;
  member: MemberTable;
  magic_link: MagicLinkTable;
  session: SessionTable;
  job: JobTable;
  tenant_secret: TenantSecretTable;
  tenant_key_check: TenantKeyCheckTable;
}
export type SaasDb = Kysely<SaasDB>;
export type Tenant = Selectable<TenantTable>;
export type Plan = Selectable<PlanTable>;
export type Member = Selectable<MemberTable>;
export type Job = Selectable<JobTable>;

/** Schema of the control plane; the client is opened with `schema: SAAS_SCHEMA` (lib/db/core.ts). */
export const SAAS_SCHEMA = 'saas';

// ── Pure rules ────────────────────────────────────────────────────────────────────────────────────────────────────────
export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
/** Sub-domains that can never be a tenant (site, portal, demos, mail). */
export const RESERVED_SLUGS = ['www', 'app', 'api', 'demo', 'demo-2', 'admin', 'mail', 'send', 'druid', 'static', 'status'];

export const isValidSlug = (slug: string): boolean => SLUG_RE.test(slug) && !RESERVED_SLUGS.includes(slug);

/** PostgreSQL schema of a tenant: `t_<slug>` with `-` → `_` (an identifier, never quoted elsewhere). */
export const tenantSchemaName = (slug: string): string => {
  if (!SLUG_RE.test(slug)) throw new Error(`invalid tenant slug "${slug}"`);
  return `t_${slug.replace(/-/g, '_')}`;
};

/** Request host as stored in tenant_host: lower case, no port, no trailing dot. */
export const normalizeHost = (host: string): string =>
  String(host || '').trim().toLowerCase().replace(/\.$/, '').replace(/:\d+$/, '').replace(/\.$/, '');

export const normalizeEmail = (email: string): string => String(email || '').trim().toLowerCase();
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const isValidEmail = (email: string): boolean => EMAIL_RE.test(email);
export const emailDomain = (email: string): string => normalizeEmail(email).split('@')[1] || '';

/** Same rule as lib/normalize.ts normalizeAcronym and server.cjs (scope anchors are compared on normalized acronyms). */
export const normalizeAcronym = (s: string): string =>
  String(s).toLowerCase().split('²').join('2').normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]/g, '');

/** Rights of the front (lib/auth.ts DruidAccess) and roles, from a member row. */
interface MemberAccess {
  roles: string[];
  access: { isSuperAdmin: boolean; isMediaAdmin: boolean; isLabViewer: boolean; annuaireLabs: string[]; allowedSlugs: 'all' | string[] };
  /** Scope of the domain API (lib/directory/api.ts): everything, or the labs of the member. */
  scope: { all: boolean; labAnchors: string[] };
}
export const accessForMember = (member: Pick<Member, 'role' | 'lab_scope'> | null, readOnly = false): MemberAccess => {
  const role = member?.role;
  const labAnchors = (member?.lab_scope || []).map(normalizeAcronym).filter(Boolean);
  // A read-only tenant (suspended): nobody administers anything, everybody still reads what their role allows.
  const isSuperAdmin = !readOnly && role === 'owner';
  const establishment = role === 'owner' || role === 'admin' || role === 'viewer';
  const roles = ['user'];
  if (isSuperAdmin || (!readOnly && role === 'admin')) roles.push('admin');
  if (establishment || role === 'lab') roles.push('dashboard_viewer');
  return {
    roles,
    access: { isSuperAdmin, isMediaAdmin: false, isLabViewer: false, annuaireLabs: [], allowedSlugs: establishment ? 'all' : labAnchors },
    scope: establishment ? { all: true, labAnchors: [] } : { all: false, labAnchors },
  };
};

/** Capabilities of a tenant: the structural ones of the runtime, then the plan, then the tenant's own overrides. */
export const capabilitiesForTenant = (
  base: Record<string, boolean>,
  plan: Pick<Plan, 'capabilities'> | null,
  tenant: Pick<Tenant, 'settings' | 'status'>,
): Record<string, boolean> => {
  const overrides = (tenant.settings?.capabilities && typeof tenant.settings.capabilities === 'object'
    ? tenant.settings.capabilities : {}) as Record<string, boolean>;
  const out: Record<string, boolean> = { ...base };
  for (const src of [plan?.capabilities || {}, overrides]) {
    for (const [key, v] of Object.entries(src)) {
      // HAS_STATUS_VALIDATION: former name of HAS_PRESENCE, still read for one version.
      const k = key === 'HAS_STATUS_VALIDATION' ? 'HAS_PRESENCE' : key;
      if (k in base) out[k] = !!v;
    }
  }
  if (tenant.status !== 'active') out.READ_ONLY = true;
  return out;
};

/**
 * Public block `tenant` of /api/me: what the front shows (plan, locked features, seats, the role of the member, a
 * planned deletion) — never an id or a secret.
 */
export const publicTenantInfo = (tenant: Pick<Tenant, 'slug' | 'status' | 'mail_domains'> & { delete_after?: string | null }, plan: Plan | null, memberCount: number, role: MemberRole | null = null) => ({
  slug: tenant.slug,
  status: tenant.status,
  plan: plan ? { code: plan.code, label: plan.label, seats: plan.seats, historyYears: plan.history_years, refresh: plan.refresh, features: plan.features } : null,
  members: memberCount,
  mailDomains: tenant.mail_domains,
  role,
  deleteAfter: tenant.delete_after ? new Date(tenant.delete_after).toISOString() : null,
});

// ── Queries ───────────────────────────────────────────────────────────────────────────────────────────────────────────
interface TenantByHost { tenant: Tenant; plan: Plan | null }

/** Tenant serving `host`, with its plan; null when no active or suspended tenant declares it. */
export const findTenantByHost = async (db: SaasDb, host: string): Promise<TenantByHost | null> => {
  const h = normalizeHost(host);
  if (!h) return null;
  const tenant = await db.selectFrom('tenant_host').innerJoin('tenant', 'tenant.id', 'tenant_host.tenant_id')
    .selectAll('tenant').where('tenant_host.host', '=', h).where('tenant.status', '<>', 'deleted').executeTakeFirst();
  if (!tenant) return null;
  const plan = (await db.selectFrom('plan').selectAll().where('code', '=', tenant.plan_code).executeTakeFirst()) || null;
  return { tenant, plan };
};

export const findTenantBySlug = async (db: SaasDb, slug: string): Promise<Tenant | null> =>
  (await db.selectFrom('tenant').selectAll().where('slug', '=', slug).executeTakeFirst()) || null;

export const findMember = async (db: SaasDb, tenantId: string, email: string): Promise<Member | null> =>
  (await db.selectFrom('member').selectAll().where('tenant_id', '=', tenantId).where('email', '=', normalizeEmail(email)).executeTakeFirst()) || null;

export const countMembers = async (db: SaasDb, tenantId: string): Promise<number> => {
  const row = await db.selectFrom('member').select(({ fn }) => fn.countAll<string>().as('n')).where('tenant_id', '=', tenantId).executeTakeFirst();
  return Number(row?.n || 0);
};

/** May `email` receive a magic link for this tenant: a member, or an address of one of its mail domains. */
export const mayRequestLink = (tenant: Pick<Tenant, 'mail_domains'>, member: Member | null, email: string): boolean =>
  !!member || tenant.mail_domains.includes(emailDomain(email));

interface MagicLinkInput { email: string; tenantId: string | null; tokenHash: string; nextPath?: string | null; ttlMinutes?: number; kind?: SessionKind; impersonatedBy?: string | null }
export const createMagicLink = async (db: SaasDb, { email, tenantId, tokenHash, nextPath = null, ttlMinutes = 15, kind = 'user', impersonatedBy = null }: MagicLinkInput): Promise<void> => {
  await db.insertInto('magic_link').values({
    email: normalizeEmail(email), tenant_id: tenantId, token_hash: tokenHash, next_path: nextPath,
    expires_at: sql<string>`now() + make_interval(mins => ${ttlMinutes})`, kind, impersonated_by: impersonatedBy,
  }).execute();
};

/** Consumes a link once (atomic UPDATE): the row, or null when unknown, expired or already used. */
export const consumeMagicLink = async (db: SaasDb, tokenHash: string): Promise<Selectable<MagicLinkTable> | null> =>
  (await db.updateTable('magic_link').set({ consumed_at: sql<string>`now()` })
    .where('token_hash', '=', tokenHash).where('consumed_at', 'is', null).where('expires_at', '>', sql<string>`now()`)
    .returningAll().executeTakeFirst()) || null;

interface SessionInput { email: string; tenantId: string | null; userAgent?: string | null; ttlDays?: number; ttlHours?: number; kind?: SessionKind; impersonatedBy?: string | null }
export const createSession = async (db: SaasDb, { email, tenantId, userAgent = null, ttlDays = 30, ttlHours, kind = 'user', impersonatedBy = null }: SessionInput): Promise<string> => {
  const row = await db.insertInto('session').values({
    email: normalizeEmail(email), tenant_id: tenantId, user_agent: userAgent ? String(userAgent).slice(0, 300) : null,
    expires_at: ttlHours ? sql<string>`now() + make_interval(hours => ${ttlHours})` : sql<string>`now() + make_interval(days => ${ttlDays})`,
    kind, impersonated_by: impersonatedBy,
  }).returning('id').executeTakeFirstOrThrow();
  return row.id;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** E-mail of a live session of this tenant (the cookie of another host never opens this one), or null. */
export const sessionEmail = async (db: SaasDb, sessionId: string | null, tenantId: string | null): Promise<string | null> =>
  (await sessionOf(db, sessionId, tenantId))?.email ?? null;

/** Live session of this tenant (or of the portal, `tenantId` null) — never a console session. */
export const sessionOf = async (db: SaasDb, sessionId: string | null, tenantId: string | null): Promise<{ email: string; impersonatedBy: string | null } | null> => {
  if (!sessionId || !UUID_RE.test(sessionId)) return null;
  let q = db.selectFrom('session').select(['email', 'impersonated_by']).where('id', '=', sessionId).where('expires_at', '>', sql<string>`now()`).where('kind', '=', 'user');
  q = tenantId === null ? q.where('tenant_id', 'is', null) : q.where('tenant_id', '=', tenantId);
  const row = await q.executeTakeFirst();
  return row ? { email: row.email, impersonatedBy: row.impersonated_by } : null;
};

/** E-mail of a live session of the DirlaData console (lot 6 c), or null. */
export const consoleSessionEmail = async (db: SaasDb, sessionId: string | null): Promise<string | null> => {
  if (!sessionId || !UUID_RE.test(sessionId)) return null;
  const row = await db.selectFrom('session').select('email').where('id', '=', sessionId).where('expires_at', '>', sql<string>`now()`)
    .where('kind', '=', 'console').where('tenant_id', 'is', null).executeTakeFirst();
  return row?.email || null;
};

export const deleteSession = async (db: SaasDb, sessionId: string | null): Promise<void> => {
  if (!sessionId || !UUID_RE.test(sessionId)) return;
  await db.deleteFrom('session').where('id', '=', sessionId).execute();
};

export const touchLogin = async (db: SaasDb, tenantId: string, email: string): Promise<void> => {
  await db.updateTable('member').set({ last_login_at: sql<string>`now()` }).where('tenant_id', '=', tenantId).where('email', '=', normalizeEmail(email)).execute();
};

// ── Jobs (lot 2 d, lot 3) ────────────────────────────────────────────────────────────────────────────────────────────
export const JOB_TYPES = ['tenant.provision', 'structures.align', 'etl.build', 'people.align', 'tenant.export', 'tenant.delete'] as const;
export type JobType = typeof JOB_TYPES[number];

export const enqueueJob = async (db: SaasDb, { tenantId, type, params = {}, createdBy = null, key }: { tenantId: string; type: JobType; params?: Record<string, unknown>; createdBy?: string | null; key?: string }): Promise<string> => {
  const row = await db.insertInto('job').values({ tenant_id: tenantId, type, key: key || type, params, created_by: createdBy }).returning('id').executeTakeFirstOrThrow();
  return row.id;
};

export const findJob = async (db: SaasDb, id: string): Promise<Job | null> =>
  (UUID_RE.test(id) ? (await db.selectFrom('job').selectAll().where('id', '=', id).executeTakeFirst()) || null : null);

/** Latest job of each type of a tenant (the construction page and « My establishment »). */
export const latestJobs = async (db: SaasDb, tenantId: string): Promise<Job[]> => {
  const rows = await db.selectFrom('job').selectAll().where('tenant_id', '=', tenantId).orderBy('created_at', 'desc').limit(50).execute();
  const seen = new Set<string>();
  return rows.filter((j) => (seen.has(j.type) ? false : (seen.add(j.type), true)));
};

/** Public view of a job (the portal and the tenant UI): no internal log beyond its last line, the params as given. */
export const publicJobInfo = (job: Job) => ({
  id: job.id, type: job.type, key: job.key, status: job.status, params: job.params, progress: job.progress, attempts: job.attempts,
  createdAt: job.created_at, startedAt: job.started_at, finishedAt: job.finished_at, createdBy: job.created_by,
  cancelRequested: !!job.cancel_requested_at,
  error: job.status === 'failed' ? (job.log || '').split('\n').filter(Boolean).slice(-1)[0] || 'failed' : null,
});

// ── Portal (lot 2) ───────────────────────────────────────────────────────────────────────────────────────────────────
export const findTenantByRor = async (db: SaasDb, ror: string): Promise<Tenant | null> =>
  (await db.selectFrom('tenant').selectAll().where('ror', '=', ror).where('status', '<>', 'deleted').executeTakeFirst()) || null;

/** Tenants where `email` is a member (the « my Druids » list of the portal). */
export const tenantsOfEmail = async (db: SaasDb, email: string): Promise<(Tenant & { role: MemberRole; host: string | null })[]> =>
  db.selectFrom('member').innerJoin('tenant', 'tenant.id', 'member.tenant_id')
    .leftJoin('tenant_host', (j) => j.onRef('tenant_host.tenant_id', '=', 'tenant.id').on('tenant_host.is_primary', '=', true))
    .selectAll('tenant').select(['member.role', 'tenant_host.host'])
    .where('member.email', '=', normalizeEmail(email)).where('tenant.status', '<>', 'deleted').orderBy('tenant.label').execute();

export const primaryHost = async (db: SaasDb, tenantId: string): Promise<string | null> => {
  const row = await db.selectFrom('tenant_host').select('host').where('tenant_id', '=', tenantId).orderBy('is_primary', 'desc').executeTakeFirst();
  return row?.host || null;
};

/** Someone finds their establishment already created: the owner is told (lot 6), the request is kept once. */
export const createAccessRequest = async (db: SaasDb, tenantId: string, email: string, note: string | null = null): Promise<void> => {
  await db.insertInto('access_request').values({ tenant_id: tenantId, email: normalizeEmail(email), note })
    .onConflict((oc) => oc.columns(['tenant_id', 'email']).doNothing()).execute();
};
