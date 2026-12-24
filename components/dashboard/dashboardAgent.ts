/**
 * @file dashboardAgent.ts
 * @description The dashboard as seen by the assistant (lib/pageAgent.ts): a summary of what it shows (structure,
 * tab, period, scope, options and charts of the tab) and the actions that change it — tab, period, structure, scope of
 * the corpus, options of the tab, publication list. They only change the display and can all be undone. The charts and
 * tables can be downloaded; their content never reaches the model. DashboardPage connects it with usePageAgent().
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { flashHighlight, pageAction, type PageAction, type PageAgent } from '../../lib/pageAgent';
import { tabAction } from '../../lib/pageKits/listActions';
import { waitUntil } from '../../lib/pageKits/wait';
import { findByName, normalizeName, resolveNames } from '../../lib/globalPageActions';
import { copyToClipboard } from '../../lib/clipboard';
import type { DashboardTab } from '../../lib/navTabs';
import type { YearRange } from './overviewAggregates';
import type { FilterOptions, PubFilters } from './publicationFilters';
import { readDashboardControls, type ChartFormat, type DashboardControl, type OptionControl, type ReportState } from './dashboardControls';

type CorpusScope = 'affiliation' | 'effectifs';

/** State of the dashboard read while an action waits (the corpus of a new structure loading). */
export interface DashboardLiveState {
  /** Structure whose loading has started or ended (the state of the screen belongs to it). */
  loadedSlug: string | null;
  loading: boolean;
}

export interface DashboardReports {
  /** Names of the reports the user may edit. */
  editable: () => Promise<{ id: number; name: string }[]>;
  /** Adds a chart to a report, or to a new one (`id` null) named `name`; throws on failure. */
  add: (chart: { id: string; state: ReportState }, report: { id: number | null; name: string }) => Promise<void>;
  /** Opens the « New report » window on the structure, period and scope shown. */
  openForm: () => void;
}

export interface DashboardAgentDeps {
  slug: string | null;
  /** Structures and groups that have a dashboard. */
  slugs: string[];
  groupSlugs: string[];
  /** Directory structures, to find a dashboard by the name of its structure. */
  structures: { acronym: string; officialName: string }[];
  /** Slug of the institution-wide corpus and its name (« Nantes Université »). */
  institution: { slug: string; label: string } | null;
  /** Name of the structure shown (data.lab). */
  structureLabel: string | null;
  loading: boolean;
  tab: DashboardTab;
  /** Tabs shown for this structure, with their label in the interface language. */
  visibleTabs: { key: DashboardTab; label: string }[];
  goTo: (tab: DashboardTab) => void;
  range: YearRange;
  bounds: { min: number; max: number };
  setRange: (range: YearRange) => void;
  scope: CorpusScope;
  /** The « Headcount » scope exists (staff recognised in the corpus). */
  canScopeHeadcount: boolean;
  setScope: (scope: CorpusScope) => void;
  setSlug: (slug: string) => void;
  listFilters: PubFilters;
  setListFilters: (filters: PubFilters) => void;
  /** Filters of the publication list opened over the tab, null when it is closed. */
  windowFilters: PubFilters | null;
  setWindowFilters: (filters: PubFilters | null) => void;
  /** Values of the filters found in the corpus, null while it loads. */
  filterOptions: () => FilterOptions | null;
  /** Publications of the period that match filters. */
  countPublications: (filters: PubFilters) => number;
  /** Live state, read while an action waits for the corpus of a new structure. */
  live: () => DashboardLiveState;
  /** Reports of the user, null when the screen cannot open them. */
  reports: DashboardReports | null;
  /** Address of the dashboard as shown (structure, tab, period, scope). */
  pageUrl: () => string;
}

const NAV = '[data-agent-target="dashboard-nav"]';
const CONTROLS = '[data-agent-target="dashboard-controls"]';

