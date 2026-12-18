/**
 * @file dashboardAgent.ts
 * @description The dashboard as seen by the assistant (lib/pageAgent.ts): a summary of what it shows (structure,
 * tab, period, scope) and the actions that change it — tab, period, structure, scope of the corpus, filters of the
 * publication list. They only change the display and can all be undone. DashboardPage connects it with usePageAgent().
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { flashHighlight, pageAction, type PageAction, type PageAgent } from '../../lib/pageAgent';
import { findByName, normalizeName } from '../../lib/globalPageActions';
import type { DashboardTab } from '../../lib/navTabs';
import type { YearRange } from './overviewAggregates';
import type { PubFilters } from './publicationFilters';

type CorpusScope = 'affiliation' | 'effectifs';

/** State of the dashboard read while an action waits (the corpus of a new structure loading). */
export interface DashboardLiveState {
  /** Structure whose loading has started or ended (the state of the screen belongs to it). */
  loadedSlug: string | null;
  loading: boolean;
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
  /** Live state, read while an action waits for the corpus of a new structure. */
  live: () => DashboardLiveState;
}

const NAV = '[data-agent-target="dashboard-nav"]';
const CONTROLS = '[data-agent-target="dashboard-controls"]';

const OA_STATUSES = ['diamond', 'gold', 'green', 'hybrid', 'bronze', 'closed'] as const;
const QUARTILES = ['Q1', 'Q2', 'Q3', 'Q4'] as const;

/** Resolves when `ready()` holds (checked every 100 ms), after one more tick so that the screen has re-rendered. */
function waitFor(ready: () => boolean, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const started = Date.now();
    const check = () => {
      if (ready()) { setTimeout(() => resolve(true), 0); return; }
      if (Date.now() - started > timeoutMs) { resolve(false); return; }
      setTimeout(check, 100);
    };
    check();
  });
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

  if (tabKeys.length) {
    actions.push(pageAction({
      name: 'set_dashboard_tab',
      label: t`Open a dashboard tab`,
      description: `Opens a tab of the dashboard. Tabs: ${deps.visibleTabs.map((x) => `${x.key} (${x.label})`).join(', ')}.`,
      kind: 'read',
      params: z.object({ tab: z.enum(tabKeys) }),
      run: ({ tab }) => {
        const before = deps.tab;
        deps.goTo(tab);
        flashHighlight(NAV);
        const label = deps.visibleTabs.find((x) => x.key === tab)?.label ?? tab;
        return { output: { tab }, change: t`tab « ${label} » opened`, undo: () => deps.goTo(before) };
      },
    }));
  }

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
          const loaded = await waitFor(() => deps.live().loadedSlug === target && !deps.live().loading, 30000);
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
    actions.push(pageAction({
      name: 'filter_publications',
      label: t`Filter the publication list`,
      description: 'Opens the publication list with filters (they replace the current ones): free text, year, open access ' +
        'status, quartile of the journal, team. The list takes one open access status at a time: for « open access » ' +
        'in general, choose none and point to the open access chart of the overview, or ask which status.',
      kind: 'read',
      params: z.object({
        search: z.string().max(200).optional(),
        year: z.number().int().min(1900).max(2100).optional(),
        open_access: z.enum(OA_STATUSES).optional(),
        quartile: z.enum(QUARTILES).optional(),
        team: z.string().max(100).optional(),
      }),
      run: ({ search, year, open_access, quartile, team }) => {
        const before = { tab: deps.tab, filters: deps.listFilters };
        const filters: PubFilters = {
          ...(search ? { q: search } : {}),
          ...(year ? { year } : {}),
          ...(open_access ? { oaStatus: open_access } : {}),
          ...(quartile ? { quartile } : {}),
          ...(team ? { team } : {}),
        };
        deps.setListFilters(filters);
        deps.goTo('list');
        flashHighlight(NAV);
        return {
          output: { filters },
          change: t`publication list filtered`,
          undo: () => { deps.setListFilters(before.filters); deps.goTo(before.tab); },
        };
      },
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
