import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildDashboardAgent, findDashboardSlugs, type DashboardAgentDeps } from '../../components/dashboard/dashboardAgent';
import { choiceOption, registerDashboardControls } from '../../components/dashboard/dashboardControls';
import { dismissChange, getPageAgentState, runToolCall, undoChange } from '../pageAgent';
import { dashboardDeps as deps, openDashboardParts } from './fixtures/pageAgents';

const run = (d: DashboardAgentDeps, name: string, args: unknown) =>
  runToolCall({ id: 'c', name, arguments: JSON.stringify(args) }, { actions: buildDashboardAgent(d).actions, approve: async () => false });

vi.mock('../clipboard', () => ({ copyToClipboard: async () => true }));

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
    const names = buildDashboardAgent(deps({ canScopeHeadcount: false, slugs: ['ls2n'], reports: null })).actions.map((a) => a.name);
    expect(names).toEqual(['set_dashboard_tab', 'set_period', 'filter_publications', 'set_view_option', 'export_from_tab', 'get_dashboard_link']);
  });
});

describe('publication list', () => {
  it('finds the values of the corpus by name and returns the number of publications', async () => {
    const d = deps();
    const record = await run(d, 'filter_publications', { journal: 'nature com', country: 'allemagne', lab: 'ls2n', sdg: 13, top_cited: 'top10' });
    expect(d.setListFilters).toHaveBeenLastCalledWith({ sdg: 13, top10: true, country: 'DE', sousStructure: 'LS2N', journal: 'Nature Communications' });
    expect(record.output).toMatchObject({ publications: 42 });
    expect((await run(d, 'filter_publications', { country: 'Germany' })).output).toMatchObject({ filters: { country: 'DE' } });
    expect((await run(d, 'filter_publications', { journal: 'physical review' })).error).toMatch(/several journal values/);
    expect((await run(d, 'filter_publications', { team: 'inconnue' })).error).toMatch(/known: DUKe, TALN/);
    expect((await run(deps({ filterOptions: () => null }), 'filter_publications', {})).error).toMatch(/still loading/);
  });

  it('opens it over the tab, and closes it on undo', async () => {
    const d = deps({ tab: 'impact' });
    await run(d, 'filter_publications', { year: 2024, open_in: 'window' });
    expect(d.setWindowFilters).toHaveBeenLastCalledWith({ year: 2024 });
    expect(d.goTo).not.toHaveBeenCalled();
    undoChange();
    expect(d.setWindowFilters).toHaveBeenLastCalledWith(null);
  });
});

