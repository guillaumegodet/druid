import { describe, expect, it } from 'vitest';
import { buildStructureListAgent } from '../../components/structures/structureListAgent';
import { buildStructureDetailAgent, buildStructureIdentifiersSection, structureChanges } from '../../components/structures/structureDetailAgent';
import { runToolCall, type PageAction } from '../pageAgent';
import { StructureLevel, StructureMission, StructureStatus } from '../../types';
import { buildDashboardBuildSection, buildStructureAlignAgent } from '../../components/structures/structureAlignAgent';
import { dashboardBuildDeps, structureAlignDeps, structureDetailDeps, structureIdentifiersDeps, structureListDeps, structureRecords } from './fixtures/pageAgents';

const call = (actions: PageAction[], name: string, args: unknown, approve = true) =>
  runToolCall({ id: 'c', name, arguments: JSON.stringify(args) }, { actions, approve: async () => approve });

describe('structure list agent', () => {
  it('filters, replacing every filter, and returns the rows of the new list', async () => {
    const list = structureListDeps();
    const agent = buildStructureListAgent(list.deps());
    expect(agent.actions.map((a) => a.name)).toEqual([
      'filter_structures', 'sort_structures', 'page_structures', 'set_structures_view', 'export_structures', 'new_structure', 'import_structures_from_ldap',
    ]);
    const record = await call(agent.actions, 'filter_structures', { level: 'lab', status: 'closing', supervisor: 'cnrs' });
    expect(record.output).toMatchObject({ results: 1, filters: { level: 'lab', status: 'closing', supervisor: 'CNRS' }, first_rows: [{ acronym: 'IMN', level: 'lab', status: 'closing' }] });
    expect(list.state.filters).toEqual({ search: '', level: StructureLevel.ENTITE, status: StructureStatus.EN_FERMETURE, supervisor: 'CNRS', cluster: 'ALL' });
    expect((await call(agent.actions, 'filter_structures', { cluster: 'Droit' })).error).toMatch(/cluster/);
  });

  it('sorts, exports without approval, and asks before reading the LDAP', async () => {
    const list = structureListDeps();
    const agent = buildStructureListAgent(list.deps());
    await call(agent.actions, 'sort_structures', { by: 'status', direction: 'desc' });
    await call(agent.actions, 'export_structures', { format: 'xlsx' });
    expect((await call(agent.actions, 'import_structures_from_ldap', {}, false)).status).toBe('denied');
    await call(agent.actions, 'import_structures_from_ldap', {});
    expect(list.calls).toEqual([['sort', { key: 'status', direction: 'desc' }], ['export', 'xlsx'], ['ldap']]);
    expect(agent.getContext()).toMatchObject({ view: 'list', results: 6, first_rows: expect.arrayContaining([{ acronym: 'DUKe', name: 'Data User Knowledge', level: 'team', status: 'active', lab: 'LS2N' }]) });
  });

  it('offers neither creation nor LDAP import without the right', () => {
    const agent = buildStructureListAgent(structureListDeps({ create: undefined, ldapImport: undefined }).deps());
    expect(agent.actions.map((a) => a.name)).not.toContain('new_structure');
    expect(agent.actions.map((a) => a.name)).not.toContain('import_structures_from_ldap');
  });
});

