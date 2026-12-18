/**
 * @file researcherListAgent.ts
 * @description The list of the research staff as seen by the assistant (lib/pageAgent.ts): the number of records shown,
 * the active filters, the first rows, and the actions that filter and sort the list. They only change the display and
 * can be undone. ResearcherList connects it with usePageAgent().
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { flashHighlight, pageAction, type PageAction, type PageAgent } from '../../lib/pageAgent';
import { findByName } from '../../lib/globalPageActions';
import { fuzzyDateLowerBound, fuzzyDateUpperBound, normalizeFuzzyDate } from '../../lib/dates';
import { EMPLOYER_EXTERNAL, EMPLOYER_HOME, EMPLOYER_NONE, INTERNAL_SHORTCUT } from '../../lib/presenceFilter';
import { MEMBERSHIP_NONE } from '../../lib/membershipFilter';
import { RESEARCH_DUTY_CHECKED, RESEARCH_DUTY_UNCHECKED, RESEARCH_DUTY_UNVERIFIED } from '../../lib/researchDutyFilter';
import { Presence } from '../../types';
import { EMPTY_FILTER_STATE, type ResearcherFilterState, type SortConfig, type SortKey } from '../../hooks/useResearcherFilters';

/** One row of the list, as given to the model: no contact details, no date of birth. */
export interface ListRow {
  name: string;
  lab: string;
  presence: string;
}

/** State of the list read after a change, once the screen has re-rendered. */
export interface ResearcherListLive {
  filters: ResearcherFilterState;
  count: number;
  rows: ListRow[];
}

export interface ResearcherListAgentDeps {
  filters: ResearcherFilterState;
  applyFilters: (filters: ResearcherFilterState) => void;
  sort: SortConfig | null;
  setSort: (sort: SortConfig | null) => void;
  count: number;
  page: number;
  totalPages: number;
  /** First rows of the list as sorted, for the context. */
  rows: ListRow[];
  /** Primary labs, employers and grades present in the list (values of the filters). */
  labs: string[];
  employers: string[];
  grades: string[];
  /** Teams of the primary memberships of these labs (all labs when empty). */
  teamsOf: (labs: string[]) => string[];
  /** The presence and confirmation filters exist on this instance (HAS_PRESENCE). */
  hasPresence: boolean;
  /** The « Career path » filter exists (career-path job of the server). */
  hasCareerPath: boolean;
  /** Live state, read after a change (the counts follow the filters at the next render). */
  live: () => ResearcherListLive;
}

const FILTERS = '[data-agent-target="researcher-filters"]';
const TABLE = '[data-agent-target="researcher-table"]';
const MAX_ROWS = 10;

const PRESENCE = { present: Presence.PRESENT, leaving: Presence.DEPART, left: Presence.PARTI } as const;
const MEMBERSHIP = { statutory: 'stat_mmb', associate: 'assoc_mmb', secondary: 'second_mmb', visiting: 'visit_mmb', none: MEMBERSHIP_NONE } as const;
const EMPLOYER_KINDS: Record<string, string> = { home: EMPLOYER_HOME, other: EMPLOYER_EXTERNAL, not_specified: EMPLOYER_NONE };
const DUTY = { no_research_duty: RESEARCH_DUTY_CHECKED, research_staff: RESEARCH_DUTY_UNCHECKED, to_verify: RESEARCH_DUTY_UNVERIFIED } as const;
const CONFIRMATION = ['confirmed', 'to_reconfirm', 'not_confirmed'] as const;
const CAREER_PATH = {
  probable_departure: 'depart', confirmed_departure: 'depart_confirme', inconsistent_status: 'statut_incoherent',
  identifiers_to_check: 'identifiant_suspect',
} as const;
const IDENTIFIERS = { orcid: 'orcid', idhal: 'hal', idref: 'idref', scopus: 'scopus' } as const;
const SORT_KEYS: Record<string, SortKey> = { name: 'displayName', presence: 'status', employer: 'employer', lab: 'structureName', team: 'team' };

const invert = <K extends string, V extends string>(map: Record<K, V>, value: string): K | undefined =>
  (Object.keys(map) as K[]).find((k) => map[k] === value);

/**
 * Values of a filter from what the model wrote: each one must name exactly one known value (case, accents and word
 * order ignored), else the action fails with the known values, so that the model can ask or try again.
 */
