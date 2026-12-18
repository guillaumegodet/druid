import { describe, expect, it, vi } from 'vitest';
import { buildDashboardAgent, findDashboardSlugs, type DashboardAgentDeps } from '../../components/dashboard/dashboardAgent';
import { dismissChange, getPageAgentState, runToolCall, undoChange } from '../pageAgent';

function deps(patch: Partial<DashboardAgentDeps> = {}): DashboardAgentDeps {
  const d: DashboardAgentDeps = {
    slug: 'univ-nantes',
    slugs: ['univ-nantes', 'ls2n', 'imn', 'groupe-pcm'],
    groupSlugs: ['groupe-pcm'],
    structures: [{ acronym: 'LS2N', officialName: 'Laboratoire des sciences du numérique de Nantes' }, { acronym: 'IMN', officialName: 'Institut des matériaux de Nantes Jean Rouxel' }],
    institution: { slug: 'univ-nantes', label: 'Nantes Université' },
    structureLabel: 'Nantes Université',
    loading: false,
    tab: 'overview',
    visibleTabs: [{ key: 'overview', label: 'Overview' }, { key: 'impact', label: 'Impact and citations' }, { key: 'list', label: 'Publication list' }],
    goTo: vi.fn(),
    range: { start: 2015, end: 2025 },
    bounds: { min: 2010, max: 2025 },
    setRange: vi.fn(),
    scope: 'affiliation',
    canScopeHeadcount: true,
    setScope: vi.fn(),
    setSlug: vi.fn(),
    listFilters: {},
    setListFilters: vi.fn(),
    live: () => ({ loadedSlug: 'univ-nantes', loading: false }),
    ...patch,
  };
  return d;
}
const run = (d: DashboardAgentDeps, name: string, args: unknown) =>
  runToolCall({ id: 'c', name, arguments: JSON.stringify(args) }, { actions: buildDashboardAgent(d).actions, approve: async () => false });

describe('dashboard agent', () => {
  it('summarises the screen without the data', () => {
    expect(buildDashboardAgent(deps()).getContext()).toEqual({
      structure: 'univ-nantes', structure_name: 'Nantes Université', loading: false, tab: 'overview',
      tabs: ['overview', 'impact', 'list'], period: { from: 2015, to: 2025 }, years_available: { from: 2010, to: 2025 },
      corpus_scope: 'affiliation', dashboards_available: 4,
    });
  });

  it('opens only a visible tab, and undoes it', async () => {
    const d = deps();
    expect((await run(d, 'set_dashboard_tab', { tab: 'sdg' })).status).toBe('error');
    expect((await run(d, 'set_dashboard_tab', { tab: 'impact' })).status).toBe('done');
    expect(d.goTo).toHaveBeenLastCalledWith('impact');
    undoChange();
    expect(d.goTo).toHaveBeenLastCalledWith('overview');
  });

  it('clamps the period to the corpus and says so', async () => {
    const d = deps();
    const record = await run(d, 'set_period', { from: 2020 });
    expect(d.setRange).toHaveBeenLastCalledWith({ start: 2020, end: 2025 });
    expect(record.output).toEqual({ from: 2020, to: 2025 });
    const clamped = await run(d, 'set_period', { from: 2030, to: 2000 });
    expect(d.setRange).toHaveBeenLastCalledWith({ start: 2010, end: 2025 });
    expect(clamped.output).toMatchObject({ clamped_to_corpus: true });
    dismissChange();
  });

  it('finds a dashboard by slug, acronym or name of its structure', () => {
    const d = deps();
    expect(findDashboardSlugs(d, 'LS2N')).toEqual(['ls2n']);
    expect(findDashboardSlugs(d, 'institut des matériaux')).toEqual(['imn']);
    expect(findDashboardSlugs(d, 'nantes universite')).toEqual(['univ-nantes']);
    expect(findDashboardSlugs(d, 'PCM')).toEqual(['groupe-pcm']);
  });

  it('changes the structure and waits for its corpus before answering', async () => {
    let live = { loadedSlug: 'univ-nantes', loading: false };
    const d = deps({ live: () => live });
    const pending = run(d, 'set_dashboard_structure', { structure: 'LS2N' });
    expect(d.setSlug).toHaveBeenCalledWith('ls2n');
    let settled = false;
    void pending.then(() => { settled = true; });
    await new Promise((r) => setTimeout(r, 150));
    expect(settled).toBe(false);
    live = { loadedSlug: 'ls2n', loading: true };
    await new Promise((r) => setTimeout(r, 150));
    expect(settled).toBe(false);
    live = { loadedSlug: 'ls2n', loading: false };
    const record = await pending;
    expect(record).toMatchObject({ status: 'done', output: { structure: 'ls2n', loaded: true } });
    undoChange();
    expect(d.setSlug).toHaveBeenLastCalledWith('univ-nantes');
    expect(getPageAgentState().change).toBeNull();
  });

  it('opens the publication list with filters, and puts back the former ones on undo', async () => {
    const d = deps({ listFilters: { year: 2019 } });
    const record = await run(d, 'filter_publications', { open_access: 'diamond', year: 2024 });
    expect(record.status).toBe('done');
    expect(d.setListFilters).toHaveBeenLastCalledWith({ year: 2024, oaStatus: 'diamond' });
    expect(d.goTo).toHaveBeenLastCalledWith('list');
    undoChange();
    expect(d.setListFilters).toHaveBeenLastCalledWith({ year: 2019 });
    expect(d.goTo).toHaveBeenLastCalledWith('overview');
  });

  it('offers no scope action without headcount, no structure action with a single dashboard', () => {
    const names = buildDashboardAgent(deps({ canScopeHeadcount: false, slugs: ['ls2n'] })).actions.map((a) => a.name);
    expect(names).toEqual(['set_dashboard_tab', 'set_period', 'filter_publications']);
  });
});