describe('structure record agent', () => {
  it('prefills the saved fields through their readers, all or nothing', async () => {
    const record = structureDetailDeps();
    const agent = buildStructureDetailAgent(record.deps());
    expect(agent.actions.map((a) => a.name)).toEqual([
      'set_structure_tab', 'fill_structure', 'set_structure_membership', 'remove_structure_membership', 'save_structure', 'open_structure_dashboard',
    ]);
    expect((await call(agent.actions, 'fill_structure', { website: 'ls2n.fr', campus: 'Lombarderie' })).error).toMatch(/website/);
    expect(record.state.structure.campus).toBeUndefined();
    await call(agent.actions, 'fill_structure', { website: 'https://www.ls2n.fr', primary_mission: 'scientific_services', secondary_mission: 'none' });
    expect(record.state.structure).toMatchObject({ website: 'https://www.ls2n.fr', primaryMission: StructureMission.SERVICES_SCIENTIFIQUES, secondaryMission: null });
    // Not on an existing record: the level, the entity code; the identifiers are in their own list.
    expect((await call(agent.actions, 'fill_structure', { ror: '04abcde12' })).error).toBeTruthy();
  });

  it('fills the level, the entity code and the identifiers of a new structure', async () => {
    const record = structureDetailDeps({ isNew: true });
    const agent = buildStructureDetailAgent(record.deps());
    await call(agent.actions, 'fill_structure', {
      acronym: 'GDD', official_name: 'Gestion des données', level: 'team', ror: 'https://ror.org/04abcde12', uai: '0441234a',
    });
    expect(record.state.structure).toMatchObject({ acronym: 'GDD', level: StructureLevel.EQUIPE, rorId: '04abcde12', identifiers: { uai: '0441234A' } });
    expect((await call(agent.actions, 'fill_structure', { rnsr: '12' })).error).toMatch(/RNSR/);
  });

  it('adds, changes and removes memberships within the levels the model allows', async () => {
    const record = structureDetailDeps();
    const agent = () => buildStructureDetailAgent(record.deps());
    await call(agent().actions, 'set_structure_membership', { kind: 'participation', structure: 'CNRS', supervision: 'main', start: '2017-01-01' });
    await call(agent().actions, 'set_structure_membership', { kind: 'participation', structure: 'uai:0449999z' });
    await call(agent().actions, 'set_structure_membership', { kind: 'inclusion', structure: 'FST', end: '2026-12-31' });
    expect(record.state.structure.participations?.map((m) => [m.refType, m.ref, m.supervision])).toEqual([
      ['local', '1000', 'main_supervision'], ['local', '1001', 'main_supervision'], ['uai', '0449999Z', ''],
    ]);
    expect(record.state.structure.inclusions).toEqual([{ refType: 'local', ref: '1010', supervision: '', startDate: '2017-01-01', endDate: '2026-12-31' }]);
    // A lab is not included in a team or a lab.
    expect((await call(agent().actions, 'set_structure_membership', { kind: 'inclusion', structure: 'IMN' })).error).toMatch(/structure/);
    expect((await call(agent().actions, 'set_structure_membership', { kind: 'inclusion', structure: 'FST', supervision: 'main' })).error).toMatch(/participation only/);
    await call(agent().actions, 'remove_structure_membership', { kind: 'participation', structure: 'CNRS' });
    expect(record.state.structure.participations?.map((m) => m.ref)).toEqual(['1000', '0449999Z']);
  });

  it('saves after approval, showing the changed fields before and after', async () => {
    const record = structureDetailDeps();
    expect((await call(buildStructureDetailAgent(record.deps()).actions, 'save_structure', {})).error).toMatch(/no change/);
    await call(buildStructureDetailAgent(record.deps()).actions, 'fill_structure', { campus: 'Lombarderie' });
    await call(buildStructureDetailAgent(record.deps()).actions, 'set_structure_membership', { kind: 'participation', structure: 'CNRS', supervision: 'associated' });
    const actions = buildStructureDetailAgent(record.deps()).actions;
    expect((await call(actions, 'save_structure', {}, false)).status).toBe('denied');
    const saved = await call(actions, 'save_structure', {});
    expect(saved.preview?.changes).toEqual([
      { field: 'Campus', before: '—', after: 'Lombarderie' },
      { field: 'Participations', before: 'NU (Main supervision)', after: 'NU (Main supervision) ; CNRS (Associated supervision)' },
    ]);
    expect(record.calls).toEqual([['save']]);
  });

  it('a team has no participation; the lifecycle is not filled', () => {
    const team = structureRecords()[5];
    expect(structureChanges(team, team, structureRecords())).toEqual([]);
    const record = structureDetailDeps({ isNew: true, tab: 'lifecycle' });
    const agent = buildStructureDetailAgent(record.deps());
    expect(agent.getContext()).toMatchObject({ tab: 'lifecycle', lifecycle: expect.stringMatching(/not saved/) });
    const membership = agent.actions.find((a) => a.name === 'set_structure_membership')!;
    expect(JSON.stringify(membership.params.safeParse({ kind: 'participation', structure: 'NU' }).success)).toBe('false');
  });
});

describe('structure identifiers section', () => {
  it('adds after approval, refusing a second value of a single type', async () => {
    const ids = structureIdentifiersDeps();
    const section = buildStructureIdentifiersSection(ids.deps())!;
    expect(section.actions.map((a) => a.name)).toEqual(['add_structure_identifier', 'prepare_remove_structure_identifier', 'make_identifier_primary']);
    expect(section.getContext?.()).toMatchObject({ missing: ['hal_collection', 'openalex', 'idref', 'wikidata', 'scopus_affil'] });
    expect((await call(section.actions, 'add_structure_identifier', { type: 'rnsr', value: '201822446B' })).error).toMatch(/one value/);
    expect((await call(section.actions, 'add_structure_identifier', { type: 'wikidata', value: 'nope' })).error).toMatch(/not a valid/);
    const added = await call(section.actions, 'add_structure_identifier', { type: 'wikidata', value: 'https://www.wikidata.org/wiki/q42' });
    expect(added.preview?.changes).toEqual([{ field: 'Wikidata', before: '—', after: 'Q42' }]);
    expect(ids.calls).toEqual([['add', 'wikidata', 'Q42', false]]);
  });

  it('makes a value primary, and only prepares a removal', async () => {
    const ids = structureIdentifiersDeps();
    const section = buildStructureIdentifiersSection(ids.deps())!;
    expect((await call(section.actions, 'make_identifier_primary', { type: 'hal_struct', value: '1088564' })).error).toMatch(/already/);
    await call(section.actions, 'make_identifier_primary', { type: 'hal_struct', value: '491189' });
    await call(section.actions, 'prepare_remove_structure_identifier', { type: 'ror', value: 'https://ror.org/04abcde12' });
    expect(ids.calls).toEqual([['primary', 'hal_struct', '491189'], ['remove', 'ror', '04abcde12']]);
    expect(buildStructureIdentifiersSection(structureIdentifiersDeps({ types: [] }).deps())).toBeNull();
  });
});

