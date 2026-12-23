import React from 'react';
import { ClipboardList, GitCompareArrows, History, ListChecks } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import { useCompactHeader } from '../../hooks/useCompactHeader';
import { MergeLogPanel } from './MergeLogPanel';
import { TasksPage } from './TasksPage';
import { ImportConflictsPage } from './ImportConflictsPage';
import { FieldConflictsPage } from './FieldConflictsPage';
import { OffReferencePage } from './OffReferencePage';
import type { OffReferenceSummary } from '../../lib/offReference';
import type { FieldConflict, IdentifierConflict } from '../../lib/fieldConflicts';
import type { ConflictTable } from '../../lib/importConflicts';
import { HelpButton } from '../HelpButton';
import { TODO_TAB_HELP } from '../../lib/helpLinks';
import { TODO_TABS, type TodoTab } from '../../lib/navTabs';
import { usePageAgent, usePageSection } from '../../hooks/usePageAgent';
import { buildTodoAgent, buildTodoTabsSection } from './todoAgent';

type TasksProps = React.ComponentProps<typeof TasksPage>;

interface Props {
  tab: TodoTab;
  onTabChange: (tab: TodoTab) => void;
  tasksOpenCount: number;
  tasks: TasksProps;
  /** Merge log, with restore (MergeLogPanel), opened by the « Merge log » link. */
  merges: { onRestored: () => void; refreshKey: number };
  /** « Tâches » tab available (capability HAS_TASKS: server routes). */
  withTasks: boolean;
  /** Directory-import arbitration tables (`Arbitrage_*`): a section of the « Conflicts » tab when there is one. */
  conflictTables: ConflictTable[];
  onOpenConflictRecord: (record: number, uid: string) => void;
  onConflictsResolved: () => void;
  /** Source conflicts (fields merged by source, PostgreSQL): a section of the « Conflicts » tab when the storage has them. */
  fieldConflicts: { available: boolean; items: FieldConflict[]; identifiers: IdentifierConflict[]; reload: () => Promise<void> };
  /** Off-reference grades and team labels of the list (lib/offReference.ts); null while the structures load. */
  offReference: OffReferenceSummary | null;
}

/**
 * « À traiter » section of the Personnel tab (docs/domaines/taches-doublons.md): what is
 * left to do: the tasks to carry out (TasksPage); the conflicts, in one tab: those of a directory import
 * (ImportConflictsPage, when an `Arbitrage_*` table exists) then the source conflicts (FieldConflictsPage); the
 * off-reference values; and, through a link, the merge log (with restore). The former « Doublons » tab (records
 * sharing a uid_dyna) was dropped on 2026-11-28: a uid is unique on PostgreSQL, a membership added to a person is
 * qualified at once, and what remains to qualify is a task of the rule `appartenance_a_qualifier`. URL
 * `?page=TASKS&tab=<view>`, views and former values in lib/navTabs.ts (todoTabOf); a view not available here opens the
 * first tab available. Admin-only (decision of 2026-09-23).
 */
