/**
 * @file researcherListAgent.ts
 * @description The list of the research staff as seen by the assistant (lib/pageAgent.ts): the number of records shown,
 * the active filters, the first rows and the selection. Its actions filter, sort, turn the pages and select rows (display
 * only, undone from the banner); export the list as the « Export » menu does; open the ABES export, the imports and a
 * new record; and, after approval, act on the selection as the buttons of the filter panel do (add to a group, « No
 * research duty »). Merging two records only opens the merge dialog. ResearcherList connects it with usePageAgent().
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { flashHighlight, pageAction, type PageAction, type PageAgent } from '../../lib/pageAgent';
import { findByName, normalizeName, resolveNames } from '../../lib/globalPageActions';
import { describeSort, sortAction } from '../../lib/pageKits/listActions';
import { keyOfValue } from '../../lib/pageKits/values';
import { afterFilters } from '../../lib/pageKits/wait';
import { fuzzyDateLowerBound, fuzzyDateUpperBound, normalizeFuzzyDate } from '../../lib/dates';
import { EMPLOYER_EXTERNAL, EMPLOYER_HOME, EMPLOYER_NONE, INTERNAL_SHORTCUT } from '../../lib/presenceFilter';
import { MEMBERSHIP_NONE } from '../../lib/membershipFilter';
import { LDAP_ACCOUNT_VALUES } from '../../lib/presenceFilter';
import { RESEARCH_DUTY_CHECKED, RESEARCH_DUTY_UNCHECKED, RESEARCH_DUTY_UNVERIFIED } from '../../lib/researchDutyFilter';
import { Presence } from '../../types';
import { EMPTY_FILTER_STATE, PAGE_SIZE, type ResearcherFilterState, type SortConfig, type SortKey } from '../../hooks/useResearcherFilters';
import type { ListExportFormat } from './listExport';

/** One row of the list, as given to the model: no contact details, no date of birth. */
export interface ListRow {
  name: string;
  lab: string;
  presence: string;
}

/** A record of the list as filtered and sorted, for the selection and the batches. */
export interface ListPerson {
  id: string;
  /** « Jeanne Martin (LS2N) », shown on the card and given to the model. */
  label: string;
  /** Names to match, first name first and last name first. */
  names: string[];
  /** Row of the record in the directory; none for a record not yet saved. */
  rowId?: number;
  groups: string[];
  noResearchDuty: boolean;
}

/** State of the list read after a change, once the screen has re-rendered. */
export interface ResearcherListLive {
  filters: ResearcherFilterState;
  count: number;
  rows: ListRow[];
  /** All the records listed, filters and sort applied. */
  listed: ListPerson[];
  /** Identifiers of the selected records. */
  selected: ListPerson[];
}

/** Imports of the « Synchronise » menu offered to the user. */
export type ListImport = 'reliable_list' | 'file' | 'site';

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
  /** The LDAP account filter exists on this instance (HAS_LDAP). */
  hasLdap: boolean;
  /** Values of the « Employment type » and « Cluster » filters. */
  contractTypes: string[];
  clusters: string[];
  setPage: (page: number) => void;
  setSelected: (ids: string[]) => void;
  /** Groups that exist, for the addition to a group. */
  groups: string[];
  /** Writes of the filter panel on the selection (absent without the right). They throw on failure. */
  addToGroup?: (group: string, ids: string[]) => Promise<void>;
  setResearchDuty?: (ids: string[], value: boolean) => Promise<void>;
  /** Opens the merge dialog on two records (absent without the right). */
  openMerge?: (rowIds: [number, number]) => void;
  /** Downloads the list as shown. */
  exportList: (format: ListExportFormat) => void;
  openAbesExport: () => void;
  /** Imports of the « Synchronise » menu the user may open. */
  imports: Partial<Record<ListImport, () => void>>;
  /** Opens an empty record (absent without the right). */
  newResearcher?: () => void;
  /** Live state, read after a change (the counts follow the filters at the next render). */
  live: () => ResearcherListLive;
}

const FILTERS = '[data-agent-target="researcher-filters"]';
const TABLE = '[data-agent-target="researcher-table"]';
const MAX_ROWS = 10;
/** Most names of the selection given back to the model. */
const MAX_SELECTED_NAMES = 20;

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

/** A fuzzy date of the model as a bound of the period filter (`from` → first day, `to` → last day). */
function periodBound(value: string | undefined, side: 'from' | 'to'): string {
  if (!value) return '';
  const date = normalizeFuzzyDate(value);
  if (!date) throw new Error(`« ${value} » is not a date: write YYYY, YYYY-MM or YYYY-MM-DD`);
  return side === 'from' ? fuzzyDateLowerBound(date) : fuzzyDateUpperBound(date);
}

