/**
 * @file adminAgent.ts
 * @description « Administration » as seen by the assistant (lib/pageAgent.ts): the screen (tabs, export to SoVisu+) and
 * two of its tabs, the employing institutions and the order of the sources of the record fields. The other tabs have
 * their own files (etlConsoleAgent, mediaSourcesAgent, rightsAgent, callsAdminAgent, establishmentAgent). Same rights
 * as the screen; what removes something, and the order of the sources, is only prepared: the user clicks.
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import type { AdminTab } from '../../lib/auth';
import type { Institution } from '../../lib/directory/gristMapping';
import { institutionNameKey, normalizeInstitutionInput } from '../../lib/directory/institutionWrite';
import type { SourceOrderEffectView } from '../../lib/directory/ports';
import { normalizeName } from '../../lib/globalPageActions';
import { flashHighlight, pageAction, type PageAction, type PageAgent, type PageSection } from '../../lib/pageAgent';
import { tabAction } from '../../lib/pageKits/listActions';
import { resolveOne } from '../../lib/pageKits/values';

export interface AdminAgentDeps {
  tab: AdminTab;
  tabs: { key: AdminTab; label: string }[];
  setTab: (tab: AdminTab) => void;
  /** Resolves once the tab has read its data and offers its actions. */
  ready: (tab: AdminTab) => Promise<unknown>;
  /** Export to SoVisu+, on the instances that have it. */
  sovisu?: {
    running: boolean;
    /** Last files written, if any. */
    last: { structures: string | null; people: string | null } | null;
    /** Records of the directory, all candidates to the export. */
    records: number;
    /** Writes the two files; throws on failure. */
    run: () => Promise<{ structures: number; people: number; skipped: number }>;
  };
}

export function buildAdminAgent(deps: AdminAgentDeps): PageAgent {
  const tabs = tabAction({
    name: 'set_admin_tab', label: t`Change tab`, what: 'the administration', tabs: deps.tabs, current: () => deps.tab, open: deps.setTab,
  });
  const actions: PageAction[] = [];
  if (tabs) {
    actions.push({
      ...tabs,
      run: async (args) => {
        const result = await tabs.run(args);
        await deps.ready((args as { tab: AdminTab }).tab);
        return result;
      },
    });
  }
  const { sovisu } = deps;
  if (sovisu) {
    actions.push(pageAction({
      name: 'sync_sovisu',
      label: t`Synchronise with SoVisu+`,
      description: 'Writes the two files SoVisu+ reads, structures.csv then people.csv, from the directory. Nothing is written to the directory.',
      kind: 'job',
      params: z.object({}),
      check: () => { if (sovisu.running) throw new Error('an export is already running'); },
      preview: () => ({
        cost: t`Directory records read: ${sovisu.records}`,
        note: t`structures.csv and people.csv are replaced; the directory does not change`,
      }),
      run: async () => ({ output: await sovisu.run() }),
    }));
  }
  return {
    id: 'admin',
    title: t`Administration`,
    getContext: () => ({
      tab: deps.tab,
      ...(sovisu ? { sovisu_export: { running: sovisu.running, last_files: sovisu.last } } : {}),
    }),
    suggestions: [
      ...(deps.tabs.some((x) => x.key === 'console') ? [t`Generate the data of a lab`] : []),
      ...(deps.tabs.some((x) => x.key === 'institutions') ? [t`Add an employing institution`] : []),
    ],
    actions,
  };
}

// ── Employing institutions ───────────────────────────────────────────────────

export type InstitutionDraft = Record<'name' | 'label' | 'uai' | 'ror' | 'idref', string>;

export interface InstitutionsSectionDeps {
  items: Institution[];
  /** Directory records carrying an institution. */
  recordsOf: (name: string) => number;
  query: string;
  setQuery: (text: string) => void;
  /** Row open for edition; null: the « add » form. */
  editing: number | null;
  draft: InstitutionDraft;
  /** Opens the row (null: the « add » form) with these values, not saved. */
  fill: (id: number | null, draft: InstitutionDraft) => void;
  /** Saves the form on display, audited as the assistant's; throws on failure. */
  save: () => Promise<void>;
}

const EMPTY_INSTITUTION: InstitutionDraft = { name: '', label: '', uai: '', ror: '', idref: '' };
/** The form values of an institution (the long form is empty when it repeats the name). */
export const institutionDraft = (e: Institution): InstitutionDraft =>
  ({ name: e.name, label: e.label === e.name ? '' : e.label, uai: e.uai, ror: e.ror, idref: e.idref });