describe('options, charts and tables of the open tab', () => {
  let parts: ReturnType<typeof openDashboardParts> | null = null;
  afterEach(() => { parts?.close(); parts = null; dismissChange(); });

  it('lists them in the context, and nothing once the tab is closed', () => {
    parts = openDashboardParts();
    const context = buildDashboardAgent(deps()).getContext() as Record<string, unknown[]>;
    expect(context.view_options[0]).toEqual({
      id: 'collaborations_view', label: 'Vue des collaborations', value: 'Typologie', choices: ['Typologie', 'Nationales', 'Par pays'],
    });
    expect(context.view_options).toHaveLength(3);
    expect(context.charts).toEqual([
      { id: 'collab-typologie', title: 'Répartition des collaborations' }, { id: 'collab-evolution', title: 'Évolution annuelle' },
    ]);
    expect(context.tables).toContainEqual({ id: 'journals', title: 'Toutes les revues', rows: 120 });
    parts.close();
    expect(buildDashboardAgent(deps()).getContext()).not.toHaveProperty('charts');
  });

  it('shortens the list of choices when the tab has many of them', () => {
    const close = registerDashboardControls(() => Array.from({ length: 10 }, (_, i) => choiceOption(`option_${i}`, `Option ${i}`, 0,
      Array.from({ length: 12 }, (_x, n) => ({ key: n, label: `Une valeur assez longue du choix numéro ${n}` })), () => {})));
    const { view_options } = buildDashboardAgent(deps()).getContext() as { view_options: Record<string, unknown>[] };
    close();
    expect(view_options).toHaveLength(10);
    expect(view_options[0]).toMatchObject({ choices_count: 12 });
    expect(view_options[0]).not.toHaveProperty('choices');
  });

  it('changes a sub-tab by its label, returns what it brings, and undoes it', async () => {
    parts = openDashboardParts();
    const record = await run(deps(), 'set_view_option', { option: 'collaborations_view', value: 'par pays' });
    expect(parts.state.view).toBe('country');
    expect(record.output).toMatchObject({ value: 'Par pays', tab: { view_options: expect.arrayContaining([expect.objectContaining({ id: 'country_exclude_large' })]) } });
    undoChange();
    expect(parts.state.view).toBe('typology');
  });

  it('sets a checkbox, several values and a search field', async () => {
    parts = openDashboardParts();
    parts.state.view = 'country';
    expect((await run(deps(), 'set_view_option', { option: 'country_exclude_large', value: 'yes' })).status).toBe('done');
    expect(parts.state.large).toBe(true);
    await run(deps(), 'set_view_option', { option: 'network_labs', value: 'LS2N | IMN' });
    expect(parts.state.labs).toEqual(['ls2n', 'imn']);
    undoChange();
    expect(parts.state.labs).toEqual([]);
    await run(deps(), 'set_view_option', { option: 'journal_search', value: 'nature' });
    expect(parts.state.search).toBe('nature');
  });

  it('refuses an option or a value the tab does not have, and says which ones exist', async () => {
    parts = openDashboardParts();
    expect((await run(deps(), 'set_view_option', { option: 'pairs_view', value: 'suggested' })).error).toMatch(/no option .*collaborations_view/);
    expect((await run(deps(), 'set_view_option', { option: 'collaborations_view', value: 'mondial' })).error).toMatch(/known: Typologie/);
  });

  it('downloads a chart or a table without returning its content', async () => {
    parts = openDashboardParts();
    expect((await run(deps(), 'export_from_tab', { item: 'collab-typologie', format: 'svg' })).output).toEqual({ item: 'collab-typologie', format: 'svg' });
    expect(parts.exportChart).toHaveBeenLastCalledWith('svg');
    expect((await run(deps(), 'export_from_tab', { item: 'évolution annuelle', format: 'csv' })).output).toEqual({ item: 'collab-evolution', format: 'csv', rows: 8 });
    expect((await run(deps(), 'export_from_tab', { item: 'journals', format: 'csv' })).output).toEqual({ item: 'journals', format: 'csv', rows: 120 });
    expect((await run(deps(), 'export_from_tab', { item: 'journals', format: 'png' })).error).toMatch(/no chart/);
    expect((await run(deps(), 'export_from_tab', { item: 'most_cited', format: 'csv' })).error).toMatch(/empty/);
    expect(parts.exportTable).toHaveBeenCalledTimes(1);
  });

  it('gives the link of the dashboard, or the public one of a chart that has one', async () => {
    parts = openDashboardParts();
    expect((await run(deps(), 'get_dashboard_link', {})).output).toEqual({ link: 'https://druid.example/?page=DASHBOARD&struct=univ-nantes', public: false, copied: true });
    expect((await run(deps(), 'get_dashboard_link', { chart: 'collab-typologie' })).output).toMatchObject({ public: true });
    expect((await run(deps(), 'get_dashboard_link', { chart: 'collab-evolution' })).error).toMatch(/no public address/);
  });

  it('adds a chart to a report of the user or to a new one, after approval', async () => {
    parts = openDashboardParts();
    const d = deps();
    const add = (args: unknown, approve = true) =>
      runToolCall({ id: 'c', name: 'add_chart_to_report', arguments: JSON.stringify(args) }, { actions: buildDashboardAgent(d).actions, approve: async () => approve });
    await add({ chart: 'collab-typologie', report: 'bilan' }, false);
    expect(d.reports!.add).not.toHaveBeenCalled();
    await add({ chart: 'collab-typologie', report: 'bilan' });
    expect(d.reports!.add).toHaveBeenLastCalledWith({ id: 'collab-typologie', state: {} }, { id: 2, name: 'Bilan 2025' });
    await add({ chart: 'collab-typologie', new_report: 'Collaborations' });
    expect(d.reports!.add).toHaveBeenLastCalledWith({ id: 'collab-typologie', state: {} }, { id: null, name: 'Collaborations' });
    expect((await add({ chart: 'collab-typologie' })).error).toMatch(/which report\? .*Rapport HCÉRES/);
    expect((await add({ chart: 'collab-evolution', report: 'bilan' })).error).toMatch(/cannot join a report/);
  });
});
