/**
 * @file callsAdminAgent.ts
 * @description The calls for proposals of the Administration as seen by the assistant (lib/pageAgent.ts): the
 * programmes collected, the calls added by hand (list, review, prepared deletion) and the editor of a call (reading of
 * a page, form, save). Reading a page waits for an approval: the address is requested by the server.
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { FUNDER_CATEGORIES } from '../../lib/calls/programmes';
import { categoryOf, isoDay, type FunderView, type ManualCallView, type ManualProgrammeView, type ReviewStatus } from '../../lib/calls/manual';
import type { ProgrammeAdminView } from '../../lib/calls/pg';
import { findByName, normalizeName } from '../../lib/globalPageActions';
import { flashHighlight, pageAction, type PageAction, type PageSection } from '../../lib/pageAgent';
import { fillFormAction, type FormField } from '../../lib/pageKits/formActions';
import { emptyCallForm, type CallForm } from './callForm';

const MAX_ROWS = 30;

// ── Programmes ───────────────────────────────────────────────────────────────

export interface ProgrammesSectionDeps {
  programmes: ProgrammeAdminView[];
  /** Collects a programme and shows its calls, or stops; throws on failure. */
  setActive: (programme: ProgrammeAdminView, active: boolean) => Promise<void>;
}

export function buildProgrammesSection(deps: ProgrammesSectionDeps): PageSection {
  const label = (p: ProgrammeAdminView) => `${p.funderName} — ${p.name}`;
  const programmeNamed = (name: string) => {
    const found = findByName(deps.programmes, name, (p) => [p.name, p.programmeId, label(p)]);
    if (found.length === 1) return found[0];
    throw new Error(found.length
      ? `several programmes match « ${name} »: ${found.slice(0, 10).map(label).join(', ')} — ask which one`
      : `no programme matches « ${name} »; known: ${deps.programmes.slice(0, MAX_ROWS).map((p) => p.name).join(', ')}`);
  };
  return {
    id: 'call_programmes',
    getContext: () => ({
      active_programmes: deps.programmes.filter((p) => p.active).slice(0, MAX_ROWS).map((p) => p.name),
      inactive_programmes: deps.programmes.filter((p) => !p.active).slice(0, MAX_ROWS).map((p) => p.name),
    }),
    actions: [pageAction({
      name: 'set_programme_active',
      label: t`Activate or deactivate a programme`,
      description: 'Activates a funding programme (its calls are collected each night and shown) or deactivates it (its calls are hidden, not deleted).',
      kind: 'write',
      params: z.object({ programme: z.string().min(2).max(200), active: z.boolean() }),
      check: ({ programme, active }) => {
        if (programmeNamed(programme).active === active) throw new Error(`this programme is already ${active ? 'active' : 'inactive'}`);
      },
      preview: ({ programme, active }) => {
        const p = programmeNamed(programme);
        return { items: [label(p)], note: active ? t`Its calls will be collected each night and shown` : t`Its calls will be hidden, without being deleted: ${p.calls}` };
      },
      run: async ({ programme, active }) => {
        const p = programmeNamed(programme);
        await deps.setActive(p, active);
        return { output: { programme: p.name, active } };
      },
    })],
  };
}

// ── Calls added by hand ──────────────────────────────────────────────────────

const STATUSES = ['to_validate', 'validated', 'rejected'] as const;

export interface ManualCallsSectionDeps {
  calls: ManualCallView[];
  filter: ReviewStatus | 'all';
  setFilter: (status: ReviewStatus | 'all') => void;
  /** Opens the editor on a call (null: a new one). */
  openEditor: (call: ManualCallView | null) => void;
  /** Throws on failure. */
  review: (call: ManualCallView, status: ReviewStatus) => Promise<void>;
  /** Shows the confirmation of the deletion on the row (null: hides it). */
  confirmDelete: (id: string | null) => void;
  openCatalogue: () => void;
}