const MAX_ROWS = 20;

export function buildInstitutionsSection(deps: InstitutionsSectionDeps): PageSection {
  const edited = deps.items.find((e) => e.id === deps.editing);
  const row = (e: Institution) => ({ ...institutionDraft(e), records: deps.recordsOf(e.name) });
  const loaded = edited ? institutionDraft(edited) : EMPTY_INSTITUTION;
  const labels: Record<keyof InstitutionDraft, string> = {
    name: t`Name (dropdown value)`, label: t`Long form`, uai: t`UAI code`, ror: t`ROR identifier`, idref: t`IdRef PPN`,
  };
  const keys = Object.keys(labels) as (keyof InstitutionDraft)[];
  const changes = () => keys.filter((k) => deps.draft[k].trim() !== loaded[k])
    .map((k) => ({ field: labels[k], before: loaded[k] || '—', after: deps.draft[k].trim() || '—' }));
  const text = z.string().max(200).optional();
  return {
    id: 'institutions',
    getContext: () => ({
      total: deps.items.length,
      ...(deps.query ? { filter: deps.query } : {}),
      form: { mode: edited ? `editing ${edited.name}` : 'adding', ...deps.draft, unsaved: changes().length > 0 },
    }),
    actions: [
      pageAction({
        name: 'search_institutions',
        label: t`Filter the institutions`,
        description: `Filters the employing institutions by name, long form or identifier and returns those found (${MAX_ROWS} at most); an empty text shows them all.`,
        kind: 'read',
        params: z.object({ text: z.string().max(100) }),
        run: ({ text: wanted }) => {
          const before = deps.query;
          deps.setQuery(wanted);
          const q = normalizeName(wanted);
          const found = deps.items.filter((e) => [e.name, e.label, e.uai, e.ror, e.idref].some((v) => normalizeName(v || '').includes(q)));
          return { output: { total: found.length, institutions: found.slice(0, MAX_ROWS).map(row) }, change: t`institutions filtered`, undo: () => deps.setQuery(before) };
        },
      }),
      pageAction({
        name: 'fill_institution',
        label: t`Fill in an institution`,
        description: 'Fills in the form of an employing institution: a new one, or an existing one named in `edit` (« the UAI code of X is… » edits X). Never invent an ' +
          'identifier: fill only what the user gave. Then save_institution saves it. If a value is invalid, nothing is filled.',
        kind: 'prefill',
        params: z.object({
          edit: z.string().min(2).max(200).optional().describe('Existing institution to change; leave out to add one, or to go on with the open form'),
          name: text.describe('Short name shown in the dropdown, in capitals like « U PARIS NANTERRE »'),
          long_form: text, uai: text.describe('7 digits and a letter'), ror: text, idref: text.describe('IdRef PPN'),
        }),
        run: ({ edit, name, long_form, uai, ror, idref }) => {
          // The name of an existing institution, given without `edit`, means that one: it never starts a duplicate.
          const known = !edit && name ? deps.items.find((e) => institutionNameKey(e.name) === institutionNameKey(name)) : undefined;
          const target = edit
            ? deps.items.find((e) => e.name === resolveOne(deps.items.map((x) => x.name), edit, 'institution'))!
            : known ?? edited;
          const start = target && target.id !== deps.editing ? institutionDraft(target) : deps.draft;
          const given = Object.fromEntries(Object.entries({ name: known ? undefined : name, label: long_form, uai, ror, idref }).filter(([, v]) => v !== undefined));
          const asked = { ...start, ...given } as InstitutionDraft;
          const next: InstitutionDraft = asked.name.trim() ? normalizeInstitutionInput(asked) : asked;
          const before = { id: deps.editing, draft: deps.draft };
          deps.fill(target?.id ?? null, next);
          return {
            output: { form: target ? `editing ${target.name}` : 'adding', ...next, saved: false },
            change: t`institution filled in — not saved`,
            undo: () => deps.fill(before.id, before.draft),
          };
        },
      }),
      pageAction({
        name: 'save_institution',
        label: t`Save the institution`,
        description: 'Saves the institution form on display (new or edited). An institution can never be deleted afterwards.',
        kind: 'write',
        params: z.object({}),
        check: () => {
          const { name } = normalizeInstitutionInput(deps.draft);
          if (!changes().length) throw new Error('nothing to save: the form has no change');
          const twin = deps.items.find((e) => e.id !== deps.editing && institutionNameKey(e.name) === institutionNameKey(name));
          if (twin) throw new Error(`« ${twin.name} » already exists: edit it instead`);
        },
        preview: () => ({ changes: changes(), note: edited ? t`Directory records concerned: ${deps.recordsOf(edited.name)}` : t`New employing institution` }),
        run: async () => { const { name } = deps.draft; await deps.save(); return { output: { saved: name } }; },
      }),
    ],
  };
}