/** Filters in the vocabulary of the model: only those set, as the model would write them. */
export function describeFilters(f: ResearcherFilterState): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (f.search) out.search = f.search;
  if (f.labs.length) out.labs = f.labs;
  if (f.teams.length) out.teams = f.teams;
  if (f.presence.length) out.presence = f.presence.map((p) => keyOfValue(PRESENCE, p) ?? p);
  if (f.employers.length) out.employers = f.employers.map((e) => keyOfValue(EMPLOYER_KINDS, e) ?? e);
  if (f.memberships.length) out.membership_types = f.memberships.map((m) => keyOfValue(MEMBERSHIP, m) ?? m);
  if (f.grades.length) out.grades = f.grades;
  if (f.validation.length) out.confirmation = f.validation;
  if (f.researchDuty.length) out.research_duty = f.researchDuty.map((d) => keyOfValue(DUTY, d) ?? d);
  if (f.parcours.length) out.career_path = f.parcours.map((p) => keyOfValue(CAREER_PATH, p) ?? p);
  const ids = (Object.keys(IDENTIFIERS) as (keyof typeof IDENTIFIERS)[]).filter((k) => f.idFilters[IDENTIFIERS[k]]);
  if (ids.length) out.with_identifiers = ids;
  if (f.dateStart || f.dateEnd) out.active_between = { from: f.dateStart || null, to: f.dateEnd || null };
  if (f.ldap.length) out.ldap_account = f.ldap;
  if (f.contractTypes.length) out.employment_types = f.contractTypes;
  if (f.poles.length) out.clusters = f.poles;
  return out;
}

/** The one record listed matching a name, else an error the model can act on. */
function pickPerson(listed: ListPerson[], name: string): ListPerson {
  const found = findByName(listed, name, (p) => p.names);
  if (found.length === 1) return found[0];
  if (found.length) throw new Error(`several records match « ${name} »: ${found.slice(0, 8).map((p) => p.label).join(', ')} — ask which one`);
  throw new Error(`« ${name} » is not in the list as filtered: change the filters first`);
}

/** Labels of records by identifier, among those listed and those selected. */
function labelsOf(live: ResearcherListLive, ids: string[]): string[] {
  const byId = new Map([...live.listed, ...live.selected].map((p) => [p.id, p.label]));
  return ids.map((id) => byId.get(id) ?? id);
}

const IMPORT_NOTES: Record<ListImport, string> = {
  reliable_list: 'reliable_list (a member list of a lab: the assistant can paste it from the chat and analyse it; the user applies)',
  file: 'file (spreadsheet of researchers: the user picks the file)',
  site: 'site (export of a lab website directory: the user picks the file)',
};

