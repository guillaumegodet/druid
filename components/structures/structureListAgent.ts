/**
 * @file structureListAgent.ts
 * @description The list of the research structures as seen by the assistant (lib/pageAgent.ts, « This page » mode):
 * filters, sort, pages, list or chart view, CSV / XLSX export, the « New structure » form and the LDAP import of the
 * structures, which only reads the directory and opens its review (the user applies there).
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { flashHighlight, pageAction, type PageAction, type PageAgent } from '../../lib/pageAgent';
import { describeSort, sortAction, tabAction, type SortState } from '../../lib/pageKits/listActions';
import { keyOfValue, resolveOne } from '../../lib/pageKits/values';
import { afterFilters } from '../../lib/pageKits/wait';
import { StructureLevel, StructureStatus, type Structure } from '../../types';

export type StructureSortKey = 'identity' | 'supervisors' | 'level' | 'status';
export type StructureView = 'list' | 'dataviz';

/** Filters of the list, as StructureList keeps them ('ALL' = no filter). */
export interface StructureFilters {
  search: string;
  level: string;
  status: string;
  supervisor: string;
  cluster: string;
}

/** The list as shown once rendered: its filters, the number of structures and the sorted rows. */
export interface StructureListLive {
  filters: StructureFilters;
  count: number;
  rows: Structure[];
}

export interface StructureListAgentDeps {
  view: StructureView;
  setView: (view: StructureView) => void;
  filters: StructureFilters;
  /** Replaces every filter and goes back to the first page. */
  applyFilters: (filters: StructureFilters) => void;
  live: () => StructureListLive;
  supervisors: string[];
  clusters: string[];
  sort: SortState<StructureSortKey> | null;
  setSort: (sort: SortState<StructureSortKey> | null) => void;
  page: number;
  pages: number;
  pageSize: number;
  setPage: (page: number) => void;
  exportList: (format: 'csv' | 'xlsx') => void;
  /** Opens the « New structure » form (write right only). */
  create?: () => void;
  /** Reads the LDAP structures and opens the review (LDAP instances only). */
  ldapImport?: () => void;
}

const TABLE = '[data-agent-target="structure-table"]';
const FILTERS = '[data-agent-target="structure-filters"]';
const MAX_ROWS = 10;

export const LEVELS: Record<string, StructureLevel> = {
  institution: StructureLevel.ETABLISSEMENT,
  grouping: StructureLevel.INTERMEDIAIRE,
  lab: StructureLevel.ENTITE,
  team: StructureLevel.EQUIPE,
};
const STATUSES: Record<string, StructureStatus> = {
  project: StructureStatus.PROJET,
  active: StructureStatus.ACTIVE,
  closing: StructureStatus.EN_FERMETURE,
  closed: StructureStatus.FERMEE,
};
const SORT_KEYS: Record<string, StructureSortKey> = { acronym: 'identity', supervisors: 'supervisors', level: 'level', status: 'status' };

export const levelKeyOf = (level: unknown) => keyOfValue(LEVELS, String(level)) ?? String(level);
const all = (value: string | undefined) => (value && value !== 'ALL' ? value : undefined);

/** A structure as the model sees it in the list. */
const rowOf = (s: Structure) => ({
  acronym: s.acronym,
  name: s.officialName,
  level: levelKeyOf(s.level),
  status: keyOfValue(STATUSES, s.status) ?? s.status,
  ...(s.supervisors?.length ? { supervisors: s.supervisors } : {}),
  ...(String(s.level) === StructureLevel.EQUIPE && s.parentStructure ? { lab: s.parentStructure } : {}),
});

const describeFilters = (f: StructureFilters) => ({
  ...(f.search ? { search: f.search } : {}),
  ...(all(f.level) ? { level: levelKeyOf(f.level) } : {}),
  ...(all(f.status) ? { status: keyOfValue(STATUSES, f.status) } : {}),
  ...(all(f.supervisor) ? { supervisor: f.supervisor } : {}),
  ...(all(f.cluster) ? { cluster: f.cluster } : {}),
});

