/**
 * @file globalPageActions.ts
 * @description Actions of the assistant available on every screen (lib/pageAgent.ts): open a section, open the
 * record of a researcher or a structure found by name, give the help page of a section. They only navigate, with
 * the same functions as the menu: the rights are those of the menu (a section the user cannot see is not offered).
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { ViewState, type Researcher, type Structure } from '../types';
import { pageAction, type PageAction } from './pageAgent';

/** Name compared without case, accents, hyphens or extra spaces. */
export function normalizeName(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * Items whose name matches a query: the exact matches when there are some, else those whose words start with every
 * word of the query (« jeanne mar » finds « Jeanne Martin »). The order of the words does not matter.
 */
export function findByName<T>(items: T[], query: string, names: (item: T) => string[]): T[] {
  const q = normalizeName(query);
  if (!q) return [];
  const exact = items.filter((item) => names(item).some((n) => normalizeName(n) === q));
  if (exact.length) return exact;
  const words = q.split(' ');
  return items.filter((item) => names(item).some((n) => {
    const nameWords = normalizeName(n).split(' ');
    return words.every((w) => nameWords.some((nw) => nw.startsWith(w)));
  }));
}

/**
 * Values of a filter from what the model wrote: each one must name exactly one known value (case, accents and word
 * order ignored), else the action fails with the known values, so that the model can ask or try again.
 */
export function resolveNames(known: string[], wanted: string[], what: string): string[] {
  return wanted.map((w) => {
    const found = findByName(known, w, (k) => [k]);
    if (found.length === 1) return found[0];
    const sample = (found.length ? found : known).slice(0, 15).join(', ');
    throw new Error(found.length
      ? `several ${what} match « ${w} »: ${sample} — ask which one`
      : `no ${what} matches « ${w} » in the list; known: ${sample}${known.length > 15 ? ', …' : ''}`);
  });
}

/** Short label of a researcher for the model and the chat: « Jeanne Martin (LS2N) ». */
export function researcherLabel(r: Researcher): string {
  const lab = r.affiliations.find((a) => a.isPrimary)?.structureName || r.affiliations[0]?.structureName;
  return `${r.firstName} ${r.lastName}`.trim() + (lab ? ` (${lab})` : '');
}

/** Sections the assistant may open, by the key given to the model. */
export const VIEW_KEYS = {
  follow_up: ViewState.FOLLOW_UP,
  people: ViewState.RESEARCHERS_LIST,
  tasks: ViewState.TASKS,
  structures: ViewState.STRUCTURES_LIST,
  groups: ViewState.GROUPS_LIST,
  alignment: ViewState.UNIFIED_ALIGN,
  ldap: ViewState.LDAP_ALIGN,
  dashboard: ViewState.DASHBOARD,
  reports: ViewState.REPORTS,
  admin: ViewState.ADMIN,
} as const;
export type ViewKey = keyof typeof VIEW_KEYS;

export interface GlobalActionDeps {
  /** Sections the user can open (those of the menu). */
  views: ViewKey[];
  openView: (view: ViewState) => void;
  researchers: Researcher[];
  openResearcher: (r: Researcher) => void;
  /** Structures the user can open; empty when the user has no access to the structure records. */
  structures: Structure[];
  openStructure: (s: Structure) => void;
  /** Address of the help page of a section. */
  helpUrl: (view: ViewState) => string;
}

/** Back to the screen before a navigation of the assistant (each one adds a history entry). */
const back = () => window.history.back();

const MAX_MATCHES = 8;

export function buildGlobalActions(deps: GlobalActionDeps): PageAction[] {
  const views = deps.views as [ViewKey, ...ViewKey[]];
  const actions: PageAction[] = [];
  if (views.length) {
    actions.push(pageAction({
      name: 'open_view',
      navigates: true,
      label: t`Open a section`,
      description: 'Opens a section of Druid: follow_up (my follow-up), people (staff list), tasks (to do), structures, ' +
        'groups, alignment (identifier alignment), ldap (LDAP alignment: candidates, updates, arrivals and departures), ' +
        'dashboard, reports (my reports), admin (administration). Only the sections the user may open are offered.',
      kind: 'read',
      params: z.object({ view: z.enum(views) }),
      run: ({ view }) => {
        deps.openView(VIEW_KEYS[view]);
        return { output: { opened: view }, change: t`section opened`, undo: back };
      },
    }));
  }
  actions.push(pageAction({
    name: 'open_person',
    navigates: true,
    label: t`Open a researcher's record`,
    description: 'Opens the record of a researcher found by name. When several people match, nothing is opened and ' +
      'the matches are returned: ask the user which one.',
    kind: 'read',
    params: z.object({ name: z.string().min(2).describe('First name and/or last name') }),
    run: ({ name }) => {
      const found = findByName(deps.researchers, name, (r) => [`${r.firstName} ${r.lastName}`, `${r.lastName} ${r.firstName}`]);
      if (found.length === 0) throw new Error(`no researcher matches « ${name} » in your scope`);
      if (found.length > 1) {
        return { output: { opened: null, matches: found.slice(0, MAX_MATCHES).map(researcherLabel), total: found.length } };
      }
      deps.openResearcher(found[0]);
      return { output: { opened: researcherLabel(found[0]) }, change: t`record of ${researcherLabel(found[0])} opened`, undo: back };
    },
  }));
  if (deps.structures.length) {
    actions.push(pageAction({
      name: 'open_structure',
      navigates: true,
      label: t`Open a structure's record`,
      description: 'Opens the record of a structure (lab, team, pole) found by acronym or name. When several match, ' +
        'nothing is opened and the matches are returned. Not for the people of a lab: filter the list instead.',
      kind: 'read',
      params: z.object({ structure: z.string().min(2).describe('Acronym or name') }),
      run: ({ structure }) => {
        const found = findByName(deps.structures, structure, (s) => [s.acronym, s.officialName].filter(Boolean));
        if (found.length === 0) throw new Error(`no structure matches « ${structure} »`);
        if (found.length > 1) {
          return { output: { opened: null, matches: found.slice(0, MAX_MATCHES).map((s) => `${s.acronym} — ${s.officialName}`), total: found.length } };
        }
        deps.openStructure(found[0]);
        return { output: { opened: found[0].acronym }, change: t`record of ${found[0].acronym} opened`, undo: back };
      },
    }));
  }
  actions.push(pageAction({
    name: 'help_page',
    label: t`Find the help page`,
    description: 'Gives the address of the help page of a section (help centre). Nothing is opened: write it as a markdown ' +
      'link in the answer.',
    kind: 'read',
    params: z.object({ view: z.enum(Object.keys(VIEW_KEYS) as [ViewKey, ...ViewKey[]]) }),
    run: ({ view }) => ({ output: { url: deps.helpUrl(VIEW_KEYS[view]) } }),
  }));
  return actions;
}
