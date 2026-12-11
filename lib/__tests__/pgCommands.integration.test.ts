// Scenario of the directory commands (docs/decisions/0001-postgresql-seul-stockage.md): the commands run on
// the imported fixture; each step's result and the directory read back after it — records, structures, merge log, ABES
// marks — are snapshotted. The scenario was a contract with the Grist implementation until lot 2 of
// docs/decisions/0001-postgresql-seul-stockage.md: the snapshots hold the results both gave. Needs DATABASE_URL
// (druid_owner: the import
// empties tables); run by the « database » CI job and `npm run test:db`. Rolled back: nothing is left in the database.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { sql } from 'kysely';
import type { Researcher } from '../../types';
import type { Institution } from '../directory/gristMapping';
import { createDb } from '../db/client';
import type { CommandContext, DirectoryCommands, DirectoryRepository, DirectoryScope } from '../directory/ports';
import { createPgDirectoryCommands } from '../directory/pg/commands';
import { createPgDirectoryRepository } from '../directory/pg/repository';
import { transformDirectory } from '../seed/directory';
import { transformWork } from '../seed/work';
import { loadDirectory, loadWork } from '../seed/load';
import { gristDirectoryFixture, row } from './fixtures/gristDirectory';
import { gristWorkFixture } from './fixtures/gristWork';
import { digest } from './fixtures/digest';
import { buildMergeProposal, pickDefaultKeep, resolveMergeFields } from '../mergeProposal';

const url = process.env.DATABASE_URL;
const db = url ? createDb({ connectionString: url, max: 1 }) : null;
afterAll(async () => { await db?.destroy(); });
vi.setConfig({ testTimeout: 60000 });
class Rollback extends Error {}

const ALL: DirectoryScope = { all: true, labAnchors: [] };

/**
 * Record fields read back: the representations PostgreSQL normalizes are brought to one form (an empty text cell '' or
 * null, a civility « Mme » / « M. », a legacy validated status, the former Grist formula columns) — as when the
 * scenario was compared with the Grist implementation.
 */
const normalizedRows = (rows: { rowId: number; fields: Record<string, any> }[]) => rows.map((r) => ({
  rowId: r.rowId,
  fields: Object.fromEntries(Object.entries(r.fields)
    .filter(([k]) => !['institution_identifier', 'Alignement_annuaire'].includes(k))
    .map(([k, v]) => [k, k === 'Civilite' ? ({ MME: 'F', 'M.': 'M' } as Record<string, string>)[String(v).toUpperCase()] ?? v
      : k === 'validated_status' && ['INTERNE', 'EXTERNE'].includes(String(v)) ? 'PRESENT'
        : typeof v === 'string' ? v.trim() : v ?? ''])
    .filter(([, v]) => v !== '' && v !== null && v !== 0 && v !== false)
    .sort(([a], [b]) => a.localeCompare(b))),
}));
const ctxOf = (scope: DirectoryScope = ALL): CommandContext => ({ scope, actor: 'contract', audit: () => {} });
const TODAY = () => '2026-10-09';
interface Store { repo: DirectoryRepository; commands: DirectoryCommands }