export function buildManualCallsSection(deps: ManualCallsSectionDeps): PageSection {
  const callNamed = (name: string) => {
    const byId = deps.calls.find((c) => c.callId === name.trim());
    const found = byId ? [byId] : findByName(deps.calls, name, (c) => [c.title]);
    if (found.length === 1) return found[0];
    throw new Error(found.length
      ? `several calls match « ${name} »: ${found.slice(0, 8).map((c) => `${c.title} (${c.callId})`).join(', ')} — ask which one`
      : `no call added by hand matches « ${name} »`);
  };
  const row = (c: ManualCallView) => ({ id: c.callId, title: c.title.slice(0, 150), programme: c.programmeName, deadline: c.deadlines[0] ?? null, status: c.reviewStatus });
  const labels: Record<ReviewStatus, string> = { to_validate: t`to validate`, validated: t`validated`, rejected: t`rejected` };
  const param = z.string().min(2).max(400).describe('Title or id of the call, whatever the filter on display');
  return {
    id: 'manual_calls',
    getContext: () => ({
      filter: deps.filter,
      counts: Object.fromEntries(STATUSES.map((s) => [s, deps.calls.filter((c) => c.reviewStatus === s).length])),
      first_calls: deps.calls.filter((c) => deps.filter === 'all' || c.reviewStatus === deps.filter).slice(0, 8).map(row),
      // Hidden by the filter, but the actions find them too.
      other_calls: deps.calls.filter((c) => deps.filter !== 'all' && c.reviewStatus !== deps.filter).slice(0, 8)
        .map((c) => ({ title: c.title.slice(0, 100), status: c.reviewStatus })),
    }),
    actions: [
      pageAction({
        name: 'filter_manual_calls',
        label: t`Filter the calls added by hand`,
        description: `Shows the calls added by hand by state of review and returns them (${MAX_ROWS} at most).`,
        kind: 'read',
        params: z.object({ status: z.enum([...STATUSES, 'all']) }),
        run: ({ status }) => {
          const before = deps.filter;
          deps.setFilter(status);
          const found = deps.calls.filter((c) => status === 'all' || c.reviewStatus === status);
          return { output: { total: found.length, calls: found.slice(0, MAX_ROWS).map(row) }, change: t`calls filtered`, undo: () => deps.setFilter(before) };
        },
      }),
      pageAction({
        name: 'open_call_editor',
        label: t`Open the form of a call`,
        description: 'Opens the form of a call added by hand to change it, or, without a name, to add a new one (from its page, a text or by hand).',
        kind: 'read',
        params: z.object({ call: param.optional() }),
        run: ({ call }) => {
          const target = call ? callNamed(call) : null;
          deps.openEditor(target);
          return { output: { opened: target?.title ?? 'new call' }, change: t`form of the call opened — not saved` };
        },
      }),
      pageAction({
        name: 'review_manual_call',
        label: t`Validate or reject a call`,
        description: 'Validates a call added by hand (it appears in the « Calls for proposals » tab) or rejects it.',
        kind: 'write',
        params: z.object({ call: param, decision: z.enum(['validated', 'rejected']) }),
        check: ({ call, decision }) => { if (callNamed(call).reviewStatus === decision) throw new Error(`this call is already ${decision}`); },
        preview: ({ call, decision }) => {
          const c = callNamed(call);
          return { changes: [{ field: c.title, before: labels[c.reviewStatus], after: labels[decision] }] };
        },
        run: async ({ call, decision }) => {
          const c = callNamed(call);
          await deps.review(c, decision);
          return { output: { call: c.title, status: decision } };
        },
      }),
      pageAction({
        name: 'prepare_delete_manual_call',
        label: t`Prepare the deletion of a call`,
        description: 'Shows « Confirm the deletion » on the row of a call added by hand; the user clicks it. A call already matched to researchers cannot be deleted: reject it.',
        kind: 'prepare',
        params: z.object({ call: param }),
        run: ({ call }) => {
          const c = callNamed(call);
          if (c.matches > 0) throw new Error('this call is matched to researchers: it cannot be deleted, only rejected');
          deps.setFilter(c.reviewStatus);
          deps.confirmDelete(c.callId);
          flashHighlight(`[data-agent-target="manual-call-${c.callId}"]`);
          return { output: { confirming: c.title }, undo: () => deps.confirmDelete(null) };
        },
      }),
      pageAction({
        name: 'open_call_catalogue_import',
        label: t`Open the import of a catalogue`,
        description: 'Opens the import of a catalogue of calls (CSV, Excel, ResearchConnect); the user chooses the file and imports it.',
        kind: 'read',
        params: z.object({}),
        run: () => { deps.openCatalogue(); return { output: { opened: 'catalogue_import' }, change: t`import of a catalogue opened` }; },
      }),
    ],
  };
}

// ── Editor of a call ─────────────────────────────────────────────────────────

