// Cloudflare Functions of « Mon suivi » for the anonymous visitor of the public demo (functions/_lib/followUp.js,
// functions/api/follow-up/summary.js, functions/api/tasks/[[path]].js), without a database: the capabilities follow the
// `followUp` feature of the instance, the routes exist on it only, every write to the tasks is refused, and /api/me
// still answers when the portfolio cannot be read. The data itself: lib/__tests__/demoFollowUp.integration.test.ts.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const GENERATED = new URL('../../functions/_generated/registry.js', import.meta.url);
if (!fs.existsSync(GENERATED)) {
  fs.mkdirSync(new URL('.', GENERATED), { recursive: true });
  fs.writeFileSync(GENERATED, '// Written by lib/__tests__/functionsFollowUp.test.ts: no instance.json.\nexport default null;\n');
}
const PG_BUNDLE = new URL('../../functions/_generated/pg.js', import.meta.url);
if (!fs.existsSync(PG_BUNDLE)) await createRequire(import.meta.url)('../../scripts/functions_pg_bundle.cjs').buildFunctionsPg();
const { onRequestGet: summary } = await import('../../functions/api/follow-up/summary.js');
const { onRequest: tasks } = await import('../../functions/api/tasks/[[path]].js');
const { buildUser, capabilitiesFor, onRequest: me } = await import('../../functions/api/me.js');
const { resolveInstance } = await import('../../functions/_lib/instance.js');
const { parseInstanceConfig } = createRequire(import.meta.url)('../../scripts/instances/instanceConfig.cjs');

const demoFile = JSON.parse(fs.readFileSync(new URL('../../instances/demo/instance.json', import.meta.url), 'utf8'));
const demo = resolveInstance({}, parseInstanceConfig(demoFile).config);
const centrale = resolveInstance({});
const call = (handler: any, path: string, { instance = demo, method = 'GET', params = {} }: { instance?: any; method?: string; params?: Record<string, unknown> } = {}) =>
  handler({
    request: new Request(`https://druid-demo.example.org${path}`, { method }),
    env: {}, params, data: { instance }, waitUntil: () => {},
  });

describe('« Mon suivi » of the visitor of the demo', () => {
  it('is a capability of the demo only, with the tasks', () => {
    expect(demo.features.followUp).toBe(true);
    expect([capabilitiesFor(demo).HAS_FOLLOW_UP, capabilitiesFor(demo).HAS_TASKS]).toEqual([true, true]);
    expect([capabilitiesFor(centrale).HAS_FOLLOW_UP, capabilitiesFor(centrale).HAS_TASKS]).toEqual([false, false]);
  });

  it('gives the visitor its portfolio as a correspondent, every lab still readable', () => {
    const follows = [{ structureId: 8, lab: 'LIRA', name: null, roles: ['management', 'identifiers'] }];
    const visitor = buildUser(null, [], capabilitiesFor(demo), demo, follows);
    expect(visitor.access).toMatchObject({ allowedSlugs: 'all', follows, followUpPortfolio: true, isSuperAdmin: false });
    expect(visitor.preferred_username).toBe('demo');
    expect((buildUser(null, [], capabilitiesFor(demo), demo).access as { followUpPortfolio?: boolean }).followUpPortfolio).toBeUndefined();
  });

  it('answers /api/me when the portfolio cannot be read (no database binding)', async () => {
    const body = await (await call(me, '/api/me')).json();
    expect([body.capabilities.HAS_FOLLOW_UP, body.access.follows, body.access.followUpPortfolio]).toEqual([true, undefined, undefined]);
  });

  it('serves the summary and the tasks on the demo only, and refuses every write', async () => {
    expect((await call(summary, '/api/follow-up/summary', { instance: centrale })).status).toBe(503);
    expect((await call(summary, '/api/follow-up/summary')).status).toBe(500);
    expect((await call(tasks, '/api/tasks', { instance: centrale })).status).toBe(404);
    for (const [method, params] of [['POST', {}], ['POST', { path: ['3', 'transition'] }], ['PATCH', { path: ['3'] }], ['POST', { path: ['3', 'handover'] }]] as const) {
      const r = await call(tasks, '/api/tasks', { method, params });
      expect([r.status, (await r.json()).error]).toEqual([403, 'Read-only instance: writes are disabled']);
    }
    expect((await call(tasks, '/api/tasks/assignees', { params: { path: ['assignees'] } })).status).toBe(404);
    expect((await call(tasks, '/api/tasks/x/events', { params: { path: ['x', 'events'] } })).status).toBe(404);
    // A read: the database binding is missing here.
    expect((await call(tasks, '/api/tasks')).status).toBe(500);
  });
});