/** One step of the scenario: its result (or error), then what the directory reads. */
type Step = (s: Store, people: Researcher[]) => Promise<unknown>;
const STEPS: [string, Step][] = [
  ['create a record (LDAP prefill, employer, identifiers, several LinkedIn URLs, validation)', (s) => s.commands.createPerson({
    id: '', uid: 'nouveau-x', civility: 'M', lastName: 'Nouveau', firstName: 'Xavier', displayName: '', email: 'x@example.org', nationality: 'FR',
    birthDate: '1990-01-02', hrId: '4321', photoUrl: ' https://photo.example.org/x.png ',
    employment: { employer: 'CNRS', contractType: 'TITULAIRE', grade: 'CR', startDate: '2024-09', endDate: '', fte: 0.8, researchFte: 0.5 } as any,
    affiliations: [{ structureName: 'LAB2', team: 'TEAMA', startDate: '2024', endDate: '', isPrimary: true }] as any,
    identifiers: { orcid: '0000-0003-0000-0005', idref: '', halId: 'xavier-nouveau', halIdNum: '12-34', scopusId: '', openalexId: '', openalexIds: '' },
    socials: { bluesky: '@x.bsky.social', mastodon: '', youtube: '', podcast: '', blog: '', linkedin: 'https://linkedin.com/in/x1, https://linkedin.com/in/x2' },
    profiles: { cvHal: 'https://cv.hal.science/x' },
    validation: { validated: true, validatedStatus: 'PRESENT', validationDate: '2026-10-01', validationSource: 'contrat', validationScope: ['statut'], validatedBy: 'alice' },
    ldapPrefill: { etat: 'N', date: '2026-10-08' },
  } as any, ctxOf())],
  ['create a record from a lab website import (directory URL, source; lot 8 d)', (s) => s.commands.createPerson({
    id: '', uid: '', civility: '', lastName: 'Importe', firstName: 'Ines', displayName: '', email: 'ines@example.org',
    employment: { employer: 'CNRS', contractType: 'DOCTORANT', grade: '' } as any,
    affiliations: [{ structureName: 'LAB1', team: 'TEAMA', startDate: '', isPrimary: true }] as any,
    identifiers: {}, groups: [], photoUrl: 'https://lab.example.org/ines.jpg', annuaireUrl: 'https://lab.example.org/annuaire/ines',
    profiles: { cvSiteLabo: 'https://lab.example.org/ines' }, importSource: 'Site LAB1',
  } as any, ctxOf())],
  ['write a directory URL on an existing record (site import)', (s, people) => {
    const r = people.find((p) => p.gristRowId === 104)!;
    return s.commands.updatePerson(104, { ...r, annuaireUrl: 'https://lab.example.org/annuaire/104' } as any, ctxOf());
  }],
  ['update a single-row record (identity, identifiers, links, employment, validation)', (s, people) => {
    const r = people.find((p) => p.gristRowId === 105)!;
    return s.commands.updatePerson(105, {
      ...r, lastName: 'Petit-Grand', firstName: 'Denis', civility: 'M', email: 'd@example.org', birthDate: '1975-03',
      identifiers: { ...r.identifiers, orcid: ' 0000-0004-0000-0004 ', scopusId: 'absent' },
      socials: { ...r.socials, linkedin: 'https://linkedin.com/in/d' }, profiles: { ...r.profiles, website: 'https://d.example.org' },
      employment: { ...r.employment, employer: 'NANTES UNIVERSITE', grade: 'MCF', startDate: '2010', endDate: '2031-08', fte: 1, researchFte: null },
      validation: { validated: false, validationScope: [] },
    } as any, ctxOf());
  }],
  ['secondary HAL identifiers: the primary one typed among them is dropped (IdHAL_i plan, lot 1)', (s, people) => {
    const r = people.find((p) => p.gristRowId === 104)!;
    return s.commands.updatePerson(104, { ...r, identifiers: { ...r.identifiers, halIdNum: '400004', halIdNumSecondary: '300002| 400004 ,200003' } } as any, ctxOf());
  }],
  ['secondary HAL identifiers: one made primary, the former primary becomes a secondary', (s, people) => {
    const r = people.find((p) => p.gristRowId === 104)!;
    return s.commands.updatePerson(104, { ...r, identifiers: { ...r.identifiers, halIdNum: '300002', halIdNumSecondary: '200003|400004' } } as any, ctxOf());
  }],
  ['add a secondary membership to the qualified record (reuses its SECONDAIRE row, creates another)', (s, people) => {
    const r = people.find((p) => p.gristRowId === 101)!;
    return s.commands.updatePerson(101, {
      ...r, affiliations: [
        { ...r.affiliations[0], isPrimary: true },
        { structureName: 'LAB2', team: 'TEAMA', startDate: '2023', endDate: '', isPrimary: false, gristRowId: 102 },
        { structureName: 'LAB1', team: '', startDate: '2001', endDate: '2005', isPrimary: false },
      ],
    } as any, ctxOf());
  }],
  ['remove a membership (deleted, snapshot in the merge log)', (s, people) => {
    const r = people.find((p) => p.gristRowId === 101)!;
    return s.commands.updatePerson(101, { ...r, affiliations: r.affiliations.filter((a) => a.structureName !== 'LAB1' || a.isPrimary) } as any, ctxOf());
  }],
  ['groups, OpenAlex author id, validations, ABES marks', async (s) => [
    await s.commands.setGroups([{ recordId: 101, groups: ['g1', 'g2'] }, { recordId: 104, groups: [] }], ctxOf()),
    await s.commands.setOpenalexId(104, 'A777', ctxOf()),
    await s.commands.applyValidations([{ recordId: 104, validation: { validated: true, validatedStatus: 'PARTI' as any, validationDate: '2026-10-02', validationScope: ['statut', 'rattachement'] } as any }], ctxOf()),
    await s.commands.markAbesSent([{ recordId: 105, hash: 'abc123' }], '2026-10-09', ctxOf()),
  ]],
  ['confirm memberships (author = the account by default), unconfirm one, refuse a bad date or a lab out of scope', async (s) => [
    await s.commands.confirmMemberships([
      { recordId: 101, confirmation: { date: '2026-12-08', source: 'Liste DRPI du 08/12/2026' } },
      { recordId: 105, confirmation: { date: '2026-12-01', source: 'Site LAB2', by: 'gestionnaire' } },
    ], ctxOf()),
    await s.commands.confirmMemberships([{ recordId: 104, confirmation: null }], ctxOf()),
    await s.commands.confirmMemberships([{ recordId: 101, confirmation: { date: 'hier' } }], ctxOf()).catch((e) => `${e.status} ${e.message}`),
    await s.commands.confirmMemberships([{ recordId: 105, confirmation: { date: '2026-12-01' } }], ctxOf({ all: false, labAnchors: ['nolab'] }))
      .catch((e) => `${e.status} ${e.message}`),
    (await s.repo.people(ALL)).items.flatMap((p) => p.affiliations.filter((a) => a.confirmation).map((a) => [a.gristRowId ?? p.gristRowId, a.confirmation])),
  ]],
  ['create a structure, then update it', async (s) => {
    const { id } = await s.commands.createStructure({ acronym: 'NEWLAB', officialName: 'Nouveau laboratoire', level: '4', type: 'UMR', nature: 'PUBLIC',
      parentStructure: 'LAB1', localId: 'U-NEWLAB' } as any, ctxOf());
    const created = (await s.repo.structures()).items.find((x) => x.id === id)!;
    await s.commands.updateStructure(Number(id.slice(2)), { ...created, type: 'EA', officialName: 'Laboratoire renommé', rorId: '05abcde67' } as any, ctxOf());
    return id;
  }],
  ['create an employing institution, update it, refuse a duplicate (row ids differ: fields compared)', async (s) => {
    const { id } = await s.commands.createInstitution({ name: 'U PARIS NANTERRE', label: 'Université Paris Nanterre', uai: '0921204J', ror: 'https://ror.org/013bkhk48' }, ctxOf());
    await s.commands.updateInstitution(id, { name: 'U PARIS NANTERRE', label: 'Université Paris Nanterre', uai: '0921204J', ror: '013bkhk48', idref: '026403587' }, ctxOf());
    const fieldsOf = ({ id: _id, ...rest }: Institution) => rest;
    return [
      fieldsOf((await s.repo.institutions()).items.find((e) => e.id === id)!),
      await s.commands.createInstitution({ name: 'u. paris-nanterre' }, ctxOf()).catch((e) => `${e.status} ${e.message}`),
      await s.commands.createInstitution({ name: 'INRIA', uai: '0921204J' }, ctxOf()).catch((e) => `${e.status} ${e.message}`),
      await s.commands.updateInstitution(id, { name: 'X' }, ctxOf({ all: false, labAnchors: ['lab1'] })).catch((e) => `${e.status} ${e.message}`),
      (await s.repo.people(ALL)).items.length,
    ];
  }],
  // ── Duplicates and merges (lot 6 c) ──
  ['qualify concomitant, unqualify, qualify successive with an end, then « à revoir »', async (s) => [
    await s.commands.qualifyDuplicates({ rowIds: [110, 111], principalRowId: 110, mode: 'concomitant', author: 'alice' }, ctxOf()),
    await s.commands.unqualifyDuplicates([110, 111], ctxOf()),
    await s.commands.qualifyDuplicates({ rowIds: [110, 111], principalRowId: 110, mode: 'successif', endDate: '2025-06', author: 'alice' }, ctxOf()),
    await s.commands.qualifyDuplicates({ rowIds: [110, 111], mode: 'a_revoir', author: 'bob' }, ctxOf()),
    await s.commands.qualifyDuplicates({ rowIds: [110, 111], mode: 'concomitant', author: 'bob' }, ctxOf()).catch((e) => `${e.status} ${e.message}`),
  ]],
  ['uid switch: refused onto a uid in use, then done', async (s) => [
    await s.commands.switchUid({ fromUid: 'ext_durand-c', toUid: 'dupont-a', author: 'alice' }, ctxOf()).catch((e) => `${e.status} ${e.message}`),
    await s.commands.switchUid({ fromUid: 'ext_durand-c', toUid: 'durand-c', author: 'alice' }, ctxOf()),
    await s.commands.switchUid({ fromUid: 'nobody', toUid: 'nobody-2', author: 'alice' }, ctxOf()).catch((e) => `${e.status} ${e.message}`),
  ]],
  ['merge the duplicate row as the assistant does (proposal → patch), then restore it', async (s) => {
    await s.commands.unqualifyDuplicates([110, 111], ctxOf());
    const rows = await s.repo.recordRows([110, 111], ALL);
    const columns = await s.commands.annuaireColumns();
    const { keep, drop } = pickDefaultKeep(rows[0], rows[1]);
    const fields = resolveMergeFields(buildMergeProposal(keep, drop, columns as any), '2026-10-09');
    const { logId } = await s.commands.mergeRows({ keepRowId: keep.rowId, dropRowId: drop.rowId, fields, author: 'alice', note: 'contrat' }, ctxOf());
    const restored = await s.commands.restoreMerge(logId, ctxOf());
    const again = await s.commands.restoreMerge(logId, ctxOf()).catch((e) => `${e.status} ${e.message}`);
    return { keep: keep.rowId, drop: drop.rowId, patch: Object.keys(fields).sort(), logId, restored, again };
  }],
  ['merge two different people (the absorbed person goes), refusals', async (s) => [
    await s.commands.mergeRows({ keepRowId: 104, dropRowId: 103, fields: { Email: 'merged@example.org' }, author: 'alice' }, ctxOf()),
    await s.commands.mergeRows({ keepRowId: 104, dropRowId: 104, fields: {}, author: 'alice' }, ctxOf()).catch((e) => `${e.status} ${e.message}`),
    await s.commands.mergeRows({ keepRowId: 104, dropRowId: 9999, fields: {}, author: 'alice' }, ctxOf()).catch((e) => `${e.status} ${e.message}`),
    await s.commands.restoreMerge(9999, ctxOf()).catch((e) => `${e.status} ${e.message}`),
  ]],
  ['merge where the kept row takes the uid and the ORCID of the absorbed person', async (s) => [
    await s.commands.mergeRows({ keepRowId: 105, dropRowId: 104, fields: { uid_dyna: 'durand-c', ORCID: '0000-0003-0000-0001' }, author: 'alice' }, ctxOf()),
  ]],
  ['lab right: write inside its lab, refused outside', async (s, people) => {
    const r = people.find((p) => p.gristRowId === 105)!;
    const attempt = (p: Promise<unknown>) => p.then<string, string>(() => 'ok', (e) => `${e.status} ${e.message}`);
    const lab = (anchor: string) => ctxOf({ all: false, labAnchors: [anchor] });
    return [
      await attempt(s.commands.updatePerson(105, { ...r, email: 'lab2@example.org' } as any, lab('lab2'))),
      await attempt(s.commands.updatePerson(105, { ...r, email: 'nope@example.org' } as any, lab('lab1'))),
      await attempt(s.commands.createPerson({ ...r, uid: 'other-y', affiliations: [{ structureName: 'LAB1', isPrimary: true }] } as any, lab('lab2'))),
      await attempt(s.commands.setGroups([{ recordId: 101, groups: ['x'] }], lab('lab2'))),
    ];
  }],
];

