import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, RotateCw, Plus, ExternalLink, User, ChevronDown, ChevronRight, MessageSquare, AlertTriangle, Mail, Copy, Check, Radar, GitMerge, ArrowRightLeft, CalendarCheck, SlidersHorizontal, Wrench, X } from 'lucide-react';
import { Plural, Trans, useLingui } from '@lingui/react/macro';
import type { Researcher, Structure } from '../../types';
import {
  TASK_TYPES, TASK_BASES, CANAL_LABELS, STATUS_LABELS, PRIORITY_LABELS, EVENT_ACTION_LABELS,
  isTaskType, isOpenStatus, isHandedOver, nextStatuses, mergePairsOf, mergeSeriesOf, uidSwitchOf, TasksApi, BATCH_DEPARTURE_TYPES, NO_TASK_LAB, taskLabKey, taskLabOptions,
  type Task, type TaskEvent, type TaskStatus, type TaskCanal, type TaskBase, type TaskEventAction,
} from '../../lib/tasks';
import type { TasksState } from '../../hooks/useTasks';
import { apiErrorText } from '../../lib/apiErrors';
import { translateApiError } from '../../lib/apiErrors';
import { buildTaskEmail, hasTaskEmail, mailtoUrl } from '../../lib/taskEmailTemplates';
import { copyToClipboard } from '../../lib/clipboard';
import { getUserInfo } from '../../lib/auth';
import { PixelBtn } from './alignAtoms';
import { GristService } from '../../lib/gristService';
import { BulkDepartureModal } from './BulkDepartureModal';
import { DuplicateQualifyPanel, type QualifyMode } from './DuplicateQualifyPanel';
import { TaskFollowUpActions } from './TaskFollowUpActions';
import { taskActionOf } from '../../lib/followUpActions';
import { AssigneeSelect } from './AssigneeSelect';
import { useDismiss } from '../../hooks/useDismiss';
import { SHORT_DATE_TIME, fmtAge, fmtDateTime } from '../../lib/format';
import { TASK_GUIDANCE, familyLabel } from '../../lib/followUp';
import { familyOfTaskType, type TaskFamily } from '../../lib/followUpFamilies';
import { TASK_FAMILY_URL_KEY, TASK_LAB_URL_KEY, isTaskFamily, readUrlKey, writeUrlKey } from '../../lib/followUpView';
import {
  DEFAULT_TASK_FILTERS, SEGMENTED_STATUS_VIEWS, STATUS_VIEWS, activeMoreFilters, familyCounts, filterTasks, otherOpenTasksOf, statusViewCounts, taskClue, taskHeadline, typeCounts, withoutMoreFilter,
  type MoreFilterKey, type TaskListFilters, type TaskStatusView,
} from '../../lib/taskFilters';

interface Props {
  state: TasksState;
  researchers: Researcher[];
  /** Current Keycloak username (« mine » filter). */
  me: string;
  onNewTask: () => void;
  /** Opens the Druid record of the task's researcher (Grist row id, then uid fallback). */
  onOpenResearcher: (task: Task) => void;
  /** Opens the merge assistant on two Annuaire rows (« shared identifiers » tasks). */
  onMerge?: (rowIds: [number, number]) => void;
  /** Called once a record has switched to its LDAP uid (reload of the researchers). */
  onUidSwitched?: () => void;
  /** Opens the merge assistant on each pair in turn (open « same person » duplicates, lib/tasks.ts mergeSeriesOf). */
  onMergeSeries?: (pairs: [number, number][]) => void;
  /** After records were saved from this tab (departures reported in batch): reload of the researchers. */
  onResearchersChanged?: () => void;
  /** Qualifies the rows of a person (« affiliations to qualify » task): main row, concurrent or successive. */
  onQualify?: QualifyHandler;
  /** View of a correspondent of « Mon suivi » (docs/domaines/taches-doublons.md): the tasks of its labs only, without
   * the columns and tools of the central team (base, channel, assignment, detection, creation, batches). */
  light?: boolean;
  /** Structures: the teams a new arrival is attached to (« Mon suivi »). */
  structures?: Structure[];
}

type QualifyHandler = (args: { rowIds: number[]; principalRowId?: number; mode: QualifyMode; endDate?: string }) => Promise<void>;
/** Rows of a person to qualify: one loaded record per unqualified directory row (lib/directory/people.ts groupQualifiedRows). */
type QualifyRow = { gristRowId: number; name: string; labo: string; confirmedOn: string };

const STATUS_TONE: Record<TaskStatus, string> = {
  a_faire: 'bg-[rgba(231,111,154,.2)] text-[#b23b3b] dark:text-[#f08c8c]',
  en_cours: 'bg-[rgba(224,158,42,.25)] text-[#9a6a12] dark:text-[#f0c266]',
  en_attente: 'bg-white/70 dark:bg-white/10 text-ink dark:text-[#f5f2ea] border border-ink/10 dark:border-white/10',
  fait: 'bg-[rgba(31,122,77,.15)] text-[#1f7a4d] dark:text-[#5fd39a]',
  abandonnee: 'bg-ink/5 dark:bg-white/5 text-muted dark:text-[#8f897c]',
  resolue_auto: 'bg-[rgba(31,122,77,.15)] text-[#1f7a4d] dark:text-[#5fd39a]',
};


/** « À traiter › Tâches » tab (docs/domaines/taches-doublons.md): filters, table, inline detail
 * with the event log and the workflow actions. Statuses come from lib/tasks (same table as the
 * server: a forbidden transition is refused there too). */
