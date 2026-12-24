/**
 * @file etlConsoleAgent.ts
 * @description The ETL console as seen by the assistant (lib/pageAgent.ts): choose a structure, fill in its
 * configuration, save it, generate its data, synchronise its staff list. Saving and generating wait for an approval.
 * The log, the contact e-mail, the research FTE and the rows of the staff list never go to the model.
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { pageAction, type PageAction, type PageSection } from '../../lib/pageAgent';
import { fillFormAction, type FormField } from '../../lib/pageKits/formActions';
import { resolveOne } from '../../lib/pageKits/values';
import type { ConsoleMeta, EffectifsSyncStats } from './etlConsoleApi';
import type { EtlForm } from './etlForm';

export interface EtlConsoleSectionDeps {
  structures: { slug: string; acronym: string | null; name: string | null }[];
  /** Structure on display; null: a new one. */
  selected: string | null;
  form: EtlForm;
  /** Configuration as saved (the empty form for a new structure). */
  saved: EtlForm;
  dirty: boolean;
  busy: boolean;
  running: boolean;
  /** Structure being generated, when it is another one: one at a time. */
  otherJob: string | null;
  meta: ConsoleMeta;
  /** State and number of warnings of the last generation. */
  state: string | null;
  warnings: number;
  dashboardAt: string | null;
  /** Shows a structure (null: an empty form), once read. */
  select: (slug: string | null) => Promise<void>;
  apply: (patch: Partial<EtlForm>) => void;
  /** Throw on failure. */
  save: () => Promise<string>;
  generate: (redownloadBso: boolean) => Promise<void>;
  openDashboard?: () => void;
}

const MAX_STRUCTURES = 60;
const NOT_SHOWN = new Set<keyof EtlForm>(['etpr', 'mailto']);

const shown = (v: EtlForm[keyof EtlForm]): string => {
  if (typeof v === 'boolean') return v ? '✓' : '—';
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'string' ? x : [x.acronym, x.name, x.id].filter(Boolean).join(' '))).join(', ') || '—';
  return String(v).replace(/\n/g, ', ') || '—';
};

const text = (max = 300) => z.string().max(max);
const trimmed = (raw: string) => raw.trim();
const year = z.number().int().min(1990).max(2100);

