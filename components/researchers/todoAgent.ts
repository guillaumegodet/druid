/**
 * @file todoAgent.ts
 * @description The « To process » page as seen by the assistant (lib/pageAgent.ts): its tabs (`set_todo_tab`), the
 * summary of the off-reference values, and the merge log with « Restore » (`prepare_restore_merge` opens the same
 * confirmation as the button). The « Tasks » tab is a screen of its own (tasksAgent.ts): there the tabs are a section;
 * on the other tabs TodoPage connects this screen. The conflicts of the « Conflicts » tab are sections of their own
 * (conflictsAgent.ts).
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { pageAction, type PageAction, type PageAgent, type PageSection } from '../../lib/pageAgent';
import { tabAction } from '../../lib/pageKits/listActions';
import { findByName } from '../../lib/globalPageActions';
import type { MergeLogEntry } from '../../lib/gristService';
import type { OffReferenceSummary } from '../../lib/offReference';
import type { TodoTab } from '../../lib/navTabs';

export interface TodoTabsDeps {
  /** Tabs shown, with their counter. */
  tabs: { key: TodoTab; label: string; count?: number }[];
  current: TodoTab;
  open: (tab: TodoTab) => void;
}

export interface TodoAgentDeps extends TodoTabsDeps {
  /** Summary of the « Off-reference values » tab, when it is open. */
  offReference?: OffReferenceSummary | null;
}

const TOP = 10;

function setTabAction(deps: TodoTabsDeps): PageAction | null {
  return tabAction({
    name: 'set_todo_tab',
    label: t`Open a tab of « To process »`,
    what: '« To process » (tasks, conflicts, off-reference values, merge log)',
    tabs: deps.tabs.map(({ key, label }) => ({ key, label })),
    current: () => deps.current,
    open: deps.open,
  });
}

const tabsContext = (deps: TodoTabsDeps) => ({
  tab: deps.current,
  tabs: deps.tabs.map(({ key, count }) => (count === undefined ? { tab: key } : { tab: key, count })),
});

/** The tabs while the « Tasks » tab is shown (its list is the screen). Null when it is the only tab. */
export function buildTodoTabsSection(deps: TodoTabsDeps): PageSection | null {
  const action = deps.tabs.length > 1 ? setTabAction(deps) : null;
  return action ? { id: 'todo_tabs', getContext: () => tabsContext(deps), actions: [action] } : null;
}

/** « To process » on the conflicts, off-reference values and merge log tabs. */
export function buildTodoAgent(deps: TodoAgentDeps): PageAgent {
  const action = setTabAction(deps);
  const off = deps.current === 'valeurs' ? deps.offReference : null;
  return {
    id: 'todo',
    title: t`To process`,
    getContext: () => ({
      ...tabsContext(deps),
      ...(off ? {
        off_reference: {
          records: off.records,
          grades: off.grades.slice(0, TOP),
          teams: off.teams.slice(0, TOP),
          labs_without_teams: off.labsWithoutTeams.slice(0, TOP).map((x) => ({ lab: x.lab, labels: x.labels, records: x.count })),
        },
      } : {}),
    }),
    actions: action ? [action] : [],
    suggestions: deps.current === 'fusions'
      ? [t`Which records were merged this week?`]
      : deps.current === 'valeurs' ? [t`Which grades are outside the typology?`] : [t`How many conflicts are left?`],
  };
}

export interface MergeLogSectionDeps {
  /** Entries of the log (null while loading). */
  entries: MergeLogEntry[] | null;
  /** Opens the confirmation of « Restore » for an entry, as its button does. */
  restore: (entry: MergeLogEntry) => void;
}

const MAX_ENTRIES = 20;

const entryOf = (e: MergeLogEntry) => ({
  id: e.id,
  name: e.Nom,
  uid: e.uid_dyna,
  ...(e.deleted ? { deleted: `G-${e.dropped_rowid}` } : { merged: `G-${e.dropped_rowid} → G-${e.kept_rowid}` }),
  date: e.date ? String(e.date).slice(0, 10) : null,
  by: e.auteur,
  ...(e.restaure ? { restored: `G-${e.restored_rowid}` } : {}),
});

/** The merge log: its latest entries, and « Restore » (the user confirms in the dialog). */
export function buildMergeLogSection(deps: MergeLogSectionDeps): PageSection {
  const entries = deps.entries ?? [];
  return {
    id: 'merge_log',
    getContext: () => (deps.entries === null
      ? { loading: true }
      : { entries: entries.length, latest: entries.slice(0, MAX_ENTRIES).map(entryOf) }),
    actions: [
      pageAction({
        name: 'prepare_restore_merge',
        label: t`Restore a merge`,
        description: 'Opens the confirmation of « Restore » for an entry of the merge log (by id, or by name): the ' +
          'absorbed or deleted record comes back. The user confirms in the dialog.',
        kind: 'prepare',
        params: z.object({
          entry: z.union([z.number().int(), z.string().min(2).max(100)]).describe('Entry id, or the name of the person'),
        }),
        run: ({ entry }) => {
          const open = entries.filter((e) => !e.restaure);
          const found = typeof entry === 'number'
            ? entries.filter((e) => e.id === entry)
            : findByName(open, entry, (e) => [e.Nom || '', e.uid_dyna || '']);
          if (found.length === 0) throw new Error(`no entry of the log matches « ${entry} »`);
          if (found.length > 1) throw new Error(`several entries match: ${found.slice(0, 8).map((e) => `${e.id} (${e.Nom}, ${String(e.date).slice(0, 10)})`).join(', ')} — ask which one`);
          if (found[0].restaure) throw new Error('this entry was already restored');
          deps.restore(found[0]);
          return { output: { confirming: entryOf(found[0]) } };
        },
      }),
    ],
  };
}
