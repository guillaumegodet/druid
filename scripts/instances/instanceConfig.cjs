// Instance registry (docs/plan-architecture-multi-instances.md, lot 5): every instance is described
// by instances/<slug>/instance.json — never a secret, only the NAMES of the secrets it needs.
// The folder lives in this repository for instances without personal data (demo), in the private
// repository guillaumegodet/druid-instances otherwise (Centrale, Nantes).
//
// CommonJS so that scripts/prepare-cloudflare-assets.cjs (build) and the CLI validator
// (scripts/instances/validate.cjs) can require it; the Functions receive the registry already validated
// by the build (functions/_generated/registry.js, lots 5 b and 6 b), they do not import this module.
const { z } = require('zod');

// Capabilities an instance may set itself. The others are structural: fixed to false on
// Cloudflare (functions/api/me.js::CAPABILITIES), derived from the config present in server.cjs.
const TUNABLE_CAPABILITIES = ['HAS_STATUS_VALIDATION'];
// Every capability exposed by /api/me: a `docker` instance lists the ones it EXPECTS, compared to
// /api/me by the drift check (lot 5 e).
const ALL_CAPABILITIES = [
  'HAS_LDAP', 'HAS_KEYCLOAK_ADMIN', 'HAS_ETL_API', 'HAS_PIPELINES_CHAT', 'HAS_HELP_CHAT',
  'HAS_SOVISU_EXPORT', 'HAS_SERVER_JOBS', 'HAS_BENCHMARK', 'HAS_QUALINKA', 'HAS_STATUS_VALIDATION',
  'HAS_TASKS', 'HAS_NETWORK_API',
];

const SLUG_RE = /^[a-z0-9-]+$/;
const GRIST_DOC_RE = /^[A-Za-z0-9]{10,}$/;
const HOST_RE = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
const SECRET_NAME_RE = /^[A-Z][A-Z0-9_]*$/;
// Name of a shared deployment = its Cloudflare Pages project name (lowercase, digits, dashes, ≤ 58).
const DEPLOYMENT_RE = /^[a-z0-9](?:[a-z0-9-]{0,56}[a-z0-9])?$/;
const DEFAULT_GRIST_API_BASE = 'https://grist.numerique.gouv.fr/api';

const capabilitiesSchema = z.strictObject(Object.fromEntries(ALL_CAPABILITIES.map((k) => [k, z.boolean().optional()])));

// Career path (docs/archive/plan-parcours-affiliations.md, decision D2): which organizations count as the
// instance itself. Identifiers by type (openalex I…, ror, hal docid, scopus afid, ringgold, rnsr, grid)
// and names; the Structures table of the instance is always added by the job.
const ORG_ID_TYPES = ['openalex', 'ror', 'hal', 'scopus', 'ringgold', 'rnsr', 'grid'];
const orgSetSchema = z.strictObject({
  ids: z.partialRecord(z.enum(ORG_ID_TYPES), z.array(z.string().trim().min(1))).default({}),
  names: z.array(z.string().trim().min(1)).default([]),
}).default({ ids: {}, names: [] });
const affiliationHistorySchema = z.strictObject({
  local: orgSetSchema,      // the establishment and its former names
  site: orgSetSchema,       // other establishments counted as local (hospital, schools of the site…)
  neutral: orgSetSchema,    // added to the national organisms of the job (CNRS, Inserm…)
  area: z.strictObject({ cities: z.array(z.string().trim().min(1)).default([]) }).default({ cities: [] }),
  thresholds: z.partialRecord(z.enum(['lag', 'minAfter', 'minYears', 'dominantWindow', 'dominantMin', 'dominantRatio', 'confirmGap', 'suspectMinPubs', 'stillLocalGap']), z.number()).default({}),
});

