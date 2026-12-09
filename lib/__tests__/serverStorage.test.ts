// Directory storage of the Node server (druid-internal docs/plan-retrait-grist.md, lots 1-2): PostgreSQL only, no Grist
// document nor key. The PostgreSQL pool only connects on the first query: nothing is reached here.
import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServerStorage } from '../../server/apiV1';

describe('createServerStorage (server/apiV1.ts)', () => {
  const appRoot = mkdtempSync(join(tmpdir(), 'druid-storage-'));
  const databaseUrl = 'postgres://druid_app@127.0.0.1:1/druid';

  it('serves every port from PostgreSQL, without a Grist document nor key', () => {
    const storage = createServerStorage({ appRoot, databaseUrl });
    expect(storage.workPorts).toBeTypeOf('function');
    expect(storage.tables).toBeDefined();
    expect('grist' in storage).toBe(false);
    expect('axisCorrections' in storage.publications).toBe(false);
  });

  it('needs its database', () => {
    expect(() => createServerStorage({ appRoot } as any)).toThrow('The directory storage needs DRUID_DATABASE_URL');
    rmSync(appRoot, { recursive: true, force: true });
  });
});
