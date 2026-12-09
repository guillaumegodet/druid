// Directory storage of the Node server without any Grist variable (druid-internal docs/plan-retrait-grist.md, lot 1):
// PostgreSQL by default, no Grist document required, the axis corrections of the Grist document of Centrale no longer
// read (D2). The PostgreSQL pool only connects on the first query: nothing is reached here.
import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServerStorage } from '../../server/apiV1';

describe('createServerStorage (server/apiV1.ts)', () => {
  const appRoot = mkdtempSync(join(tmpdir(), 'druid-storage-'));
  const databaseUrl = 'postgres://druid_app@127.0.0.1:1/druid';

  it('PostgreSQL by default, without a Grist document nor key', async () => {
    const storage = createServerStorage({ appRoot, databaseUrl });
    expect(storage.kind).toBe('postgres');
    expect(storage.grist).toBeNull();
    expect(storage.workPorts).toBeTypeOf('function');
    expect(await storage.publications.axisCorrections('ec-nantes')).toBeNull();
  });

  it('PostgreSQL needs its database', () => {
    expect(() => createServerStorage({ appRoot })).toThrow('DRUID_STORAGE=postgres needs DRUID_DATABASE_URL');
  });

  it('Grist storage (until lot 2) still needs its document', () => {
    expect(() => createServerStorage({ appRoot, storage: 'grist' })).toThrow('DRUID_STORAGE=grist needs VITE_GRIST_DOC_ID');
    const storage = createServerStorage({ appRoot, storage: 'grist', gristDocId: 'doc', gristApiKey: 'k' });
    expect(storage.kind).toBe('grist');
    expect(storage.grist).not.toBeNull();
    rmSync(appRoot, { recursive: true, force: true });
  });
});