export function buildResearcherListAgent(deps: ResearcherListAgentDeps): PageAgent {
  const params = z.object({
    search: z.string().max(100).optional().describe('Free text on the name, the lab or the email'),
    labs: z.array(z.string().max(100)).max(10).optional().describe('Primary labs, by acronym or name'),
    teams: z.array(z.string().max(100)).max(10).optional().describe('Teams of the primary membership'),
    ...(deps.hasPresence ? {
      presence: z.array(z.enum(['present', 'leaving', 'left'])).optional()
        .describe('present; leaving: departure date to come; left: people who have left the lab (« les partis », « les anciens »)'),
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
    ...(deps.hasLdap ? {
      ldap_account: z.array(z.enum(LDAP_ACCOUNT_VALUES as [string, ...string[]])).optional()
        .describe('Institution LDAP account: active, closing (account being closed), none'),
    } : {}),
    employment_types: z.array(z.string().max(60)).max(10).optional().describe('Employment types as written in the list'),
    clusters: z.array(z.string().max(60)).max(10).optional().describe('Clusters (groups of labs)'),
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
          ldap: [...((args.ldap_account as string[] | undefined) ?? [])],
          contractTypes: resolveNames(deps.contractTypes, args.employment_types ?? [], 'employment type'),
          poles: resolveNames(deps.clusters, args.clusters ?? [], 'cluster'),
          idFilters: {
            orcid: !!args.with_identifiers?.includes('orcid'),
            hal: !!args.with_identifiers?.includes('idhal'),
            idref: !!args.with_identifiers?.includes('idref'),
            scopus: !!args.with_identifiers?.includes('scopus'),
          },
        };
        deps.applyFilters(next);
        flashHighlight(FILTERS);
        const shown = await afterFilters(deps.live, next);
        return {
          output: { results: shown.count, filters: describeFilters(next), first_rows: shown.rows.slice(0, 5) },
          change: t`list filtered: ${shown.count} records`,
          undo: () => deps.applyFilters(before),
        };
      },
    }),
    sortAction({
      name: 'sort_researchers',
      label: t`Sort the list`,
      what: 'the list of the research staff (lab = primary lab)',
      keys: SORT_KEYS,
      current: () => deps.sort,
      set: deps.setSort,
      highlight: TABLE,
    }),
    pageAction({
      name: 'page_researchers',
      label: t`Show a page of the list`,
      description: `Shows a page of the list (${PAGE_SIZE} records per page) and returns the names on it.`,
      kind: 'read',
      params: z.object({ page: z.number().int().min(1) }),
      run: ({ page }) => {
        const pages = Math.max(1, deps.totalPages);
        if (page > pages) throw new Error(`the list has ${pages} page(s)`);
        const before = deps.page;
        deps.setPage(page);
        flashHighlight(TABLE);
        const names = deps.live().listed.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((p) => p.label);
        return {
          output: { page, pages, on_page: names.length, names: names.slice(0, MAX_SELECTED_NAMES) },
          change: t`page ${page} shown`,
          undo: () => deps.setPage(before),
        };
      },
    }),
    pageAction({
      name: 'select_researchers',
      label: t`Select rows`,
      description: 'Ticks rows of the list, as the user would: people by name among the records listed (filters ' +
        'applied, every page), or all of them. Replaces the selection unless add is true; with no argument, clears ' +
        'it. The selection is what add_selection_to_group, set_selection_research_duty and prepare_merge act on.',
      kind: 'read',
      params: z.object({
        names: z.array(z.string().min(2).max(100)).max(50).optional().describe('People of the list, by name'),
        all_listed: z.boolean().optional().describe('Every record listed'),
        add: z.boolean().optional().describe('Adds to the current selection'),
      }),
      run: ({ names, all_listed, add }) => {
        const now = deps.live();
        const before = now.selected.map((p) => p.id);
        const chosen = all_listed ? now.listed : (names ?? []).map((n) => pickPerson(now.listed, n));
        const ids = [...new Set([...(add ? before : []), ...chosen.map((p) => p.id)])];
        deps.setSelected(ids);
        flashHighlight(TABLE);
        return {
          output: { selected: ids.length, names: labelsOf(now, ids).slice(0, MAX_SELECTED_NAMES) },
          change: t`${ids.length} rows selected`,
          undo: () => deps.setSelected(before),
        };
      },
    }),
    pageAction({
      name: 'export_researchers',
      label: t`Export the list`,
      description: 'Downloads the list as shown (filters and sort applied), as the « Export » menu: csv, xlsx or pdf.',
      kind: 'export',
      params: z.object({ format: z.enum(['csv', 'xlsx', 'pdf']) }),
      run: ({ format }) => {
        const count = deps.live().count;
        if (!count) throw new Error('the list is empty: nothing to export');
        deps.exportList(format);
        return { output: { format, records: count } };
      },
    }),
    pageAction({
      name: 'open_abes_export',
      label: t`Open the ABES export`,
      description: 'Opens the ABES export (IdRef enrichment) on the list as filtered. Its options, its download and ' +
        '« mark as sent » are then offered.',
      kind: 'read',
      params: z.object({}),
      run: () => {
        deps.openAbesExport();
        return { output: { opened: 'abes_export', records: deps.live().count } };
      },
    }),
  ];

  const importKeys = (Object.keys(deps.imports) as ListImport[]).filter((k) => deps.imports[k]);
  if (importKeys.length) {
    actions.push(pageAction({
      name: 'open_import',
      label: t`Open an import`,
      description: `Opens an import of the « Synchronise » menu: ${importKeys.map((k) => IMPORT_NOTES[k]).join('; ')}. ` +
        'Nothing is written until the user applies it in the window.',
      kind: 'read',
      params: z.object({ import: z.enum(importKeys as [ListImport, ...ListImport[]]) }),
      run: ({ import: which }) => {
        deps.imports[which]?.();
        return { output: { opened: which } };
      },
    }));
  }
  if (deps.newResearcher) {
    const open = deps.newResearcher;
    actions.push(pageAction({
      name: 'new_researcher',
      navigates: true,
      label: t`New record`,
      description: 'Opens an empty record, as the « New » button; it can then be filled in and saved there.',
      kind: 'read',
      params: z.object({}),
      run: () => { open(); return { output: { opened: 'new_record' } }; },
    }));
  }

  const nothingSelected = () => {
    if (!deps.live().selected.length) throw new Error('nothing is selected: call select_researchers first');
  };
  if (deps.addToGroup) {
    const add = deps.addToGroup;
    const groupOf = (group: string) => deps.groups.find((g) => normalizeName(g) === normalizeName(group)) ?? group.trim();
    const missing = (group: string) => deps.live().selected.filter((p) => !p.groups.includes(groupOf(group)));
    actions.push(pageAction({
      name: 'add_selection_to_group',
      label: t`Add the selection to a group`,
      description: 'Adds the selected records to a group (an existing one, or a new one created by its name), as ' +
        `« Add to a group ». Existing groups: ${deps.groups.slice(0, 30).join(', ') || 'none'}.`,
      kind: 'write',
      params: z.object({ group: z.string().trim().min(1).max(100) }),
      check: nothingSelected,
      preview: ({ group }) => {
        const name = groupOf(group);
        const already = deps.live().selected.length - missing(group).length;
        return {
          items: missing(group).map((p) => p.label),
          note: (deps.groups.includes(name) ? t`Group « ${name} »` : t`New group « ${name} »`)
            + (already ? ` — ${t`${already} already in it`}` : ''),
        };
      },
      run: async ({ group }) => {
        const name = groupOf(group);
        const ids = missing(group).map((p) => p.id);
        if (ids.length) await add(name, ids);
        flashHighlight(TABLE);
        return { output: { group: name, added: ids.length } };
      },
    }));
  }
  if (deps.setResearchDuty) {
    const setDuty = deps.setResearchDuty;
    actions.push(pageAction({
      name: 'set_selection_research_duty',
      label: t`« No research duty » on the selection`,
      description: 'Ticks (true: support staff, no research duty) or unticks (false) « No research duty » on the ' +
        'selected records, as the button of the filter panel; the value becomes a manual one.',
      kind: 'write',
      params: z.object({ value: z.boolean() }),
      check: nothingSelected,
      preview: ({ value }) => {
        const selected = deps.live().selected;
        const same = selected.filter((p) => p.noResearchDuty === value).length;
        return {
          items: selected.map((p) => p.label),
          note: (value ? t`« No research duty » ticked` : t`« No research duty » unticked`)
            + (same ? ` — ${t`${same} already so`}` : ''),
        };
      },
      run: async ({ value }) => {
        const ids = deps.live().selected.map((p) => p.id);
        await setDuty(ids, value);
        flashHighlight(TABLE);
        return { output: { updated: ids.length, no_research_duty: value } };
      },
    }));
  }
  if (deps.openMerge) {
    const openMerge = deps.openMerge;
    actions.push(pageAction({
      name: 'prepare_merge',
      label: t`Prepare a merge`,
      description: 'Opens the merge dialog on two records of the same person (duplicates): by name, or the two ' +
        'selected records. The user chooses the values and confirms the merge in the dialog.',
      kind: 'prepare',
      params: z.object({ names: z.array(z.string().min(2).max(100)).length(2).optional() }),
      run: ({ names }) => {
        const now = deps.live();
        const pair = names ? names.map((n) => pickPerson(now.listed, n)) : now.selected;
        if (pair.length !== 2 || pair[0].id === pair[1].id) throw new Error('give two names, or select exactly two records');
        const rowIds = pair.map((p) => p.rowId);
        if (rowIds.some((n) => n === undefined)) throw new Error('a record not saved yet cannot be merged');
        openMerge(rowIds as [number, number]);
        return { output: { merging: pair.map((p) => p.label) } };
      },
    }));
  }

  return {
    id: 'researcher-list',
    title: t`Research staff`,
    getContext: () => ({
      results: deps.count,
      page: deps.page,
      pages: deps.totalPages,
      filters: describeFilters(deps.filters),
      ...(deps.sort ? { sort: describeSort(SORT_KEYS, deps.sort) } : {}),
      first_rows: deps.rows.slice(0, MAX_ROWS),
      ...(deps.live().selected.length ? {
        selected: deps.live().selected.length,
        selected_names: deps.live().selected.slice(0, MAX_SELECTED_NAMES).map((p) => p.label),
      } : {}),
    }),
    actions,
    suggestions: [
      t`Internal staff of the LS2N`,
      t`Leaving or left, with an ORCID`,
      t`Associate members, sorted by lab`,
    ],
  };
}