export const TodoPage: React.FC<Props> = ({ tab: requestedTab, onTabChange, tasksOpenCount, tasks, merges, withTasks, conflictTables, onOpenConflictRecord, onConflictsResolved, fieldConflicts, offReference }) => {
  const withConflicts = withTasks && conflictTables.length > 0;
  const withSources = withTasks && fieldConflicts.available;
  const available = (x: string): boolean => (TODO_TABS as readonly string[]).includes(x)
    && (x === 'fusions' || (x === 'valeurs' && !!offReference)
      || (withTasks && (x === 'taches' || (x === 'conflits' && (withConflicts || withSources)))));
  const tab: TodoTab = available(requestedTab) ? requestedTab : withTasks ? 'taches' : 'fusions';
  // One import source ⇒ named in its section (« Directory conflicts Centrale »); several ⇒ chosen in the section.
  const conflictSource = conflictTables.length === 1 ? conflictTables[0].source : '';
  const conflictsOpen = conflictTables.reduce((n, x) => n + x.open, 0)
    + (withSources ? fieldConflicts.items.length + fieldConflicts.identifiers.length : 0);
  const { t } = useLingui();
  const { compact, onScrollCapture } = useCompactHeader();
  // The assistant: on « Tasks » the list is the screen (TasksPage) and the tabs a section; elsewhere this page is.
  const agentTabs = TODO_TABS.filter(available).map((key) => ({
    key,
    label: key === 'taches' ? t`Tasks` : key === 'conflits' ? t`Conflicts` : key === 'valeurs' ? t`Off-reference values` : t`Merge log`,
    count: key === 'taches' ? tasksOpenCount : key === 'conflits' ? conflictsOpen : key === 'valeurs' ? offReference?.records : undefined,
  }));
  const tabsDeps = { tabs: agentTabs, current: tab, open: onTabChange };
  usePageAgent(tab === 'taches' ? null : buildTodoAgent({ ...tabsDeps, offReference }));
  usePageSection(tab === 'taches' ? buildTodoTabsSection(tabsDeps) : null);
  const tabCls = (active: boolean) =>
    `inline-flex items-center gap-2 h-10 px-4 rounded-full font-disp text-[13px] font-semibold transition-colors ${active ? 'bg-accent border border-accent-strong text-ink' : 'bg-white/70 dark:bg-white/10 border border-white/80 dark:border-white/15 text-muted-foreground hover:bg-white dark:hover:bg-white/15'}`;
  const sectionTitleCls = 'px-4 md:px-7 pt-2 font-disp text-[19px] font-bold text-foreground';
  // On the active (yellow) tab the red counter is unreadable in dark mode: ink on a darker yellow instead
  const counter = (n: number, active: boolean) => n > 0 && <span className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold ${active ? 'bg-ink/10 text-ink' : 'bg-destructive/15 text-destructive'}`}>{n}</span>;
  return (
    <div className="flex flex-col h-full" onScrollCapture={onScrollCapture}>
      <header className="page-header px-4 md:px-7 pt-6 pb-2" data-compact={compact || undefined}>
        <div className="page-header-top flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <ClipboardList className="page-header-icon w-7 h-7 text-destructive" />
            <div>
              <h1 className="font-disp text-3xl md:text-[38px] font-bold tracking-tight text-foreground leading-none"><Trans>To process</Trans></h1>
              <p className="page-header-sub text-[15px] text-muted-foreground mt-1.5">
                {tab === 'fusions'
                  ? <Trans>Merges and deletions of records carried out in Druid — each one can be restored</Trans>
                  : tab === 'taches'
                    ? <Trans>Corrections to carry out outside Druid (IdRef, ORCID, HAL, OpenAlex, Scopus, HR) — who does what, and where it stands</Trans>
                    : tab === 'valeurs'
                      ? <Trans>Grades outside the typology and team labels naming no declared team — they are shown in italics in the filters</Trans>
                      : <Trans>Values of an imported directory or of a source that differ from Druid — choose which one to keep</Trans>}
              </p>
            </div>
            <HelpButton path={TODO_TAB_HELP[tab]} />
          </div>
          <button type="button" onClick={() => onTabChange('fusions')} aria-pressed={tab === 'fusions'}
            className={`inline-flex items-center gap-1.5 text-[13px] font-semibold underline-offset-2 hover:underline ${tab === 'fusions' ? 'text-foreground underline' : 'text-muted-foreground'}`}
            title={t`Merges and deletions carried out, to restore if needed`}>
            <History className="w-4 h-4" /> <Trans>Merge log</Trans>
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {withTasks && (
            <>
              <button onClick={() => onTabChange('taches')} className={tabCls(tab === 'taches')} aria-pressed={tab === 'taches'} title={t`Tasks to carry out outside Druid`}>
                <ClipboardList className="w-4 h-4" /> <Trans>Tasks</Trans> {counter(tasksOpenCount, tab === 'taches')}
              </button>
              {(withConflicts || withSources) && (
                <button onClick={() => onTabChange('conflits')} className={tabCls(tab === 'conflits')} aria-pressed={tab === 'conflits'} title={t`Conflicts left by a directory import, and manual corrections contradicted by a source since`}>
                  <GitCompareArrows className="w-4 h-4" /> <Trans>Conflicts</Trans> {counter(conflictsOpen, tab === 'conflits')}
                </button>
              )}
            </>
          )}
          {offReference && (
            <button onClick={() => onTabChange('valeurs')} className={tabCls(tab === 'valeurs')} aria-pressed={tab === 'valeurs'} title={t`Records whose grade or team is outside the reference`}>
              <ListChecks className="w-4 h-4" /> <Trans>Off-reference values</Trans> {counter(offReference.records, tab === 'valeurs')}
            </button>
          )}
        </div>
      </header>
      {tab === 'fusions'
        ? <div className="flex-1 overflow-auto px-4 md:px-7 pb-6" data-page-scroll><MergeLogPanel defaultOpen onRestored={merges.onRestored} refreshKey={merges.refreshKey} /></div>
        : tab === 'taches' ? <TasksPage {...tasks} />
          : tab === 'valeurs' && offReference ? <OffReferencePage summary={offReference} />
          : (
            <div className="flex-1 overflow-auto pb-6 space-y-8" data-page-scroll>
              {withConflicts && (
                <section>
                  <h2 className={sectionTitleCls}>{conflictSource ? t`Directory conflicts ${conflictSource}` : t`Directory conflicts`}</h2>
                  <ImportConflictsPage tables={conflictTables} onResolved={onConflictsResolved} />
                </section>
              )}
              {withSources && (
                <section>
                  <h2 className={sectionTitleCls}><Trans>Source conflicts</Trans></h2>
                  <FieldConflictsPage items={fieldConflicts.items} identifiers={fieldConflicts.identifiers} onReload={fieldConflicts.reload} onOpenResearcher={onOpenConflictRecord} onResolved={onConflictsResolved} />
                </section>
              )}
            </div>
          )}
    </div>
  );
};