function resolveNames(known: string[], wanted: string[], what: string): string[] {
  return wanted.map((w) => {
    const found = findByName(known, w, (k) => [k]);
    if (found.length === 1) return found[0];
    const sample = (found.length ? found : known).slice(0, 15).join(', ');
    throw new Error(found.length
      ? `several ${what} match « ${w} »: ${sample} — ask which one`
      : `no ${what} matches « ${w} » in the list; known: ${sample}${known.length > 15 ? ', …' : ''}`);
  });
}

/** A fuzzy date of the model as a bound of the period filter (`from` → first day, `to` → last day). */
function periodBound(value: string | undefined, side: 'from' | 'to'): string {
  if (!value) return '';
  const date = normalizeFuzzyDate(value);
  if (!date) throw new Error(`« ${value} » is not a date: write YYYY, YYYY-MM or YYYY-MM-DD`);
  return side === 'from' ? fuzzyDateLowerBound(date) : fuzzyDateUpperBound(date);
}

/** Resolves when the list shows `wanted` filters (next render), at the latest after `timeoutMs`. */
function afterRender(live: () => ResearcherListLive, wanted: ResearcherFilterState, timeoutMs = 2000): Promise<ResearcherListLive> {
  const key = JSON.stringify(wanted);
  const started = Date.now();
  return new Promise((resolve) => {
    const check = () => {
      const state = live();
      if (JSON.stringify(state.filters) === key || Date.now() - started > timeoutMs) resolve(state);
      else setTimeout(check, 50);
    };
    setTimeout(check, 0);
  });
}

/** Filters in the vocabulary of the model: only those set, as the model would write them. */
export function describeFilters(f: ResearcherFilterState): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (f.search) out.search = f.search;
  if (f.labs.length) out.labs = f.labs;
  if (f.teams.length) out.teams = f.teams;
  if (f.presence.length) out.presence = f.presence.map((p) => invert(PRESENCE, p) ?? p);
  if (f.employers.length) out.employers = f.employers.map((e) => invert(EMPLOYER_KINDS, e) ?? e);
  if (f.memberships.length) out.membership_types = f.memberships.map((m) => invert(MEMBERSHIP, m) ?? m);
  if (f.grades.length) out.grades = f.grades;
  if (f.validation.length) out.confirmation = f.validation;
  if (f.researchDuty.length) out.research_duty = f.researchDuty.map((d) => invert(DUTY, d) ?? d);
  if (f.parcours.length) out.career_path = f.parcours.map((p) => invert(CAREER_PATH, p) ?? p);
  const ids = (Object.keys(IDENTIFIERS) as (keyof typeof IDENTIFIERS)[]).filter((k) => f.idFilters[IDENTIFIERS[k]]);
  if (ids.length) out.with_identifiers = ids;
  if (f.dateStart || f.dateEnd) out.active_between = { from: f.dateStart || null, to: f.dateEnd || null };
  // Filters the assistant cannot set (LDAP account, employment type, cluster) are still reported.
  if (f.ldap.length) out.ldap_account = f.ldap;
  if (f.contractTypes.length) out.employment_types = f.contractTypes;
  if (f.poles.length) out.clusters = f.poles;
  return out;
}