export interface CallEditorSectionDeps {
  /** Null: nothing read or typed yet. */
  form: CallForm | null;
  /** The call as opened (the empty form for a new one). */
  initial: CallForm;
  setForm: (form: CallForm) => void;
  funders: FunderView[];
  programmes: ManualProgrammeView[];
  /** Calls already known with this address, shown on the screen. */
  duplicates: string[];
  busy: boolean;
  /** Reads a page with the language model of the instance and fills in the form; throws on failure. */
  read?: (url: string) => Promise<CallForm>;
  /** Saves the form, validated or waiting for a validation; throws on failure. */
  save: (validate: boolean) => Promise<void>;
  close: () => void;
}

/** The form with the funder and the programme by name, as the assistant and the approval card show it. */
const flat = (f: CallForm, funders: FunderView[], programmes: ManualProgrammeView[]) => ({
  funder: funders.find((x) => x.funderId === f.funderId)?.name ?? f.funderName,
  funderCategory: f.funderCategory,
  programme: programmes.find((x) => x.programmeId === f.programmeId)?.name ?? f.programmeName,
  title: f.title, url: f.url, lang: f.lang, openingDate: f.openingDate, deadlines: f.deadlines.filter(Boolean),
  budget: f.budget, summary: f.summary, objectives: f.objectives, scope: f.scope, eligibility: f.eligibility,
});
type FlatCall = ReturnType<typeof flat>;

/** Writes flat values into the form: a known funder or programme is linked, another name creates a new one. */
function withFlat(form: CallForm, patch: Partial<FlatCall>, funders: FunderView[], programmes: ManualProgrammeView[]): CallForm {
  const { funder, programme, deadlines, ...rest } = patch;
  const next: CallForm = { ...form, ...rest };
  if (deadlines) next.deadlines = deadlines.length ? [...deadlines] : [''];
  const named = (a: string, b: string) => normalizeName(a) === normalizeName(b);
  if (funder !== undefined) {
    const known = funders.find((x) => named(x.name, funder));
    if ((known?.funderId ?? '') !== form.funderId) next.programmeId = '';
    next.funderId = known?.funderId ?? '';
    next.funderName = known ? '' : funder;
    if (!known && patch.funderCategory === undefined) next.funderCategory = categoryOf(funder);
  }
  if (programme !== undefined) {
    const known = programmes.find((x) => next.funderId && x.funderId === next.funderId && named(x.name, programme));
    next.programmeId = known?.programmeId ?? '';
    next.programmeName = known ? '' : programme;
  }
  return next;
}