export function buildEtlConsoleSection(deps: EtlConsoleSectionDeps): PageSection {
  const nameOf = (s: EtlConsoleSectionDeps['structures'][number]) => s.acronym || s.slug;
  const current = deps.structures.find((s) => s.slug === deps.selected);
  const labels: Record<keyof EtlForm, string> = {
    name: t`Full name`, acronym: t`Acronym`, openalex_id: t`OpenAlex identifiers`, year_from: t`Start year`, year_to: t`End year`,
    etpr: t`Research FTE`, mailto: t`Contact email`, team_label: t`Term for internal groupings`, bso_markers: t`BSO affiliation markers`,
    bso_url: t`BSO dump URL`, hal_collection: t`HAL collection`, hal_year_from: t`HAL from year`, crisalid_structure_uid: t`CRISalid structure uid (graph)`,
    sous_structures: t`Sub-structures`, druid_tabs_hidden: t`Hidden tabs`, filter_to_effectifs: t`Corpus restricted to the staff`,
    exclude_no_research_duty: t`Staff with no research duty left out`, directory_labo_acronyme: t`Acronym in the Directory (LABO field)`,
    charte_modele: t`Signature charter template`,
  };
  const keys = Object.keys(labels) as (keyof EtlForm)[];
  const changes = () => keys.filter((k) => JSON.stringify(deps.form[k]) !== JSON.stringify(deps.saved[k]))
    .map((k) => ({ field: labels[k], before: shown(deps.saved[k]), after: shown(deps.form[k]) }));
  const tabLabel = (key: string) => deps.meta.druidTabs.find((x) => x.key === key)?.label ?? key;

  const savable = () => {
    if (deps.running) throw new Error('a generation is running for this structure: wait for its end');
    if (deps.busy) throw new Error('the console is busy');
    if (!deps.form.acronym.trim()) throw new Error('the acronym is required');
    if (deps.form.year_from > deps.form.year_to) throw new Error('the start year is after the end year');
  };
  const unchanged = () => { if (deps.dirty) throw new Error('the open form has unsaved changes: ask the user whether to save them first'); };

  const fields: FormField[] = [
    { arg: 'name', key: 'name', schema: text(), read: trimmed },
    { arg: 'acronym', key: 'acronym', schema: text(60), read: trimmed },
    {
      arg: 'openalex_ids', key: 'openalex_id', schema: z.array(text(60)).max(40).describe('Institution ids: I4210089331'),
      read: (raw: string[]) => raw.map((id) => {
        const clean = id.trim().replace(/^https?:\/\/openalex\.org\//i, '').toUpperCase();
        if (!/^I\d+$/.test(clean)) throw new Error(`openalex_ids: « ${id} » is not an OpenAlex institution id (I…)`);
        return clean;
      }).join('|'),
    },
    { arg: 'year_from', key: 'year_from', schema: year, read: (raw: number) => raw },
    { arg: 'year_to', key: 'year_to', schema: year, read: (raw: number) => raw },
    { arg: 'research_fte', key: 'etpr', schema: z.number().min(0).max(100000), read: (raw: number) => raw, personal: true },
    { arg: 'contact_email', key: 'mailto', schema: text(), read: trimmed, personal: true },
    { arg: 'team_term', key: 'team_label', schema: text(40), read: (raw: string) => resolveOne(deps.meta.teamLabels, raw, 'term') },
    { arg: 'bso_markers', key: 'bso_markers', schema: z.array(text(200)).max(40).describe('Replaces the whole list'), read: (raw: string[]) => raw.map(trimmed).filter(Boolean).join('\n') },
    { arg: 'bso_url', key: 'bso_url', schema: text(600), read: trimmed },
    { arg: 'hal_collection', key: 'hal_collection', schema: text(100), read: trimmed },
    { arg: 'hal_year_from', key: 'hal_year_from', schema: z.number().int().min(0).max(2100).describe('0 = whole period'), read: (raw: number) => raw },
    { arg: 'graph_uid', key: 'crisalid_structure_uid', schema: text(100).describe('local-542'), read: trimmed },
    {
      arg: 'sub_structures', key: 'sous_structures', read: (raw: EtlForm['sous_structures']) => raw,
      schema: z.array(z.object({ id: text(60).describe('OpenAlex id (I…)'), acronym: text(60), name: text() })).max(40).describe('Replaces the whole list'),
    },
    {
      arg: 'hidden_tabs', key: 'druid_tabs_hidden', schema: z.array(text(100)).max(40).describe('Labels of the dashboard tabs to hide; replaces the whole list'),
      read: (raw: string[]) => raw.map((x) => {
        const label = resolveOne(deps.meta.druidTabs.map((tab) => tab.label), x, 'tab');
        return deps.meta.druidTabs.find((tab) => tab.label === label)!.key;
      }),
    },
    { arg: 'staff_publications_only', key: 'filter_to_effectifs', schema: z.boolean(), read: (raw: boolean) => raw },
    { arg: 'exclude_no_research_duty', key: 'exclude_no_research_duty', schema: z.boolean(), read: (raw: boolean) => raw },
    { arg: 'directory_acronym', key: 'directory_labo_acronyme', schema: text(60), read: trimmed },
    { arg: 'charter_template', key: 'charte_modele', schema: text(600), read: trimmed },
  ];

  const actions: PageAction[] = [
    pageAction({
      name: 'select_etl_structure',
      label: t`Choose a structure`,
      description: 'Shows the configuration of a structure in the ETL console. Without a name, opens an empty form for a new structure.',
      kind: 'read',
      params: z.object({ structure: z.string().min(1).max(200).optional().describe('Acronym of the structure') }),
      run: async ({ structure }) => {
        unchanged();
        if (deps.busy) throw new Error('the console is busy: wait for the end of the generation');
        const name = structure && resolveOne(deps.structures.map(nameOf), structure, 'structure');
        const slug = name ? deps.structures.find((s) => nameOf(s) === name)!.slug : null;
        const before = deps.selected;
        await deps.select(slug);
        return {
          output: { structure: name ?? 'new' },
          change: name ? t`configuration of ${name} opened` : t`new structure opened — not saved`,
          undo: () => { void deps.select(before); },
        };
      },
    }),
    fillFormAction({
      name: 'fill_etl_config',
      label: t`Fill in the configuration`,
      description: 'Fills in the configuration of the structure on display in the ETL console (select_etl_structure first for another one). ' +
        'Never invent an identifier or an address.',
      fields,
      current: () => ({ ...deps.form }),
      apply: (patch) => deps.apply(patch as Partial<EtlForm>),
      changed: t`configuration filled in — not saved`,
      highlight: ['[data-agent-target="etl-save"]'],
    }),
    pageAction({
      name: 'save_etl_config',
      label: current ? t`Save the configuration` : t`Create the structure`,
      description: 'Saves the configuration on display (creates the structure when it is new). Its data are not generated again.',
      kind: 'write',
      params: z.object({}),
      check: () => { savable(); if (!changes().length) throw new Error('nothing to save: the configuration has no change'); },
      preview: () => ({ changes: changes() }),
      run: async () => { const acronym = deps.form.acronym; await deps.save(); return { output: { saved: acronym } }; },
    }),
    pageAction({
      name: 'generate_structure',
      label: t`Generate the data of the structure`,
      description: 'Saves the configuration on display, then harvests the publications of the structure again and rebuilds its dashboard. ' +
        'One generation at a time. Its progress is in the summary of the section (etl_console).',
      kind: 'job',
      params: z.object({ redownload_bso: z.boolean().optional().describe('Download the open science barometer file again') }),
      check: ({ redownload_bso }) => {
        savable();
        if (deps.otherJob) throw new Error(`a generation is already running for ${deps.otherJob}: one at a time`);
        if (redownload_bso && !deps.form.bso_url) throw new Error('no BSO address in the configuration');
      },
      preview: () => ({
        ...(changes().length ? { changes: changes() } : {}),
        cost: t`${deps.form.acronym}: publications ${deps.form.year_from}–${deps.form.year_to}, several minutes`,
        note: t`The current dashboard is replaced at the end`,
      }),
      run: async ({ redownload_bso }) => {
        const acronym = deps.form.acronym;
        await deps.generate(!!redownload_bso);
        return { output: { started: true, structure: acronym } };
      },
    }),
  ];
  if (deps.openDashboard) {
    const open = deps.openDashboard;
    actions.push(pageAction({
      name: 'open_etl_dashboard',
      navigates: true,
      label: t`View the dashboard`,
      description: 'Opens the dashboard of the structure on display in the console.',
      kind: 'read',
      params: z.object({}),
      run: () => {
        unchanged();
        open();
        return { output: { opened: deps.selected }, change: t`dashboard of the structure opened`, undo: () => window.history.back() };
      },
    }));
  }
  return {
    id: 'etl_console',
    getContext: () => ({
      structure: current ? nameOf(current) : 'new',
      structures_total: deps.structures.length,
      structures: deps.structures.slice(0, MAX_STRUCTURES).map(nameOf),
      unsaved_changes: deps.dirty,
      generation: { state: deps.running ? 'running' : deps.state, warnings: deps.warnings, ...(deps.otherJob ? { other_structure_running: deps.otherJob } : {}) },
      dashboard_updated: deps.dashboardAt,
      configuration: Object.fromEntries(keys.filter((k) => !NOT_SHOWN.has(k))
        .map((k) => [k, k === 'druid_tabs_hidden' ? deps.form.druid_tabs_hidden.map(tabLabel) : deps.form[k]])
        .filter(([, v]) => v !== '' && v !== 0 && !(Array.isArray(v) && !v.length))),
    }),
    actions,
  };
}

export interface StaffSectionDeps {
  /** Acronym of the lab in the directory; empty: not configured. */
  lab: string;
  disabled: boolean;
  count: number;
  updatedAt: string | null;
  /** Reads the staff list from the directory again; throws on failure. */
  sync: () => Promise<{ count: number; stats: EffectifsSyncStats }>;
}

/** Staff list of the structure on display in the console. */
export function buildStaffSection(deps: StaffSectionDeps): PageSection {
  return {
    id: 'etl_staff',
    getContext: () => ({ members: deps.count, updated: deps.updatedAt, directory_acronym: deps.lab }),
    actions: [pageAction({
      name: 'sync_etl_staff',
      label: t`Resynchronise from the Directory`,
      description: 'Reads again, from the directory, the staff list (effectifs.csv) used by the dashboard of the structure on display.',
      kind: 'job',
      params: z.object({}),
      check: () => {
        if (!deps.lab) throw new Error('the acronym in the directory is not filled in the configuration');
        if (deps.disabled) throw new Error('the console is busy');
      },
      preview: () => ({ cost: t`Staff list of ${deps.lab}: ${deps.count} members today`, note: t`The list is replaced; the directory does not change` }),
      run: async () => {
        const { count, stats } = await deps.sync();
        return { output: { members: count, rows_read: stats.total_labo ?? null } };
      },
    })],
  };
}