// ── Order of the sources ─────────────────────────────────────────────────────

export interface SourceOrderSectionDeps {
  fields: {
    code: string;
    label: string;
    /** Order on display, maybe not saved, and the saved one (codes of sources). */
    draft: string[];
    saved: string[];
    unranked: string[];
  }[];
  sourceName: (code: string) => string;
  /** Shows an order and computes its effect, without saving; throws on failure. */
  prepare: (field: string, order: string[]) => Promise<SourceOrderEffectView>;
  /** Shows an order without computing anything (undo). */
  show: (field: string, order: string[]) => void;
  /** Starting profiles, by key; the drafts of every field follow. */
  applyProfile: (profile: 'ldap' | 'no_ldap') => void;
  exportJson: () => void;
}

export function buildSourceOrderSection(deps: SourceOrderSectionDeps): PageSection {
  const names = (codes: string[]) => codes.map(deps.sourceName);
  const changed = (f: SourceOrderSectionDeps['fields'][number]) => f.draft.join('|') !== f.saved.join('|');
  return {
    id: 'source_order',
    getContext: () => ({
      fields: deps.fields.map((f) => ({ field: f.label, order: names(f.draft), ...(changed(f) ? { not_saved: true } : {}) })),
    }),
    actions: [
      pageAction({
        name: 'prepare_source_order',
        label: t`Prepare an order of sources`,
        description: 'Shows a new order of trust of the sources of one field, the most trusted first, and counts the records it would change. ' +
          'The sources left out keep their order after those given. You cannot save it: the user clicks « Save and recompute ».',
        kind: 'prefill',
        params: z.object({ field: z.string().min(2).max(100), order: z.array(z.string().max(100)).min(1).max(20).describe('Names of the sources, the most trusted first') }),
        run: async ({ field, order }) => {
          const f = deps.fields.find((x) => x.label === resolveOne(deps.fields.map((y) => y.label), field, 'field'))!;
          const known = [...new Set([...f.draft, ...f.saved, ...f.unranked])];
          const first = [...new Set(order.map((wanted) => {
            const name = resolveOne(names(known), wanted, 'source');
            return known.find((c) => deps.sourceName(c) === name)!;
          }))];
          const next = [...first, ...f.draft.filter((c) => !first.includes(c))];
          if (next.join('|') === f.saved.join('|')) throw new Error('this is already the saved order');
          const before = f.draft;
          // The examples of the effect hold names and values of records: only the counts go back to the model.
          const effect = await deps.prepare(f.code, next);
          flashHighlight(`[data-agent-target="source-order-${f.code}"]`);
          return {
            output: { field: f.label, order: names(next), records: effect.persons, would_change: effect.changed, saved: false },
            change: t`order of « ${f.label} » prepared — not saved`,
            undo: () => deps.show(f.code, before),
          };
        },
      }),
      pageAction({
        name: 'prepare_source_profile',
        label: t`Apply a starting profile`,
        description: 'Shows, for every field, the order of a starting profile: ldap (university with an LDAP directory) or no_ldap (HR export first). ' +
          'Nothing is saved: the user previews then saves each field.',
        kind: 'prefill',
        params: z.object({ profile: z.enum(['ldap', 'no_ldap']) }),
        run: ({ profile }) => {
          const before = deps.fields.map((f) => [f.code, f.draft] as const);
          deps.applyProfile(profile);
          return { output: { profile, saved: false }, change: t`starting profile applied — not saved`, undo: () => before.forEach(([code, order]) => deps.show(code, order)) };
        },
      }),
      pageAction({
        name: 'export_source_order',
        label: t`Export the order of the sources`,
        description: 'Downloads the saved order of the sources of every field (JSON).',
        kind: 'export',
        params: z.object({}),
        run: () => { deps.exportJson(); return { output: { downloaded: true } }; },
      }),
    ],
  };
}
