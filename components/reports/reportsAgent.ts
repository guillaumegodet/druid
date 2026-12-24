/**
 * @file reportsAgent.ts
 * @description « My reports » as seen by the assistant (lib/pageAgent.ts). List: open, create (from a template or from
 * blocks described in sentences), duplicate, prepare a deletion. Editor: name, structure, period and filters, blocks
 * added, changed, moved or removed, AI texts, PDF, sharing, versions. The editor saves by itself, so every change of a
 * report waits for approval and can be undone. Restoring a version only opens the history window. The login or email
 * address of the people a report is shared with never reaches the model, nor does the content of a PDF.
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { pageAction, type PageAction, type PageAgent } from '../../lib/pageAgent';
import { findByName, normalizeName } from '../../lib/globalPageActions';
import { waitUntil } from '../../lib/pageKits/wait';
import type { ChartParamDef } from '../dashboard/chartMeta';
import type { FilterOptions, PubFilters } from '../dashboard/publicationFilters';
import { REPORT_LIMITS, type ReportBlock, type ReportDefinition, type ReportPeriod } from '../dashboard/report/definition';
import type { GenerationHistory, ReportGeneration, ReportLists, ReportSummary, ShareRole } from '../dashboard/report/reportsApi';
import {
  blockSettings, blockSpec, buildBlocks, choiceNamed, filtersNamed, periodAsked, reportFilters, scopeParams, slugNamed,
  type ReportChoices,
} from './reportComposer';

/** Rows of a list given to the model, blocks of its summary, and most items of one approval. */
const MAX_LISTED = 25;
const MAX_BLOCKS_SHOWN = 35;
const MAX_ITEMS = 50;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const periodText = (p: ReportPeriod): string =>
  (p.kind === 'fixed' ? `${p.start}–${p.end}` : t`last ${p.lastYears} years` + (p.includeCurrent ? ` ${t`(current year included)`}` : ''));

/** The one item named by the model, by id or by name; an error lists the matches. */
function pick<T>(items: T[], wanted: string, what: string, idOf: (x: T) => string, nameOf: (x: T) => string): T {
  return choiceNamed(items.map((item) => ({ id: idOf(item), label: nameOf(item), item })), wanted, what).item;
}

// ── List ─────────────────────────────────────────────────────────────────────

export type ReportsTab = 'mine' | 'shared' | 'instance';

const newReportParams = z.object({
  template: z.string().max(60).optional().describe('id or name of a template of the summary; default: blank when blocks are given, structure otherwise'),
  name: z.string().trim().min(1).max(REPORT_LIMITS.maxName).optional(),
  description: z.string().max(REPORT_LIMITS.maxDescription).optional().describe('Printed on the cover page'),
  ...scopeParams,
  country: z.string().max(80).optional().describe('Partner country, for the template on a country'),
  partners: z.array(z.string().max(200)).max(20).optional().describe('Partner institutions, for the template on a collaboration'),
  publisher: z.string().max(200).optional().describe('For the template on journals'),
  funder_category: z.string().max(80).optional().describe('For the template on funding'),
  blocks: z.array(blockSpec).max(30).optional().describe('Content of the report in order, added after the blocks of the template'),
});
export type NewReportArgs = z.infer<typeof newReportParams>;

export interface ReportsListAgentDeps {
  /** Null while the list is loading. */
  lists: ReportLists | null;
  /** The instance keeps the reports in the browser: no sharing, one tab. */
  browserOnly: boolean;
  tab: ReportsTab;
  setTab: (tab: ReportsTab) => void;
  open: (id: number) => void;
  templates: { id: string; label: string }[];
  /** Definition of the report asked for, checked against its data; throws when a name is not found. */
  build: (args: NewReportArgs) => Promise<ReportDefinition>;
  blockLabel: (block: ReportBlock) => string;
  /** Creates the report and opens it; throws on failure. */
  create: (definition: ReportDefinition) => Promise<void>;
  /** Copies a report and opens the copy; throws on failure. */
  duplicate: (report: ReportSummary) => Promise<void>;
  /** Shows « Confirm deletion » on the line of a report. */
  confirmDelete: (id: number) => void;
}