export const TasksPage: React.FC<Props> = ({ state, researchers, me, onNewTask, onOpenResearcher, onMerge, onUidSwitched, onMergeSeries, onResearchersChanged, onQualify, light = false, structures = [] }) => {
  const { t, i18n } = useLingui();
  const { tasks, loading, error, reload, transition, patch, handOver } = state;
  // Status view: the segmented control (to do, on hold, closed), or « open » / « all » under « More filters ».
  const [statusView, setStatusView] = useState<TaskStatusView>('todo');
  const [baseFilter, setBaseFilter] = useState<'' | TaskBase>('');
  const [canalFilter, setCanalFilter] = useState<'' | TaskCanal>('');
  const [typeFilter, setTypeFilter] = useState('');
  // Lab filter, kept in the URL (?taskLab=) so that a link to one lab's tasks can be shared. Not the `lab`
  // key of the People filters: URL keys survive navigation, the People lab would filter the tasks too.
  const [labFilter, setLabFilterState] = useState(() => readUrlKey(TASK_LAB_URL_KEY));
  const setLabFilter = (lab: string) => { setLabFilterState(lab); writeUrlKey(TASK_LAB_URL_KEY, lab); };
  // Family of « Mon suivi » (?taskFamily=, set by the cards of the page): the tasks one card counts.
  const [familyFilter, setFamilyFilterState] = useState<TaskFamily | ''>(() => {
    const f = readUrlKey(TASK_FAMILY_URL_KEY);
    return isTaskFamily(f) ? f : '';
  });
  // The type filter lives within a family: changing the family clears it.
  const setFamilyFilter = (family: TaskFamily | '') => { setFamilyFilterState(family); writeUrlKey(TASK_FAMILY_URL_KEY, family); setTypeFilter(''); };
  const [bulkDepartures, setBulkDepartures] = useState<Task[] | null>(null);
  const [mine, setMine] = useState(false);
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  // Popover open in the toolbar: « More filters » or « Tools ».
  const [popover, setPopover] = useState<'filters' | 'tools' | null>(null);
  const togglePopover = (which: 'filters' | 'tools') => setPopover((p) => (p === which ? null : which));
  // Detection rules run (lot 5): trigger + polling, then reload of the list.
  const [detect, setDetect] = useState<{ running: boolean; created?: number; resolved?: number; reopened?: number; verified?: number; error?: string } | null>(null);
  const [detectError, setDetectError] = useState('');
  const runDetection = async () => {
    setDetectError('');
    setDetect({ running: true });
    try {
      const trig = await fetch('/api/tasks/detect/trigger');
      if (!trig.ok && trig.status !== 409) {
        const d = await trig.json().catch(() => ({}));
        throw new Error(translateApiError(String(d.error || '')) || t`Detection trigger failed: ${trig.status}`);
      }
      for (;;) {
        await new Promise((r) => setTimeout(r, 2000));
        const pr = await fetch('/api/tasks/detect/progress', { cache: 'no-store' });
        const p = await pr.json().catch(() => ({ running: false }));
        setDetect(p);
        if (p.error) throw new Error(translateApiError(String(p.error)));
        if (!p.running) break;
      }
      await reload();
    } catch (e) {
      setDetect((prev) => (prev ? { ...prev, running: false } : prev));
      setDetectError(apiErrorText(e) || t`Error during the detection`);
    }
  };

  const filters: TaskListFilters = useMemo(() => ({
    status: statusView, lab: labFilter, family: familyFilter, base: baseFilter, canal: canalFilter, type: typeFilter, mine, query,
  }), [statusView, labFilter, familyFilter, baseFilter, canalFilter, typeFilter, mine, query]);
  /** Puts back a criterion of « More filters » (the cross of its pill, or « Clear »). */
  const applyMoreFilters = (next: TaskListFilters) => {
    setStatusView(next.status); setBaseFilter(next.base); setCanalFilter(next.canal); setTypeFilter(next.type); setMine(next.mine);
  };
  /** Open tasks of the selected lab and family: the base of the batch actions. */
  const labTasks = useMemo(() => (tasks ?? []).filter((x) => isOpenStatus(x.statut)
    && (!labFilter || taskLabKey(x.labo) === labFilter) && (!familyFilter || familyOfTaskType(x.type) === familyFilter)), [tasks, labFilter, familyFilter]);
  const families = useMemo(() => familyCounts(tasks ?? [], filters), [tasks, filters]);
  const typeOptions = useMemo(() => typeCounts(tasks ?? [], filters), [tasks, filters]);
  const viewCounts = useMemo(() => statusViewCounts(tasks ?? [], filters), [tasks, filters]);
  const labOptions = useMemo(() => {
    const opts = taskLabOptions(tasks ?? []);
    return labFilter && !opts.some((o) => o.lab === labFilter) ? [...opts, { lab: labFilter, open: 0 }] : opts;
  }, [tasks, labFilter]);
  const rows = useMemo(() => filterTasks(tasks ?? [], filters, me), [tasks, filters, me]);
  const otherOpen = useMemo(() => otherOpenTasksOf(tasks ?? []), [tasks]);
  // The status of a row is said only when the view mixes statuses (closed, open, all).
  const showStatus = statusView !== 'todo' && statusView !== 'waiting';
  // « More filters » is for the central team: a correspondent has the lab, the families and the search.
  const moreFilters = light ? [] : activeMoreFilters(filters);

  /** Directory record of a task (Grist row id first, uid_dyna fallback) — email, identifiers. */
  const resolveResearcher = (x: Task): Researcher | undefined =>
    (x.chercheur ? researchers.find((r) => r.gristRowId === x.chercheur) : undefined)
    || (x.uid_dyna ? researchers.find((r) => r.uid === x.uid_dyna) : undefined);
  const rowIdOfUid = (uid: string): number | undefined => researchers.find((r) => r.uid === uid)?.gristRowId;
  const qualifyRowsOf = (x: Task): QualifyRow[] => {
    if (x.type !== 'annuaire_appartenance_a_qualifier' || !x.uid_dyna) return [];
    const uid = x.uid_dyna.toLowerCase();
    return researchers.filter((r) => r.gristRowId && String(r.uid || '').toLowerCase() === uid).map((r) => ({
      gristRowId: r.gristRowId!, name: `${r.lastName.toUpperCase()} ${r.firstName}`.trim(),
      labo: r.affiliations?.[0]?.structureName || '', confirmedOn: r.affiliations?.[0]?.confirmation?.date || '',
    }));
  };

  const typeLabel = (type: string) => (isTaskType(type) ? i18n._(TASK_TYPES[type].label) : type);
  const batchDepartures = useMemo(() => labTasks.filter((x) => BATCH_DEPARTURE_TYPES.has(x.type)), [labTasks]);
  const mergeSeries = useMemo(() => (onMergeSeries ? mergeSeriesOf(labTasks, rowIdOfUid) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rowIdOfUid only reads researchers
    [labTasks, researchers, onMergeSeries]);
  const canBatchDepartures = !light && !!onResearchersChanged && batchDepartures.length > 0;
  const canMergeSeries = !light && !!onMergeSeries && mergeSeries.length > 0;

  const selectCls = 'input-soft !h-9 !py-1 text-[13px] w-auto';
  const statusViewLabel = (v: TaskStatusView): string => (v === 'todo' ? i18n._(STATUS_LABELS.a_faire)
    : v === 'waiting' ? i18n._(STATUS_LABELS.en_attente) : v === 'closed' ? t({ message: 'Closed', context: 'tasks' }) : v === 'open' ? t`Open (to do and waiting)` : t`All statuses`);
  const moreFilterLabel = (key: MoreFilterKey): string => {
    if (key === 'status') return statusViewLabel(statusView);
    if (key === 'base') return t`Base: ${baseFilter}`;
    if (key === 'canal') return canalFilter in CANAL_LABELS ? i18n._(CANAL_LABELS[canalFilter as TaskCanal]) : canalFilter;
    if (key === 'type') return typeLabel(typeFilter);
    return t`Mine`;
  };
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* The filters scroll with the list: kept above the scrolling area, they left the tasks only the lower half of
          a laptop screen. The page banner shrinks as soon as the list scrolls (useCompactHeader in TodoPage). */}
      <div className="flex-1 overflow-auto px-4 md:px-7 pb-6 space-y-4" data-page-scroll>
      <div className="pt-2 flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t`Status`} className="inline-flex p-1 rounded-full bg-ink/5 dark:bg-white/10">
          {SEGMENTED_STATUS_VIEWS.map((v) => (
            <button key={v} type="button" aria-pressed={statusView === v} onClick={() => setStatusView(v)}
              className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full font-disp text-[13px] font-semibold transition-colors ${statusView === v ? 'bg-white dark:bg-white/15 shadow-soft text-ink dark:text-[#f5f2ea]' : 'text-muted dark:text-[#8f897c] hover:text-ink dark:hover:text-[#f5f2ea]'}`}>
              {statusViewLabel(v)}
              {v !== 'closed' && <span className={`font-bold ${v === 'todo' && viewCounts.todo > 0 ? 'text-[#b23b3b] dark:text-[#f08c8c]' : 'text-muted dark:text-[#8f897c]'}`}>{viewCounts[v]}</span>}
            </button>
          ))}
        </div>
        <select value={labFilter} onChange={(e) => setLabFilter(e.target.value)} className={`${selectCls} max-w-[14rem]`} aria-label={t`Lab`}>
          <option value="">{t`All labs`}</option>
          {labOptions.map(({ lab, open }) => (
            <option key={lab} value={lab}>{lab === NO_TASK_LAB ? t`No lab` : lab} ({open})</option>
          ))}
        </select>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t`Search (title, name, lab…)`} aria-label={t`Search`} className="input-soft !h-9 !py-1 text-[13px] w-56" />
        <div className="flex-1" />
        {light ? (
          <PixelBtn onClick={reload} disabled={loading} title={t`Re-reads the task list`}>
            {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <RotateCw className="w-4 h-4" />} <Trans>Refresh</Trans>
          </PixelBtn>
        ) : (
          <>
            <ToolbarPopover open={popover === 'tools'} onToggle={() => togglePopover('tools')} onClose={() => setPopover(null)} align="right"
              buttonClass={toolbarBtnCls} label={<>{detect?.running ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Wrench className="w-4 h-4" />} <Trans>Tools</Trans> <ChevronDown className="w-4 h-4" /></>}>
              <div className="w-80">
                <button type="button" className={menuItemCls} disabled={loading} onClick={() => { setPopover(null); void reload(); }}>
                  {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <RotateCw className="w-4 h-4" />} <Trans>Refresh</Trans>
                </button>
                <button type="button" className={menuItemCls} disabled={!!detect?.running} onClick={() => { setPopover(null); void runDetection(); }}
                  title={t`Runs the detection rules (two ORCID / IdHAL / Scopus profiles, LDAP departures with an open IdRef affiliation) from the alignment caches; situations gone since the last run are closed automatically`}>
                  {detect?.running ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Radar className="w-4 h-4" />}
                  {detect?.running ? t`Detecting…` : t`Run detection`}
                </button>
                {canBatchDepartures && (
                  <button type="button" className={menuItemCls} onClick={() => { setPopover(null); setBulkDepartures(batchDepartures); }}
                    title={t`Reports the end of employment proposed by the career path on the confirmed or declared departures, after review`}>
                    <CalendarCheck className="w-4 h-4" /> <Trans>Departures in batch ({batchDepartures.length})</Trans>
                  </button>
                )}
                {canMergeSeries && (
                  <button type="button" className={menuItemCls} onClick={() => { setPopover(null); onMergeSeries!(mergeSeries); }}
                    title={t`Opens the merge assistant on each « same person » duplicate in turn: every merge is still reviewed and confirmed`}>
                    <GitMerge className="w-4 h-4" /> <Trans>Merge in series ({mergeSeries.length})</Trans>
                  </button>
                )}
              </div>
            </ToolbarPopover>
            <PixelBtn onClick={onNewTask} tone="bg-ink text-white hover:bg-black dark:bg-accent dark:text-ink dark:hover:bg-accent-strong">
              <Plus className="w-4 h-4" /> <Trans>New task</Trans>
            </PixelBtn>
          </>
        )}
      </div>
      <div role="group" aria-label={t`Family`} className="flex flex-wrap items-center gap-1.5">
        <button type="button" aria-pressed={!familyFilter} onClick={() => setFamilyFilter('')} className={familyPillCls(!familyFilter)}>
          <Trans>All families</Trans> <span className="font-bold opacity-70">{families.reduce((n, [, c]) => n + c, 0)}</span>
        </button>
        {families.map(([family, n]) => (
          <button key={family} type="button" aria-pressed={familyFilter === family} onClick={() => setFamilyFilter(familyFilter === family ? '' : family)} className={familyPillCls(familyFilter === family)}>
            {familyLabel(family)} <span className="font-bold opacity-70">{n}</span>
          </button>
        ))}
        {!light && (
          <ToolbarPopover open={popover === 'filters'} onToggle={() => togglePopover('filters')} onClose={() => setPopover(null)} align="left"
            buttonClass={familyPillCls(false)} label={<><SlidersHorizontal className="w-3.5 h-3.5" /> <Trans>More filters</Trans>{moreFilters.length > 0 && <span className="font-bold">· {moreFilters.length}</span>}</>}>
            <div className="w-72 p-1.5 space-y-2.5 text-[13px]">
              <label className="flex flex-col gap-1 font-semibold text-ink dark:text-[#f5f2ea]"><Trans>Status</Trans>
                <select value={statusView} onChange={(e) => setStatusView(e.target.value as TaskStatusView)} className={selectCls}>
                  {STATUS_VIEWS.map((v) => <option key={v} value={v}>{statusViewLabel(v)}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1 font-semibold text-ink dark:text-[#f5f2ea]"><Trans>Base</Trans>
                <select value={baseFilter} onChange={(e) => setBaseFilter(e.target.value as '' | TaskBase)} className={selectCls}>
                  <option value="">{t`All bases`}</option>
                  {TASK_BASES.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1 font-semibold text-ink dark:text-[#f5f2ea]"><Trans>Channel</Trans>
                <select value={canalFilter} onChange={(e) => setCanalFilter(e.target.value as '' | TaskCanal)} className={selectCls}>
                  <option value="">{t`All channels`}</option>
                  {(Object.keys(CANAL_LABELS) as TaskCanal[]).map((c) => <option key={c} value={c}>{i18n._(CANAL_LABELS[c])}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1 font-semibold text-ink dark:text-[#f5f2ea]"><Trans>Task type</Trans>
                {familyFilter ? (
                  <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className={selectCls}>
                    <option value="">{t`All types`}</option>
                    {typeOptions.map(([type, n]) => <option key={type} value={type}>{typeLabel(type)} ({n})</option>)}
                  </select>
                ) : <span className="text-[12px] font-normal text-muted dark:text-[#8f897c]"><Trans>Choose a family first.</Trans></span>}
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold text-ink dark:text-[#f5f2ea] cursor-pointer">
                <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> <Trans>Mine</Trans>
              </label>
            </div>
          </ToolbarPopover>
        )}
      </div>
      {moreFilters.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
          {moreFilters.map((key) => (
            <span key={key} className="inline-flex items-center gap-1 h-7 pl-2.5 pr-1 rounded-full bg-ink/10 dark:bg-white/10 font-semibold text-ink dark:text-[#f5f2ea]">
              {moreFilterLabel(key)}
              <button type="button" onClick={() => applyMoreFilters(withoutMoreFilter(filters, key))} aria-label={t`Remove the filter ${moreFilterLabel(key)}`}
                className="inline-flex items-center justify-center w-5 h-5 rounded-full hover:bg-ink/10 dark:hover:bg-white/15"><X className="w-3 h-3" /></button>
            </span>
          ))}
          <button type="button" onClick={() => applyMoreFilters({ ...DEFAULT_TASK_FILTERS, lab: labFilter, family: familyFilter, query })}
            className="px-1.5 font-semibold text-muted dark:text-[#8f897c] underline underline-offset-2 hover:text-ink dark:hover:text-[#f5f2ea]"><Trans>Clear the filters</Trans></button>
        </div>
      )}
      {familyFilter === 'departures' && canBatchDepartures && (
        <div className={batchBannerCls}>
          <span>{t`Departures confirmed by several sources or declared in ORCID: ${batchDepartures.length}. The date is proposed from the career path.`}</span>
          <span className="flex-1" />
          <PixelBtn onClick={() => setBulkDepartures(batchDepartures)} tone="bg-ink text-white hover:bg-black dark:bg-accent dark:text-ink dark:hover:bg-accent-strong">
            <CalendarCheck className="w-4 h-4" /> <Trans>Departures in batch ({batchDepartures.length})</Trans>
          </PixelBtn>
        </div>
      )}
      {familyFilter === 'central' && canMergeSeries && (
        <div className={batchBannerCls}>
          <span>{t`Duplicates of the same person: ${mergeSeries.length}. The merge assistant opens on each pair in turn, every merge is reviewed and confirmed.`}</span>
          <span className="flex-1" />
          <PixelBtn onClick={() => onMergeSeries!(mergeSeries)} tone="bg-ink text-white hover:bg-black dark:bg-accent dark:text-ink dark:hover:bg-accent-strong">
            <GitMerge className="w-4 h-4" /> <Trans>Merge in series ({mergeSeries.length})</Trans>
          </PixelBtn>
        </div>
      )}
      {(detectError || (detect && !detect.running && !detect.error)) && (
        <p className={`text-[12px] font-semibold ${detectError ? 'text-[#b23b3b] dark:text-[#f08c8c]' : 'text-muted dark:text-[#8f897c]'}`}>
          {detectError || t`Detection done: ${detect?.created ?? 0} created, ${detect?.verified ?? 0} verified, ${detect?.resolved ?? 0} resolved automatically, ${detect?.reopened ?? 0} reopened`}
        </p>
      )}

        {error && <p className="text-[13px] font-semibold text-[#b23b3b] dark:text-[#f08c8c]">{error}</p>}
        {!tasks ? (
          <div className="flex flex-col items-center justify-center py-24 text-muted-faint gap-3">
            <RefreshCw className="w-8 h-8 animate-spin" />
            <p className="text-[13px] font-semibold text-muted dark:text-[#8f897c]">{t`Loading the tasks…`}</p>
          </div>
        ) : (
          <>
            {rows.length === 0 ? (
              <p className="text-[13px] text-muted dark:text-[#8f897c] py-8 text-center"><Trans>No task matches these filters.</Trans></p>
            ) : (
              <div className="rounded-2xl border border-ink/10 dark:border-white/10 overflow-hidden bg-white/40 dark:bg-white/[.04]">
                <table className="w-full text-[13px]">
                  <thead className="text-[11px] uppercase tracking-wide text-muted-lighter dark:text-[#8f897c] bg-white/60 dark:bg-white/5">
                    <tr>
                      <th className="text-left px-3 py-2 w-6" />
                      <th className="text-left px-3 py-2"><Trans>Task</Trans></th>
                      <th className="text-left px-3 py-2 w-[26%]"><Trans>Person</Trans></th>
                      <th className="text-left px-3 py-2 w-24"><Trans context="tasks">Since</Trans></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((x) => {
                      const others = otherOpen.get(x.id) ?? 0;
                      const clue = light && isTaskType(x.type) && TASK_GUIDANCE[x.type] ? i18n._(TASK_GUIDANCE[x.type]!.why) : taskClue(x) || typeLabel(x.type);
                      return (
                      <React.Fragment key={x.id}>
                        <tr onClick={() => setOpenId(openId === x.id ? null : x.id)} className="border-t border-ink/5 dark:border-white/5 cursor-pointer hover:bg-white/60 dark:hover:bg-white/5">
                          <td className="px-3 py-2.5 align-top text-muted-light">{openId === x.id ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}</td>
                          <td className="px-3 py-2.5 align-top min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="font-semibold text-ink dark:text-[#f5f2ea]">{taskHeadline(x)}</span>
                              {showStatus && <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap ${STATUS_TONE[x.statut]}`}>{i18n._(STATUS_LABELS[x.statut])}</span>}
                              {!light && isHandedOver(x) && isOpenStatus(x.statut) && <span className="px-1.5 py-0.5 rounded-full bg-ink/10 dark:bg-white/10 text-[11px] text-ink dark:text-[#f5f2ea] font-bold" title={t`The lab did not know: the task waits for the central team`}><Trans>sent back by the lab</Trans></span>}
                            </div>
                            <div className="mt-0.5 text-[12px] text-muted dark:text-[#8f897c] line-clamp-1" title={clue}>{clue}</div>
                            {others > 0 && (
                              <div className="mt-0.5 text-[11px] font-semibold text-muted dark:text-[#8f897c]">
                                <Plural value={others} one="+ # other task on this record" other="+ # other tasks on this record" />
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            {x.chercheur || x.uid_dyna ? (
                              <button type="button" onClick={(e) => { e.stopPropagation(); onOpenResearcher(x); }} className="inline-flex items-center gap-1 text-left font-semibold text-ink dark:text-[#f5f2ea] hover:underline">
                                <User className="w-3.5 h-3.5 shrink-0" /> {x.nom || x.uid_dyna}
                              </button>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#9a6a12] dark:text-[#f0c266]" title={t`No Directory record linked to this task`}>
                                <AlertTriangle className="w-3.5 h-3.5" /> <Trans>To complete</Trans>
                              </span>
                            )}
                            {x.labo && <div className="text-[12px] text-muted dark:text-[#8f897c]">{x.labo}</div>}
                          </td>
                          <td className="px-3 py-2.5 align-top text-muted dark:text-[#8f897c] whitespace-nowrap" title={fmtDateTime(x.cree_le, SHORT_DATE_TIME)}>{fmtAge(x.cree_le)}</td>
                        </tr>
                        {openId === x.id && (
                          <tr className="border-t border-ink/5 dark:border-white/5 bg-white/50 dark:bg-white/[.03]">
                            <td colSpan={4} className="px-4 py-4">
                              <TaskDetail task={x} me={me} light={light} researcher={resolveResearcher(x)} onTransition={transition} onPatch={patch}
                                onHandOver={handOver} onOpenResearcher={() => onOpenResearcher(x)} onWritten={onResearchersChanged} structures={structures}
                                mergePairs={onMerge ? mergePairsOf(x, rowIdOfUid) : []} onMerge={onMerge}
                                onUidSwitched={onUidSwitched}
                                qualifyRows={qualifyRowsOf(x)} onQualify={onQualify} />
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {researchers.length === 0 && <p className="text-[11px] text-muted-light dark:text-[#8f897c]"><Trans>Directory not loaded yet: researcher links open once the list is available.</Trans></p>}
          </>
        )}
      </div>
      {bulkDepartures && (
        <BulkDepartureModal tasks={bulkDepartures} resolveResearcher={resolveResearcher} onTransition={transition}
          onClose={() => setBulkDepartures(null)} onWritten={() => onResearchersChanged?.()} />
      )}
    </div>
  );
};

const toolbarBtnCls = 'inline-flex items-center justify-center gap-2 h-10 px-5 rounded-full font-disp font-semibold text-[13px] shadow-soft transition-colors bg-white/75 dark:bg-white/10 border border-white/80 dark:border-white/15 text-ink dark:text-[#f5f2ea] hover:bg-white dark:hover:bg-white/15';
const menuItemCls = 'w-full text-left px-3.5 py-2.5 rounded-xl text-[13px] font-semibold text-ink dark:text-[#f5f2ea] hover:bg-accent/10 disabled:opacity-50 flex items-center gap-2 transition-colors';
const batchBannerCls = 'flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-accent-strong/60 bg-accent/20 px-4 py-3 text-[13px] text-ink dark:text-[#f5f2ea]';
const familyPillCls = (active: boolean): string => `inline-flex items-center gap-1.5 h-8 px-3 rounded-full border font-disp text-[13px] font-semibold transition-colors ${active
  ? 'bg-accent border-accent-strong text-ink'
  : 'bg-white/70 dark:bg-white/10 border-ink/10 dark:border-white/15 text-ink dark:text-[#f5f2ea] hover:bg-white dark:hover:bg-white/15'}`;

/** Toolbar button and the panel it opens below it (« More filters », « Tools »): closes on an outside click and on Escape. */
const ToolbarPopover: React.FC<{
  label: React.ReactNode;
  buttonClass: string;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  align: 'left' | 'right';
  children: React.ReactNode;
}> = ({ label, buttonClass, open, onToggle, onClose, align, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, open, onClose);
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-expanded={open} onClick={onToggle} className={buttonClass}>{label}</button>
      {open && (
        <div className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} mt-2 z-20 rounded-2xl bg-cream-100 dark:bg-[#201e1a] border border-white/60 dark:border-white/10 shadow-soft-lg p-1.5`}>
          {children}
        </div>
      )}
    </div>
  );
};

// ── Detail panel ─────────────────────────────────────────────────────────────
type PendingAction = { statut: TaskStatus; withText: boolean } | null;

const TaskDetail: React.FC<{
  task: Task;
  me: string;
  researcher?: Researcher;
  onTransition: TasksState['transition'];
  onPatch: TasksState['patch'];
  onHandOver: TasksState['handOver'];
  onOpenResearcher: () => void;
  /** After a record was written from the task: reload of the directory (absent on a read-only instance). */
  onWritten?: () => void;
  structures: Structure[];
  /** Record pairs of a « shared identifiers » task the merge assistant can open. */
  mergePairs: { uids: [string, string]; rowIds: [number, number] }[];
  onMerge?: (rowIds: [number, number]) => void;
  onUidSwitched?: () => void;
  /** « Affiliations to qualify » task: the person's rows, and the qualification. */
  qualifyRows: QualifyRow[];
  onQualify?: QualifyHandler;
  /** Correspondent view: no assignment, no uid switch (a central team task). */
  light: boolean;
}> = ({ task, me, researcher, onTransition, onPatch, onHandOver, onOpenResearcher, onWritten, structures, mergePairs, onMerge, onUidSwitched, qualifyRows, onQualify, light }) => {
  const { t, i18n } = useLingui();
  const [events, setEvents] = useState<TaskEvent[] | null>(null);
  const [pending, setPending] = useState<PendingAction>(null);
  const [text, setText] = useState('');
  const [comment, setComment] = useState('');
  const [assignee, setAssignee] = useState(task.assignee);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadEvents = () => TasksApi.events(task.id).then(setEvents).catch((e) => setError(apiErrorText(e)));
  useEffect(() => { loadEvents(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [task.id, task.statut, task.assignee]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try { await fn(); setPending(null); setText(''); }
    catch (e) { setError(apiErrorText(e) || t`Action failed`); }
    finally { setBusy(false); }
  };
  const actionLabel = (s: TaskStatus): string => {
    if (s === 'en_cours') return task.statut === 'a_faire' ? t`Take over` : t`Resume`;
    if (s === 'en_attente') return t`Put on hold`;
    if (s === 'fait') return t`Mark as done`;
    if (s === 'abandonnee') return t`Drop`;
    if (s === 'a_faire') return isOpenStatus(task.statut) ? t`Back to “to do”` : t`Reopen`;
    return i18n._(STATUS_LABELS[s]);
  };
  const needsText = (s: TaskStatus) => s === 'en_attente' || s === 'fait' || s === 'abandonnee';
  // A correspondent closes a task of « Mon suivi » through the value it asks for (TaskFollowUpActions), never with a
  // bare « done » / « drop ».
  const shownStatuses = nextStatuses(task.statut).filter((s) => !(light && taskActionOf(String(task.type)) && (s === 'fait' || s === 'abandonnee')));
  // « Switch to the LDAP uid » (annuaire_uid_ldap, docs/decisions/0008-statut-en-trois-axes.md): rewrites
  // uid_dyna on every row of the record, then closes the task. The command opens « Rename in CRISalid » when CRISalid
  // knows the former key (lib/directory/pg/crisalidRename.ts).
  const uidSwitch = !light && isOpenStatus(task.statut) ? uidSwitchOf(task) : null;
  const guidance = isTaskType(task.type) ? TASK_GUIDANCE[task.type] : undefined;
  const switchFrom = task.uid_dyna || '—';
  const switchTo = uidSwitch?.to ?? '';
  const [confirmSwitch, setConfirmSwitch] = useState(false);
  const switchUid = (to: string) => run(async () => {
    const from = task.uid_dyna;
    await GristService.switchAnnuaireUid({ fromUid: from, rowId: task.chercheur || undefined, toUid: to, author: me });
    await onTransition(task.id, 'fait', { resolution: `uid ${from || '(vide)'} → ${to}` });
    setConfirmSwitch(false);
    onUidSwitched?.();
  });
  const canQualify = !!onQualify && isOpenStatus(task.statut) && qualifyRows.length > 1;
  const qualify = (args: { mode: QualifyMode; principalRowId?: number; endDate?: string }) => run(async () => {
    await onQualify!({ rowIds: qualifyRows.map((r) => r.gristRowId), ...args });
    const main = qualifyRows.find((r) => r.gristRowId === args.principalRowId);
    await onTransition(task.id, 'fait', {
      resolution: args.mode === 'a_revoir' ? t`Set aside (to review)` : args.mode === 'concomitant'
        ? t`Concurrent affiliations, main row ${main?.labo || '∅'}` : t`Successive affiliations, main row ${main?.labo || '∅'}`,
    });
  });
  const confirmPending = () => {
    if (!pending) return;
    const extra = pending.statut === 'en_attente' ? { motif: text.trim() } : { resolution: text.trim() };
    run(() => onTransition(task.id, pending.statut, extra));
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-5 text-[13px]">
      <div className="space-y-3">
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-muted dark:text-[#8f897c]">
          <span><Trans>Created by</Trans> <b className="text-ink dark:text-[#f5f2ea]">{task.cree_par}</b> · {fmtDateTime(task.cree_le, SHORT_DATE_TIME)}</span>
          {task.pris_par && <span><Trans>Taken over by</Trans> <b className="text-ink dark:text-[#f5f2ea]">{task.pris_par}</b> · {fmtDateTime(task.pris_le, SHORT_DATE_TIME)}</span>}
          {task.fait_par && <span><Trans>Closed by</Trans> <b className="text-ink dark:text-[#f5f2ea]">{task.fait_par}</b> · {fmtDateTime(task.fait_le, SHORT_DATE_TIME)}</span>}
          {task.origine && task.origine !== 'manuel' && <span className="italic">{task.origine}</span>}
          {task.origine.startsWith('regle:') && <span className="px-1.5 py-0.5 rounded-full bg-accent/20 text-ink dark:text-[#f5f2ea] font-bold" title={t`Generated by a detection rule — closed automatically when the situation disappears`}><Trans>auto</Trans></span>}
          {!light && task.priorite === 'haute' && <span className="font-bold text-[#b23b3b] dark:text-[#f08c8c]">{i18n._(PRIORITY_LABELS.haute)}</span>}
          {task.verifie_le && <span><Trans>Verified</Trans> {fmtDateTime(task.verifie_le, SHORT_DATE_TIME)}</span>}
        </div>
        {guidance && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-2xl bg-accent/10 px-3 py-2">
            <dt className="font-semibold text-ink dark:text-[#f5f2ea]"><Trans>Why</Trans></dt><dd className="text-ink dark:text-[#f5f2ea]">{i18n._(guidance.why)}</dd>
            <dt className="font-semibold text-ink dark:text-[#f5f2ea]"><Trans>What to do</Trans></dt><dd className="text-ink dark:text-[#f5f2ea]">{i18n._(guidance.todo)}</dd>
          </dl>
        )}
        {task.description && <p className="whitespace-pre-wrap text-ink dark:text-[#f5f2ea]">{task.description}</p>}
        <TaskFollowUpActions task={task} researcher={researcher} onTransition={onTransition} onHandOver={onHandOver}
          onOpenResearcher={onOpenResearcher} onWritten={onWritten} correspondent={light} centralTeam={!light} structures={structures} />
        {task.statut === 'en_attente' && task.attente_motif && <p><Trans>Waiting for:</Trans> <i>{task.attente_motif}</i></p>}
        {task.resolution && <p><Trans>Resolution:</Trans> <i>{task.resolution}</i></p>}
        <div className="flex flex-wrap items-center gap-2">
          {task.lien && (
            <a href={task.lien} target="_blank" rel="noopener noreferrer" className="btn-pill h-8 text-[12px]"><ExternalLink className="w-3.5 h-3.5" /> <Trans>Open the link</Trans></a>
          )}
          {uidSwitch && !confirmSwitch && (
            <button type="button" onClick={() => setConfirmSwitch(true)} disabled={busy} className="btn-pill h-8 text-[12px]">
              <ArrowRightLeft className="w-3.5 h-3.5" /> <Trans>Switch to the LDAP uid</Trans>
            </button>
          )}
          {canQualify && onMerge && qualifyRows.length === 2 && (
            <button type="button" onClick={() => onMerge([qualifyRows[0].gristRowId, qualifyRows[1].gristRowId])} className="btn-pill h-8 text-[12px]"
              title={t`Same person entered twice in the same lab: merge the two rows instead of qualifying them`}>
              <GitMerge className="w-3.5 h-3.5" /> <Trans>Open the merge assistant</Trans>
            </button>
          )}
          {onMerge && mergePairs.map((p) => (
            <button key={p.uids.join('+')} type="button" onClick={() => onMerge(p.rowIds)} className="btn-pill h-8 text-[12px]"
              title={t`The task closes itself at the next detection, once the records are merged`}>
              <GitMerge className="w-3.5 h-3.5" /> {mergePairs.length > 1 ? t`Merge ${p.uids[0]} + ${p.uids[1]}` : t`Open the merge assistant`}
            </button>
          ))}
        </div>

        {canQualify && <DuplicateQualifyPanel rows={qualifyRows} busy={busy} onQualify={qualify} />}

        {uidSwitch && confirmSwitch && (
          <div className="flex flex-col gap-2 rounded-2xl border border-ink/10 dark:border-white/10 p-3 bg-white/60 dark:bg-white/5">
            <p className="text-[12px] text-ink dark:text-[#f5f2ea]">
              <Trans>Every row of the record moves from <b className="font-mono">{switchFrom}</b> to <b className="font-mono">{switchTo}</b>. Check the warnings above first.</Trans>
              {' '}<Trans>If CRISalid knows the record under its former key, a task « Rename in CRISalid » is opened.</Trans>
            </p>
            <div className="flex gap-2 justify-end">
              <button className="btn-pill h-8 text-[12px]" onClick={() => setConfirmSwitch(false)} disabled={busy}><Trans>Cancel</Trans></button>
              <button className="btn-pill-dark h-8 text-[12px]" onClick={() => switchUid(switchTo)} disabled={busy}><Trans>Switch to {switchTo}</Trans></button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-ink/5 dark:border-white/5">
          {shownStatuses.map((s) => (
            <PixelBtn key={s} disabled={busy} onClick={() => (needsText(s) ? setPending({ statut: s, withText: true }) : run(() => onTransition(task.id, s)))}
              tone={s === 'fait' ? 'bg-[#1f7a4d] text-white hover:bg-[#186540]' : s === 'en_cours' ? 'bg-ink text-white hover:bg-black dark:bg-accent dark:text-ink dark:hover:bg-accent-strong' : undefined}>
              {actionLabel(s)}
            </PixelBtn>
          ))}
        </div>
        {pending && (
          <div className="flex flex-col gap-2 rounded-2xl border border-ink/10 dark:border-white/10 p-3 bg-white/60 dark:bg-white/5">
            <label className="text-[12px] text-muted dark:text-[#8f897c]">
              {pending.statut === 'en_attente' ? t`Waiting for what? (researcher's answer, ABES batch, external support…)` : t`Resolution (optional)`}
            </label>
            <input type="text" value={text} onChange={(e) => setText(e.target.value)} className="input-soft" autoFocus onKeyDown={(e) => { if (e.key === 'Enter') confirmPending(); }} />
            <div className="flex gap-2 justify-end">
              <button className="btn-pill h-8 text-[12px]" onClick={() => setPending(null)} disabled={busy}><Trans>Cancel</Trans></button>
              <button className="btn-pill-dark h-8 text-[12px]" onClick={confirmPending} disabled={busy || (pending.statut === 'en_attente' && !text.trim())}>{actionLabel(pending.statut)}</button>
            </div>
          </div>
        )}
        {!light && <div className="flex flex-wrap items-center gap-2">
          <AssigneeSelect value={assignee} onChange={setAssignee} className="input-soft !h-8 !py-1 text-[12px] w-56" />
          <button className="btn-pill h-8 text-[12px]" disabled={busy || assignee.trim() === (task.assignee || '')} onClick={() => run(() => onPatch(task.id, { assignee: assignee.trim() }))}><Trans>Reassign</Trans></button>
          {me && assignee.trim() !== me && <button className="btn-pill h-8 text-[12px]" disabled={busy} onClick={() => { setAssignee(me); run(() => onPatch(task.id, { assignee: me })); }}><Trans>Assign to me</Trans></button>}
        </div>}
        {hasTaskEmail(task.type) && (
          <TaskEmailPanel task={task} researcher={researcher} busy={busy} onSent={(subject) => run(async () => {
            await TasksApi.addEvent(task.id, 'email_prepare', subject);
            // The email leaves the task waiting for the researcher's answer (lot 3): the
            // transition also refreshes the row (and thus the log) through the parent state.
            if (task.statut === 'a_faire' || task.statut === 'en_cours') await onTransition(task.id, 'en_attente', { motif: t`Email sent to the researcher` });
            else await loadEvents();
          })} />
        )}
        {error && <p className="font-semibold text-[#b23b3b] dark:text-[#f08c8c]">{error}</p>}
      </div>

      <div className="space-y-2">
        <div className="flex items-center gap-2 text-muted-lighter dark:text-[#8f897c]"><MessageSquare className="w-4 h-4" /><h4 className="font-disp font-bold text-ink dark:text-[#f5f2ea]"><Trans>History</Trans></h4></div>
        {!events ? (
          <p className="text-[12px] text-muted-light dark:text-[#8f897c]">{t`Loading…`}</p>
        ) : (
          <ul className="space-y-1.5 max-h-64 overflow-auto pr-1">
            {events.map((ev) => (
              <li key={ev.id} className="text-[12px]">
                <span className="text-muted-light dark:text-[#8f897c]">{fmtDateTime(ev.date, SHORT_DATE_TIME)}</span> · <b className="text-ink dark:text-[#f5f2ea]">{ev.auteur}</b> · {ev.action in EVENT_ACTION_LABELS ? i18n._(EVENT_ACTION_LABELS[ev.action as TaskEventAction]) : ev.action}
                {ev.detail && <div className="text-muted dark:text-[#8f897c] whitespace-pre-wrap pl-2 border-l border-ink/10 dark:border-white/10 ml-1">{ev.detail}</div>}
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <input type="text" value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t`Add a comment…`} className="input-soft !h-8 !py-1 text-[12px] flex-1"
            onKeyDown={(e) => { if (e.key === 'Enter' && comment.trim()) run(async () => { await TasksApi.addEvent(task.id, 'commentaire', comment.trim()); setComment(''); await loadEvents(); }); }} />
          <button className="btn-pill h-8 text-[12px]" disabled={busy || !comment.trim()} onClick={() => run(async () => { await TasksApi.addEvent(task.id, 'commentaire', comment.trim()); setComment(''); await loadEvents(); })}><Trans>Send</Trans></button>
        </div>
      </div>
    </div>
  );
};

// ── Ready-to-copy email (lot 3) ─────────────────────────────────────────────
/** Draft generated from the type + the Directory record, editable before copy / mailto:. Druid
 * sends nothing: once copied or opened in the mail client, « Mark as sent » records the
 * `email_prepare` event and puts the task on hold (same caution as the newsletter: the mailto:
 * click alone proves nothing, the user confirms). */
const TaskEmailPanel: React.FC<{ task: Task; researcher?: Researcher; busy: boolean; onSent: (subject: string) => void }> = ({ task, researcher, busy, onSent }) => {
  const { t } = useLingui();
  const draft = useMemo(() => buildTaskEmail(task.type, {
    civility: researcher?.civility,
    firstName: researcher?.firstName || '',
    lastName: researcher?.lastName || task.nom,
    labo: task.labo || researcher?.affiliations[0]?.structureName,
    orcid: researcher?.identifiers.orcid,
    halId: researcher?.identifiers.halId,
    scopusId: researcher?.identifiers.scopusId,
    description: task.description,
    senderName: getUserInfo().name,
  }), [task.id, task.type, task.description, task.nom, task.labo, researcher]); // eslint-disable-line react-hooks/exhaustive-deps
  const [subject, setSubject] = useState(draft?.subject ?? '');
  const [body, setBody] = useState(draft?.body ?? '');
  const [open, setOpen] = useState(false);
  const [prepared, setPrepared] = useState<'copied' | 'opened' | null>(null);
  const to = researcher?.email || '';
  if (!draft) return null;
  const email = { subject, body };
  const copy = async () => {
    const ok = await copyToClipboard(`${t`Subject:`} ${subject}\n\n${body}`);
    if (ok) setPrepared('copied');
  };
  return (
    <div className="rounded-2xl border border-ink/10 dark:border-white/10 bg-white/60 dark:bg-white/5">
      <button type="button" onClick={() => setOpen(!open)} className="w-full flex items-center gap-2 px-3 py-2 text-left font-semibold text-ink dark:text-[#f5f2ea]">
        <Mail className="w-4 h-4" /> <Trans>Email to the researcher</Trans>
        {to ? <span className="text-[12px] font-normal text-muted dark:text-[#8f897c]">— {to}</span> : <span className="text-[11px] font-bold text-[#9a6a12] dark:text-[#f0c266]"><Trans>no email in the Directory</Trans></span>}
        <span className="flex-1" />
        {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
      </button>
      {open && (
        <div className="px-3 pb-3 space-y-2">
          <input type="text" value={subject} onChange={(e) => setSubject(e.target.value)} className="input-soft !h-8 !py-1 text-[12px]" aria-label={t`Subject`} />
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={10} className="input-soft text-[12px] font-mono leading-snug" />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={copy} className="btn-pill h-8 text-[12px]" disabled={busy}>
              {prepared === 'copied' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} <Trans>Copy the email</Trans>
            </button>
            {to && (
              <a href={mailtoUrl(to, email)} onClick={() => setPrepared('opened')} className="btn-pill h-8 text-[12px]">
                <ExternalLink className="w-3.5 h-3.5" /> <Trans>Open in the mail client</Trans>
              </a>
            )}
            {prepared && (
              <button type="button" onClick={() => { onSent(subject); setPrepared(null); }} className="btn-pill-dark h-8 text-[12px]" disabled={busy}>
                <Trans>Mark as sent (task on hold)</Trans>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