export function buildCallEditorSection(deps: CallEditorSectionDeps): PageSection {
  const form = deps.form ?? emptyCallForm();
  const now = flat(form, deps.funders, deps.programmes);
  const loaded = flat(deps.initial, deps.funders, deps.programmes);
  const labels: Record<keyof FlatCall, string> = {
    funder: t`Funder`, funderCategory: t`Category`, programme: t`Programme`, title: t`Title of the call`, url: t`Page of the call`,
    lang: t`Language of the text`, openingDate: t`Opening`, deadlines: t`Deadline`, budget: t`Budget`, summary: t`Summary`,
    objectives: t`Objectives`, scope: t`Scope and topics`, eligibility: t`Eligibility`,
  };
  const cell = (v: string | string[]) => {
    const value = Array.isArray(v) ? v.join(', ') : v;
    return value.length > 300 ? `${value.slice(0, 300)}…` : value || '—';
  };
  const changes = () => (Object.keys(labels) as (keyof FlatCall)[]).filter((k) => JSON.stringify(now[k]) !== JSON.stringify(loaded[k]))
    .map((k) => ({ field: labels[k], before: cell(loaded[k]), after: cell(now[k]) }));
  const text = (max: number) => z.string().max(max);
  const trimmed = (raw: string) => raw.trim();
  const day = (arg: string) => (raw: string) => {
    const value = isoDay(raw);
    if (!value) throw new Error(`${arg}: « ${raw} » is not a day — write YYYY-MM-DD`);
    return value;
  };
  const address = (raw: string) => {
    if (!/^https?:\/\/\S+$/i.test(raw.trim())) throw new Error(`url: « ${raw} » is not an address (https://…)`);
    return raw.trim();
  };
  const fields: FormField[] = [
    { arg: 'funder', key: 'funder', schema: text(200).describe('Name of the funder, known or new'), read: trimmed },
    { arg: 'funder_category', key: 'funderCategory', schema: z.enum(FUNDER_CATEGORIES as unknown as [string, ...string[]]).describe('For a new funder'), read: trimmed },
    { arg: 'programme', key: 'programme', schema: text(200).describe('Programme of the funder, known or new'), read: trimmed },
    { arg: 'title', key: 'title', schema: text(400), read: trimmed },
    { arg: 'url', key: 'url', schema: text(1000), read: address },
    { arg: 'language', key: 'lang', schema: z.enum(['fr', 'en']), read: trimmed },
    { arg: 'opening', key: 'openingDate', schema: text(10).describe('YYYY-MM-DD'), read: day('opening') },
    { arg: 'deadlines', key: 'deadlines', schema: z.array(text(10)).max(4).describe('YYYY-MM-DD, one per stage'), read: (raw: string[]) => raw.map(day('deadlines')) },
    { arg: 'budget', key: 'budget', schema: text(500), read: trimmed },
    { arg: 'summary', key: 'summary', schema: text(2000), read: trimmed },
    { arg: 'objectives', key: 'objectives', schema: text(8000), read: trimmed },
    { arg: 'scope', key: 'scope', schema: text(8000).describe('Scope and topics: the text read to find the researchers concerned'), read: trimmed },
    { arg: 'eligibility', key: 'eligibility', schema: text(5000), read: trimmed },
  ];
  const actions: PageAction[] = [
    fillFormAction({
      name: 'fill_call',
      label: t`Fill in the call`,
      description: 'Fills in the open form of a call for proposals from what the user gave; never invent a date or an amount.',
      fields,
      current: () => ({ ...now }),
      apply: (patch) => deps.setForm(withFlat(form, patch as Partial<FlatCall>, deps.funders, deps.programmes)),
      changed: t`call filled in — not saved`,
      highlight: ['[data-agent-target="call-save"]'],
    }),
    pageAction({
      name: 'save_call',
      label: t`Save the call`,
      description: 'Saves the call of the open form. With validate, it appears at once in the « Calls for proposals » tab; without, it waits for a validation. Leave validate out unless the user asked for it.',
      kind: 'write',
      params: z.object({ validate: z.boolean().optional() }),
      check: () => {
        if (deps.busy) throw new Error('the form is busy');
        const missing = [['title', now.title], ['funder', now.funder], ['programme', now.programme]].filter(([, v]) => !v.trim()).map(([k]) => k);
        if (missing.length) throw new Error(`required: ${missing.join(', ')}`);
      },
      preview: ({ validate }) => ({
        changes: changes(),
        note: [
          validate ? t`Saved and validated: visible in the « Calls for proposals » tab` : t`Saved, to be validated`,
          ...(deps.duplicates.length && !form.callId ? [t`Already known at this address: ${deps.duplicates.join(', ')}`] : []),
        ].join(' · '),
      }),
      run: async ({ validate }) => { await deps.save(!!validate); return { output: { saved: now.title, status: validate ? 'validated' : 'to_validate' } }; },
    }),
    pageAction({
      name: 'close_call_editor',
      label: t`Close the form of the call`,
      description: 'Closes the form of the call without saving it.',
      kind: 'read',
      params: z.object({}),
      run: () => {
        if (changes().length) throw new Error('the form has changes that are not saved: the user closes it with its cross');
        deps.close();
        return { output: { closed: true } };
      },
    }),
  ];
  const { read } = deps;
  if (read && !form.callId) {
    actions.unshift(pageAction({
      name: 'read_call_page',
      label: t`Read the page of a call`,
      description: 'Reads the page of a call at the address the user gave: the server downloads it and the form is filled in from its text, to be checked. ' +
        'It replaces what is in the form. A PDF or a saved page is given by the user with the buttons.',
      kind: 'job',
      params: z.object({ url: text(1000) }),
      check: ({ url }) => { address(url); if (deps.busy) throw new Error('a page is already being read'); },
      preview: ({ url }) => ({
        cost: t`One request to the language model`,
        note: t`Page read by the server: ${address(url)}`,
      }),
      run: async ({ url }) => {
        const { title, funder, programme, deadlines } = flat(await read(address(url)), deps.funders, deps.programmes);
        return { output: { filled: { title, funder, programme, deadlines }, saved: false, note: 'fields proposed by a language model: the user checks them' } };
      },
    }));
  }
  return {
    id: 'call_editor',
    getContext: () => ({
      mode: form.callId ? 'editing' : 'adding', busy: deps.busy, unsaved: changes().length > 0,
      form: Object.fromEntries(Object.entries(now).filter(([, v]) => v.length).map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 250) : v])),
      ...(deps.duplicates.length ? { already_known: deps.duplicates.slice(0, 5) } : {}),
    }),
    actions,
  };
}