export function buildReportsListAgent(deps: ReportsListAgentDeps): PageAgent {
  const tabs: ReportsTab[] = deps.browserOnly ? ['mine'] : ['mine', 'shared', 'instance'];
  const reports = (tab: ReportsTab) => deps.lists?.[tab] ?? [];
  const all = () => [...new Map(tabs.flatMap((tab) => reports(tab).map((r) => [r.id, r] as const))).values()];
  const reportParam = z.string().min(1).max(200).describe('Name or id of a report');
  const reportNamed = (wanted: string, among = all()) => pick(among, wanted, 'reports', (r) => String(r.id), (r) => r.name);
  const summary = (r: ReportSummary) => ({
    id: r.id, name: clip(r.name, 80), updated: r.updatedAt?.slice(0, 10), ...(r.lastGeneratedAt ? { last_pdf: r.lastGeneratedAt.slice(0, 10) } : {}),
  });

  const actions: PageAction[] = [];
  if (tabs.length > 1) {
    actions.push(pageAction({
      name: 'list_reports',
      label: t`List the reports`,
      description: 'Shows a tab of the list: mine, shared (shared with the user) or instance (visible to everyone), and returns its reports.',
      kind: 'read',
      params: z.object({ tab: z.enum(['mine', 'shared', 'instance']) }),
      run: ({ tab }) => {
        const before = deps.tab;
        deps.setTab(tab);
        return { output: { total: reports(tab).length, reports: reports(tab).slice(0, MAX_LISTED).map(summary) }, change: t`reports listed`, undo: () => deps.setTab(before) };
      },
    }));
  }
  actions.push(
    pageAction({
      name: 'open_report',
      navigates: true,
      label: t`Open a report`,
      description: 'Opens a report found by name, in any tab. To change, share or export a report, open it first.',
      kind: 'read',
      params: z.object({ report: reportParam }),
      run: ({ report }) => {
        const found = reportNamed(report);
        deps.open(found.id);
        return { output: { opened: found.name }, change: t`report ${found.name} opened`, undo: () => window.history.back() };
      },
    }),
    pageAction({
      name: 'create_report',
      navigates: true,
      label: t`Create a report`,
      description: 'Creates a report and opens it: from a template, or composed from the blocks described by the user (sections, ' +
        'texts, charts, key figures, tables, AI texts). Filters are set afterwards, once it is open.',
      kind: 'write',
      params: newReportParams,
      preview: async (args) => {
        const def = await deps.build(args);
        return {
          items: def.blocks.slice(0, MAX_ITEMS).map((b) => clip(deps.blockLabel(b), 100)),
          note: [`${def.name}`, def.context.slug, periodText(def.context.period), t`blocks: ${def.blocks.length}`].join(' · '),
        };
      },
      run: async (args) => {
        const def = await deps.build(args);
        await deps.create(def);
        return { output: { created: def.name, blocks: def.blocks.length } };
      },
    }),
    pageAction({
      name: 'duplicate_report',
      navigates: true,
      label: t`Duplicate a report`,
      description: 'Makes the user\'s own copy of a report and opens it.',
      kind: 'write',
      params: z.object({ report: reportParam }),
      check: ({ report }) => { reportNamed(report); },
      preview: ({ report }) => ({ items: [reportNamed(report).name] }),
      run: async ({ report }) => {
        const found = reportNamed(report);
        await deps.duplicate(found);
        return { output: { duplicated: found.name } };
      },
    }),
    pageAction({
      name: 'prepare_delete_report',
      label: t`Prepare the deletion of a report`,
      description: 'Shows « Confirm deletion » on the line of one of the user\'s own reports.',
      kind: 'prepare',
      params: z.object({ report: reportParam }),
      run: ({ report }) => {
        const found = reportNamed(report, reports('mine'));
        deps.setTab('mine');
        deps.confirmDelete(found.id);
        return { output: { confirming: found.name } };
      },
    }),
  );
  return {
    id: 'reports',
    title: t`My reports`,
    getContext: () => ({
      ...(deps.lists ? {} : { loading: true }),
      tab: deps.tab,
      reports_total: Object.fromEntries(tabs.map((tab) => [tab, reports(tab).length])),
      reports_shown: reports(deps.tab).slice(0, MAX_LISTED).map(summary),
      templates: deps.templates.slice(0, 20).map((x) => `${x.id}: ${clip(x.label, 80)}`),
    }),
    suggestions: [t`Create a report on my lab over the last five years`, t`Open my latest report`],
    actions,
  };
}

// ── Editor ───────────────────────────────────────────────────────────────────

export type SaveState = 'saved' | 'pending' | 'saving' | 'error' | 'conflict';

export interface ReportEditorLive {
  draft: ReportDefinition;
  saveState: SaveState;
  saveError: string | null;
}

export interface ReportSharing {
  /** People the report can be shared with; ids (login or email address) stay in the browser. */
  candidates: { id: string; label: string }[];
  current: { grantee: string; role: ShareRole }[];
  everyone: boolean;
  /** The report names people (rankings, network). */
  nominative: boolean;
  /** The user themself and the owner, who cannot be grantees. */
  excluded: string[];
  /** Null when the user may not publish a template. */
  template: boolean | null;
  save: (sharing: { shares: { grantee: string; role: ShareRole }[]; everyone: boolean; template: boolean }) => Promise<void>;
}

