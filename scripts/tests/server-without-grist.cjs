// Run: docker run --rm -v "$PWD":/app -w /app node:24-slim node scripts/tests/server-without-grist.cjs
// docs/decisions/0001-postgresql-seul-stockage.md: on PostgreSQL, no route needs a Grist variable any more. Before
// it, removing VITE_GRIST_DOC_ID / GRIST_API_KEY emptied the scope of a lab account at login, hid « À traiter » and
// answered 500 on the tasks, conflicts, peer lists, reports and structures.csv routes, although they read PostgreSQL.
// The server is loaded without any Grist variable nor DRUID_STORAGE (PostgreSQL by default), with a fake storage.
const fs = require('fs');
const os = require('os');
const path = require('path');

for (const name of Object.keys(process.env)) {
  if (/GRIST/.test(name) || name === 'DRUID_STORAGE') delete process.env[name];
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'druid-no-grist-'));
process.env.CDB_STRUCT_PATH = path.join(tmp, 'structures.csv');

const { app, CAPABILITIES, resolveAnnuaireLabs, resolveAuthorMentions, useServerStorage, addFollowedLabs } =
  require(path.join(__dirname, '../../server.cjs'));

let ko = 0;
const check = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) ko++;
  console.log(`${ok ? 'OK ' : 'KO '} ${label}${ok ? '' : ` → ${JSON.stringify(got)} (expected ${JSON.stringify(want)})`}`);
};

// Directory rows seen as the former Annuaire table (lib/directory/pg/tableClient.ts on PostgreSQL).
const TABLES = {
  Annuaire: [
    { id: 1, fields: { uid_dyna: 'lab-user', LABO: 'LS2N', rattachement: 'PRINCIPAL', Nom: 'Martin', Prenom: 'Alice', LinkedIn: 'https://www.linkedin.com/in/alice-martin' } },
    { id: 2, fields: { uid_dyna: 'lab-user', LABO: 'GeM', rattachement: 'HISTORIQUE' } },
  ],
  Structures: [{ id: 1, fields: { acronym: 'LS2N' } }],
};
// Work ports whose every method answers an empty list, and remembers it was called.
const calls = [];
const port = (name) => new Proxy({}, { get: (_, m) => async () => { calls.push(`${name}.${String(m)}`); return []; } });
// Follow-up portfolio (lib/labFollowers.ts): one login follows two labs; the store refuses an unknown role as the real
// one does (LabFollowerError, carried across the bundle by its name).
const followerError = (message, status) => Object.assign(new Error(message), { name: 'LabFollowerError', status });
const labFollowers = {
  ofUser: async (u) => (u === 'lab-user' ? [
    { structureId: 1, lab: 'LS2N', name: 'Lab', roles: ['identifiers'] },
    { structureId: 2, lab: 'GeM', name: null, roles: ['management', 'identifiers'] },
  ] : u === 'broken' ? Promise.reject(new Error('down')) : []),
  list: async () => [{ username: 'lab-user', structureId: 2, lab: 'GeM', role: 'management' }],
  labs: async () => [
    { structureId: 2, lab: 'GeM', name: 'Lab GeM', members: 3, followers: { management: ['lab-user'], identifiers: [] } },
    { structureId: 3, lab: 'OLD', name: null, members: 0, followers: { management: [], identifiers: [] } },
  ],
  add: async ({ role, addedBy }) => { if (role !== 'management') throw followerError('Invalid role', 400); calls.push(`labFollowers.add:${addedBy}`); return true; },
  remove: async () => false,
};
useServerStorage({
  kind: 'postgres',
  grist: null,
  tables: { records: async (table, filter) => (TABLES[table] || []).filter((r) => !filter || Object.entries(filter).every(([k, v]) => v.includes(r.fields[k]))) },
  workPorts: () => ({ tasks: port('tasks'), conflicts: port('conflicts'), peerGroups: port('peerGroups'), reports: port('reports') }),
  labFollowers,
  // Summary of « Mon suivi »: echoes the labs and roles it is asked for.
  followUpSummary: { summary: async (labs) => ({ labs }) },
});

/** Last handler of a route (after its guards: requireSuperAdmin, requireEstablishmentScope…), called directly. */
const handlerOf = (method, routePath) => {
  // Express 5 exposes app.router; app._router is the Express 4 name (a stale local node_modules).
  const stack = app._router ? app._router.stack : app.router.stack;
  const layer = stack.find((l) => l.route && l.route.methods[method]
    && [].concat(l.route.path).includes(routePath));
  if (!layer) throw new Error(`route not found: ${method.toUpperCase()} ${routePath}`);
  return layer.route.stack[layer.route.stack.length - 1].handle;
};
const call = (method, routePath, { params = {}, body } = {}) => new Promise((resolve, reject) => {
  const req = {
    method: method.toUpperCase(), params, body, query: {}, path: routePath,
    session: { user: { preferred_username: 'admin-user', access: { isSuperAdmin: true, allSlugs: true, labAnchors: [] } } },
    get: () => undefined,
  };
  const res = {
    statusCode: 200,
    status(c) { this.statusCode = c; return this; },
    json(b) { resolve({ status: this.statusCode, body: b }); return this; },
    send(b) { resolve({ status: this.statusCode, body: b }); return this; },
    type() { return this; },
    set() { return this; },
    setHeader() {},
  };
  Promise.resolve(handlerOf(method, routePath)(req, res, reject)).catch(reject);
});

