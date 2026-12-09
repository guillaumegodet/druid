// Write routes of the directory domain API (druid-internal docs/plan-migration-postgresql.md, lots 2 a-d): bodies
// checked before the command, read-only instance, command status passed through, audit header, LDAP routes kept to
// the institution right. The commands themselves (PostgreSQL) are covered by pgCommands.integration and
// pgLdapAlign.integration. Fictitious data.
import { describe, it, expect, vi } from 'vitest';
import { createDirectoryApi, AUDIT_HEADER } from '../directory/api';
import { ApiError } from '../directory/errors';
import type { CommandContext } from '../directory/ports';
import type { Researcher } from '../../types';

const researcher = (over: Partial<Researcher> = {}): Researcher => ({
  id: 'durand-a', uid: 'durand-a', gristRowId: 1, civility: 'F', lastName: 'Durand', firstName: 'Alice',
  displayName: 'DURAND Alice', email: 'alice@example.org', nationality: '', birthDate: '',
  employment: { employer: 'Université Exemple', institutionId: '', contractType: '', grade: '', internalTypology: '', startDate: '', endDate: '' },
  affiliations: [{ structureName: 'LAB-A', team: '', startDate: '2020', endDate: '', isPrimary: true }],
  identifiers: { orcid: '', idref: '', halId: '', scopusId: '' },
  ...over,
} as any);

const ALL = { all: true, labAnchors: [] };
const LAB_A = { all: false, labAnchors: ['laba'] };

/** Commands that record their calls; a lab right writing on record 2 is refused as the PostgreSQL commands do. */
const stubCommands = () => {
  const calls: string[] = [];
  const audited = (ctx: CommandContext, table: string, kind: 'create' | 'update', rows: number[]) =>
    ctx.audit({ table, kind, rows, count: rows.length });
  const commands = {
    calls,
    createPerson: vi.fn(async (_r: Researcher, ctx: CommandContext) => { calls.push('createPerson'); audited(ctx, 'Annuaire', 'create', [1000]); return { recordId: 1000 }; }),
    updatePerson: vi.fn(async (id: number, _r: Researcher, ctx: CommandContext) => {
      if (!ctx.scope.all && id === 2) throw new ApiError(403, 'Rows outside scope or unknown: Annuaire');
      calls.push(`updatePerson ${id}`);
      audited(ctx, 'Annuaire', 'update', [id]);
    }),
    setGroups: vi.fn(async () => { calls.push('setGroups'); }),
    markAbesSent: vi.fn(async (entries: unknown[]) => { calls.push('markAbesSent'); return entries.length; }),
    deletePerson: vi.fn(async () => ({ logIds: [7], deletedRows: [1] })),
    createInstitution: vi.fn(async () => ({ id: 12 })),
    updateInstitution: vi.fn(async (id: number) => { if (id !== 12) throw new ApiError(404, 'Unknown record'); }),
  };
  return commands;
};

const repository = { people: vi.fn(async () => ({ items: [], updatedAt: 'v1' })) } as any;

