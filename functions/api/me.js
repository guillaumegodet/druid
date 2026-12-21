// Cloudflare Pages Function — user identity.
// Replaces `/api/me` from server.cjs (Keycloak/session): same response shape as
// lib/auth.ts (`UserInfo` with the `access` object, see Nantes 1febe73 / 25c7809).
//
// Strategy:
//  - Cloudflare Access in front of the site → header `Cf-Access-Authenticated-User-Email`
//    = real identity (usable for `validated_by`).
//  - Otherwise (Access not configured, or local `wrangler pages dev`) → generic
//    anonymous user so that the app can start. ⚠️ In this mode the directory API
//    refuses writes unless ALLOW_ANONYMOUS_WRITES=true (local dev).
//
// Rights: Centrale has no lab scope — every Access account sees everything
// (`allowedSlugs: 'all'`). Admins (Administration section, `admin` role)
// are the `admins` of instance.json (or the `ADMIN_EMAILS` variable, comma-separated e-mails).
//
// Instance (docs/decisions/0013-configuration-par-instance-json.md): the same Functions serve every
// Cloudflare instance (Centrale, public demo), told apart by their instance.json
// (functions/_lib/instance.js), Pages variables overriding it during the transition:
//   slug     — DRUID_INSTANCE (default `centrale`), also used by the build
//   label    — INSTANCE_LABEL: display name of the anonymous user (default « Centrale Nantes »)
//   readOnly — READ_ONLY: public read-only instance (no admin, the directory API refuses writes)
//
// auth.ts (frontend) redirects to /auth/login when /api/me is not OK:
// so we always answer 200 here; access control happens at the edge (Access).

import { accessForMember, capabilitiesForTenant, countMembers, publicTenantInfo } from '../../lib/saas/controlPlane.ts';
import { identityOf, memberOf } from '../_lib/identity.js';
import { instanceOf, parseAdminEmails, publicInstanceInfo, resolveInstance } from '../_lib/instance.js';
import { json, withSaasDb } from '../_lib/saas.js';
import { followUpEnabled, readVisitorFollows } from '../_lib/followUp.js';

export { parseAdminEmails };

// Capabilities (docs/decisions/0013-configuration-par-instance-json.md, Nantes repo): all set to
// false here, independently of any env variable — this runtime (Cloudflare
// Pages Functions) structurally cannot host any of these integrations (no reachable
// university LDAP network, no child_process to launch a sync script,
// no Python backend for the ETL/dataviz). The Nantes counterpart (server.cjs) derives them
// from the config actually present (LDAP_URL, ETL_API_URL, etc.).
export const CAPABILITIES = {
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
  // Inter-lab « Réseau », researcher pairs and suggested connections (functions/api/network/[[path]].js on the
  // network.json shipped with the dashboards of the instance): `features.network` of instance.json (set below).
  HAS_NETWORK_API: false,
  HAS_QUALINKA: false,
  // Presence column, filters and membership confirmation: irrelevant for an instance that only records its own
  // internal researchers (Centrale). Tunable per instance (capabilities of instance.json).
  HAS_PRESENCE: false,
  // « À traiter › Tâches »: the /api/tasks routes of server.cjs. On Cloudflare, only the tasks of the labs the anonymous
  // visitor of a read-only instance follows, read only (`features.followUp`, set per instance below).
  HAS_TASKS: false,
  // Identifiers of the structures and their alignment: PostgreSQL storage (set per instance below).
  HAS_STRUCTURE_IDS: false,
  // Order of the sources of the fields merged by source: PostgreSQL storage (set per instance below).
  HAS_FIELD_SOURCES: false,
  // Deletion of a record, restorable from the merge log: PostgreSQL storage (set per instance below).
  HAS_RECORD_DELETE: false,
  // Follow-up portfolio of the « Mon suivi » page: lab_follower and the login of server.cjs. On Cloudflare, the portfolio
  // of the anonymous visitor of a read-only instance (`features.followUp`, functions/_lib/followUp.js; set below).
  HAS_FOLLOW_UP: false,
  // Calls for proposals, theses of the records (functions/api/calls, functions/api/researchers/*): PostgreSQL storage
  // (set per instance below). The « My project » assistant needs the LLM and embedding services of the Node server.
  HAS_CALLS: false,
  HAS_CALLS_CHAT: false,
  // Public read-only instance (demo): readOnly in instance.json. Not a HAS_* flag — it removes features
  // rather than adding an integration; the directory API enforces it server-side.
  READ_ONLY: false,
};

