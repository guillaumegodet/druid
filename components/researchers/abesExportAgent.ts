/**
 * @file abesExportAgent.ts
 * @description The ABES export window as seen by the assistant (lib/pageAgent.ts, usePageSection, `dialog` layer): its
 * options and figures, the download of the workbook or the CSV, and « Mark as sent » after approval. AbesExportModal
 * connects it.
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { flashHighlight, pageAction, type PageAction, type PageSection } from '../../lib/pageAgent';

/** Options of the window, in the vocabulary of the model. */
export interface AbesOptions {
  confirmed_only: boolean;
  exclude_phd_students: boolean;
  exclude_no_research_duty: boolean;
  propose_notes: boolean;
  no_record_sheet: boolean;
  include_already_sent: boolean;
}

/** Figures of the window once the IdRef cache is read. */
export interface AbesStats {
  in_scope: number;
  with_idref: number;
  rows_to_send: number;
  conflicts: number;
  record_not_reread: number;
  already_sent: number;
  structures_to_create: number;
}

export interface AbesExportSectionDeps {
  options: AbesOptions;
  setOptions: (options: AbesOptions) => void;
  /** Applies the « confirmed staff of the institution » preset to the list (absent when the window has none). */
  applyPreset?: () => void;
  /** null while the structures and the IdRef cache load. */
  stats: AbesStats | null;
  download: (format: 'xlsx' | 'csv') => void;
  /** People of the rows to send (« Jeanne Martin »). */
  rowsToSend: () => string[];
  /** « Mark as sent » (absent without the right): throws when nothing could be marked. */
  markSent?: () => Promise<{ marked: number; tasksClosed: number | null; tasksError?: string }>;
  /** Number marked in this window, null before. */
  marked: number | null;
}

const WINDOW = '[data-agent-target="abes-export"]';
const OPTION_KEYS: (keyof AbesOptions)[] = [
  'confirmed_only', 'exclude_phd_students', 'exclude_no_research_duty', 'propose_notes', 'no_record_sheet', 'include_already_sent',
];

export function buildAbesExportSection(deps: AbesExportSectionDeps): PageSection {
  const loaded = () => {
    if (!deps.stats) throw new Error('the window is still loading the IdRef cache: try again in a moment');
  };
  const optionParams = z.object({
    confirmed_only: z.boolean().optional().describe('Records with a confirmed membership only'),
    exclude_phd_students: z.boolean().optional().describe('Exclude PhD students and adjuncts'),
    exclude_no_research_duty: z.boolean().optional().describe('Exclude staff with no research duty'),
    propose_notes: z.boolean().optional().describe('Propose 340 notes'),
    no_record_sheet: z.boolean().optional().describe('Sheet of the people without IdRef record'),
    include_already_sent: z.boolean().optional().describe('Include the rows already sent'),
    preset: z.boolean().optional().describe('Filters the list to the confirmed staff of the home institution'),
  });
  const actions: PageAction[] = [
    pageAction({
      name: 'set_abes_options',
      label: t`Set the ABES export options`,
      description: 'Ticks or unticks options of the ABES export window; the others are kept. preset filters the list ' +
        'behind (present or leaving staff of the home institution, confirmed memberships).',
      kind: 'prefill',
      params: optionParams,
      run: (args) => {
        if (args.preset && !deps.applyPreset) throw new Error('this window has no preset');
        const before = deps.options;
        const next = { ...before };
        for (const k of OPTION_KEYS) if (typeof args[k] === 'boolean') next[k] = args[k];
        deps.setOptions(next);
        if (args.preset) deps.applyPreset?.();
        flashHighlight(WINDOW);
        return { output: { options: next, preset: !!args.preset }, change: t`ABES export options set`, undo: () => deps.setOptions(before) };
      },
    }),
    pageAction({
      name: 'download_abes',
      label: t`Download the ABES export`,
      description: 'Downloads the ABES export: xlsx (workbook of 4 sheets: enrichments, conflicts, no record, ' +
        'structures) or csv (enrichments only).',
      kind: 'export',
      params: z.object({ format: z.enum(['xlsx', 'csv']) }),
      run: ({ format }) => {
        loaded();
        if (format === 'csv' && !deps.stats!.rows_to_send) throw new Error('no row to send with these options: the CSV would be empty');
        deps.download(format);
        return { output: { format, rows: deps.stats!.rows_to_send } };
      },
    }),
  ];
  if (deps.markSent) {
    const markSent = deps.markSent;
    actions.push(pageAction({
      name: 'mark_abes_sent',
      label: t`Mark the ABES rows as sent`,
      description: 'Marks the rows to send as sent to ABES today (they are left out of the next exports) and closes the ' +
        'matching « ABES batch » tasks. Only once the file has been sent. At most 50 rows per approval: beyond, the ' +
        'user clicks « Mark as sent » in the window.',
      kind: 'write',
      params: z.object({}),
      check: () => {
        loaded();
        if (!deps.stats!.rows_to_send) throw new Error('no row to send with these options');
        if (deps.marked !== null) throw new Error('already marked as sent in this window');
      },
      preview: () => ({ items: deps.rowsToSend() }),
      run: async () => {
        const { marked, tasksClosed, tasksError } = await markSent();
        flashHighlight(WINDOW);
        return { output: { marked, tasks_closed: tasksClosed, ...(tasksError ? { tasks_error: tasksError } : {}) } };
      },
    }));
  }
  return {
    id: 'abes_export',
    layer: 'dialog',
    getContext: () => ({ options: deps.options, figures: deps.stats ?? 'loading', ...(deps.marked !== null ? { marked: deps.marked } : {}) }),
    actions,
  };
}