export interface ReportVersions {
  list: () => Promise<GenerationHistory>;
  /** Opens the history window on the confirmation of a version. */
  confirmRestore?: (id: number) => void;
  /** Shares (or not) the archived PDF of a version with the readers. */
  share?: (id: number, shared: boolean) => Promise<void>;
  download: (id: number) => void;
}

export interface ReportEditorAgentDeps {
  draft: ReportDefinition;
  live: () => ReportEditorLive;
  canEdit: boolean;
  edit: (fn: (d: ReportDefinition) => ReportDefinition) => void;
  /** Told when an undo is refused because the report changed since. */
  undoRefused: () => void;
  blockLabel: (block: ReportBlock) => string;
  blockParams: (block: ReportBlock) => ChartParamDef[];
  choices: () => ReportChoices;
  slugs: string[];
  /** Values of the filters found in the corpus; null while it is loading. */
  filterOptions: () => FilterOptions | null;
  filterLabels: (filters: PubFilters) => string[];
  publications: number | null;
  generateAi: (blockId: string) => void;
  /** Identifiers of the AI blocks whose data are loaded. */
  aiReady: string[];
  aiRunning: string | null;
  pdf: { busy: boolean; ready: boolean; message: string | null; start: () => void };
  sharing: ReportSharing | null;
  versions: ReportVersions | null;
  /** Copies the report and opens the copy; throws on failure. */
  duplicate: () => Promise<void>;
  back: () => void;
}

/** Saves an edit of the open report and waits for the autosave; the result can be undone while nothing else changed. */
async function applyEdit(deps: ReportEditorAgentDeps, fn: (d: ReportDefinition) => ReportDefinition, change: string, output: Record<string, unknown>) {
  const before = deps.live().draft;
  const after = fn(before);
  deps.edit(() => after);
  const settled = await waitUntil(() => {
    const now = deps.live();
    return now.draft !== before && now.saveState !== 'pending' && now.saveState !== 'saving';
  }, 15_000);
  const now = deps.live();
  if (now.saveState === 'error' || now.saveState === 'conflict') {
    throw new Error(`shown on the screen but NOT saved: ${now.saveError ?? 'the report was changed elsewhere'}`);
  }
  return {
    output: { ...output, saved: settled },
    change,
    undo: () => { if (deps.live().draft === after) deps.edit(() => before); else deps.undoRefused(); },
  };
}

