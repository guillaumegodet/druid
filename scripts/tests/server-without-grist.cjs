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
// Work ports whose every method answers an empty list (or the given rows), and remembers it was called.
const calls = [];
const port = (name, rows = {}) => new Proxy({}, { get: (_, m) => async () => { calls.push(`${name}.${String(m)}`); return rows[m] || []; } });
// Tasks of « Mon suivi » (scripts/lib/follow_up.mjs): a management and an identifiers task in the labs the
// correspondent follows, a central one, a management one in a lab it follows for the identifiers only, and one the
// lab sent back to the central team (« I don't know »).
const TASK_ROWS = [
  { id: 1, fields: { type: 'annuaire_depart_a_dater', labo: 'GeM', statut: 'a_faire' } },
  { id: 2, fields: { type: 'orcid_deux_ids', labo: 'LS2N', statut: 'a_faire' } },
  { id: 3, fields: { type: 'idref_creer', labo: 'GeM', statut: 'a_faire' } },
  { id: 4, fields: { type: 'annuaire_depart_a_dater', labo: 'LS2N', statut: 'a_faire' } },
  { id: 5, fields: { type: 'annuaire_depart_a_dater', labo: 'GeM', statut: 'a_faire', renvoye_le: '2026-12-12T09:00:00.000Z', renvoye_par: 'lab-user' } },
];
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
  workPorts: () => ({ tasks: port('tasks', { tasks: TASK_ROWS }), conflicts: port('conflicts'), peerGroups: port('peerGroups'), reports: port('reports') }),
  labFollowers,
  // Summary of « Mon suivi »: echoes the labs and roles it is asked for.
  followUpSummary: { summary: async (labs) => ({ labs }) },
});

