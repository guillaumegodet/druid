import { describe, expect, it, vi } from 'vitest';
import {
  buildResearcherListAgent, describeFilters, type ResearcherListAgentDeps, type ResearcherListLive,
} from '../../components/researchers/researcherListAgent';
import { EMPTY_FILTER_STATE, type ResearcherFilterState } from '../../hooks/useResearcherFilters';
import { dismissChange, runToolCall, undoChange } from '../pageAgent';

/** A list whose filters take effect at once, like the screen after its next render. */
function deps(patch: Partial<ResearcherListAgentDeps> = {}): ResearcherListAgentDeps & { state: ResearcherListLive } {
  const state: ResearcherListLive = { filters: { ...EMPTY_FILTER_STATE, labs: ['IMN'] }, count: 120, rows: [] };
  const d = {
    state,
    filters: state.filters,
    applyFilters: vi.fn((f: ResearcherFilterState) => { state.filters = f; state.count = 7; state.rows = [{ name: 'MARTIN Jeanne', lab: 'LS2N', presence: 'PRESENT' }]; }),
    sort: null,
    setSort: vi.fn(),
    count: 120,
    page: 1,
    totalPages: 3,
    rows: [],
    labs: ['LS2N', 'IMN', 'LMJL'],
    employers: ['Nantes Université', 'CNRS', 'Inserm'],
    grades: ['PR', 'MCF', 'DR', 'CR'],
    teamsOf: (labs: string[]) => (labs.includes('LS2N') ? ['DUKe', 'TASC'] : ['PMN', 'ST2E']),
    hasPresence: true,
    hasCareerPath: false,
    live: () => state,
    ...patch,
  };
  return d;
}
const run = (d: ResearcherListAgentDeps, name: string, args: unknown) =>
  runToolCall({ id: 'c', name, arguments: JSON.stringify(args) }, { actions: buildResearcherListAgent(d).actions, approve: async () => false });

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
});