const instanceSchema = z.strictObject({
  slug: z.string().regex(SLUG_RE, 'expected [a-z0-9-]+'),
  label: z.string().trim().min(1),
  target: z.enum(['cloudflare', 'docker']),
  domains: z.array(z.string().regex(HOST_RE, 'expected a lowercase host name')).min(1),
  access: z.enum(['public', 'cloudflare-access', 'keycloak']),
  readOnly: z.boolean(),
  // Storage of the directory (druid-internal docs/plan-migration-postgresql.md, lots 10 and 12 a): a PostgreSQL database
  // reached through the Hyperdrive binding HYPERDRIVE (HYPERDRIVE__<SLUG> on a shared deployment) — the only storage of
  // target "cloudflare". On target "docker" the server reads DRUID_STORAGE instead; the field only documents the
  // instance, whose grist block names the document of the nightly read-only copy. PostgreSQL by default since lot 1 of
  // druid-internal docs/plan-retrait-grist.md (no instance left on Grist).
  storage: z.enum(['grist', 'postgres']).default('postgres'),
  // PostgreSQL instance hosted in a schema of the control-plane database of a multi-tenant deployment (the public
  // demos on the druid-saas Worker): reached through SAAS_HYPERDRIVE when the deployment has no HYPERDRIVE binding of
  // its own for the instance, every query qualified by this schema. `i_` prefix: never a tenant schema (`t_<slug>`).
  postgres: z.strictObject({
    schema: z.string().regex(/^i_[a-z0-9_]{1,40}$/, 'expected i_<name> (lowercase, digits, underscores)'),
  }).nullable().default(null),
  grist: z.strictObject({
    docId: z.string().regex(GRIST_DOC_RE, 'expected a Grist doc id'),
    apiBase: z.url().default(DEFAULT_GRIST_API_BASE),
    extraDocIds: z.array(z.string().regex(GRIST_DOC_RE, 'expected a Grist doc id')).default([]),
  }).nullable().default(null),
  capabilities: capabilitiesSchema.default({}),
  features: z.strictObject({
    // /api/news/* and /api/newsletter/* hold the structures and staff filters of the instance.
    news: z.boolean().default(false),
    newsletter: z.boolean().default(false),
    // dashboard-data/network.json of the instance (university-wide co-authorship network): « Réseau » tab in inter-lab
    // mode, researcher pairs, suggested connections (functions/api/network/[[path]].js, capability HAS_NETWORK_API).
    network: z.boolean().default(false),
  }).default({ news: false, newsletter: false, network: false }),
  // Administrators by e-mail (Cloudflare Access identity). Keycloak instances manage them in Keycloak.
  admins: z.array(z.email()).default([]),
  // OpenAlex polite-pool contact; null = the default address of the code.
  openalexMailto: z.email().nullable().default(null),
  secrets: z.array(z.string().regex(SECRET_NAME_RE, 'expected an environment variable name')).default([]),
  // Shared deployment that serves this instance (lot 7 a, F3): the build of the Pages project whose
  // DRUID_DEPLOYMENT has this value takes every instance that declares it. null = none. A dedicated
  // project (DRUID_INSTANCE) ignores the field, so one instance can be on both.
  deployment: z.string().regex(DEPLOYMENT_RE, 'expected a Pages project name').nullable().default(null),
  // Career-path job (scripts/sync_affiliation_history.cjs); null = not configured.
  affiliationHistory: affiliationHistorySchema.nullable().default(null),
});

/** Rules spanning several fields. Returns a list of messages (empty = consistent). */
const crossFieldErrors = (c) => {
  const errors = [];
  if (c.access === 'public' && !c.readOnly) errors.push('access "public" requires readOnly: true (no authentication, no writes)');
  if (c.storage === 'grist' && !c.grist) errors.push('storage "grist" needs the grist block (document of the instance)');
  if (c.storage === 'postgres') {
    // No document is read on a PostgreSQL instance (news items in newsletter_item, axis reviews in axis_review). The
    // only Grist document left is the target of the nightly read-only copy of a docker instance (scripts/
    // copy_pg_to_grist.ts, druid-internal docs/plan-retrait-grist.md D1), written with its own key (D3).
    if (c.grist && c.target !== 'docker') errors.push('storage "postgres" excludes the grist block on target "cloudflare" (no document is read any more)');
    if (c.grist && c.grist.extraDocIds.length) errors.push('storage "postgres" reads no other Grist document: extraDocIds must be empty');
    if (c.grist && !c.secrets.includes('GRIST_COPY_API_KEY')) errors.push('the document of the nightly copy needs the GRIST_COPY_API_KEY secret');
    if (c.secrets.includes('GRIST_API_KEY')) errors.push('storage "postgres" does not use the GRIST_API_KEY secret (the copy uses GRIST_COPY_API_KEY)');
  }
  if (c.postgres && c.storage !== 'postgres') errors.push('the postgres block requires storage "postgres"');
  if (c.postgres && c.target !== 'cloudflare') errors.push('postgres.schema only exists on target "cloudflare" (shared database of the Worker)');
  if (c.readOnly && c.admins.length) errors.push('a readOnly instance has no administrator: admins must be empty');
  if (c.admins.length && c.access !== 'cloudflare-access') errors.push('admins only apply to access "cloudflare-access" (Keycloak holds its own roles)');
  if (c.target === 'cloudflare' && c.access === 'keycloak') errors.push('access "keycloak" is not available on target "cloudflare"');
  if (c.target === 'cloudflare') {
    // PostgreSQL only on Cloudflare since lot 12 a of druid-internal docs/plan-migration-postgresql.md (2026-11-25):
    // the Functions no longer read a Grist document.
    if (c.storage !== 'postgres') errors.push('target "cloudflare" serves PostgreSQL only: storage "postgres" required');
    const fixed = Object.keys(c.capabilities).filter((k) => !TUNABLE_CAPABILITIES.includes(k));
    if (fixed.length) errors.push(`capabilities not settable on target "cloudflare": ${fixed.join(', ')}`);
  }
  if (c.storage === 'grist' && c.grist && !c.secrets.includes('GRIST_API_KEY')) errors.push('a Grist doc needs the GRIST_API_KEY secret');
  if ((c.features.news || c.features.newsletter || c.features.network) && c.target !== 'cloudflare') errors.push('features news/newsletter/network only exist on target "cloudflare"');
  if (c.deployment && c.target !== 'cloudflare') errors.push('deployment only exists on target "cloudflare"');
  return errors;
};