const OA_STATUSES = ['diamond', 'gold', 'green', 'hybrid', 'bronze', 'closed'] as const;
const QUARTILES = ['Q1', 'Q2', 'Q3', 'Q4'] as const;
const FORMATS = ['png', 'svg', 'pdf', 'csv'] as const;

/** Choices and charts listed in the context; the others are found by name. */
const MAX_CHOICES = 12;
const MAX_LISTED = 24;
const MAX_TAB_BYTES = 4500;

type Kind = DashboardControl['kind'];
const ofKind = <K extends Kind>(kind: K) =>
  readDashboardControls().filter((c): c is Extract<DashboardControl, { kind: K }> => c.kind === kind);

const nameOf = (c: DashboardControl) => (c.kind === 'option' ? c.label : c.title);

/** The control named by the model (its id, else its title), or an error that lists what the tab offers. */
function pickControl<C extends DashboardControl>(controls: C[], wanted: string, what: string): C {
  const byId = controls.find((c) => c.id === wanted);
  if (byId) return byId;
  const found = findByName(controls, wanted, (c) => [nameOf(c)]);
  if (found.length === 1) return found[0];
  const listed = (found.length ? found : controls).slice(0, MAX_LISTED).map((c) => `${c.id} (${nameOf(c)})`).join(', ');
  if (found.length) throw new Error(`several match « ${wanted} »: ${listed} — ask which one`);
  throw new Error(`no ${what} « ${wanted} » in the open tab; ${listed ? `it has: ${listed}` : 'it has none'}. Another tab or sub-tab may have it.`);
}

const choiceLabel = (o: OptionControl, key: string): string => (o.multiple ? key.split('|') : [key])
  .map((k) => o.choices?.find((c) => c.key === k)?.label ?? k).join(' | ');

/** Key of a choice from its key or its label; keys of several choices, separated by « | ». */
function choiceKey(option: OptionControl, wanted: string): string {
  if (!option.multiple) return oneChoiceKey(option, wanted);
  return wanted.split('|').map((w) => w.trim()).filter(Boolean).map((w) => oneChoiceKey(option, w)).join('|');
}

function oneChoiceKey(option: OptionControl, wanted: string): string {
  const choices = option.choices ?? [];
  const byKey = choices.find((c) => c.key === wanted);
  if (byKey) return byKey.key;
  const [label] = resolveNames(choices.map((c) => c.label), [wanted], `values of ${option.id}`);
  return choices.find((c) => c.label === label)!.key;
}

/**
 * Options, charts and tables of the open tab, for the context. Past `MAX_TAB_BYTES`, only the number of choices of each
 * option is given: a value is still found by name, and an unknown one returns the known values.
 */
function describeControls() {
  const full = controlsSummary(MAX_CHOICES);
  return JSON.stringify(full).length > MAX_TAB_BYTES ? controlsSummary(3) : full;
}

function controlsSummary(maxChoices: number) {
  const options = ofKind('option').map((o) => ({
    id: o.id,
    label: o.label,
    value: choiceLabel(o, o.value),
    ...(o.multiple ? { multiple: true } : {}),
    ...(o.choices === null ? { free_text: true }
      : o.choices.length <= maxChoices ? { choices: o.choices.map((c) => c.label) } : { choices_count: o.choices.length }),
  }));
  const charts = ofKind('chart').slice(0, MAX_LISTED).map((c) => ({ id: c.id, title: c.title }));
  const tables = ofKind('table').map((c) => ({ id: c.id, title: c.title, rows: c.rows }));
  return {
    ...(options.length ? { view_options: options } : {}),
    ...(charts.length ? { charts } : {}),
    ...(tables.length ? { tables } : {}),
  };
}

