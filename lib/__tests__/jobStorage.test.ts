import { describe, it, expect } from 'vitest';
import { checkStorageEnv, jobContext, jobStorageFromEnv } from '../directory/jobStorage';

describe('jobStorage (druid-internal docs/plan-migration-postgresql.md, lot 3)', () => {
  it('PostgreSQL only, with no Grist variable (druid-internal docs/plan-retrait-grist.md, lot 2)', () => {
    expect(() => checkStorageEnv({ DRUID_DATABASE_URL: 'postgres://druid@db/druid' })).not.toThrow();
    expect(() => checkStorageEnv({ DRUID_STORAGE: 'postgres', DRUID_DATABASE_URL: 'postgres://druid@db/druid' })).not.toThrow();
    expect(() => jobStorageFromEnv({})).toThrow('The directory storage needs DRUID_DATABASE_URL');
    expect(() => jobStorageFromEnv({ DRUID_STORAGE: 'grist', VITE_GRIST_DOC_ID: 'doc', GRIST_API_KEY: 'k' }))
      .toThrow('DRUID_STORAGE=grist: the directory is stored in PostgreSQL only (Grist storage removed)');
  });

  it('a job has the institution right and reports its writes to onWrite', () => {
    const seen: string[] = [];
    const ctx = jobContext((w) => seen.push(`${w.kind} ${w.table}`));
    expect(ctx.scope).toEqual({ all: true, labAnchors: [] });
    ctx.audit({ table: 'Annuaire', kind: 'update', count: 1 });
    expect(seen).toEqual(['update Annuaire']);
    expect(() => jobContext().audit({ table: 'T', kind: 'create', count: 1 })).not.toThrow();
  });
});
