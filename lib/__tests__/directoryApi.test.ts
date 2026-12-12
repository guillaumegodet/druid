// Directory domain API (docs/decisions/0001-postgresql-seul-stockage.md): routes, lab scope, Node session
// adapter. The PostgreSQL repository and stores are covered by the *.integration tests. Fictitious data only.
import { describe, it, expect, vi } from 'vitest';
import { createDirectoryApi, AUDIT_HEADER } from '../directory/api';
import type { DirectoryRepository } from '../directory/ports';
import { scopeOfSession } from '../../server/apiV1';
import type { PublicationsStore } from '../publications/store';

const ALL = { all: true, labAnchors: [] };

describe('createDirectoryApi', () => {
  const stubRepository = (): DirectoryRepository & { people: ReturnType<typeof vi.fn>; merges: ReturnType<typeof vi.fn> } => ({
    people: vi.fn(async () => ({ items: [{ id: 'durand-a' } as any], updatedAt: 'v1' })),
    structures: vi.fn(async () => ({ items: [], updatedAt: 'v1' })),
    institutions: vi.fn(async () => ({ items: [], updatedAt: 'v1' })),
    merges: vi.fn(async () => ({ items: [], updatedAt: 'v1' })),
    abesExports: vi.fn(async () => ({ items: [], updatedAt: 'v1' })),
    labsOfUid: vi.fn(async () => []),
    duplicates: vi.fn(),
    recordRows: vi.fn(async () => []),
    invalidate: vi.fn(),
  });
  const stubPublications = (): PublicationsStore & { newsletter: ReturnType<typeof vi.fn> } => ({
    newsletter: vi.fn(async () => []),
    newsletterSlugOf: vi.fn(async () => null),
    updateNewsletterItem: vi.fn(),
    newsletterWorkIds: vi.fn(async () => new Set<string>()),
    addNewsletterItem: vi.fn(async () => null),
    axisReviews: vi.fn(async () => []),
    saveAxisReview: vi.fn(async (_slug: string, input: any, actor: string) => ({ ...input, doi: '', title: '', axes: input.axes ?? [], autoAxis: '', autoConfidence: null, author: actor, note: '', updatedAt: '' })),
    deleteAxisReview: vi.fn(async (_slug: string, workKey: string) => workKey === 'doi:10.1/known'),
  });
  const call = (path: string, bindings: any, method = 'GET', body?: unknown) =>
    createDirectoryApi().fetch(new Request(`http://druid.test${path}`, {
      method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
    }), { publications: stubPublications(), ...bindings });

  describe('axis reviews', () => {
    const LAB = { all: false, labAnchors: ['imn'] };
    const bindings = (publications: Partial<PublicationsStore> = {}) =>
      ({ repository: stubRepository(), commands: {}, scope: LAB, actor: 'user1', publications: { ...stubPublications(), ...publications } });

    it('lists the reviews of a structure for any authenticated user', async () => {
      const resp = await call('/api/v1/axis-reviews/other-lab', bindings());
      expect(resp.status).toBe(200);
      expect(await resp.json()).toEqual({ items: [] });
    });

    it('writes within the scope only, with a valid body, under the actor', async () => {
      const b = bindings();
      const ok = await call('/api/v1/axis-reviews/imn', b, 'PUT', { workKey: 'doi:10.1/x', decision: 'corrected', axes: ['Énergie'], note: 'n' });
      expect(ok.status).toBe(200);
      expect((await ok.json()).item).toMatchObject({ workKey: 'doi:10.1/x', decision: 'corrected', axes: ['Énergie'], author: 'user1' });
      expect(ok.headers.get('X-Druid-Audit')).toContain('axis_review');
      expect((await call('/api/v1/axis-reviews/other-lab', bindings(), 'PUT', { workKey: 'k', decision: 'confirmed' })).status).toBe(403);
      expect((await call('/api/v1/axis-reviews/imn', bindings(), 'PUT', { workKey: 'k', decision: 'corrected', axes: [] })).status).toBe(400);
      expect((await call('/api/v1/axis-reviews/imn', bindings(), 'PUT', { workKey: 'k', decision: 'maybe' })).status).toBe(400);
    });

    it('deletes a review by its key', async () => {
      expect((await call('/api/v1/axis-reviews/imn?workKey=doi%3A10.1%2Fknown', bindings(), 'DELETE')).status).toBe(200);
      expect((await call('/api/v1/axis-reviews/imn?workKey=doi%3A10.1%2Funknown', bindings(), 'DELETE')).status).toBe(404);
      expect((await call('/api/v1/axis-reviews/imn', bindings(), 'DELETE')).status).toBe(400);
      expect((await call('/api/v1/axis-reviews/other-lab?workKey=k', bindings(), 'DELETE')).status).toBe(403);
    });
  });

  it('refuses a request without an authenticated user', async () => {
    const resp = await call('/api/v1/people', { repository: stubRepository(), scope: null });
    expect(resp.status).toBe(401);
    expect(await resp.json()).toEqual({ error: 'Unauthorized' });
  });

  it('answers the lists with the scope of the user, never cached by the browser', async () => {
    const repository = stubRepository();
    const scope = { all: false, labAnchors: ['laba'] };
    const resp = await call('/api/v1/people', { repository, scope });
    expect(resp.status).toBe(200);
    expect(resp.headers.get('cache-control')).toBe('no-store');
    expect(await resp.json()).toEqual({ items: [{ id: 'durand-a' }], updatedAt: 'v1' });
    expect(repository.people).toHaveBeenCalledWith(scope);
    expect((await call('/api/v1/structures', { repository, scope })).status).toBe(200);
    expect((await call('/api/v1/institutions', { repository, scope })).status).toBe(200);
  });

  it('narrows the people to one lab of the scope with ?lab= (lot 8 a)', async () => {
    const repository = stubRepository();
    expect((await call('/api/v1/people?lab=LAB-A', { repository, scope: ALL })).status).toBe(200);
    expect(repository.people).toHaveBeenLastCalledWith({ all: false, labAnchors: ['laba'] });
    expect((await call('/api/v1/people?lab=lab-a', { repository, scope: { all: false, labAnchors: ['laba', 'lab2b'] } })).status).toBe(200);
    expect(repository.people).toHaveBeenLastCalledWith({ all: false, labAnchors: ['laba'] });
    expect((await call('/api/v1/people?lab=LAB²B', { repository, scope: { all: false, labAnchors: ['laba'] } })).status).toBe(403);
    expect((await call('/api/v1/people?lab=', { repository, scope: ALL })).status).toBe(400);
    expect((await call('/api/v1/people?lab=--', { repository, scope: ALL })).status).toBe(400);
    expect(repository.people).toHaveBeenCalledTimes(2);
  });

  it('answers 404 on an unknown route or method and 502 when the storage fails', async () => {
    const repository = stubRepository();
    expect((await call('/api/v1/nothing', { repository, scope: ALL })).status).toBe(404);
    expect((await call('/api/v1/people', { repository, scope: ALL }, 'DELETE')).status).toBe(404);
    repository.people.mockRejectedValueOnce(new Error('connection refused'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const resp = await call('/api/v1/people', { repository, scope: ALL });
    spy.mockRestore();
    expect(resp.status).toBe(502);
    expect(await resp.json()).toEqual({ error: 'Directory storage unavailable' });
  });
});

describe('createDirectoryApi — institution tools and publications', () => {
  const LAB = { all: false, labAnchors: ['laba'] };
  const repository = () => ({
    people: vi.fn(), structures: vi.fn(), institutions: vi.fn(),
    merges: vi.fn(async (limit: number) => ({ items: [], updatedAt: String(limit) })),
    abesExports: vi.fn(async () => ({ items: [{ key: 'durand-a', hash: 'h', date: '' }], updatedAt: 'v1' })),
  });
  const call = async (path: string, scope: any, publications?: Partial<PublicationsStore>) => {
    const resp = await createDirectoryApi().fetch(new Request(`http://druid.test${path}`), {
      repository: repository() as any,
      publications: { newsletter: async () => [], ...publications } as any,
      scope,
    });
    return { status: resp.status, body: await resp.json() };
  };

  it('keeps the merge log to the institution right and bounds the limit', async () => {
    expect((await call('/api/v1/merges', LAB)).status).toBe(403);
    expect((await call('/api/v1/merges', ALL)).body.updatedAt).toBe('50');
    expect((await call('/api/v1/merges?limit=100000', ALL)).body.updatedAt).toBe('500');
    expect((await call('/api/v1/merges?limit=abc', ALL)).body.updatedAt).toBe('50');
  });

  it('serves the ABES fingerprints to every right (scoped by the repository)', async () => {
    expect((await call('/api/v1/abes-exports', LAB)).body.items).toHaveLength(1);
  });

  it('serves the newsletter of the user\'s structures only', async () => {
    expect((await call('/api/v1/newsletter', ALL)).status).toBe(400);
    expect((await call('/api/v1/newsletter?slug=LAB-A', LAB)).status).toBe(200);
    expect((await call('/api/v1/newsletter?slug=lab2b', LAB)).status).toBe(403);
    // The axis corrections of the side Grist document are gone with the Grist storage
    // (docs/decisions/0001-postgresql-seul-stockage.md).
    expect((await call('/api/v1/axis-corrections/ec-nantes', ALL)).status).toBe(404);
  });
});

describe('scopeOfSession (server/apiV1.ts)', () => {
  it('turns the Keycloak session access into a directory scope', () => {
    expect(scopeOfSession({})).toBeNull();
    expect(scopeOfSession({ session: {} })).toBeNull();
    expect(scopeOfSession({ session: { user: { access: { allSlugs: true, labAnchors: [] } } } })).toEqual({ all: true, labAnchors: [] });
    expect(scopeOfSession({ session: { user: { access: { allSlugs: false, labAnchors: ['laba'] } } } })).toEqual({ all: false, labAnchors: ['laba'] });
    // « Mon suivi »: the labs followed for the identifiers open their alignment; the management role does not.
    const follows = [{ lab: 'LS²N', roles: ['identifiers'] }, { lab: 'GeM', roles: ['management'] }];
    expect(scopeOfSession({ session: { user: { access: { allSlugs: false, labAnchors: ['ls2n', 'gem'], follows } } } }))
      .toEqual({ all: false, labAnchors: ['ls2n', 'gem'], alignLabs: ['ls2n'] });
  });

  it('gives a service token the institution scope (server.cjs restricts its routes)', () => {
    expect(scopeOfSession({ service: { name: 'druid-biblio' } })).toEqual({ all: true, labAnchors: [] });
    expect(scopeOfSession({ service: { name: '' } })).toBeNull();
  });
});

describe('publications writes (lot 2 f)', () => {
  const LAB = { all: false, labAnchors: ['laba'] };
  const make = () => {
    const writes: string[] = [];
    const slugs: Record<number, string> = { 3: 'laba', 4: 'lab2b' };
    const publications = {
      newsletterSlugOf: async (id: number) => slugs[id] ?? null,
      updateNewsletterItem: async (id: number, fields: Record<string, string>) => { writes.push(`Newsletter:${id}=${JSON.stringify(fields)}`); },
    } as unknown as PublicationsStore;
    const call = async (path: string, body: unknown, scope: any) => {
      const resp = await createDirectoryApi().fetch(
        new Request(`http://druid.test${path}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
        { repository: {} as any, publications, commands: {} as any, scope, writeRefusal: null },
      );
      return { status: resp.status, audit: resp.headers.get(AUDIT_HEADER) };
    };
    return { call, writes };
  };

  it('writes the editorial fields of a news item of the user\'s structures only', async () => {
    const { call, writes } = make();
    const ok = await call('/api/v1/newsletter/3', { fields: { statut: 'valide', valide_par: 'someone@example.org' } }, LAB);
    expect(ok.status).toBe(200);
    expect(JSON.parse(ok.audit!)[0]).toMatchObject({ table: 'Newsletter', rows: [3], fields: ['statut', 'valide_par'] });
    expect((await call('/api/v1/newsletter/4', { fields: { statut: 'valide' } }, LAB)).status).toBe(403);
    expect((await call('/api/v1/newsletter/9', { fields: { statut: 'valide' } }, ALL)).status).toBe(404);
    expect((await call('/api/v1/newsletter/3', { fields: { slug: 'lab2b' } }, ALL)).status).toBe(400);
    expect((await call('/api/v1/newsletter/3', { fields: { statut: 'whatever' } }, ALL)).status).toBe(400);
    expect(writes).toEqual(['Newsletter:3={"statut":"valide","valide_par":"someone@example.org"}']);
  });
});