function editActions(deps: ReportEditorAgentDeps): PageAction[] {
  const blockParam = z.string().min(1).max(300).describe('id (or name) of a block');
  const blockNamed = (wanted: string, blocks = deps.live().draft.blocks) => pick(blocks, wanted, 'blocks', (b) => b.id, deps.blockLabel);
  const blocksNamed = (wanted: string[]) => [...new Set(wanted.map((w) => blockNamed(w)))];
  const editable = () => {
    if (deps.live().saveState === 'conflict') throw new Error('the report was changed elsewhere: the user must reload the saved version first');
  };
  /** Place just after a block, at the start, or at the end. */
  const placeOf = (blocks: ReportBlock[], after?: string) => {
    if (!after) return blocks.length;
    return after === 'start' ? 0 : blocks.indexOf(blockNamed(after, blocks)) + 1;
  };
  const afterParam = z.string().max(300).optional().describe('Block they follow (id or name), or « start »; default: the end');

  const scopeSchema = z.object({
    name: z.string().trim().min(1).max(REPORT_LIMITS.maxName).optional(),
    description: z.string().max(REPORT_LIMITS.maxDescription).optional(),
    footer: z.string().max(200).optional().describe('Footer note of every PDF page; empty to remove it'),
    ...scopeParams,
    filters: reportFilters.optional().describe('Replace the filters of the report; an empty object removes them'),
  });
  const scoped = (d: ReportDefinition, a: z.infer<typeof scopeSchema>): ReportDefinition => {
    const slug = a.structure ? slugNamed(deps.slugs, a.structure) : d.context.slug;
    let filters = d.context.filters;
    if (a.filters) {
      if (!Object.keys(a.filters).length) filters = {};
      else {
        // The values are looked up in the corpus shown: another one is only loaded once the structure is changed.
        if (slug !== d.context.slug) throw new Error('change the structure first, then set the filters');
        const options = deps.filterOptions();
        if (!options) throw new Error('the publications are still loading: try again in a moment');
        filters = filtersNamed(options, a.filters);
      }
    }
    return {
      ...d,
      name: a.name ?? d.name,
      description: a.description ?? d.description,
      footerNote: a.footer === undefined ? d.footerNote : a.footer.trim() || undefined,
      context: { slug, filters, period: periodAsked(a) ?? d.context.period, perimetre: a.corpus ?? d.context.perimetre },
    };
  };
  const scopeChanges = (a: ReportDefinition, b: ReportDefinition) => {
    const labels = (f: PubFilters) => deps.filterLabels(f).join(', ') || '—';
    return [
      { field: t`Name`, before: a.name, after: b.name },
      { field: t`Description`, before: clip(a.description, 200) || '—', after: clip(b.description, 200) || '—' },
      { field: t`Footer note`, before: a.footerNote ?? '—', after: b.footerNote ?? '—' },
      { field: t`Structure`, before: a.context.slug, after: b.context.slug },
      { field: t`Period`, before: periodText(a.context.period), after: periodText(b.context.period) },
      { field: t({ message: `Scope`, context: 'perimeter' }), before: a.context.perimetre, after: b.context.perimetre },
      { field: t`Filters`, before: labels(a.context.filters), after: labels(b.context.filters) },
    ].filter((c) => c.before !== c.after);
  };

  const blockEdit = z.object({
    block: blockParam,
    content: z.string().trim().min(1).max(6000).optional().describe('section: title; text or AI text: the whole new text in Markdown; chart, key figures, table: another choice, by id or name'),
    title: z.string().max(REPORT_LIMITS.maxString).optional().describe('chart: title; empty for the usual name'),
    note: z.string().max(2000).optional().describe('chart: note printed under it; empty to remove it'),
    hidden: z.boolean().optional().describe('true: left out of the PDF'),
    max_rows: z.number().int().min(1).max(5000).optional().describe('table: rows printed'),
    settings: z.record(z.string().max(40), z.union([z.string().max(40), z.number()])).optional().describe('Settings listed by list_report_blocks'),
  });
  const edited = (a: z.infer<typeof blockEdit>): { before: ReportBlock; after: ReportBlock } => {
    const before = blockNamed(a.block);
    let after: ReportBlock = { ...before, ...(a.hidden === undefined ? {} : { hidden: a.hidden || undefined }) };
    if (a.content !== undefined) {
      if (after.kind === 'section') after = { ...after, title: a.content.slice(0, REPORT_LIMITS.maxString) };
      else if (after.kind === 'text') after = { ...after, markdown: a.content };
      // A new text is no longer the one the user reviewed.
      else if (after.kind === 'ai') after = { ...after, text: a.content, reviewedBy: undefined, reviewedAt: undefined };
      else {
        const type = after.kind === 'chart' ? 'chart' : after.kind === 'kpis' ? 'key_figures' : 'table';
        const [made] = buildBlocks([{ type, content: a.content }], deps.choices());
        after = { ...after, ...made, id: before.id, params: undefined } as ReportBlock;
      }
    }
    if (a.title !== undefined || a.note !== undefined) {
      if (after.kind !== 'chart') throw new Error('only a chart has a title and a note; for a section or a text, use content');
      after = { ...after, ...(a.title === undefined ? {} : { title: a.title || undefined }), ...(a.note === undefined ? {} : { note: a.note || undefined }) };
    }
    if (a.max_rows !== undefined) {
      if (after.kind !== 'table') throw new Error('max_rows is for a table');
      after = { ...after, limit: a.max_rows };
    }
    if (a.settings) {
      if (after.kind !== 'chart' && after.kind !== 'kpis' && after.kind !== 'table') throw new Error('this block has no settings');
      after = { ...after, params: blockSettings(deps.blockParams(after), after.params, a.settings) };
    }
    if (JSON.stringify(after) === JSON.stringify(before)) throw new Error('nothing to change on this block');
    return { before, after };
  };
  /** Fields of a block, for the card. */
  const fields = (b: ReportBlock): Record<string, string> => ({
    [t`Content`]: clip(b.kind === 'text' ? b.markdown : b.kind === 'ai' ? b.text ?? '—' : deps.blockLabel({ ...b, title: b.kind === 'section' ? b.title : undefined } as ReportBlock), 400),
    ...(b.kind === 'chart' ? { [t`Title`]: b.title ?? '—', [t`Note`]: clip(b.note ?? '—', 200) } : {}),
    ...(b.kind === 'table' ? { [t`Max. rows in the PDF`]: b.limit ? String(b.limit) : '—' } : {}),
    ...('params' in b && b.params ? { [t`Settings`]: Object.entries(b.params).map(([k, v]) => `${k} = ${v}`).join(', ') } : {}),
    [t`In the PDF`]: b.hidden ? t`No` : t`Yes`,
  });

  const actions = [
    pageAction({
      name: 'list_report_choices',
      label: t`List what a report can show`,
      description: 'Charts, key figures or tables a block can show, with their ids; narrow the charts with a word. unavailable: what the data of the structure lack.',
      kind: 'read',
      params: z.object({ what: z.enum(['charts', 'key_figures', 'tables']), search: z.string().max(100).optional() }),
      run: ({ what, search }) => {
        const c = deps.choices();
        if (what !== 'charts') return { output: { choices: (what === 'tables' ? c.tables : c.keyFigures).map((x) => `${x.id}: ${x.label}`) } };
        const q = normalizeName(search ?? '');
        const found = c.charts.filter((x) => normalizeName(`${x.id} ${x.label} ${x.tab}`).includes(q));
        return { output: { total: found.length, choices: found.slice(0, 60).map((x) => `${x.id}: ${x.label}${x.missing.length ? ` (unavailable: ${x.missing.join(', ')})` : ''}`) } };
      },
    }),
    pageAction({
      name: 'set_report_scope',
      label: t`Change the scope of the report`,
      description: 'Changes the name, description, footer, structure, period, corpus or filters of the open report; what is not given stays.',
      kind: 'write',
      params: scopeSchema,
      check: (args) => {
        editable();
        const d = deps.live().draft;
        if (!scopeChanges(d, scoped(d, args)).length) throw new Error('nothing to change: these values are already those of the report');
      },
      preview: (args) => { const d = deps.live().draft; return { changes: scopeChanges(d, scoped(d, args)) }; },
      run: (args) => applyEdit(deps, (d) => scoped(d, args), t`scope of the report changed`, { changed: scopeChanges(deps.live().draft, scoped(deps.live().draft, args)).map((c) => c.field) }),
    }),
    pageAction({
      name: 'add_report_blocks',
      label: t`Add blocks to the report`,
      description: 'Adds blocks to the open report, in order: sections, texts written for the user, charts, key figures, tables, AI texts ' +
        '(empty until generated). In a text, never write a figure that was not given by the user or by the screen.',
      kind: 'write',
      params: z.object({ blocks: z.array(blockSpec).min(1).max(30), after: afterParam }),
      check: ({ blocks, after }) => {
        editable();
        const d = deps.live().draft;
        placeOf(d.blocks, after);
        if (d.blocks.length + blocks.length > REPORT_LIMITS.maxBlocks) throw new Error(`a report has at most ${REPORT_LIMITS.maxBlocks} blocks`);
        buildBlocks(blocks, deps.choices());
      },
      preview: ({ blocks }) => ({ items: buildBlocks(blocks, deps.choices()).map((b) => clip(b.kind === 'text' ? b.markdown : deps.blockLabel(b), 300)) }),
      run: ({ blocks, after }) => {
        const made = buildBlocks(blocks, deps.choices());
        return applyEdit(deps, (d) => {
          const at = placeOf(d.blocks, after);
          return { ...d, blocks: [...d.blocks.slice(0, at), ...made, ...d.blocks.slice(at)] };
        }, t`blocks added`, { added: made.map((b) => b.id) });
      },
    }),
    pageAction({
      name: 'edit_report_block',
      label: t`Change a block of the report`,
      description: 'Changes one block: its content, title, note, settings, or whether it is in the PDF. Read a text with list_report_blocks before rewriting it.',
      kind: 'write',
      params: blockEdit,
      check: (args) => { editable(); edited(args); },
      preview: (args) => {
        const { before, after } = edited(args);
        const [a, b] = [fields(before), fields(after)];
        return {
          changes: [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).map((k) => ({ field: k, before: a[k] ?? '—', after: b[k] ?? '—' })),
          note: clip(deps.blockLabel(before), 100),
        };
      },
      run: (args) => {
        const { before, after } = edited(args);
        return applyEdit(deps, (d) => ({ ...d, blocks: d.blocks.map((b) => (b.id === before.id ? after : b)) }), t`block changed`, { changed: before.id });
      },
    }),
    pageAction({
      name: 'move_report_blocks',
      label: t`Move blocks of the report`,
      description: 'Moves blocks, in the order given, after another block, to the start or to the end.',
      kind: 'write',
      params: z.object({ blocks: z.array(blockParam).min(1).max(MAX_ITEMS), after: afterParam }),
      check: ({ blocks, after }) => {
        editable();
        const moved = blocksNamed(blocks);
        if (after && after !== 'start' && moved.includes(blockNamed(after))) throw new Error('a block cannot follow itself');
      },
      preview: ({ blocks, after }) => ({
        items: blocksNamed(blocks).map((b) => clip(deps.blockLabel(b), 100)),
        note: !after ? t`To the end` : after === 'start' ? t`To the start` : t`After « ${clip(deps.blockLabel(blockNamed(after)), 80)} »`,
      }),
      run: ({ blocks, after }) => {
        const moved = blocksNamed(blocks);
        const anchor = after && after !== 'start' ? blockNamed(after).id : after;
        return applyEdit(deps, (d) => {
          const rest = d.blocks.filter((b) => !moved.includes(b));
          const at = placeOf(rest, anchor);
          return { ...d, blocks: [...rest.slice(0, at), ...moved, ...rest.slice(at)] };
        }, t`blocks moved`, { moved: moved.length });
      },
    }),
    pageAction({
      name: 'remove_report_blocks',
      label: t`Remove blocks from the report`,
      description: 'Removes blocks from the open report; can be undone right after.',
      kind: 'write',
      params: z.object({ blocks: z.array(blockParam).min(1).max(MAX_ITEMS) }),
      check: ({ blocks }) => { editable(); blocksNamed(blocks); },
      preview: ({ blocks }) => ({ items: blocksNamed(blocks).map((b) => clip(deps.blockLabel(b), 100)) }),
      run: ({ blocks }) => {
        const removed = blocksNamed(blocks);
        return applyEdit(deps, (d) => ({ ...d, blocks: d.blocks.filter((b) => !removed.includes(b)) }), t`blocks removed`, { removed: removed.length });
      },
    }),
  ];
  if (deps.draft.blocks.some((b) => b.kind === 'ai')) {
    const aiBlock = (wanted: string) => {
      const b = blockNamed(wanted);
      if (b.kind !== 'ai') throw new Error('this block is not an AI text');
      if (deps.aiRunning) throw new Error('an AI text is already being written: wait for its end');
      if (!deps.aiReady.includes(b.id)) throw new Error('the data of this block are not loaded yet');
      return b;
    };
    actions.push(pageAction({
      name: 'generate_report_ai_text',
      label: t`Write an AI text of the report`,
      description: 'Has the text of an AI block written from the figures of the report, or written again. The summary (executive) is better ' +
        'after the analysis by theme (domains). The user reviews the text and ticks « reviewed » themself.',
      kind: 'job',
      params: z.object({ block: blockParam }),
      check: ({ block }) => { editable(); aiBlock(block); },
      preview: ({ block }) => {
        const b = aiBlock(block);
        return { items: [deps.blockLabel(b)], ...(b.text ? { note: t`The current text will be replaced` } : {}) };
      },
      run: ({ block }) => { deps.generateAi(aiBlock(block).id); return { output: { started: true } }; },
    }));
  }
  return actions;
}