const call = async (method: string, path: string, body: unknown, bindings: Record<string, unknown> = {}) => {
  const commands = stubCommands();
  const resp = await createDirectoryApi().fetch(
    new Request(`http://druid.test${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    { repository, commands, publications: {} as any, scope: ALL, writeRefusal: null, ...bindings },
  );
  return { status: resp.status, body: await resp.json(), audit: resp.headers.get(AUDIT_HEADER), commands };
};

describe('write routes', () => {
  it('creates and updates through the routes, with the audit of the writes in a header', async () => {
    const created = await call('POST', '/api/v1/people', researcher({ uid: 'petit-c' }));
    expect(created.status).toBe(201);
    expect(created.body.recordId).toBe(1000);
    expect(JSON.parse(created.audit!)[0]).toMatchObject({ table: 'Annuaire', kind: 'create' });
    const updated = await call('PUT', '/api/v1/people/1', researcher());
    expect(updated).toMatchObject({ status: 200, body: { ok: true } });
    expect(updated.commands.updatePerson).toHaveBeenCalledWith(1, expect.objectContaining({ uid: 'durand-a' }), expect.objectContaining({ scope: ALL }));
    expect((await call('PATCH', '/api/v1/people/groups', { entries: [{ recordId: 1, groups: ['g'] }] })).status).toBe(200);
    expect((await call('POST', '/api/v1/abes-exports', { entries: [{ recordId: 1, hash: 'h' }], date: '2026-10-08' })).body).toEqual({ updated: 1 });
  });

  it('answers 400 on a malformed body, 403 on a refused write (read-only instance), the command status otherwise', async () => {
    expect((await call('PUT', '/api/v1/people/1', { lastName: 'X' })).status).toBe(400);
    expect((await call('PUT', '/api/v1/people/abc', researcher())).status).toBe(400);
    expect((await call('POST', '/api/v1/abes-exports', { entries: [], date: '8/10/2026' })).status).toBe(400);
    const refused = await call('PUT', '/api/v1/people/1', researcher(), { writeRefusal: { status: 403, error: 'Read-only instance: writes are disabled' } });
    expect(refused).toMatchObject({ status: 403, body: { error: 'Read-only instance: writes are disabled' } });
    expect(refused.commands.calls).toEqual([]);
    const outside = await call('PUT', '/api/v1/people/2', researcher({ uid: 'martin-b' }), { scope: LAB_A });
    expect(outside).toMatchObject({ status: 403, body: { error: 'Rows outside scope or unknown: Annuaire' } });
  });

  it('deletes a record, the body checked', async () => {
    const ok = await call('POST', '/api/v1/people/1/deletion', { author: 'admin', note: 'stray row' });
    expect(ok).toMatchObject({ status: 200, body: { logIds: [7], deletedRows: [1] } });
    expect(ok.commands.deletePerson).toHaveBeenCalledWith(1, { author: 'admin', note: 'stray row' }, expect.objectContaining({ scope: ALL }));
    expect((await call('POST', '/api/v1/people/1/deletion', { note: 'no author' })).status).toBe(400);
  });

  it('keeps the reads open on a read-only instance', async () => {
    const resp = await createDirectoryApi().fetch(new Request('http://druid.test/api/v1/people'), {
      repository, commands: stubCommands() as any, publications: {} as any, scope: ALL, writeRefusal: { status: 403, error: 'Read-only instance: writes are disabled' },
    });
    expect(resp.status).toBe(200);
  });

  it('has no write route without commands', async () => {
    expect((await call('PUT', '/api/v1/people/1', researcher(), { commands: undefined })).status).toBe(404);
  });
});

describe('LDAP routes', () => {
  it('has no LDAP route on an instance without LDAP, and keeps them to the institution right', async () => {
    const ldap = { diff: vi.fn(async () => ({ rows: [] })) };
    const get = (scope: any, withLdap: boolean) => createDirectoryApi().fetch(new Request('http://druid.test/api/v1/ldap/diff'),
      { repository, commands: stubCommands() as any, publications: {} as any, scope, writeRefusal: null, ...(withLdap ? { ldap } : {}) } as any);
    expect((await get(ALL, false)).status).toBe(404);
    expect((await get(LAB_A, true)).status).toBe(403);
    expect((await get(ALL, true)).status).toBe(200);
  });
});

describe('employing institutions (Administration › Institutions)', () => {
  const input = { name: 'U PARIS NANTERRE', label: 'Université Paris Nanterre', uai: '0921204J', ror: 'https://ror.org/013bkhk48', idref: '026403587' };

  it('is served by POST and PUT /api/v1/institutions, the body checked', async () => {
    const created = await call('POST', '/api/v1/institutions', input);
    expect(created).toMatchObject({ status: 201, body: { id: 12 } });
    expect((await call('PUT', '/api/v1/institutions/12', { ...input, label: 'Paris Nanterre' })).status).toBe(200);
    expect((await call('PUT', '/api/v1/institutions/13', input)).status).toBe(404);
    expect((await call('POST', '/api/v1/institutions', { label: 'no name' })).status).toBe(400);
    expect((await call('PUT', '/api/v1/institutions/abc', input)).status).toBe(400);
  });
});
