import { describe, expect, it, vi } from 'vitest';
import {
  buildResearcherListAgent, describeFilters, type ResearcherListAgentDeps,
} from '../../components/researchers/researcherListAgent';
import { EMPTY_FILTER_STATE } from '../../hooks/useResearcherFilters';
import { dismissChange, runToolCall, undoChange } from '../pageAgent';
import { researcherListDeps as deps } from './fixtures/pageAgents';

const run = (d: ResearcherListAgentDeps, name: string, args: unknown, approve = false) =>
  runToolCall({ id: 'c', name, arguments: JSON.stringify(args) }, { actions: buildResearcherListAgent(d).actions, approve: async () => approve });
const names = (d: ResearcherListAgentDeps) => buildResearcherListAgent(d).actions.map((a) => a.name);

describe('researcher list agent', () => {
  it('replaces the filters with the ones asked, in the vocabulary of the list, and undoes it', async () => {
    const d = deps();
    const record = await run(d, 'filter_researchers', {
      labs: ['ls2n'], teams: ['duke'], internal_staff: true, membership_types: ['statutory'], with_identifiers: ['orcid'],
      active_from: '2024',
    });
    expect(record.status).toBe('done');
    expect(d.applyFilters).toHaveBeenLastCalledWith({
      ...EMPTY_FILTER_STATE,
      labs: ['LS2N'], teams: ['DUKe'], presence: ['PRESENT', 'DEPART'], employers: ['__home__'], memberships: ['stat_mmb'],
      dateStart: '2024-01-01', idFilters: { orcid: true, hal: false, idref: false, scopus: false },
    });
    expect(record.output).toMatchObject({ results: 7, first_rows: [{ name: 'MARTIN Jeanne' }] });
    undoChange();
    expect(d.applyFilters).toHaveBeenLastCalledWith({ ...EMPTY_FILTER_STATE, labs: ['IMN'] });
  });

  it('fails on a lab, team or employer it does not know, with the known values', async () => {
    const d = deps();
    const record = await run(d, 'filter_researchers', { labs: ['CRINI'] });
    expect(record.status).toBe('error');
    expect(record.error).toMatch(/no lab matches « CRINI ».*LS2N, IMN, LMJL/);
    expect((await run(d, 'filter_researchers', { employers: ['cnrs', 'other'] })).status).toBe('done');
    expect(d.applyFilters).toHaveBeenLastCalledWith(expect.objectContaining({ employers: ['__external__', 'CNRS'] }));
    expect((await run(d, 'filter_researchers', { active_until: 'fin août' })).error).toMatch(/not a date/);
    dismissChange();
  });

  it('offers the presence and career-path filters only where they exist', () => {
    const without = buildResearcherListAgent(deps({ hasPresence: false })).actions[0];
    expect(without.params.safeParse({ presence: ['left'] }).success).toBe(true);
    expect(without.params.safeParse({ presence: ['left'] }).data).toEqual({});
    const careerPath = buildResearcherListAgent(deps({ hasCareerPath: true })).actions[0];
    expect(careerPath.params.safeParse({ career_path: ['probable_departure'] }).data).toEqual({ career_path: ['probable_departure'] });
  });

  it('sorts and puts the sort back', async () => {
    const d = deps();
    await run(d, 'sort_researchers', { by: 'lab', direction: 'desc' });
    expect(d.setSort).toHaveBeenLastCalledWith({ key: 'structureName', direction: 'desc' });
    undoChange();
    expect(d.setSort).toHaveBeenLastCalledWith(null);
  });

  it('describes the active filters and the first rows only', () => {
    const d = deps({ rows: [{ name: 'MARTIN Jeanne', lab: 'LS2N', presence: 'PRESENT' }] });
    expect(buildResearcherListAgent(d).getContext()).toEqual({
      results: 120, page: 1, pages: 3, filters: { labs: ['IMN'] }, first_rows: [{ name: 'MARTIN Jeanne', lab: 'LS2N', presence: 'PRESENT' }],
    });
    expect(describeFilters({ ...EMPTY_FILTER_STATE, presence: ['PARTI'], researchDuty: ['checked'], poles: ['S&T'] }))
      .toEqual({ presence: ['left'], research_duty: ['no_research_duty'], clusters: ['S&T'] });
  });

  it('sets the LDAP account, employment type and cluster filters', async () => {
    const d = deps();
    await run(d, 'filter_researchers', { ldap_account: ['closing'], employment_types: ['contractuel'], clusters: ['sante'] });
    expect(d.applyFilters).toHaveBeenLastCalledWith(expect.objectContaining({ ldap: ['closing'], contractTypes: ['CONTRACTUEL'], poles: ['Santé'] }));
    expect(buildResearcherListAgent(deps({ hasLdap: false })).actions[0].params.safeParse({ ldap_account: ['none'] }).data).toEqual({});
    dismissChange();
  });

  it('turns the pages and gives the names on the page', async () => {
    const d = deps();
    const record = await run(d, 'page_researchers', { page: 2 });
    expect(d.setPage).toHaveBeenLastCalledWith(2);
    expect(record.output).toMatchObject({ page: 2, pages: 3 });
    undoChange();
    expect(d.setPage).toHaveBeenLastCalledWith(1);
    expect((await run(d, 'page_researchers', { page: 4 })).error).toMatch(/3 page/);
  });

  it('selects rows by name among those listed, adds to or clears the selection, and refuses an unknown or ambiguous name', async () => {
    const d = deps();
    const record = await run(d, 'select_researchers', { names: ['jeanne martin', 'Leroy'] });
    expect(record.output).toEqual({ selected: 2, names: ['Jeanne Martin (LS2N)', 'Luc Leroy (IMN)'] });
    await run(d, 'select_researchers', { names: ['Paul Dupont'], add: true });
    expect(d.state.selected.map((p) => p.label)).toEqual(['Jeanne Martin (LS2N)', 'Paul Dupont (LS2N)', 'Luc Leroy (IMN)']);
    expect(buildResearcherListAgent(d).getContext()).toMatchObject({ selected: 3 });
    expect((await run(d, 'select_researchers', { names: ['Dupont'] })).error).toMatch(/several records.*Paul Dupont.*Marie Dupont.*ask/);
    expect((await run(d, 'select_researchers', { names: ['Durand'] })).error).toMatch(/not in the list as filtered/);
    await run(d, 'select_researchers', { all_listed: true });
    expect(d.state.selected).toHaveLength(4);
    undoChange();
    expect(d.state.selected).toHaveLength(3);
    await run(d, 'select_researchers', {});
    expect(d.state.selected).toEqual([]);
    dismissChange();
  });

  it('adds the selection to a group after approval, with the people not yet in it on the card', async () => {
    const d = deps();
    expect((await run(d, 'add_selection_to_group', { group: 'hceres' }, true)).error).toMatch(/nothing is selected/);
    d.setSelected(['jeanne-martin', 'paul-dupont']);
    const record = await run(d, 'add_selection_to_group', { group: 'hceres' }, true);
    expect(record.status).toBe('done');
    expect(record.preview).toEqual({ items: ['Paul Dupont (LS2N)'], note: 'Group « HCERES » — 1 already in it' });
    expect(d.writes.groups).toEqual([{ group: 'HCERES', ids: ['paul-dupont'] }]);
    expect((await run(d, 'add_selection_to_group', { group: 'Projet X' }, false)).status).toBe('denied');
    expect(d.writes.groups).toHaveLength(1);
  });

  it('ticks « No research duty » on the selection after approval, and refuses a batch over 50', async () => {
    const d = deps();
    d.setSelected(['luc-leroy', 'marie-dupont']);
    const record = await run(d, 'set_selection_research_duty', { value: true }, true);
    expect(record.preview?.items).toEqual(['Marie Dupont (IMN)', 'Luc Leroy (IMN)']);
    expect(record.preview?.note).toMatch(/1 already so/);
    expect(d.writes.duty).toEqual([{ ids: ['marie-dupont', 'luc-leroy'], value: true }]);
    const many = Array.from({ length: 51 }, (_, i) => ({ ...d.state.listed[0], id: `p${i}`, label: `P ${i}` }));
    d.state.selected = many;
    expect((await run(d, 'set_selection_research_duty', { value: false }, true)).error).toMatch(/too_many_items: 51/);
  });

  it('prepares a merge of two records by name or from the selection', async () => {
    const d = deps();
    const record = await run(d, 'prepare_merge', { names: ['Paul Dupont', 'Marie Dupont'] });
    expect(record.status).toBe('done');
    expect(d.writes.merged).toEqual([[42, 43]]);
    expect((await run(d, 'prepare_merge', {})).error).toMatch(/select exactly two/);
    d.setSelected(['jeanne-martin', 'luc-leroy']);
    await run(d, 'prepare_merge', {});
    expect(d.writes.merged[1]).toEqual([41, 44]);
  });

  it('exports the list, opens the ABES export, the imports and a new record', async () => {
    const d = deps();
    expect((await run(d, 'export_researchers', { format: 'xlsx' })).output).toEqual({ format: 'xlsx', records: 120 });
    await run(d, 'open_abes_export', {});
    await run(d, 'open_import', { import: 'reliable_list' });
    expect((await run(d, 'open_import', { import: 'site' })).status).toBe('error');
    await run(d, 'new_researcher', {});
    expect(d.writes).toMatchObject({ exported: ['xlsx'], opened: ['abes', 'reliable_list', 'new'] });
    d.state.count = 0;
    expect((await run(d, 'export_researchers', { format: 'csv' })).error).toMatch(/empty/);
  });

  it('offers the writes, the merge, the imports and the new record only with their rights', () => {
    const all = names(deps());
    expect(all).toEqual(expect.arrayContaining(['add_selection_to_group', 'set_selection_research_duty', 'prepare_merge', 'open_import', 'new_researcher']));
    const reader = names(deps({ addToGroup: undefined, setResearchDuty: undefined, openMerge: undefined, imports: {}, newResearcher: undefined }));
    expect(reader).toEqual(['filter_researchers', 'sort_researchers', 'page_researchers', 'select_researchers', 'export_researchers', 'open_abes_export']);
  });
});
