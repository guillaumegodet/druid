// Contract of the directory repository (druid-internal docs/plan-migration-postgresql.md, lot 6 a): the Grist and the
// PostgreSQL implementations answer the same on the same data — the fictitious directory of fixtures/, served by a
// fake Grist on one side, imported into PostgreSQL (lib/migration) on the other. The only differences allowed are the
// ones the import documents (Grist rows it does not import). Needs DATABASE_URL (druid_owner: the import empties
// tables); run by the « database » CI job and `npm run test:db`. Rolled back: nothing is left in the database.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { sql } from 'kysely';
import { createDb } from '../db/client';
import { createGristDirectoryRepository, type DirectoryRepository, type GristClient } from '../directory/repository';
import { createPgDirectoryRepository } from '../directory/pg/repository';
import { readRecords } from '../directory/pg/recordFields';
import type { GristRecord } from '../directory/gristMapping';
import { transformDirectory } from '../migration/gristToPg';
import { transformWork } from '../migration/gristToPgWork';
import { loadDirectory, loadWork } from '../migration/loadPg';
import { gristDirectoryFixture } from './fixtures/gristDirectory';
import { gristWorkFixture } from './fixtures/gristWork';
import { observeLdapFields } from '../directory/pg/ldapObserve';

const url = process.env.DATABASE_URL;
const db = url ? createDb({ connectionString: url, max: 1 }) : null;
afterAll(async () => { await db?.destroy(); });
vi.setConfig({ testTimeout: 30000 });
class Rollback extends Error {}

/** Read-only fake Grist serving the fixture tables. */
const fakeGrist = (tables: Record<string, GristRecord[]>): GristClient => {
  const no = async () => { throw new Error('read-only fake'); };
  return {
    docUpdatedAt: async () => 'v1',
    tableIds: async () => Object.keys(tables),
    records: async (table, filter) => (tables[table] || []).filter((r) =>
      !filter || Object.entries(filter).every(([col, values]) => values.includes(col === 'id' ? r.id : r.fields[col]))),
    columns: async () => [], sql: no, addColumns: no, updateColumns: no, addTables: no, addRecords: no, updateRecords: no, deleteRecords: no,
  } as GristClient;
};

/** Paths where two JSON values differ (`people[1].identifiers.orcid: "x" ≠ "y"`), to read a failed contract. */
const differences = (a: unknown, b: unknown, path = ''): string[] => {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const keys = [...new Set([...Object.keys(a as object), ...Object.keys(b as object)])];
    return keys.flatMap((k) => differences((a as any)[k], (b as any)[k], `${path}${Array.isArray(a) ? `[${k}]` : `.${k}`}`));
  }
  return [`${path}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`];
};

/**
 * Fields merged by source (PostgreSQL, druid-internal `docs/plan-maj-chercheurs.md`): once the LDAP values are observed
 * (ldapObserve.ts), both stores show the same values, but Grist locks them as LDAP fields while PostgreSQL shows their
 * provenance and lets them be corrected — documented difference, left out of the comparison.
 */
const withoutMergedMarks = (x: unknown) => JSON.parse(JSON.stringify(x ?? null), (_k, v) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
  const { fieldProvenance: _p, ...rest } = v;
  if (Array.isArray(rest.ldapFields)) rest.ldapFields = rest.ldapFields.filter((f: string) => !['birthDate', 'grade', 'contractType'].includes(f));
  return rest;
});
/** PostgreSQL as in production: the stored values seeded as sources, then the LDAP values observed. */
const mergeBySource = async (trx: any, ldapCache: Record<string, any>) => {
  await sql`SELECT seed_person_field_value('contract')`.execute(trx);
  await observeLdapFields(trx, ldapCache);
};

const LDAP = { 'dupont-a': { etat: 'ACTIF', civilite: 'Madame', categorie: 'ENSEIGNANT-CHERCHEUR', empCorps: '300', birthDate: '19800504' }, 'Petit-D': 'DEPART' };
const ALL = { all: true, labAnchors: [] };
const LAB1 = { all: false, labAnchors: ['lab1'] };
const LAB2 = { all: false, labAnchors: ['lab2'] };