export function buildStructureListAgent(deps: StructureListAgentDeps): PageAgent {
  const params = z.object({
    search: z.string().max(80).optional().describe('Part of the acronym, the name or the RNSR'),
    level: z.enum(Object.keys(LEVELS) as [string, ...string[]]).optional()
      .describe('institution, grouping (faculty, department, cluster), lab (research unit) or team'),
    status: z.enum(Object.keys(STATUSES) as [string, ...string[]]).optional(),
    supervisor: z.string().max(80).optional().describe(`Supervising body: ${deps.supervisors.slice(0, 15).join(', ')}`),
    cluster: z.string().max(80).optional().describe(`Cluster: ${deps.clusters.join(', ')}`),
  });

  const actions: (PageAction | null)[] = [
    pageAction({
      name: 'filter_structures',
      label: t`Filter the structures`,
      description: 'Filters the list of the research structures. The filters given replace ALL the current ones (search ' +
        'included): call with no argument to show every structure. Returns the number of structures and the first rows.',
      kind: 'read',
      params,
      run: async (args) => {
        const before = deps.filters;
        const next: StructureFilters = {
          search: args.search?.trim() ?? '',
          level: args.level ? LEVELS[args.level] : 'ALL',
          status: args.status ? STATUSES[args.status] : 'ALL',
          supervisor: args.supervisor ? resolveOne(deps.supervisors, args.supervisor, 'supervising body') : 'ALL',
          cluster: args.cluster ? resolveOne(deps.clusters, args.cluster, 'cluster') : 'ALL',
        };
        deps.applyFilters(next);
        if (deps.view !== 'list') deps.setView('list');
        flashHighlight(FILTERS);
        const shown = await afterFilters(deps.live, next);
        return {
          output: { results: shown.count, filters: describeFilters(next), first_rows: shown.rows.slice(0, 5).map(rowOf) },
          change: t`list filtered: ${shown.count} structures`,
          undo: () => deps.applyFilters(before),
        };
      },
    }),
    sortAction({
      name: 'sort_structures',
      label: t`Sort the structures`,
      what: 'the list of the structures',
      keys: SORT_KEYS,
      current: () => deps.sort,
      set: deps.setSort,
      highlight: TABLE,
    }),
    pageAction({
      name: 'page_structures',
      label: t`Show a page of the list`,
      description: `Shows a page of the list (${deps.pageSize} structures per page) and returns the acronyms on it.`,
      kind: 'read',
      params: z.object({ page: z.number().int().min(1) }),
      run: ({ page }) => {
        const pages = Math.max(1, deps.pages);
        if (page > pages) throw new Error(`the list has ${pages} page(s)`);
        const before = deps.page;
        deps.setPage(page);
        flashHighlight(TABLE);
        const acronyms = deps.live().rows.slice((page - 1) * deps.pageSize, page * deps.pageSize).map((s) => s.acronym);
        return {
          output: { page, pages, acronyms: acronyms.slice(0, 50) },
          change: t`page ${page} shown`,
          undo: () => deps.setPage(before),
        };
      },
    }),
    tabAction<StructureView>({
      name: 'set_structures_view',
      label: t`Change the view`,
      what: 'the structures (the table, or the chart of the hierarchy of inclusions and participations)',
      tabs: [{ key: 'list', label: t`List` }, { key: 'dataviz', label: t`Charts` }],
      current: () => deps.view,
      open: deps.setView,
    }),
    pageAction({
      name: 'export_structures',
      label: t`Export the structures`,
      description: 'Downloads the list as shown (filters and sort applied), as the « Export » menu: csv or xlsx. You ' +
        'never see its content.',
      kind: 'export',
      params: z.object({ format: z.enum(['csv', 'xlsx']) }),
      run: ({ format }) => {
        const count = deps.live().count;
        if (!count) throw new Error('the list is empty: nothing to export');
        deps.exportList(format);
        return { output: { format, structures: count } };
      },
    }),
    deps.create ? pageAction({
      name: 'new_structure',
      label: t`New structure`,
      description: 'Opens the « New structure » form (team, lab, grouping, institution); it can then be filled in ' +
        '(fill_structure) and created (save_structure).',
      kind: 'read',
      navigates: true,
      params: z.object({}),
      run: () => { deps.create!(); return { output: { opened: 'structure_form' } }; },
    }) : null,
    deps.ldapImport ? pageAction({
      name: 'import_structures_from_ldap',
      label: t`Import the structures from LDAP`,
      description: 'Reads the structures of the LDAP and opens the review of the differences with the directory. ' +
        'Nothing is written: the user picks and applies the updates and creations in that review.',
      kind: 'job',
      params: z.object({}),
      preview: () => ({ cost: t`Less than a minute; the review opens at the end, nothing is written before the user applies it.` }),
      run: () => { deps.ldapImport!(); return { output: { started: true, then: 'the review opens; the user applies it' } }; },
    }) : null,
  ];

  return {
    id: 'structures',
    title: t`Research structures`,
    getContext: () => {
      const shown = deps.live();
      return {
        view: deps.view,
        filters: describeFilters(deps.filters),
        sort: describeSort(SORT_KEYS, deps.sort),
        results: shown.count,
        page: deps.page,
        pages: deps.pages,
        first_rows: shown.rows.slice((deps.page - 1) * deps.pageSize).slice(0, MAX_ROWS).map(rowOf),
      };
    },
    actions: actions.filter((a): a is PageAction => !!a),
    suggestions: [t`Which labs are closing?`, t`Export the active labs to Excel`],
  };
}