/** Dimensions of the publication list resolved by name among the values of the corpus. */
const NAMED_FILTERS = {
  team: { key: 'team', values: (o: FilterOptions) => o.teams },
  lab: { key: 'sousStructure', values: (o: FilterOptions) => o.sousStructures },
  journal: { key: 'journal', values: (o: FilterOptions) => o.journals },
  document_type: { key: 'pubType', values: (o: FilterOptions) => o.pubTypes },
  collaboration: { key: 'collabType', values: (o: FilterOptions) => o.collabTypes },
  domain: { key: 'domain', values: (o: FilterOptions) => o.domains },
  subfield: { key: 'subfield', values: (o: FilterOptions) => o.subfields },
} as const;
type NamedFilter = keyof typeof NAMED_FILTERS;

/** Name of a country in a language, null for a code Intl does not know. */
function countryName(cc: string, locale: string): string | null {
  try { return new Intl.DisplayNames([locale], { type: 'region' }).of(cc.toUpperCase()) ?? null; } catch { return null; }
}

/** Country of a filter from its code or its name, in French or in English whatever the language of the interface. */
function countryCode(options: FilterOptions, wanted: string): string {
  const byCode = options.countries.find((c) => c.cc.toLowerCase() === wanted.toLowerCase());
  if (byCode) return byCode.cc;
  const byName = options.countries.filter((c) =>
    ['fr', 'en'].some((locale) => normalizeName(countryName(c.cc, locale) ?? '') === normalizeName(wanted)));
  if (byName.length === 1) return byName[0].cc;
  const [label] = resolveNames(options.countries.map((c) => c.label), [wanted], 'countries');
  return options.countries.find((c) => c.label === label)!.cc;
}

/** Dashboards whose slug, structure acronym or structure name matches the query. */
export function findDashboardSlugs(deps: Pick<DashboardAgentDeps, 'slugs' | 'structures' | 'institution'>, query: string): string[] {
  const byAcronym = new Map(deps.structures.filter((s) => s.acronym).map((s) => [normalizeName(s.acronym).replace(/ /g, ''), s]));
  const candidates = deps.slugs.map((slug) => {
    const bare = slug.replace(/^groupe-/, '');
    const structure = byAcronym.get(normalizeName(bare).replace(/ /g, ''));
    const names = [slug, bare, structure?.acronym, structure?.officialName,
      deps.institution?.slug === slug ? deps.institution.label : undefined];
    return { slug, names: names.filter((n): n is string => !!n) };
  });
  return findByName(candidates, query, (c) => c.names).map((c) => c.slug);
}