describe.skipIf(!url)('DirectoryRepository contract: Grist = PostgreSQL', () => {
  it('people, structures, institutions, merges, ABES marks and labs of a uid', async () => {
    const dir = gristDirectoryFixture();
    const work = gristWorkFixture();
    const grist = createGristDirectoryRepository({
      grist: fakeGrist({ Annuaire: dir.Annuaire!, Etablissements: dir.Etablissements!, Structures: dir.Structures!, Fusions_log: work.Fusions_log! }),
      loadLdapCache: async () => ({ data: LDAP, version: 'l1' }),
    });
    const directory = transformDirectory(dir);
    const got: Record<string, [unknown, unknown]> = {};
    const both = async (name: string, read: (r: DirectoryRepository) => Promise<unknown>, pg: DirectoryRepository) => {
      got[name] = [await read(grist), await read(pg)];
    };
    await expect(db!.transaction().execute(async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      await loadDirectory(trx, directory.rows, directory.report);
      await loadWork(trx, transformWork(work, directory.rows).rows);
      await mergeBySource(trx, LDAP);
      const pg = createPgDirectoryRepository({ db: trx, loadLdapCache: async () => ({ data: LDAP, version: 'l1' }) });
      await both('people', async (r) => (await r.people(ALL)).items, pg);
      await both('people LAB1', async (r) => (await r.people(LAB1)).items, pg);
      await both('people LAB2', async (r) => (await r.people(LAB2)).items, pg);
      await both('people without LDAP', async (r) => r.people(ALL).then((x) => x.items.length), pg);
      await both('structures', async (r) => (await r.structures()).items, pg);
      await both('institutions', async (r) => (await r.institutions()).items, pg);
      await both('merges', async (r) => (await r.merges(10)).items, pg);
      await both('abes', async (r) => (await r.abesExports(ALL)).items, pg);
      await both('labs of Petit-D', (r) => r.labsOfUid('Petit-D', ALL), pg);
      await both('labs of ext_durand-c in LAB1', (r) => r.labsOfUid('ext_durand-c', LAB1), pg);
      await both('labs of dupont-a', (r) => r.labsOfUid('dupont-a', ALL), pg);
      got.pgUpdatedAt = [null, (await pg.people(ALL)).updatedAt];
      throw new Rollback();
    })).rejects.toBeInstanceOf(Rollback);

    for (const name of ['people', 'people LAB1', 'people LAB2', 'people without LDAP', 'institutions', 'merges', 'abes', 'labs of Petit-D',
      'labs of ext_durand-c in LAB1', 'labs of dupont-a']) {
      expect(differences(withoutMergedMarks(got[name][0]), withoutMergedMarks(got[name][1]), name)).toEqual([]);
    }
    const people = got.people[1] as any[];
    expect(people.map((p) => [p.id, p.gristRowId, p.affiliations.length])).toEqual([
      ['dupont-a', 101, 2], [expect.stringMatching(/^ext_martin-b/), 103, 1], ['ext_durand-c', 104, 1], ['Petit-D', 105, 1],
    ]);
    // The record says where its merged values come from: the parse of mapDirectoryRows must keep the field
    // (v2.19.0 shipped without it: no provenance label in the record).
    expect(people.find((p) => p.id === 'dupont-a')?.fieldProvenance?.birthDate).toMatchObject({ source: 'ldap', conflicts: 0 });
    // Structures: the Grist rows the import leaves out (duplicated local_id, no local_id) are the only difference.
    const gristStructures = (got.structures[0] as any[]).filter((s) => !['S-13', 'S-14'].includes(s.id));
    expect(differences(gristStructures, got.structures[1], 'structures')).toEqual([]);
    expect(Object.fromEntries(Object.entries(got).filter(([name]) => name !== 'pgUpdatedAt')
      .map(([name, [, pgRead]]) => [name, withoutMergedMarks(pgRead)]))).toMatchSnapshot();
    expect(got.pgUpdatedAt[1]).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  // The version of the lists is the last audit row by its numeric id: a text comparison would keep '999' above
  // '1000' and the people list cached on it would never be reloaded (ORCID settled by an arbitration never shown).
  it('the version of the lists follows the numeric id of the audit log', async () => {
    const directory = transformDirectory(gristDirectoryFixture());
    const seen: { updatedAt: string; orcid: string }[] = [];
    await expect(db!.transaction().execute(async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      await loadDirectory(trx, directory.rows, directory.report);
      const pg = createPgDirectoryRepository({ db: trx, loadLdapCache: async () => ({ data: {}, version: 'l1' }) });
      const orcidOf = async () => (await pg.people(ALL)).items.find((p) => p.id === 'dupont-a')!.identifiers.orcid ?? '';
      // Next ids: 999 (or 9999…, above the rows already there), then 1000… — '1000' sorts below '999' as text.
      const { rows: [{ max }] } = await sql<{ max: string | null }>`SELECT max(id)::text AS max FROM audit_log`.execute(trx);
      let base = 999;
      while (base <= Number(max ?? 0)) base = base * 10 + 9;
      await sql`ALTER TABLE audit_log ALTER COLUMN id RESTART WITH ${sql.raw(String(base))}`.execute(trx);
      await sql`INSERT INTO audit_log (table_name, action, at) VALUES ('person', 'update', '2030-01-01T00:00:00Z')`.execute(trx);
      seen.push({ updatedAt: (await pg.people(ALL)).updatedAt, orcid: await orcidOf() });
      const person = await trx.selectFrom('person').select('id').where('uid', '=', 'dupont-a').executeTakeFirstOrThrow();
      await trx.deleteFrom('person_identifier').where('person_id', '=', person.id).where('scheme', '=', 'orcid').execute();
      await trx.insertInto('person_identifier').values({ person_id: person.id, scheme: 'orcid', value: '0000-0002-0000-0002', is_primary: true, source: 'test' } as any).execute();
      await sql`INSERT INTO audit_log (table_name, action, at) VALUES ('person_identifier', 'insert', '2030-01-02T00:00:00Z')`.execute(trx);
      seen.push({ updatedAt: (await pg.people(ALL)).updatedAt, orcid: await orcidOf() });
      throw new Rollback();
    })).rejects.toBeInstanceOf(Rollback);
    expect(seen[0].updatedAt).toBe('2030-01-01T00:00:00.000Z');
    expect(seen[1]).toEqual({ updatedAt: '2030-01-02T00:00:00.000Z', orcid: '0000-0002-0000-0002' });
  });

  // The Grist import used to keep the cell of the person's main row in extra.OpenAlex_ids when the A-ids of all its rows
  // read differently; the list and the record showed that partial copy. They read person_identifier only.
  it('OpenAlex A-ids: the person\'s list, never a former extra.OpenAlex_ids', async () => {
    const directory = transformDirectory(gristDirectoryFixture());
    let got: { list: string; record: string[] } | null = null;
    await expect(db!.transaction().execute(async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      await loadDirectory(trx, directory.rows, directory.report);
      await sql`UPDATE person SET extra = extra || '{"OpenAlex_ids": "A1"}'::jsonb WHERE uid = 'dupont-a'`.execute(trx);
      const pg = createPgDirectoryRepository({ db: trx, loadLdapCache: async () => ({ data: {}, version: 'l1' }) });
      const records = await readRecords(trx);
      got = {
        list: (await pg.people(ALL)).items.find((p) => p.id === 'dupont-a')!.identifiers.openalexIds ?? '',
        record: records.filter((r) => r.fields.uid_dyna === 'dupont-a').map((r) => r.fields.OpenAlex_ids),
      };
      throw new Rollback();
    })).rejects.toBeInstanceOf(Rollback);
    expect(got).toEqual({ list: 'A1|A2', record: ['A1|A2', 'A1|A2'] });
  });
});