export function buildResearcherListAgent(deps: ResearcherListAgentDeps): PageAgent {
  const params = z.object({
    search: z.string().max(100).optional().describe('Free text on the name, the lab or the email'),
    labs: z.array(z.string().max(100)).max(10).optional().describe('Primary labs, by acronym or name'),
    teams: z.array(z.string().max(100)).max(10).optional().describe('Teams of the primary membership'),
    ...(deps.hasPresence ? {
      presence: z.array(z.enum(['present', 'leaving', 'left'])).optional(),
      internal_staff: z.boolean().optional().describe('Shortcut: present or leaving, employed by the home institution'),
      confirmation: z.array(z.enum(CONFIRMATION)).optional().describe('Confirmation of the memberships by a reliable list'),
    } : {}),
    employers: z.array(z.string().max(100)).max(10).optional()
      .describe('home (the home institution), other, not_specified, or names of employers'),
    membership_types: z.array(z.enum(['statutory', 'associate', 'secondary', 'visiting', 'none'])).optional(),
    grades: z.array(z.string().max(60)).max(10).optional().describe('Grades as written in the list (PR, MCF, DR…)'),
    research_duty: z.array(z.enum(['no_research_duty', 'research_staff', 'to_verify'])).optional(),
    with_identifiers: z.array(z.enum(['orcid', 'idhal', 'idref', 'scopus'])).optional()
      .describe('Keeps the records that HAVE all these identifiers (no filter on a missing one)'),
    ...(deps.hasCareerPath ? {
      career_path: z.array(z.enum(['probable_departure', 'confirmed_departure', 'inconsistent_status', 'identifiers_to_check'])).optional(),
    } : {}),
    active_from: z.string().max(10).optional().describe('Present at some point since this date (YYYY, YYYY-MM or YYYY-MM-DD)'),
    active_until: z.string().max(10).optional().describe('Present at some point until this date'),
  });

  const actions: PageAction[] = [
    pageAction({
      name: 'filter_researchers',
      label: t`Filter the list`,
      description: 'Filters the list of the research staff. The filters given replace ALL the current ones (search ' +
        'included): repeat a current filter to keep it, call with no argument to show everyone. Returns the number ' +
        'of records and the first rows. There is no filter on a missing identifier.',
      kind: 'read',
      params,
      run: async (args: z.infer<typeof params> & Record<string, unknown>) => {
        const before = deps.filters;
        const internal = args.internal_staff === true;
        const employers = (args.employers ?? []).map((e) => EMPLOYER_KINDS[e.trim().toLowerCase()] ?? e);
        const named = employers.filter((e) => !Object.values(EMPLOYER_KINDS).includes(e));
        const labs = resolveNames(deps.labs, args.labs ?? [], 'lab');
        const next: ResearcherFilterState = {
          ...EMPTY_FILTER_STATE,
          search: args.search ?? '',
          labs,
          teams: resolveNames(deps.teamsOf(labs), args.teams ?? [], 'team'),
          presence: internal ? [...INTERNAL_SHORTCUT.presence]
            : ((args.presence as (keyof typeof PRESENCE)[] | undefined) ?? []).map((p) => PRESENCE[p]),
          employers: internal ? [...INTERNAL_SHORTCUT.employer]
            : [...employers.filter((e) => !named.includes(e)), ...resolveNames(deps.employers, named, 'employer')],
          memberships: (args.membership_types ?? []).map((m) => MEMBERSHIP[m]),
          grades: resolveNames(deps.grades, args.grades ?? [], 'grade'),
          validation: [...((args.confirmation as string[] | undefined) ?? [])],
          researchDuty: (args.research_duty ?? []).map((d) => DUTY[d]),
          parcours: ((args.career_path as (keyof typeof CAREER_PATH)[] | undefined) ?? []).map((p) => CAREER_PATH[p]),
          dateStart: periodBound(args.active_from, 'from'),
          dateEnd: periodBound(args.active_until, 'to'),
          idFilters: {
            orcid: !!args.with_identifiers?.includes('orcid'),
            hal: !!args.with_identifiers?.includes('idhal'),
            idref: !!args.with_identifiers?.includes('idref'),
            scopus: !!args.with_identifiers?.includes('scopus'),
          },
        };
        deps.applyFilters(next);
        flashHighlight(FILTERS);
        const shown = await afterRender(deps.live, next);
        return {
          output: { results: shown.count, filters: describeFilters(next), first_rows: shown.rows.slice(0, 5) },
          change: t`list filtered: ${shown.count} records`,
          undo: () => deps.applyFilters(before),
        };
      },
    }),
    pageAction({
      name: 'sort_researchers',
      label: t`Sort the list`,
      description: 'Sorts the list by name, presence, employer, primary lab or team.',
      kind: 'read',
      params: z.object({
        by: z.enum(['name', 'presence', 'employer', 'lab', 'team']),
        direction: z.enum(['asc', 'desc']).optional(),
      }),
      run: ({ by, direction }) => {
        const before = deps.sort;
        deps.setSort({ key: SORT_KEYS[by], direction: direction ?? 'asc' });
        flashHighlight(TABLE);
        return { output: { sorted_by: by, direction: direction ?? 'asc' }, change: t`list sorted`, undo: () => deps.setSort(before) };
      },
    }),
  ];

  return {
    id: 'researcher-list',
    title: t`Research staff`,
    getContext: () => ({
      results: deps.count,
      page: deps.page,
      pages: deps.totalPages,
      filters: describeFilters(deps.filters),
      ...(deps.sort ? { sort: { by: invert(SORT_KEYS, deps.sort.key), direction: deps.sort.direction } } : {}),
      first_rows: deps.rows.slice(0, MAX_ROWS),
    }),
    actions,
    suggestions: [
      t`Internal staff of the LS2N`,
      t`Leaving or left, with an ORCID`,
      t`Associate members, sorted by lab`,
    ],
  };
}