/** Capabilities of this instance: the structural ones are fixed (see above), the others
 * come from its settings (functions/_lib/instance.js). */
export const capabilitiesFor = (instance) => ({
  ...CAPABILITIES,
  HAS_PRESENCE: instance.presence,
  HAS_STRUCTURE_IDS: instance.storage === 'postgres',
  HAS_FIELD_SOURCES: instance.storage === 'postgres',
  HAS_RECORD_DELETE: instance.storage === 'postgres',
  HAS_CALLS: instance.storage === 'postgres',
  HAS_NETWORK_API: !!instance.features?.network,
  HAS_FOLLOW_UP: followUpEnabled(instance),
  HAS_TASKS: followUpEnabled(instance),
  READ_ONLY: instance.readOnly,
});

/**
 * `follows`: portfolio of the anonymous visitor (functions/_lib/followUp.js), [] otherwise. The visitor keeps reading every
 * lab (`allowedSlugs: 'all'`), and `followUpPortfolio` makes « Mon suivi » show the labs it follows, as a correspondent
 * sees them (badge, chips, « Tasks of my labs ») rather than the institution-wide view.
 */
export const buildUser = (email, adminEmails, capabilities = CAPABILITIES, instance = resolveInstance(), follows = []) => {
  const isAdmin = !!email && adminEmails.includes(String(email).toLowerCase());
  const roles = isAdmin ? ['user', 'admin'] : ['user'];
  const access = {
    isSuperAdmin: isAdmin,
    isMediaAdmin: false,
    isLabViewer: false,
    annuaireLabs: [],
    allowedSlugs: 'all',
  };
  // Instance settings the front used to read from the bundle (plan-architecture-multi-instances lot 6 a).
  const info = publicInstanceInfo(instance);
  return email
    ? { name: email, email, preferred_username: email, roles, access, capabilities, instance: info }
    : {
      name: instance.label, email: '', preferred_username: instance.slug, roles, capabilities, instance: info, anonymous: true,
      access: follows.length ? { ...access, follows, followUpPortfolio: true } : access,
    };
};

/**
 * Tenant of the control plane (docs/domaines/saas.md): the session decides. Without one, 401
 * — the front then goes to /auth/login (functions/auth/login.js); a session of a non-member is 403. Rights come from
 * the member row (lib/saas/controlPlane.ts accessForMember), capabilities from the plan and the tenant's overrides;
 * `auth: 'session'` makes the front send every later 401 back to the login.
 */
const tenantUser = async (context, instance) => {
  const email = identityOf(context);
  if (!email) return json(401, { error: 'Authentication required', login: '/auth/login' });
  const member = memberOf(context);
  if (!member) return json(403, { error: 'This account is not a member of this Druid' });
  const { roles, access } = accessForMember(member, instance.readOnly);
  // Runs are jobs of the runner (lot 3 a): the alignment pages and the dashboards of druid-biblio work on a tenant.
  const capabilities = capabilitiesForTenant({ ...CAPABILITIES, HAS_PRESENCE: instance.presence, HAS_STRUCTURE_IDS: true, HAS_SERVER_JOBS: true, HAS_QUALINKA: true }, instance.tenant.plan, { settings: instance.tenant.settings, status: instance.tenant.status });
  capabilities.READ_ONLY = instance.readOnly;
  const members = await withSaasDb(context.env, (db) => countMembers(db, instance.tenant.id)).catch(() => 0);
  const tenantRow = { slug: instance.tenant.slug, status: instance.tenant.status, mail_domains: instance.tenant.mailDomains, delete_after: instance.tenant.deleteAfter };
  return json(200, {
    name: email, email, preferred_username: email, roles, access, capabilities,
    instance: publicInstanceInfo(instance), tenant: publicTenantInfo(tenantRow, instance.tenant.plan, members, member.role), auth: 'session',
    // Session opened by the DirlaData console as this member (lot 6 c): the front says so.
    ...(context.data?.impersonatedBy ? { impersonatedBy: context.data.impersonatedBy } : {}),
  });
};

export async function onRequest(context) {
  const { request } = context;
  const instance = instanceOf(context);
  if (instance.tenant) return tenantUser(context, instance);
  const email = request.headers.get('Cf-Access-Authenticated-User-Email');
  // Read-only instance: nobody is admin (the Administration section only holds write tools).
  const adminEmails = instance.readOnly ? [] : instance.admins;
  const follows = email ? [] : await readVisitorFollows(context, instance);
  const user = buildUser(email, adminEmails, capabilitiesFor(instance), instance, follows);
  return new Response(JSON.stringify(user), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}
