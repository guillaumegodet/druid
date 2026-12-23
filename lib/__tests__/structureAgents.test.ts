import { describe, expect, it } from 'vitest';
import { buildStructureListAgent } from '../../components/structures/structureListAgent';
import { buildStructureDetailAgent, buildStructureIdentifiersSection, structureChanges } from '../../components/structures/structureDetailAgent';
import { runToolCall, type PageAction } from '../pageAgent';
import { StructureLevel, StructureMission, StructureStatus } from '../../types';
import { structureDetailDeps, structureIdentifiersDeps, structureListDeps, structureRecords } from './fixtures/pageAgents';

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