describe.skipIf(!url)('DirectoryCommands scenario', () => {
  it('the commands leave the expected directory', async () => {
    const dir = gristDirectoryFixture();
    // A duplicate group of this test only: two rows of « twin-t » with the same personal fields (the realistic
    // duplicate; rows whose personal fields diverge are one person in PostgreSQL — documented, not a contract case).
    const twin = { uid_dyna: 'twin-t', Nom: 'Jumeau', Prenom: 'Tom', Civilite: 'M', Email: 't@example.org', Employeur: 1, Data_source: 'LDAP',
      Commentaires: 'Ligne jumelle', ORCID: '0000-0005-0000-0009', employment_start_date: '2020', ANNEE_HDR: '' };
    dir.Annuaire!.push(row(110, { ...twin, LABO: 'LAB1', team: '' }), row(111, { ...twin, LABO: 'zzz', team: '' }));
    const work = gristWorkFixture();
    const read = async (s: Store) => ({
      // fieldProvenance: PostgreSQL only (fields merged by source, docs/decisions/0010-provenance-par-champ.md) —
      // documented difference, as in the repository and LDAP contracts.
      people: (await s.repo.people(ALL)).items.map(({ fieldProvenance: _p, ...p }) => ({ ...p, lastSync: '' })),
      structures: (await s.repo.structures()).items.filter((x) => !['S-13', 'S-14'].includes(x.id)), // rows the import leaves out
      merges: (await s.repo.merges(50)).items.map((m) => ({ ...m, date: m.date ? 'set' : '' })),
      abes: (await s.repo.abesExports(ALL)).items,
      // The 101 / 102 group of the fixture has personal fields that diverge on purpose (one person in PostgreSQL).
      duplicates: (await s.repo.duplicates(ALL)).doublonsUid.filter((g) => g.uid !== 'dupont-a'),
      // Row 107 (a membership added to that group) is a second Grist row carrying a partial identity.
      rows: normalizedRows(await s.repo.recordRows([103, 104, 105, 106, 110, 111, 112], ALL)),
    });
    const directory = transformDirectory(dir);
    const results: { step: string; result: unknown; state: unknown }[] = [];
    await expect(db!.transaction().execute(async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      await loadDirectory(trx, directory.rows, directory.report);
      await loadWork(trx, transformWork(work, directory.rows).rows);
      const pgRepo = createPgDirectoryRepository({ db: trx });
      // Given the test transaction, each command runs in a savepoint of it.
      const pg: Store = { repo: pgRepo, commands: createPgDirectoryCommands({ db: trx, repository: pgRepo, today: TODAY }) };
      for (const [name, step] of STEPS) {
        const people = (await pg.repo.people(ALL)).items;
        const result = await step(pg, people).catch((e) => `${e.status ?? ''} ${e.message}`);
        results.push({ step: name, result, state: await read(pg) });
      }
      throw new Rollback();
    })).rejects.toBeInstanceOf(Rollback);

    if (process.env.SCENARIO_DEBUG) for (const r of results) console.log(JSON.stringify(r));
    expect(results.map((r) => ({ step: r.step, result: r.result, state: digest(r.state) }))).toMatchSnapshot();
    expect(results.at(-1)!.state).toMatchSnapshot('directory after the scenario');
  });
});