export function buildDashboardAgent(deps: DashboardAgentDeps): PageAgent {
  const tabKeys = deps.visibleTabs.map((x) => x.key) as [DashboardTab, ...DashboardTab[]];
  const actions: PageAction[] = [];

  const tabs = tabAction<DashboardTab>({
    name: 'set_dashboard_tab',
    label: t`Open a dashboard tab`,
    what: 'the dashboard',
    tabs: deps.visibleTabs,
    current: () => deps.tab,
    open: deps.goTo,
    highlight: NAV,
  });
  if (tabs) actions.push(tabs);

  actions.push(pageAction({
    name: 'set_period',
    label: t`Change the period`,
    description: `Sets the years shown (inclusive), within ${deps.bounds.min}–${deps.bounds.max} for this corpus. ` +
      'Without "to", up to the last year.',
    kind: 'read',
    params: z.object({ from: z.number().int().min(1900).max(2100), to: z.number().int().min(1900).max(2100).optional() }),
    run: ({ from, to }) => {
      const before = deps.range;
      const clamp = (y: number) => Math.min(Math.max(y, deps.bounds.min), deps.bounds.max);
      const a = clamp(from);
      const b = clamp(to ?? deps.bounds.max);
      const range = { start: Math.min(a, b), end: Math.max(a, b) };
      deps.setRange(range);
      flashHighlight(CONTROLS);
      return {
        output: { from: range.start, to: range.end, ...(range.start !== from || (to != null && range.end !== to) ? { clamped_to_corpus: true } : {}) },
        change: t`period ${range.start}–${range.end}`,
        undo: () => deps.setRange(before),
      };
    },
  }));

  if (deps.slugs.length > 1) {
    actions.push(pageAction({
      name: 'set_dashboard_structure',
      label: t`Change the structure`,
      description: 'Shows the dashboard of another structure (lab, team, group or the institution), found by acronym or ' +
        'name. Waits for its data to load. When several match, nothing changes and the matches are returned.',
      kind: 'read',
      params: z.object({ structure: z.string().min(2) }),
      run: async ({ structure }) => {
        const found = findDashboardSlugs(deps, structure);
        if (found.length === 0) throw new Error(`no dashboard for « ${structure} »`);
        if (found.length > 1) return { output: { changed: false, matches: found.slice(0, 8) } };
        const target = found[0];
        const before = deps.slug;
        if (target !== before) {
          deps.setSlug(target);
          flashHighlight(CONTROLS);
          const loaded = await waitUntil(() => deps.live().loadedSlug === target && !deps.live().loading, 30000, 100);
          if (!loaded) return { output: { structure: target, loaded: false }, change: t`dashboard of ${target}`, undo: before ? () => deps.setSlug(before) : undefined };
        }
        return { output: { structure: target, loaded: true }, change: t`dashboard of ${target}`, undo: before ? () => deps.setSlug(before) : undefined };
      },
    }));
  }

  if (deps.canScopeHeadcount) {
    actions.push(pageAction({
      name: 'set_corpus_scope',
      label: t`Change the scope of the corpus`,
      description: 'affiliation: every publication harvested for the structure; effectifs: only those with at least one ' +
        'member of the staff list.',
      kind: 'read',
      params: z.object({ scope: z.enum(['affiliation', 'effectifs']) }),
      run: ({ scope }) => {
        const before = deps.scope;
        deps.setScope(scope);
        flashHighlight(CONTROLS);
        return { output: { scope }, change: scope === 'effectifs' ? t`scope: headcount` : t`scope: affiliation`, undo: () => deps.setScope(before) };
      },
    }));
  }

  if (tabKeys.includes('list')) {
    const named = z.string().max(200).optional();
    actions.push(pageAction({
      name: 'filter_publications',
      label: t`Filter the publication list`,
      description: 'Opens the publication list with filters (they replace the current ones) and returns the number of ' +
        'publications of the period. open_in "tab" (default) goes to the list tab; "window" shows it over the current tab, ' +
        'to look at the publications behind a chart. Values are found by name in the corpus. The list takes one open ' +
        'access status at a time: for « open access » in general, choose none and point to the open access chart of the ' +
        'overview, or ask which status.',
      kind: 'read',
      params: z.object({
        search: named,
        year: z.number().int().min(1900).max(2100).optional(),
        open_access: z.enum(OA_STATUSES).optional(),
        quartile: z.enum(QUARTILES).optional(),
        team: named, lab: named, journal: named, document_type: named, collaboration: named, domain: named, subfield: named,
        country: named,
        sdg: z.number().int().min(1).max(17).optional(),
        international: z.boolean().optional(),
        top_cited: z.enum(['top1', 'top10']).optional(),
        with_phd_student: z.boolean().optional(),
        open_in: z.enum(['tab', 'window']).optional(),
      }),
      run: (args) => {
        const options = deps.filterOptions();
        if (!options) throw new Error('the publications are still loading: try again in a moment');
        const filters: PubFilters = {
          ...(args.search ? { q: args.search } : {}),
          ...(args.year ? { year: args.year } : {}),
          ...(args.open_access ? { oaStatus: args.open_access } : {}),
          ...(args.quartile ? { quartile: args.quartile } : {}),
          ...(args.sdg ? { sdg: args.sdg } : {}),
          ...(args.international ? { international: true } : {}),
          ...(args.top_cited ? { [args.top_cited]: true } : {}),
          ...(args.with_phd_student ? { hasPhd: true } : {}),
          ...(args.country ? { country: countryCode(options, args.country) } : {}),
        };
        for (const name of Object.keys(NAMED_FILTERS) as NamedFilter[]) {
          const wanted = args[name];
          if (wanted) filters[NAMED_FILTERS[name].key] = resolveNames(NAMED_FILTERS[name].values(options), [wanted], `${name} values`)[0];
        }
        const output = { filters, publications: deps.countPublications(filters) };
        if (args.open_in === 'window') {
          const before = deps.windowFilters;
          deps.setWindowFilters(filters);
          return { output, change: t`publication list filtered`, undo: () => deps.setWindowFilters(before) };
        }
        const before = { tab: deps.tab, filters: deps.listFilters };
        deps.setWindowFilters(null);
        deps.setListFilters(filters);
        deps.goTo('list');
        flashHighlight(NAV);
        return {
          output,
          change: t`publication list filtered`,
          undo: () => { deps.setListFilters(before.filters); deps.goTo(before.tab); },
        };
      },
    }));
  }

  actions.push(pageAction({
    name: 'set_view_option',
    label: t`Change an option of the tab`,
    description: 'Changes a sub-tab, sort, checkbox (yes / no) or search field of the open tab: one of "view_options", by ' +
      'id, with one of its choices (several, separated by |, when it is "multiple"). A sub-tab can bring other options and charts, returned as "tab". When the option is not ' +
      'listed, open its tab or sub-tab first.',
    kind: 'read',
    params: z.object({ option: z.string().min(1).max(100), value: z.string().max(200) }),
    run: async ({ option: wanted, value }) => {
      // A tab opened just before may not have mounted its parts yet.
      await waitUntil(() => ofKind('option').some((o) => o.id === wanted), 1500);
      const option = pickControl(ofKind('option'), wanted, 'option');
      const before = option.value;
      const key = option.choices ? choiceKey(option, value) : value;
      const current = () => ofKind('option').find((o) => o.id === option.id);
      if (key !== before) {
        option.set(key);
        if (!await waitUntil(() => { const now = current(); return !now || now.value !== before; }, 2000)) throw new Error('the option did not change on screen');
      }
      const shown = choiceLabel(option, key);
      return {
        output: { option: option.id, value: shown, tab: describeControls() },
        change: t`${option.label}: ${shown || '—'}`,
        undo: () => current()?.set(before),
      };
    },
  }));

  actions.push(pageAction({
    name: 'export_from_tab',
    label: t`Download a chart or a table`,
    description: 'Downloads one of the "charts" of the open tab (png, svg, pdf, or csv for its data) or one of its ' +
      '"tables" (csv only), by id. You never see its content.',
    kind: 'export',
    params: z.object({ item: z.string().min(1).max(200), format: z.enum(FORMATS) }),
    run: async ({ item, format }) => {
      const exportable = [...ofKind('chart'), ...ofKind('table')];
      const target = pickControl(format === 'csv' ? exportable : ofKind('chart'), item, format === 'csv' ? 'chart or table' : 'chart');
      if (target.kind === 'table') {
        if (!target.rows) throw new Error('the table is empty: nothing to export');
        target.exportCsv();
        return { output: { item: target.id, format, rows: target.rows } };
      }
      const rows = await target.exportAs(format as ChartFormat);
      return { output: { item: target.id, format, ...(rows != null ? { rows } : {}) } };
    },
  }));

  actions.push(pageAction({
    name: 'get_dashboard_link',
    label: t`Copy the link`,
    description: 'Copies a link: without "chart", to the dashboard as shown (structure, tab, period), for people who can ' +
      'sign in; with "chart", the public address of that chart alone, readable by anyone. Returns the link: give it.',
    kind: 'read',
    params: z.object({ chart: z.string().max(200).optional() }),
    run: async ({ chart }) => {
      const target = chart ? pickControl(ofKind('chart'), chart, 'chart') : null;
      if (target && !target.shareUrl) throw new Error(`« ${target.title} » has no public address: give the link to the dashboard instead`);
      const link = target?.shareUrl ?? deps.pageUrl();
      return { output: { link, public: !!target, copied: await copyToClipboard(link) } };
    },
  }));

  const { reports } = deps;
  if (reports) {
    const target = async (report: string | undefined, newReport: string | undefined) => {
      if (newReport) return { id: null, name: newReport };
      const editable = await reports.editable();
      const known = editable.map((r) => r.name);
      if (!report) throw new Error(`which report? ${known.length ? `the user can edit: ${known.slice(0, 15).join(', ')}` : 'the user has none'}; or give new_report, a name for a new one`);
      const [name] = resolveNames(known, [report], 'reports');
      const found = editable.filter((r) => r.name === name);
      if (found.length > 1) throw new Error(`several reports are named « ${name} »: add the chart from its own button`);
      return found[0];
    };
    const reportable = (chart: string) => {
      const c = pickControl(ofKind('chart'), chart, 'chart');
      if (!c.reportState) throw new Error(`« ${c.title} » cannot join a report`);
      return { id: c.id, title: c.title, state: c.reportState };
    };
    actions.push(pageAction({
      name: 'add_chart_to_report',
      label: t`Add to a report`,
      description: 'Adds ONE of the "charts" of the open tab to a report of the user (report, by name) or to a new one ' +
        '(new_report, its name). A report on the same structure keeps its own period and filters; otherwise the chart keeps the ' +
        'view of the dashboard. Not to compose a report from several parts (« a report with an introduction, the key figures ' +
        'and… »): for that call open_view reports, then create_report on that screen.',
      kind: 'write',
      params: z.object({
        chart: z.string().min(1).max(200), report: z.string().max(200).optional(), new_report: z.string().trim().min(1).max(200).optional(),
      }),
      check: ({ chart }) => { reportable(chart); },
      preview: async ({ chart, report, new_report }) => {
        const to = await target(report, new_report);
        return { items: [reportable(chart).title], note: to.id === null ? t`New report: ${to.name}` : t`Report: ${to.name}` };
      },
      run: async ({ chart, report, new_report }) => {
        const c = reportable(chart);
        const to = await target(report, new_report);
        await reports.add({ id: c.id, state: c.state }, to);
        return { output: { added: c.id, report: to.name }, change: t`Added to « ${to.name} ».` };
      },
    }));
    actions.push(pageAction({
      name: 'prepare_pdf_report',
      label: t`Prepare a PDF report`,
      description: 'Opens the « New report » window, as the « PDF report » button: a full report on the structure, period and scope ' +
        'shown. The user picks the template and creates it there.',
      kind: 'prepare',
      params: z.object({}),
      run: () => { reports.openForm(); return { output: { opened: 'new_report' } }; },
    }));
  }

  return {
    id: 'dashboard',
    title: deps.structureLabel ? t`Dashboard — ${deps.structureLabel}` : t`Dashboard`,
    getContext: () => ({
      structure: deps.slug,
      structure_name: deps.structureLabel,
      loading: deps.loading,
      tab: deps.tab,
      tabs: deps.visibleTabs.map((x) => x.key),
      period: { from: deps.range.start, to: deps.range.end },
      years_available: { from: deps.bounds.min, to: deps.bounds.max },
      corpus_scope: deps.canScopeHeadcount ? deps.scope : 'affiliation',
      ...(deps.tab === 'list' && Object.keys(deps.listFilters).length ? { list_filters: deps.listFilters } : {}),
      ...(deps.windowFilters ? { list_window_filters: deps.windowFilters } : {}),
      ...describeControls(),
      dashboards_available: deps.slugs.length,
    }),
    actions,
    suggestions: [
      t`Show the impact since 2020`,
      t`Open the international collaborations`,
      t`Open-access publications of the last year`,
    ],
  };
}