describe('structure alignment agent', () => {
  it('lists the labs with something to do and filters them, replacing every filter', async () => {
    const tab = structureAlignDeps();
    const agent = buildStructureAlignAgent(tab.deps());
    expect(agent.actions.map((a) => a.name)).toEqual([
      'filter_structure_alignment', 'explain_structure', 'open_people_alignment', 'accept_structure_candidates', 'refuse_structure_candidate',
      'add_structure_identifier', 'make_identifier_primary', 'prepare_remove_structure_identifier', 'run_structure_alignment', 'search_one_structure',
    ]);
    expect(agent.getContext()).toMatchObject({
      results: 2, counts: { strong: 2, ambiguous: 1, arbitrate: 1, conflict: 1 },
      first_rows: [
        { structure: 'LS2N', todo: { ror: { status: 'strong', candidates: 1 }, hal_collection: { status: 'arbitrate', candidates: 1 }, openalex: { status: 'strong', candidates: 2 } } },
        { structure: 'IMN', todo: { rnsr: { status: 'conflict', candidates: 1 }, ror: { status: 'ambiguous', candidates: 2 } } },
      ],
    });
    const record = await call(agent.actions, 'filter_structure_alignment', { kind: 'conflict' });
    expect(record.output).toMatchObject({ results: 1, first_rows: [{ structure: 'IMN' }] });
    expect(tab.state.filters).toEqual({ query: '', kind: 'conflict', type: '' });
  });

  it('explains a cell with its evidence, showing a lab hidden by the filters first', async () => {
    const tab = structureAlignDeps();
    const agent = buildStructureAlignAgent(tab.deps());
    const imn = await call(agent.actions, 'explain_structure', { structure: 'imn' });
    expect(imn.output).toMatchObject({
      structure: 'IMN', type: 'rnsr', status: 'conflict', one_value_only: true,
      confirmed: [{ value: '199812345X', primary: true, check: 'problem' }],
      candidates: [{ id: '200012345Y', strength: 'conflict', unit: 'UMR 6502', contradicts: '199812345X', supervising_bodies: ['Nantes Université', 'CNRS'] }],
      other_types: ['ror'],
    });
    expect(tab.state.openKey).toBe('2::rnsr');
    await call(agent.actions, 'explain_structure', { structure: 'CREN', type: 'openalex' });
    expect(tab.state.filters.query).toBe('CREN');
    expect(tab.state.openKey).toBe('3::openalex');
    expect((await call(agent.actions, 'explain_structure', { structure: 'LPPL' })).error).toMatch(/no lab/);
  });

  it('accepts candidates after approval, one per single-value type, and says what a conflict replaces', async () => {
    const tab = structureAlignDeps();
    const agent = buildStructureAlignAgent(tab.deps());
    const accept = agent.actions.find((a) => a.name === 'accept_structure_candidates')!;
    const preview = await accept.preview!({ items: [
      { structure: 'LS2N', type: 'ror', candidate_id: '04abcde12' }, { structure: 'IMN', type: 'rnsr', candidate_id: '200012345Y' },
    ] });
    expect(preview.items).toEqual(['LS2N — ROR 04abcde12 (Laboratoire des Sciences du Numérique de Nantes)', 'IMN — RNSR 200012345Y (Institut des Matériaux de Nantes Jean Rouxel)']);
    expect(preview.note).toMatch(/IMN \(199812345X\)/);
    expect((await call(agent.actions, 'accept_structure_candidates', { items: [
      { structure: 'IMN', type: 'ror', candidate_id: '05abcde34' }, { structure: 'IMN', type: 'ror', candidate_id: '06abcde56' },
    ] })).error).toMatch(/one value/);
    expect((await call(agent.actions, 'accept_structure_candidates', { items: [{ structure: 'LS2N', type: 'ror', candidate_id: '09zzzzz99' }] })).error).toMatch(/candidates: 04abcde12/);
    expect((await call(agent.actions, 'accept_structure_candidates', { items: [{ structure: 'LS2N', type: 'ror', candidate_id: '04abcde12' }] }, false)).status).toBe('denied');
    const record = await call(agent.actions, 'accept_structure_candidates', { items: [
      { structure: 'LS2N', type: 'openalex', candidate_id: 'I4210117005' }, { structure: 'LS2N', type: 'openalex', candidate_id: 'I4210088776' },
    ] });
    expect(record.output).toEqual({ accepted: 2 });
    expect(tab.calls).toEqual([['accept', [{ structureId: 1, type: 'openalex', candidateId: 'I4210117005' }, { structureId: 1, type: 'openalex', candidateId: 'I4210088776' }]]]);
  });

  it('refuses with the note, adds, makes primary and prepares a removal', async () => {
    const tab = structureAlignDeps();
    const agent = buildStructureAlignAgent(tab.deps());
    await call(agent.actions, 'refuse_structure_candidate', { structure: 'LS2N', type: 'hal_collection', candidate_id: 'ls2n-imt', note: 'collection d\'une tutelle' });
    expect((await call(agent.actions, 'add_structure_identifier', { structure: 'IMN', type: 'hal_collection', value: 'IMN2' })).error).toMatch(/one value/);
    expect((await call(agent.actions, 'add_structure_identifier', { structure: 'LS2N', type: 'wikidata', value: 'not an id' })).error).toMatch(/not a valid/);
    await call(agent.actions, 'add_structure_identifier', { structure: 'LS2N', type: 'wikidata', value: 'https://www.wikidata.org/wiki/Q42' });
    expect((await call(agent.actions, 'make_identifier_primary', { structure: 'IMN', type: 'openalex', value: 'I4210092408' })).error).toMatch(/already/);
    await call(agent.actions, 'make_identifier_primary', { structure: 'IMN', type: 'openalex', value: 'I4210092409' });
    await call(agent.actions, 'prepare_remove_structure_identifier', { structure: 'IMN', type: 'rnsr', value: '199812345X' });
    expect(tab.calls).toEqual([
      ['reject', 'LS2N', 'hal_collection', 'LS2N-IMT', 'collection d\'une tutelle'],
      ['add', 'LS2N', 'wikidata', 'Q42'],
      ['primary', 'IMN', 'openalex', 'I4210092409'],
      ['remove', 'IMN', 'rnsr', '199812345X'],
    ]);
  });

  it('runs the registries after approval, one lab again, and stops a running search', async () => {
    const tab = structureAlignDeps();
    const agent = buildStructureAlignAgent(tab.deps());
    expect((await call(agent.actions, 'run_structure_alignment', { mode: 'verify' }, false)).status).toBe('denied');
    await call(agent.actions, 'run_structure_alignment', { mode: 'verify' });
    await call(agent.actions, 'search_one_structure', { structure: 'CREN' });
    expect(tab.calls).toEqual([['run', { mode: 'verify' }], ['run', { mode: 'search', only: 3 }]]);

    const running = structureAlignDeps({ running: true });
    const busy = buildStructureAlignAgent(running.deps());
    expect(busy.getContext()).toMatchObject({ searching: '4/30' });
    expect((await call(busy.actions, 'run_structure_alignment', { mode: 'search' })).error).toMatch(/running/);
    await call(busy.actions, 'stop_structure_alignment', {});
    await call(busy.actions, 'open_people_alignment', {});
    expect(running.calls).toEqual([['stop'], ['people']]);
  });

  it('only reads and explains without the right to write', () => {
    const agent = buildStructureAlignAgent(structureAlignDeps({}, {
      accept: undefined, reject: undefined, add: undefined, setPrimary: undefined, prepareRemove: undefined, run: undefined, stop: undefined,
    }).deps());
    expect(agent.actions.map((a) => a.name)).toEqual(['filter_structure_alignment', 'explain_structure', 'open_people_alignment']);
  });
});

describe('dashboard build section', () => {
  it('builds after approval when a lab is ready, and stops a running build', async () => {
    const bar = dashboardBuildDeps();
    const section = buildDashboardBuildSection(bar.deps);
    expect(section.getContext!()).toEqual({ labs_ready: 2, labs: 3, last_build: 'never' });
    expect((await call(section.actions, 'build_dashboards', {}, false)).status).toBe('denied');
    await call(section.actions, 'build_dashboards', {});
    expect((await call(buildDashboardBuildSection(dashboardBuildDeps({ ready: 0 }).deps).actions, 'build_dashboards', {})).error).toMatch(/no lab is ready/);
    const running = dashboardBuildDeps({ status: 'running' });
    const live = buildDashboardBuildSection(running.deps);
    expect(live.actions.map((a) => a.name)).toEqual(['stop_dashboard_build']);
    await call(live.actions, 'stop_dashboard_build', {});
    expect([...bar.calls, ...running.calls]).toEqual(['start', 'stop']);
  });
});