function shareAction(s: ReportSharing): PageAction {
  const people = z.array(z.string().min(2).max(120)).max(MAX_ITEMS).optional();
  const labelOf = (id: string) => s.candidates.find((c) => c.id.toLowerCase() === id.toLowerCase())?.label;
  const roleLabel = (r?: ShareRole) => (r === 'editor' ? t`Can edit` : r === 'viewer' ? t`Can view` : '—');
  const personNamed = (name: string, among: { id: string; label: string }[]) => {
    const found = findByName(among, name, (c) => [c.label]);
    if (found.length === 1) return found[0].id.toLowerCase();
    throw new Error(found.length
      ? `several people match « ${name} »: ${found.slice(0, 8).map((c) => c.label).join(', ')} — ask which one, or let the user choose in « Share »`
      : `nobody matches « ${name} »: the user can type the login in « Share »`);
  };
  type Args = { can_view?: string[]; can_edit?: string[]; remove?: string[]; everyone?: boolean; template?: boolean };
  const next = (a: Args) => {
    const shares = new Map(s.current.map((x) => [x.grantee.toLowerCase(), x.role]));
    for (const [names, role] of [[a.can_view, 'viewer'], [a.can_edit, 'editor']] as const) {
      for (const name of names ?? []) {
        const id = personNamed(name, s.candidates);
        if (s.excluded.includes(id)) throw new Error(`${labelOf(id)} already has every right on this report`);
        shares.set(id, role);
      }
    }
    const shared = s.candidates.filter((c) => shares.has(c.id.toLowerCase()));
    for (const name of a.remove ?? []) shares.delete(personNamed(name, shared));
    if (a.template !== undefined && s.template === null) throw new Error('only an administrator publishes a template of the instance');
    return { shares: [...shares].map(([grantee, role]) => ({ grantee, role })), everyone: a.everyone ?? s.everyone, template: a.template ?? s.template ?? false };
  };
  const changes = (a: Args) => {
    const after = next(a);
    const was = new Map(s.current.map((x) => [x.grantee.toLowerCase(), x.role]));
    const now = new Map(after.shares.map((x) => [x.grantee, x.role]));
    const yes = (v: boolean) => (v ? t`Yes` : t`No`);
    return [
      ...[...new Set([...was.keys(), ...now.keys()])].map((id) => ({ field: labelOf(id) ?? id, before: roleLabel(was.get(id)), after: roleLabel(now.get(id)) })),
      { field: t`Visible to every user of this instance`, before: yes(s.everyone), after: yes(after.everyone) },
      { field: t`Template of the instance`, before: yes(!!s.template), after: yes(after.template) },
    ].filter((c) => c.before !== c.after);
  };
  return pageAction({
    name: 'share_report',
    label: t`Share the report`,
    description: 'Shares the open report with people of the staff list (read only or with the right to edit), stops sharing it with some, or makes ' +
      'it visible to every user' + (s.template === null ? '.' : ', or publishes it as a template of the instance.') + ' Nobody is notified.',
    kind: 'write',
    params: z.object({
      can_view: people, can_edit: people, remove: people.describe('People who lose access'), everyone: z.boolean().optional(),
      ...(s.template === null ? {} : { template: z.boolean().optional() }),
    }),
    check: (args) => { if (!changes(args as Args).length) throw new Error('nothing to change: the report is already shared this way'); },
    preview: (args) => ({
      changes: changes(args as Args),
      ...(s.nominative ? { note: t`This report names people (researcher rankings, co-authorship network…): share it with care.` } : {}),
    }),
    run: async (args) => {
      const count = changes(args as Args).length;
      await s.save(next(args as Args));
      return { output: { changes: count } };
    },
  });
}