(async () => {
  check('HAS_TASKS without a Grist key (PostgreSQL by default)', CAPABILITIES.HAS_TASKS, true);
  check('labs of a lab account at login: read without a Grist variable', await resolveAnnuaireLabs('lab-user'), ['LS2N']);
  check('author mentions: read without a Grist variable', (await resolveAuthorMentions(['Alice Martin'])).map((m) => m.name), ['Alice Martin']);

  const answers = {
    tasks: await call('get', '/api/tasks'),
    conflicts: await call('get', '/api/import-conflicts'),
    peerGroups: await call('get', '/api/benchmark/peer-groups'),
    reports: await call('get', '/api/reports'),
    structuresCsv: await call('post', '/api/sync-structures-csv'),
  };
  for (const [name, r] of Object.entries(answers)) {
    check(`${name}: answered without a Grist variable`, [r.status, /GRIST/.test(JSON.stringify(r.body))], [r.status < 500 ? r.status : 'not 5xx', false]);
  }
  check('tasks: list read from the work ports', answers.tasks.body, { tasks: [] });
  check('import conflicts: tables read from the work ports', answers.conflicts.body, { tables: [] });
  check('peer lists: read from the work ports', answers.peerGroups.body, { groups: [] });
  check('structures.csv: written from the directory tables', [answers.structuresCsv.body, fs.existsSync(process.env.CDB_STRUCT_PATH)], [{ success: true, count: 1 }, true]);
  check('work ports reached', ['tasks.ensure', 'tasks.tasks', 'conflicts.tables', 'peerGroups.list'].every((c) => calls.includes(c)), true);

  // Follow-up portfolio: its labs join a lab scope (no duplicate), never widen an institution scope, and a storage
  // failure leaves the login with an empty portfolio.
  const lab = await addFollowedLabs({ allSlugs: false, labAnchors: ['ls2n'] }, 'lab-user');
  check('portfolio: labs added to the scope', lab.labAnchors, ['ls2n', 'gem']);
  check('portfolio: roles kept in access.follows', lab.follows.map((f) => `${f.lab}:${f.roles.join('+')}`), ['LS2N:identifiers', 'GeM:management+identifiers']);
  check('portfolio: institution scope unchanged', (await addFollowedLabs({ allSlugs: true, labAnchors: [] }, 'lab-user')).labAnchors, []);
  check('portfolio: storage failure ⇒ empty', await addFollowedLabs({ allSlugs: false, labAnchors: [] }, 'broken'), { allSlugs: false, labAnchors: [], follows: [] });
  const portfolio = await call('get', '/api/admin/follow-up');
  check('portfolio: list and labs', [portfolio.status, portfolio.body.followers.length, portfolio.body.labs[0].lab], [200, 1, 'GeM']);
  const named = await call('post', '/api/admin/follow-up', { body: { username: 'lab-user', structureId: 2, role: 'management' } });
  check('portfolio: naming by the session user', [named.status, named.body, calls.includes('labFollowers.add:admin-user')], [200, { added: true }, true]);
  check('portfolio: store error ⇒ its status', await call('post', '/api/admin/follow-up', { body: { username: 'x', structureId: 2, role: 'central' } }),
    { status: 400, body: { error: 'Invalid role' } });
  check('portfolio: withdrawal', (await call('post', '/api/admin/follow-up/remove', { body: { username: 'x', structureId: 2, role: 'management' } })).body, { removed: false });

  // Summary of « Mon suivi »: every lab with staff for an institution right, the session's portfolio otherwise.
  const summaryAs = (access) => new Promise((resolve, reject) => {
    const req = { method: 'GET', params: {}, query: {}, path: '/api/follow-up/summary', session: { user: { preferred_username: 'u', access } }, get: () => undefined };
    const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); return this; }, set() { return this; } };
    Promise.resolve(handlerOf('get', '/api/follow-up/summary')(req, res, reject)).catch(reject);
  });
  check('summary: institution right ⇒ every lab with staff, both roles', (await summaryAs({ allSlugs: true, labAnchors: [] })).body.labs,
    [{ structureId: 2, lab: 'GeM', name: 'Lab GeM', roles: ['management', 'identifiers'] }]);
  check('summary: portfolio of the session', (await summaryAs({ allSlugs: false, labAnchors: ['ls2n'], follows: [{ structureId: 1, lab: 'LS2N', name: 'Lab', roles: ['identifiers'] }] })).body.labs,
    [{ structureId: 1, lab: 'LS2N', name: 'Lab', roles: ['identifiers'] }]);
  check('summary: no portfolio ⇒ no lab', (await summaryAs({ allSlugs: false, labAnchors: ['ls2n'] })).body.labs, []);

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(ko ? `\n${ko} failure(s)` : '\nAll checks passed');
  process.exit(ko ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
