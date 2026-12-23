/**
 * @file taskPanelAgent.ts
 * @description The action that concludes the open task, when it is not a plain status (lib/pageAgent.ts, a section
 * of TaskPanel): the qualification of the memberships to qualify (after approval, as the buttons « Concurrent »,
 * « Successive », « To review »), the switch to the LDAP uid and the merge assistant, which only open their
 * confirmation. Offered only when the open task has that action.
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { flashHighlight, pageAction, type PageAction, type PageSection } from '../../lib/pageAgent';
import { resolveOne } from '../../lib/pageKits/values';
import type { QualifyMode } from './DuplicateQualifyPanel';

/** A row to qualify (TaskPanel QualifyRow). */
interface QualifyRow { gristRowId: number; name: string; labo: string; confirmedOn: string }

export interface TaskPanelSectionDeps {
  taskId: number;
  /** Rows to qualify (qualification offered when there are two or more). */
  qualifyRows: QualifyRow[];
  /** Qualifies the rows with the assistant as origin, then closes the task; throws on failure. */
  qualify?: (args: { mode: QualifyMode; principalRowId?: number; endDate?: string }) => Promise<void>;
  /** Record pairs the merge assistant can open. */
  mergePairs: { uids: [string, string]; rowIds: [number, number] }[];
  openMerge?: (rowIds: [number, number]) => void;
  /** The uid switch of the task, when it has one. */
  uidSwitch: { from: string; to: string } | null;
  /** Opens the confirmation of « Switch to the LDAP uid ». */
  confirmUidSwitch?: () => void;
}

const PANEL = '[data-agent-target="task-panel"]';
const MODES = { concurrent: 'concomitant', successive: 'successif', to_review: 'a_revoir' } as const;

/** Main row by default: the most recently confirmed membership, else the first row (as DuplicateQualifyPanel). */
const defaultPrincipal = (rows: QualifyRow[]) =>
  [...rows].filter((r) => r.confirmedOn).sort((a, b) => b.confirmedOn.localeCompare(a.confirmedOn))[0] ?? rows[0];

export function buildTaskPanelSection(deps: TaskPanelSectionDeps): PageSection | null {
  const actions: PageAction[] = [];
  const rows = deps.qualifyRows;
  const labs = rows.map((r) => r.labo || '∅');

  if (deps.qualify && rows.length > 1) {
    const qualify = deps.qualify;
    const params = z.object({
      mode: z.enum(['concurrent', 'successive', 'to_review'])
        .describe('concurrent = both labs at once (the others become secondary); successive = moved (the others ' +
          'become former); to_review = undetermined'),
      main_lab: z.string().max(60).optional().describe(`Lab of the main row; default: the latest confirmed. Rows: ${labs.join(', ')}`),
      end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('successive: end of the former membership (YYYY-MM-DD)'),
    });
    const resolveArgs = (args: z.infer<typeof params>) => {
      const mode = MODES[args.mode];
      if (mode === 'a_revoir') return { mode, main: null };
      if (args.end_date && mode !== 'successif') throw new Error('end_date goes with successive only');
      const main = args.main_lab ? rows[labs.indexOf(resolveOne(labs, args.main_lab, 'lab'))] : defaultPrincipal(rows);
      return { mode, main };
    };
    actions.push(pageAction({
      name: 'qualify_duplicate',
      label: t`Qualify the memberships`,
      description: 'Qualifies the memberships of the open task (one person in several labs), as its buttons, then ' +
        'closes the task. « Left X » or « moved to Y » = successive, with end_date when a date is given; in both ' +
        'labs at once = concurrent. Use it rather than the task list actions while this task is open.',
      kind: 'write',
      params,
      check: (args) => { resolveArgs(args); },
      preview: (args) => {
        const { mode, main } = resolveArgs(args);
        if (!main) return { note: t`The rows are set aside « to review »: no role changes.` };
        const others = mode === 'concomitant' ? 'SECONDAIRE' : 'HISTORIQUE';
        return {
          items: rows.map((r) => `${r.name} — ${r.labo || '∅'} : ${r === main ? t`main row` : others}`),
          ...(args.end_date ? { note: t`End of the former membership: ${args.end_date}` } : {}),
        };
      },
      run: async (args) => {
        const { mode, main } = resolveArgs(args);
        await qualify({ mode, ...(main ? { principalRowId: main.gristRowId } : {}), ...(args.end_date ? { endDate: args.end_date } : {}) });
        return { output: { qualified: args.mode, main_lab: main?.labo ?? null, task_closed: deps.taskId } };
      },
    }));
  }

  if (deps.openMerge && (deps.mergePairs.length || rows.length === 2)) {
    const openMerge = deps.openMerge;
    const pairs = deps.mergePairs.length
      ? deps.mergePairs
      : [{ uids: [rows[0].labo, rows[1].labo] as [string, string], rowIds: [rows[0].gristRowId, rows[1].gristRowId] as [number, number] }];
    actions.push(pageAction({
      name: 'prepare_task_merge',
      label: t`Open the merge assistant`,
      description: 'Opens the merge assistant on two records of the open task (same person entered twice); for the ' +
        'open task, use it rather than prepare_merge_series. The user chooses the values and confirms. ' +
        `Pairs: ${pairs.map((p, i) => `${i + 1} (${p.uids.join(' + ')})`).join(', ')}.`,
      kind: 'prepare',
      params: z.object({ pair: z.number().int().min(1).max(pairs.length).optional() }),
      run: ({ pair }) => {
        const p = pairs[(pair ?? 1) - 1];
        openMerge(p.rowIds);
        return { output: { merging: p.uids } };
      },
    }));
  }

  if (deps.uidSwitch && deps.confirmUidSwitch) {
    const openConfirmation = deps.confirmUidSwitch;
    const { from, to } = deps.uidSwitch;
    actions.push(pageAction({
      name: 'prepare_uid_switch',
      label: t`Switch to the LDAP uid`,
      description: `Opens the confirmation of « Switch to the LDAP uid » (${from} → ${to}): every row of the record ` +
        'moves to the new uid. The user confirms in the panel.',
      kind: 'prepare',
      params: z.object({}),
      run: () => {
        openConfirmation();
        flashHighlight(PANEL);
        return { output: { confirming: { from, to } } };
      },
    }));
  }

  if (!actions.length) return null;
  return {
    id: 'task_panel',
    getContext: () => ({
      task: deps.taskId,
      conclude_with: actions.map((a) => a.name),
      ...(rows.length > 1 ? { rows_to_qualify: rows.map((r) => ({ lab: r.labo || null, confirmed_on: r.confirmedOn || null })) } : {}),
      ...(deps.mergePairs.length ? { merge_pairs: deps.mergePairs.map((p) => p.uids) } : {}),
      ...(deps.uidSwitch ? { uid_switch: deps.uidSwitch } : {}),
    }),
    actions,
  };
}