/** Every handler of a route (guards first), run in order as Express would, for the given access. */
const routeAs = (access, method, routePath, { params = {}, body, query = {} } = {}) => new Promise((resolve, reject) => {
  const stack = app._router ? app._router.stack : app.router.stack;
  const layer = stack.find((l) => l.route && l.route.methods[method] && [].concat(l.route.path).includes(routePath));
  if (!layer) return reject(new Error(`route not found: ${method.toUpperCase()} ${routePath}`));
  const req = { method: method.toUpperCase(), params, body, query, path: routePath, session: { user: { preferred_username: 'lab-user', access } }, get: () => undefined };
  const res = {
    statusCode: 200,
    status(c) { this.statusCode = c; return this; },
    json(b) { resolve({ status: this.statusCode, body: b }); return this; },
    set() { return this; },
  };
  const handlers = layer.route.stack.map((l) => l.handle);
  const next = (i) => (err) => (err ? reject(err) : Promise.resolve(handlers[i](req, res, next(i + 1))).catch(reject));
  next(0)();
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
    tasks: await routeAs({ isSuperAdmin: true, allSlugs: true, labAnchors: [] }, 'get', '/api/tasks'),
    conflicts: await call('get', '/api/import-conflicts'),
    peerGroups: await call('get', '/api/benchmark/peer-groups'),
    reports: await call('get', '/api/reports'),
    structuresCsv: await call('post', '/api/sync-structures-csv'),
  };
  for (const [name, r] of Object.entries(answers)) {
    check(`${name}: answered without a Grist variable`, [r.status, /GRIST/.test(JSON.stringify(r.body))], [r.status < 500 ? r.status : 'not 5xx', false]);
  }
  check('tasks: list read from the work ports', answers.tasks.body.tasks.map((t) => t.id), [1, 2, 3, 4, 5]);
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

  // Tasks within the portfolio: the families of the roles held, in the labs followed; never the central team's; an
  // unseen task answers 404; creating stays with the super admins.
  const correspondent = { allSlugs: false, labAnchors: ['ls2n', 'gem'], follows: [
    { structureId: 1, lab: 'LS2N', name: 'Lab', roles: ['identifiers'] },
    { structureId: 2, lab: 'GeM', name: null, roles: ['management', 'identifiers'] },
  ] };
  const ids = (r) => (r.body.tasks || []).map((t) => t.id);
  check('tasks: a correspondent sees its families in its labs', ids(await routeAs(correspondent, 'get', '/api/tasks')), [1, 2]);
  check('tasks: an institution right sees every lab, not the central tasks', ids(await routeAs({ allSlugs: true, labAnchors: [] }, 'get', '/api/tasks')), [1, 2, 4]);
  check('tasks: a lab right without portfolio is refused', (await routeAs({ allSlugs: false, labAnchors: ['ls2n'] }, 'get', '/api/tasks')).status, 403);
  check('tasks: events of a central task ⇒ 404', (await routeAs(correspondent, 'get', '/api/tasks/:id/events', { params: { id: '3' } })).status, 404);
  check('tasks: transition outside the roles held ⇒ 404', (await routeAs(correspondent, 'post', '/api/tasks/:id/transition', { params: { id: '4' }, body: { statut: 'en_cours' } })).status, 404);
  const moved = await routeAs(correspondent, 'post', '/api/tasks/:id/transition', { params: { id: '1' }, body: { statut: 'en_cours' } });
  check('tasks: transition of its own task', [moved.status, moved.body.task?.statut], [200, 'en_cours']);
  check('tasks: comment on its own task', (await routeAs(correspondent, 'post', '/api/tasks/:id/events', { params: { id: '2' }, body: { action: 'commentaire', detail: 'Vu' } })).status, 200);
  check('tasks: creation stays with the super admins', (await routeAs(correspondent, 'post', '/api/tasks', { body: { type: 'autre' } })).status, 403);
  // « I don't know »: the task goes to the central team, which alone hands it back.
  const handedOver = await routeAs(correspondent, 'post', '/api/tasks/:id/handover', { params: { id: '1' }, body: { note: 'Pas d’information' } });
  check('tasks: « I don\'t know » sends its task to the central team', [handedOver.status, !!handedOver.body.task?.renvoye_le, handedOver.body.task?.statut], [200, true, 'a_faire']);
  check('tasks: a task sent back is no longer the lab\'s', (await routeAs(correspondent, 'post', '/api/tasks/:id/handover', { params: { id: '5' }, body: {} })).status, 404);
  check('tasks: only the central team hands a task back', (await routeAs({ allSlugs: true, labAnchors: [] }, 'post', '/api/tasks/:id/handover', { params: { id: '5' }, body: { back: true } })).status, 403);
  const back = await routeAs({ isSuperAdmin: true, allSlugs: true, labAnchors: [] }, 'post', '/api/tasks/:id/handover', { params: { id: '5' }, body: { back: true } });
  check('tasks: the central team hands it back to the lab', [back.status, back.body.task?.renvoye_le], [200, '']);
  check('tasks: handing back a task with the lab ⇒ 400', (await routeAs({ isSuperAdmin: true, allSlugs: true, labAnchors: [] }, 'post', '/api/tasks/:id/handover', { params: { id: '2' }, body: { back: true } })).status, 400);

  // LDAP arrivals: the institution tools, or a correspondent for the lab management (the accounts of its labs only).
  check('LDAP moves: identifiers role only ⇒ refused', (await routeAs({ allSlugs: false, labAnchors: ['ls2n'], follows: [correspondent.follows[0]] }, 'get', '/api/ldap/moves', { query: { since: '2026-01-01' } })).status, 403);
  check('LDAP moves: management correspondent admitted (no LDAP here ⇒ 404)', (await routeAs(correspondent, 'get', '/api/ldap/moves', { query: { since: '2026-01-01' } })).status, 404);
  check('LDAP person: lab right without follow-up ⇒ refused', (await routeAs({ allSlugs: false, labAnchors: ['ls2n'] }, 'get', '/api/ldap/person/:uid', { params: { uid: 'dupont-a' } })).status, 403);
  check('LDAP person: identifiers role only ⇒ refused', (await routeAs({ allSlugs: false, labAnchors: ['ls2n'], follows: [correspondent.follows[0]] }, 'get', '/api/ldap/person/:uid', { params: { uid: 'dupont-a' } })).status, 403);
  check('LDAP person: management correspondent admitted (no LDAP here ⇒ 404)', (await routeAs(correspondent, 'get', '/api/ldap/person/:uid', { params: { uid: 'dupont-a' } })).status, 404);

  // Alignment runs (D5): a correspondent for the identifiers launches the incremental search of one lab it follows.
  const run = (access, query, source = 'orcid') => routeAs(access, 'get', '/api/align/:source/trigger', { params: { source }, query });
  const management = { allSlugs: false, labAnchors: ['gem'], follows: [{ structureId: 2, lab: 'GeM', name: null, roles: ['management'] }] };
  check('align runs: management role only ⇒ refused', (await run(management, { labo: 'GeM' })).status, 403);
  check('align runs: a lab not followed ⇒ refused', (await run(correspondent, { labo: 'CRINI' })).status, 403);
  check('align runs: no lab ⇒ refused', (await run(correspondent, {})).status, 403);
  check('align runs: --force refused', (await run(correspondent, { labo: 'LS2N', force: '1' })).status, 403);
  check('align runs: --limit, --record, push refused', [(await run(correspondent, { labo: 'LS2N', limit: '5' })).status,
    (await run(correspondent, { labo: 'LS2N', record: '12' })).status, (await run(correspondent, { labo: 'LS2N', mode: 'push' })).status], [403, 403, 403]);
  check('align runs: estimate of a lab not followed ⇒ refused', (await routeAs(correspondent, 'get', '/api/align/estimate', { query: { labo: 'CRINI' } })).status, 403);
  // IdRef: the same rules (what is done in IdRef itself stays with the central team, as idref_* tasks).
  const idref = (access, query) => routeAs(access, 'get', '/api/sync-idref-trigger', { query });
  check('align runs: IdRef of a lab not followed, --force, --limit, --record refused', [(await idref(correspondent, { labo: 'CRINI', mode: 'align' })).status,
    (await idref(correspondent, { labo: 'LS2N', mode: 'align', force: '1' })).status, (await idref(correspondent, { labo: 'LS2N', mode: 'align', limit: '5' })).status,
    (await idref(correspondent, { labo: 'LS2N', mode: 'align', record: '12' })).status, (await idref(management, { labo: 'GeM', mode: 'align' })).status], [403, 403, 403, 403, 403]);
  check('align runs: IdRef stop outside its labs ⇒ 404', (await routeAs(correspondent, 'post', '/api/sync-idref-stop')).status, 404);
  check('align runs: IdRef progress readable by a correspondent', (await routeAs(correspondent, 'get', '/api/sync-idref-progress')).status, 200);
  check('align runs: stop of a run outside its labs ⇒ 404', (await routeAs(correspondent, 'post', '/api/align/:source/stop', { params: { source: 'hal' } })).status, 404);

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(ko ? `\n${ko} failure(s)` : '\nAll checks passed');
  process.exit(ko ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