function versionActions(v: ReportVersions): PageAction[] {
  const versionParam = z.object({ version: z.number().int().describe('id of a version of list_report_versions') });
  const found = async (id: number, ok: (g: ReportGeneration) => boolean, why: string) => {
    const g = (await v.list()).generations.find((x) => x.id === id);
    if (!g) throw new Error(`no version ${id}: list the versions first`);
    if (!ok(g)) throw new Error(why);
    return g;
  };
  const when = (g: ReportGeneration) => g.generatedAt.slice(0, 16).replace('T', ' ');
  const actions = [
    pageAction({
      name: 'list_report_versions',
      label: t`List the versions of the report`,
      description: 'Versions of the open report, one per PDF generated: date, publications, archived PDF, shared with the readers.',
      kind: 'read',
      params: z.object({}),
      run: async () => {
        const { generations, archive } = await v.list();
        return {
          output: {
            pdf_archived_on_this_instance: archive, total: generations.length,
            versions: generations.slice(0, MAX_LISTED).map((g) => ({ id: g.id, date: when(g), publications: g.publicationCount, pdf: g.hasPdf, shared: g.sharedFrozen })),
          },
        };
      },
    }),
    pageAction({
      name: 'download_report_version',
      label: t`Download the PDF of a version`,
      description: 'Downloads the archived PDF of a version.',
      kind: 'export',
      params: versionParam,
      run: async ({ version }) => {
        await found(version, (g) => g.hasPdf, 'the PDF of this version is not archived');
        v.download(version);
        return { output: { downloaded: version } };
      },
    }),
  ];
  if (v.confirmRestore) {
    const openConfirmation = v.confirmRestore;
    actions.push(pageAction({
      name: 'prepare_restore_version',
      label: t`Prepare the restoration of a version`,
      description: 'Opens the history on a version, ready to be restored: its content would replace the current one.',
      kind: 'prepare',
      params: versionParam,
      run: async ({ version }) => {
        const g = await found(version, (x) => x.definitionSnapshot != null, 'the content of this version was not kept');
        openConfirmation(version);
        return { output: { confirming: version, date: when(g) } };
      },
    }));
  }
  if (v.share) {
    const share = v.share;
    actions.push(pageAction({
      name: 'share_report_version',
      label: t`Share the PDF of a version`,
      description: 'Lets the readers of the report download the archived PDF of a version, or stops it.',
      kind: 'write',
      params: versionParam.extend({ shared: z.boolean() }),
      preview: async ({ version, shared }) => {
        const g = await found(version, (x) => x.hasPdf, 'the PDF of this version is not archived');
        return { changes: [{ field: t`PDF of ${when(g)} shared with the readers`, before: g.sharedFrozen ? t`Yes` : t`No`, after: shared ? t`Yes` : t`No` }] };
      },
      run: async ({ version, shared }) => { await share(version, shared); return { output: { version, shared } }; },
    }));
  }
  return actions;
}