/**
 * Parses and validates one instance.json content.
 * @param {unknown} raw parsed JSON
 * @param {{ folder?: string }} [opts] name of the folder holding the file: must equal the slug
 * @returns {{ ok: true, config: object } | { ok: false, errors: string[] }}
 */
const parseInstanceConfig = (raw, opts = {}) => {
  const parsed = instanceSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`) };
  }
  const errors = crossFieldErrors(parsed.data);
  if (opts.folder !== undefined && opts.folder !== parsed.data.slug) {
    errors.push(`slug "${parsed.data.slug}" differs from its folder "${opts.folder}"`);
  }
  return errors.length ? { ok: false, errors } : { ok: true, config: parsed.data };
};

/**
 * Extra rules for an instance.json stored in the PUBLIC repository: nothing that identifies a real
 * person or a private doc may be published (docs/archive/plan-instance-demo-cloudflare.md, lot B2).
 */
const publicRepoErrors = (raw) => {
  const errors = [];
  if (!raw || typeof raw !== 'object') return ['not a JSON object'];
  if (raw.readOnly !== true) errors.push('an instance of the public repository must be readOnly');
  if (raw.access !== 'public') errors.push('an instance of the public repository must have access "public"');
  if (Array.isArray(raw.admins) && raw.admins.length) errors.push('an instance of the public repository has no admins');
  // Its data is a database of fictitious rows (lot 10, the demos).
  if (raw.storage !== 'postgres') errors.push('an instance of the public repository must read a PostgreSQL database (storage "postgres")');
  return errors;
};

/**
 * Build variables Vite reads from .env.production.local, derived from the registry (lot 5 b).
 * Real environment variables keep priority over .env files in Vite: a Pages variable still wins.
 * @returns {Record<string, string>}
 */
const viteEnvFromConfig = (c) => (c.grist ? { VITE_GRIST_DOC_ID: c.grist.docId } : {});

const isTrue = (v) => String(v || '').toLowerCase() === 'true';
const emailSet = (list) => [...new Set(list.map((e) => e.trim().toLowerCase()).filter(Boolean))].sort().join(',');

// Pages variables that duplicate a registry field during the transition (lot 5 f removes them).
// `personal`: the value is never printed (build logs).
const ENV_OVERRIDES = [
  { name: 'INSTANCE_LABEL', expected: (c) => c.label },
  { name: 'READ_ONLY', expected: (c) => c.readOnly, normalize: isTrue },
  { name: 'SHOW_STATUS_VALIDATION', expected: (c) => !!c.capabilities.HAS_STATUS_VALIDATION, normalize: isTrue },
  { name: 'ADMIN_EMAILS', expected: (c) => emailSet(c.admins), normalize: (v) => emailSet(String(v).split(',')), personal: true },
  { name: 'OPENALEX_MAILTO', expected: (c) => c.openalexMailto || '', personal: true },
];

/**
 * Compares the Pages variables present in `env` with the registry. Variables that are absent are
 * skipped; the others are either `same` (redundant, removable) or `differs` (they override the
 * registry until lot 5 f).
 * @returns {{ name: string, status: 'same' | 'differs', detail: string }[]}
 */
const compareEnvWithConfig = (c, env) => ENV_OVERRIDES
  .filter(({ name }) => env[name] !== undefined && env[name] !== '')
  .map(({ name, expected, normalize = (v) => String(v).trim(), personal }) => {
    const want = expected(c);
    const got = normalize(env[name]);
    const same = got === want;
    const detail = personal || same ? '' : ` (environment ${JSON.stringify(got)}, instance.json ${JSON.stringify(want)})`;
    return { name, status: same ? 'same' : 'differs', detail };
  });

/**
 * Registry of the Functions (functions/_generated/registry.js, lot 6 b), from validated configs.
 *  - mode "single": one Pages project = one instance (DRUID_INSTANCE), served on every host;
 *  - mode "multi": one deployment for several instances (DRUID_DEPLOYMENT or DRUID_INSTANCES), chosen by
 *    request host.
 * A host declared by two instances is an error: it would serve one instance's data under the other.
 * @param {object[]} configs validated instance.json contents
 * @param {{ mode: 'single' | 'multi' }} opts
 * @returns {{ ok: true, registry: object } | { ok: false, errors: string[] }}
 */
const buildRegistry = (configs, { mode }) => {
  const errors = [];
  if (!['single', 'multi'].includes(mode)) errors.push(`unknown mode "${mode}"`);
  if (!configs.length) errors.push('no instance');
  if (mode === 'single' && configs.length > 1) errors.push('mode "single" takes exactly one instance');
  const instances = {};
  const byHost = {};
  for (const c of configs) {
    if (instances[c.slug]) { errors.push(`instance "${c.slug}" listed twice`); continue; }
    if (c.target !== 'cloudflare') errors.push(`instance "${c.slug}" has target "${c.target}", not "cloudflare"`);
    instances[c.slug] = c;
    for (const host of c.domains) {
      const h = host.toLowerCase();
      if (byHost[h] && byHost[h] !== c.slug) errors.push(`domain ${h} claimed by both "${byHost[h]}" and "${c.slug}"`);
      else byHost[h] = c.slug;
    }
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, registry: { mode, defaultSlug: mode === 'single' ? configs[0].slug : null, instances, byHost } };
};

/**
 * Instances of a shared deployment (lot 7 a, F3): the folders whose instance.json declares
 * `deployment`. Only that field is read here; the build then validates the selected files in full.
 * A folder present in two sources (this repository and a private one) is refused when either copy
 * claims the deployment: which one would be built would depend on lookup order.
 * @param {{ folder: string, source: string, raw: unknown }[]} candidates parsed instance.json per folder
 * @param {string} deployment value of DRUID_DEPLOYMENT
 * @returns {{ ok: true, slugs: string[] } | { ok: false, errors: string[] }}
 */
const selectDeploymentInstances = (candidates, deployment) => {
  const errors = [];
  if (!DEPLOYMENT_RE.test(deployment || '')) return { ok: false, errors: [`invalid deployment name "${deployment}"`] };
  const claims = (raw) => !!raw && typeof raw === 'object' && raw.deployment === deployment;
  const sources = {};
  for (const { folder, source, raw } of candidates) {
    (sources[folder] ||= []).push({ source, claimed: claims(raw) });
  }
  const slugs = [];
  for (const folder of Object.keys(sources).sort()) {
    const found = sources[folder];
    if (!found.some((f) => f.claimed)) continue;
    if (found.length > 1) errors.push(`instance "${folder}" exists in several sources (${found.map((f) => f.source).join(', ')})`);
    else slugs.push(folder);
  }
  if (!errors.length && !slugs.length) errors.push(`no instance declares deployment "${deployment}"`);
  return errors.length ? { ok: false, errors } : { ok: true, slugs };
};

module.exports = {
  affiliationHistorySchema,
  ALL_CAPABILITIES,
  DEFAULT_GRIST_API_BASE,
  TUNABLE_CAPABILITIES,
  buildRegistry,
  compareEnvWithConfig,
  parseInstanceConfig,
  publicRepoErrors,
  selectDeploymentInstances,
  viteEnvFromConfig,
};