describe.skipIf(!url)('PostgreSQL commands: memberships, teams, identifiers, deletion', () => {
  it('a reliable list ends a membership and clears an employment end; validation.validated follows the confirmations', async () => {
    const directory = transformDirectory(gristDirectoryFixture());
    const got: Record<string, unknown> = {};
    await expect(db!.transaction().execute(async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      await loadDirectory(trx, directory.rows, directory.report);
      const repo = createPgDirectoryRepository({ db: trx });
      const commands = createPgDirectoryCommands({ db: trx, repository: repo, today: TODAY });
      const row = async (id: number) => {
        const p = (await repo.people(ALL)).items.find((x) => x.affiliations.some((a) => (a.gristRowId ?? x.gristRowId) === id))!;
        const a = p.affiliations.find((x) => (x.gristRowId ?? p.gristRowId) === id)!;
        return { end: a.endDate ?? '', confirmed: a.confirmation?.date ?? '', employmentEnd: p.employment?.endDate ?? '', validated: !!p.validation?.validated, presence: p.presence };
      };
      // Nothing to write on 105: left out of the count.
      got.written = await commands.confirmMemberships([
        { recordId: 104, endDate: '2026-01' },
        { recordId: 101, confirmation: { date: '2026-12-02', source: 'Liste LAB1' }, clearEmploymentEnd: true },
        { recordId: 105 },
      ], ctxOf());
      got.r104 = await row(104);
      got.r101 = await row(101);
      got.r105 = await row(105);
      got.badDate = await commands.confirmMemberships([{ recordId: 104, endDate: 'bientôt' }], ctxOf()).catch((e) => `${e.status} ${e.message}`);
      got.manual = (await sql<{ value: string | null }>`SELECT value FROM person_field_value v JOIN membership m ON m.person_id = v.person_id
        WHERE m.id = '101' AND v.field = 'employment_end' AND v.source = 'manual'`.execute(trx)).rows;
      throw new Rollback();
    })).rejects.toBeInstanceOf(Rollback);
    expect(got.written).toBe(2);
    // A past membership end: Left from that lab (decision 0017).
    expect(got.r104).toMatchObject({ end: '2026-01', confirmed: '', presence: 'PARTI', validated: false });
    // The list confirms the membership and its employment end is cleared by a manual correction (empty value wins).
    expect(got.r101).toMatchObject({ confirmed: '2026-12-02', employmentEnd: '', validated: true });
    expect(got.manual).toEqual([{ value: null }]);
    expect(got.r105).toMatchObject({ confirmed: '', validated: false });
    expect(got.badDate).toBe('400 Invalid date');
  });

  it('a record created with a uid already in the directory is a new membership of that person, qualified at once', async () => {
    const dir = gristDirectoryFixture();
    const directory = transformDirectory(dir);
    const got: Record<string, unknown> = {};
    await expect(db!.transaction().execute(async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      await loadDirectory(trx, directory.rows, directory.report);
      const repo = createPgDirectoryRepository({ db: trx });
      const commands = createPgDirectoryCommands({ db: trx, repository: repo, today: TODAY });
      const { recordId } = await commands.createPerson({
        uid: 'petit-d', lastName: 'Autre', firstName: 'Saisie', affiliations: [{ structureName: 'zzz', isPrimary: true }],
        employment: {}, identifiers: {}, socials: {}, profiles: {}, validation: { validated: false, validationScope: [] },
      } as any, ctxOf());
      got.people = (await sql<{ uid: string; last_name: string; n: string }>`SELECT p.uid, p.last_name, count(m.id)::text AS n FROM person p
        JOIN membership m ON m.person_id = p.id WHERE lower(p.uid) = 'petit-d' GROUP BY p.uid, p.last_name`.execute(trx)).rows;
      const group = (await repo.duplicates(ALL)).doublonsUid.find((g) => g.uid === 'Petit-D');
      got.group = group?.rows.map((r) => [r.gristRowId, r.labo, r.role]);
      got.qualified = group?.qualified;
      got.recordId = recordId;
      throw new Rollback();
    })).rejects.toBeInstanceOf(Rollback);
    // One person (its fields unchanged), two memberships qualified at once (annuaireWrite.ts qualifyAddedMembership):
    // the existing one PRINCIPAL, the new one SECONDAIRE — one record with two affiliations, nothing left to qualify.
    expect(got.people).toEqual([{ uid: 'Petit-D', last_name: 'Petit', n: '2' }]);
    expect(got.group).toEqual([[105, 'LAB2', 'PRINCIPAL'], [got.recordId, 'zzz', 'SECONDAIRE']]);
    expect(got.qualified).toBe(true);
  });

  it('a new team takes the members of its lab already labelled with it (plan-binomes-chercheurs D11)', async () => {
    const directory = transformDirectory(gristDirectoryFixture());
    const got: Record<string, unknown> = {};
    await expect(db!.transaction().execute(async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      await loadDirectory(trx, directory.rows, directory.report);
      const repo = createPgDirectoryRepository({ db: trx });
      const commands = createPgDirectoryCommands({ db: trx, repository: repo, today: TODAY });
      const audits: unknown[] = [];
      // Membership 101 (LAB1) is labelled « TEAMA|Free team »; no structure « Free team » exists yet.
      const { id } = await commands.createStructure({ acronym: 'Free team', officialName: 'Équipe libre', level: '1', parentStructure: 'LAB1' } as any,
        { ...ctxOf(), audit: (a) => audits.push(a) });
      got.links = (await sql<{ membership_id: string }>`SELECT membership_id FROM membership_team WHERE team_structure_id = ${id.slice(2)}`.execute(trx)).rows;
      got.audits = audits;
      // A team no member names links nobody.
      const other = await commands.createStructure({ acronym: 'EMPTY', level: '1', parentStructure: 'LAB1' } as any, ctxOf());
      got.empty = (await sql`SELECT 1 FROM membership_team WHERE team_structure_id = ${other.id.slice(2)}`.execute(trx)).rows.length;
      throw new Rollback();
    })).rejects.toBeInstanceOf(Rollback);
    expect(got.links).toEqual([{ membership_id: '101' }]);
    expect(got.audits).toEqual([
      expect.objectContaining({ table: 'Structures', kind: 'create' }),
      { table: 'Annuaire', kind: 'update', rows: [101], fields: ['team'], count: 1 },
    ]);
    expect(got.empty).toBe(0);
  });

  it('a new team spelled otherwise takes its members, and their label becomes its acronym', async () => {
    const directory = transformDirectory(gristDirectoryFixture());
    const got: Record<string, unknown> = {};
    await expect(db!.transaction().execute(async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      await loadDirectory(trx, directory.rows, directory.report);
      const repo = createPgDirectoryRepository({ db: trx });
      const commands = createPgDirectoryCommands({ db: trx, repository: repo, today: TODAY });
      // Membership 101 (LAB1) is labelled « TEAMA|Free team »: the team is created as « FREE-TEAM ».
      const { id } = await commands.createStructure({ acronym: 'FREE-TEAM', level: '1', parentStructure: 'LAB1' } as any, ctxOf());
      got.links = (await sql<{ membership_id: string }>`SELECT membership_id FROM membership_team WHERE team_structure_id = ${id.slice(2)}`.execute(trx)).rows;
      got.labels = (await trx.selectFrom('membership').select('team_labels').where('id', '=', '101').executeTakeFirstOrThrow()).team_labels;
      throw new Rollback();
    })).rejects.toBeInstanceOf(Rollback);
    expect(got.links).toEqual([{ membership_id: '101' }]);
    expect(got.labels).toEqual(['TEAMA', 'FREE-TEAM']);
  });

  it('secondary HAL identifiers are idhal_i rows without is_primary, swapped with the primary one in place (IdHAL_i plan, lot 1)', async () => {
    const directory = transformDirectory(gristDirectoryFixture());
    const got: Record<string, unknown> = {};
    await expect(db!.transaction().execute(async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      await loadDirectory(trx, directory.rows, directory.report);
      const repo = createPgDirectoryRepository({ db: trx });
      const commands = createPgDirectoryCommands({ db: trx, repository: repo, today: TODAY });
      const rows = async () => (await sql<{ value: string; is_primary: boolean }>`SELECT i.value, i.is_primary FROM person_identifier i
        JOIN membership m ON m.person_id = i.person_id WHERE m.id = 104 AND i.scheme = 'idhal_i' ORDER BY i.value`.execute(trx)).rows;
      const record = async () => (await repo.people(ALL)).items.find((p) => p.gristRowId === 104)!;
      let r = await record();
      await commands.updatePerson(104, { ...r, identifiers: { ...r.identifiers, halIdNum: '400004', halIdNumSecondary: '300002|400004|200003' } } as any, ctxOf());
      got.set = await rows();
      r = await record();
      got.read = r.identifiers.halIdNumSecondary;
      await commands.updatePerson(104, { ...r, identifiers: { ...r.identifiers, halIdNum: '300002', halIdNumSecondary: '200003|400004' } } as any, ctxOf());
      got.promoted = await rows();
      // A record without the field (site import) leaves the secondaries alone.
      r = await record();
      await commands.updatePerson(104, { ...r, identifiers: { ...r.identifiers, halIdNumSecondary: undefined } } as any, ctxOf());
      got.untouched = await rows();
      throw new Rollback();
    })).rejects.toBeInstanceOf(Rollback);
    expect(got.set).toEqual([{ value: '200003', is_primary: false }, { value: '300002', is_primary: false }, { value: '400004', is_primary: true }]);
    expect(got.read).toBe('200003|300002');
    expect(got.promoted).toEqual([{ value: '200003', is_primary: false }, { value: '300002', is_primary: true }, { value: '400004', is_primary: false }]);
    expect(got.untouched).toEqual(got.promoted);
  });

  it('a deleted record leaves the directory, logged row by row, and comes back as one person with « Restore »', async () => {
    const directory = transformDirectory(gristDirectoryFixture());
    const got: Record<string, unknown> = {};
    await expect(db!.transaction().execute(async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      await loadDirectory(trx, directory.rows, directory.report);
      const repo = createPgDirectoryRepository({ db: trx });
      const commands = createPgDirectoryCommands({ db: trx, repository: repo, today: TODAY });
      // A lab right does not delete a record: it removes its membership instead.
      got.labRight = await commands.deletePerson!(101, { author: 'lab' }, ctxOf({ all: false, labAnchors: ['lab1'] }))
        .then(() => 'deleted', (e) => e.status);
      const audits: unknown[] = [];
      // Rows 101 (LAB1) and 102 (zzz) are one person, dupont-a: both memberships go.
      got.result = await commands.deletePerson!(101, { author: 'admin', note: 'created by mistake' }, { ...ctxOf(), audit: (a) => audits.push(a) });
      got.audits = audits;
      got.left = (await sql`SELECT 1 FROM person WHERE lower(uid) = 'dupont-a'`.execute(trx)).rows.length;
      got.people = (await repo.people(ALL)).items.filter((p) => p.uid === 'dupont-a').length;
      const logs = (await repo.merges(50)).items.filter((e) => e.deleted);
      got.logs = logs.map((e) => [e.dropped_rowid, e.kept_rowid, e.uid_dyna, e.Nom, e.auteur, e.note]).sort();
      for (const e of logs) await commands.restoreMerge(e.id, ctxOf());
      got.restored = (await sql<{ uid: string; last_name: string; labs: string }>`SELECT p.uid, p.last_name,
        string_agg(m.lab_label, ',' ORDER BY m.lab_label) AS labs FROM person p JOIN membership m ON m.person_id = p.id
        WHERE lower(p.uid) = 'dupont-a' GROUP BY p.id`.execute(trx)).rows;
      throw new Rollback();
    })).rejects.toBeInstanceOf(Rollback);
    expect(got.labRight).toBe(403);
    expect((got.result as any).deletedRows).toEqual([101, 102]);
    expect((got.result as any).logIds).toHaveLength(2);
    expect(got.audits).toEqual([{ table: 'Annuaire', kind: 'delete', rows: [101, 102], count: 2 }]);
    expect(got.left).toBe(0);
    expect(got.people).toBe(0);
    expect(got.logs).toEqual([
      [101, null, 'dupont-a', 'Dupont Alice', 'admin', 'created by mistake'],
      [102, null, 'dupont-a', 'Dupont Alice', 'admin', 'created by mistake'],
    ]);
    // One person again, with its two memberships.
    expect(got.restored).toEqual([{ uid: 'dupont-a', last_name: 'Dupont', labs: 'LAB1,zzz' }]);
  });

  it('the rows of a deleted record without uid come back to one person', async () => {
    const directory = transformDirectory(gristDirectoryFixture());
    const got: Record<string, unknown> = {};
    await expect(db!.transaction().execute(async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      await loadDirectory(trx, directory.rows, directory.report);
      const repo = createPgDirectoryRepository({ db: trx });
      const commands = createPgDirectoryCommands({ db: trx, repository: repo, today: TODAY });
      // Row 103 (Martin Bob, no uid) gets a second membership, then the record is deleted and restored.
      const person = (await sql<{ person_id: string }>`SELECT person_id FROM membership WHERE id = 103`.execute(trx)).rows[0].person_id;
      await sql`INSERT INTO membership (person_id, lab_label, role) VALUES (${person}, 'LAB2', 'SECONDAIRE')`.execute(trx);
      await commands.deletePerson!(103, { author: 'admin' }, ctxOf());
      for (const e of (await repo.merges(50)).items.filter((x) => x.deleted)) await commands.restoreMerge(e.id, ctxOf());
      got.restored = (await sql<{ last_name: string; n: string }>`SELECT p.last_name, count(m.id)::text AS n FROM person p
        JOIN membership m ON m.person_id = p.id WHERE p.last_name = 'Martin' GROUP BY p.id`.execute(trx)).rows;
      throw new Rollback();
    })).rejects.toBeInstanceOf(Rollback);
    expect(got.restored).toEqual([{ last_name: 'Martin', n: '2' }]);
  });
});