export function buildReportEditorAgent(deps: ReportEditorAgentDeps): PageAgent {
  const { draft } = deps;
  const detail = (b: ReportBlock) => ({
    id: b.id, type: b.kind, name: clip(deps.blockLabel(b), 80), ...(b.hidden ? { hidden: true } : {}),
    ...(b.kind === 'text' ? { text: clip(b.markdown, 600) } : {}),
    ...(b.kind === 'ai' ? { text: b.text ? clip(b.text, 600) : null, reviewed: !!b.reviewedBy } : {}),
    ...(b.kind === 'chart' && b.note ? { note: clip(b.note, 200) } : {}),
    ...(deps.blockParams(b).length ? {
      settings: Object.fromEntries(deps.blockParams(b).map((d) => [d.key, {
        value: ('params' in b ? b.params?.[d.key] : undefined) ?? d.default ?? null,
        allowed: d.values ?? (d.pattern ? 'text' : `${d.min ?? ''}–${d.max ?? ''}`),
      }])),
    } : {}),
  });
  const actions: PageAction[] = [
    pageAction({
      name: 'list_report_blocks',
      label: t`Read the blocks of the report`,
      description: 'Blocks of the open report with their texts (shortened) and settings, 20 at a time.',
      kind: 'read',
      params: z.object({ from: z.number().int().min(1).optional().describe('Position of the first block, 1 by default'), search: z.string().max(100).optional() }),
      run: ({ from = 1, search }) => {
        const q = normalizeName(search ?? '');
        const found = deps.live().draft.blocks.filter((b) => normalizeName(deps.blockLabel(b)).includes(q));
        return { output: { total: found.length, blocks: found.slice(from - 1, from + 19).map(detail) } };
      },
    }),
    ...(deps.canEdit ? editActions(deps) : []),
    pageAction({
      name: 'generate_report_pdf',
      label: t`Generate the PDF of the report`,
      description: 'Generates and downloads the PDF of the open report, as its button does; it is recorded in the versions.',
      kind: 'export',
      params: z.object({}),
      run: () => {
        if (deps.pdf.busy) throw new Error('a PDF is already being generated');
        if (!deps.live().draft.blocks.length) throw new Error('the report is empty');
        if (!deps.pdf.ready) throw new Error('the data are still loading: try again in a moment');
        deps.pdf.start();
        return { output: { started: true, note: 'the download starts once every chart is drawn' } };
      },
    }),
    ...(deps.sharing ? [shareAction(deps.sharing)] : []),
    ...(deps.versions ? versionActions(deps.versions) : []),
    pageAction({
      name: 'duplicate_report',
      navigates: true,
      label: t`Duplicate a report`,
      description: 'Makes the user\'s own copy of the open report and opens it.',
      kind: 'write',
      params: z.object({}),
      preview: () => ({ items: [draft.name] }),
      run: async () => { await deps.duplicate(); return { output: { duplicated: draft.name } }; },
    }),
    pageAction({
      name: 'back_to_reports',
      navigates: true,
      label: t`Back to my reports`,
      description: 'Goes back to the list of reports, where another one is opened, created or deleted.',
      kind: 'read',
      params: z.object({}),
      run: () => { deps.back(); return { output: { opened: 'reports' }, change: t`section opened`, undo: () => window.history.back() }; },
    }),
  ];
  return {
    id: 'report',
    title: t`Report — ${draft.name}`,
    getContext: () => ({
      name: clip(draft.name, 120),
      ...(draft.description ? { description: clip(draft.description, 300) } : {}),
      ...(deps.canEdit ? {} : { read_only: true }),
      structure: draft.context.slug,
      period: draft.context.period,
      corpus: draft.context.perimetre,
      filters: deps.filterLabels(draft.context.filters).slice(0, 15),
      publications: deps.publications,
      blocks_total: draft.blocks.length,
      blocks: draft.blocks.slice(0, MAX_BLOCKS_SHOWN).map((b) => `${b.id} ${b.kind}: ${clip(deps.blockLabel(b), 60)}${b.hidden ? ' (hidden)' : ''}`),
      ...(deps.aiRunning ? { ai_text_being_written: deps.aiRunning } : {}),
      ...(deps.pdf.busy ? { pdf: 'being generated' } : deps.pdf.message ? { pdf: deps.pdf.message } : {}),
      ...(deps.sharing ? { shared_with: deps.sharing.current.length, visible_to_everyone: deps.sharing.everyone } : {}),
    }),
    suggestions: deps.canEdit
      ? [t`Add a section on open access with its charts`, t`Limit the report to the last three years`, t`Generate the PDF`]
      : [t`Summarise what this report contains`, t`Generate the PDF`],
    actions,
  };
}
