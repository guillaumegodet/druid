import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCw, Plus, User, ChevronDown, AlertTriangle, Radar, GitMerge, CalendarCheck, SlidersHorizontal, Wrench, X } from 'lucide-react';
import { Plural, Trans, useLingui } from '@lingui/react/macro';
import type { Researcher, Structure } from '../../types';
import {
  TASK_BASES, CANAL_LABELS, STATUS_LABELS, TasksApi,
  isTaskType, taskTypeLabel, isOpenStatus, isHandedOver, mergePairsOf, mergeSeriesOf, BATCH_DEPARTURE_TYPES, NO_TASK_LAB, taskLabKey, taskLabOptions,
  type Task, type TaskStatus, type TaskCanal, type TaskBase,
} from '../../lib/tasks';
import type { TasksState } from '../../hooks/useTasks';
import { apiErrorText } from '../../lib/apiErrors';
import { translateApiError } from '../../lib/apiErrors';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { NativeSelect } from '../ui/native-select';
import { BulkDepartureModal } from './BulkDepartureModal';
import { STATUS_TONE, TaskPanel, type QualifyHandler, type QualifyRow } from './TaskPanel';
import { useTaskShortcuts } from '../../hooks/useTaskShortcuts';
import { SHORT_DATE_TIME, fmtAge, fmtDateTime } from '../../lib/format';
import { TASK_GUIDANCE, familyLabel } from '../../lib/followUp';
import { familyOfTaskType, type TaskFamily } from '../../lib/followUpFamilies';
import { TASK_FAMILY_URL_KEY, TASK_LAB_URL_KEY, TASK_URL_KEY, isTaskFamily, readUrlKey, writeUrlKey } from '../../lib/followUpView';
import {
  DEFAULT_TASK_FILTERS, SEGMENTED_STATUS_VIEWS, STATUS_VIEWS, activeMoreFilters, familyCounts, filterTasks, inStatusView, otherOpenTasksOf, statusViewCounts, taskClue, taskHeadline, typeCounts, withoutMoreFilter,
  type MoreFilterKey, type TaskListFilters, type TaskStatusView,
} from '../../lib/taskFilters';
import { stepTask, taskAfterClose } from '../../lib/taskPanel';
import { Spinner } from '../ui/spinner';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { usePageAgent } from '../../hooks/usePageAgent';
import { hasCapability } from '../../lib/auth';
import { DirectoryApi } from '../../lib/directoryApi';
import { arrivalDraftOf, arrivalGapsOf, membershipOf, membershipsToEnd, taskActionOf, teamsOfLab } from '../../lib/followUpActions';
import { todayIso } from '../../lib/dates';
import { buildTasksAgent, type TaskAgentFilters, type TaskArrival } from './tasksAgent';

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

/** « À traiter › Tâches » tab (docs/domaines/taches-doublons.md): filters, the list, and the open task in a panel
 * beside it (TaskPanel), with J / K / Enter shortcuts; closing a task opens the next one. Statuses come from lib/tasks
 * (same table as the server: a forbidden transition is refused there too). */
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
  // Task open in the panel, kept in the URL (?task=): a link to a task opens on it.
  const [openId, setOpenId] = useState<number | null>(() => Number(readUrlKey(TASK_URL_KEY)) || null);
  const openIdRef = useRef(openId);
  openIdRef.current = openId;
  // The key follows the open task, and leaves the URL with the screen.
  useEffect(() => {
    writeUrlKey(TASK_URL_KEY, openId ? String(openId) : '');
    return () => writeUrlKey(TASK_URL_KEY, '');
  }, [openId]);
  // What the last action of the panel did, once its task left the list and the next one opened (decision D5).
  const [notice, setNotice] = useState('');
  const panelRef = useRef<HTMLDivElement>(null);
  // Height of the scrolling area (it grows when the page banner shrinks): the sticky panel fits in it, so that its
  // bottom stays on screen whatever the window and banner heights.
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollHeight, setScrollHeight] = useState(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setScrollHeight(el.clientHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Popover open in the toolbar: « More filters » or « Tools ».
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
  const openTask = useMemo(() => (openId == null ? undefined : tasks?.find((x) => x.id === openId)), [tasks, openId]);
  // A task of the URL that no longer exists: the panel closes.
  useEffect(() => { if (tasks && openId != null && !openTask) setOpenId(null); }, [tasks, openId, openTask]);
  const openIndex = openTask ? rows.findIndex((x) => x.id === openTask.id) : -1;
  const step = useCallback((delta: 1 | -1) => {
    const id = stepTask(rows, openId, delta);
    if (id != null) { setNotice(''); setOpenId(id); }
  }, [rows, openId]);
  useTaskShortcuts(!!tasks && !bulkDepartures, step, panelRef);
  // The open row stays in sight when J / K moves through the list; on a narrow screen the panel comes above the list.
  useEffect(() => {
    if (openId == null) return;
    const wide = window.matchMedia('(min-width: 1280px)').matches;
    const el = wide ? document.querySelector(`[data-task-row="${openId}"]`) : panelRef.current;
    el?.scrollIntoView({ block: wide ? 'nearest' : 'start' });
  }, [openId]);

  /** After an action of the panel: when its task leaves the list (closed, on hold, sent to the central team), the next
   * one opens, and a notice says what was done. */
  const leaveTask = (id: number, next: number | null, what: string) => {
    // Another task was opened meanwhile (J / K while the action was saved): it stays open. (A task dropped from the
    // list may already have closed the panel: the next one opens all the same.)
    if (openIdRef.current != null && openIdRef.current !== id) return;
    const x = tasks?.find((y) => y.id === id);
    setNotice(x ? `${taskHeadline(x)}${x.nom ? ` (${x.nom})` : ''} — ${what}` : what);
    setOpenId(next);
  };
  const panelTransition: TasksState['transition'] = async (id, statut, extra, origin) => {
    const inList = rows.some((x) => x.id === id);
    const next = taskAfterClose(rows, id);
    await transition(id, statut, extra, origin);
    if (inList && !inStatusView(statusView, statut)) leaveTask(id, next, i18n._(STATUS_LABELS[statut]));
  };
  const panelHandOver: TasksState['handOver'] = async (id, body, origin) => {
    const inList = rows.some((x) => x.id === id);
    const next = taskAfterClose(rows, id);
    await handOver(id, body, origin);
    // A correspondent's list drops the tasks sent to the central team (hooks/useTasks.ts).
    if (light && !body.back && inList) leaveTask(id, next, t`sent to the central team`);
  };

  /** A record written from a task (departure, new doctor, arrival, departures in batch): the directory is reloaded, and
   * the task list too, so that a task the server closed or resolved meanwhile leaves the list at once. */
  const afterRecordWritten = () => {
    onResearchersChanged?.();
    void reload();
  };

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

  const typeLabel = (type: string) => taskTypeLabel(i18n, type);
  const batchDepartures = useMemo(() => labTasks.filter((x) => BATCH_DEPARTURE_TYPES.has(x.type)), [labTasks]);
  const mergeSeries = useMemo(() => (onMergeSeries ? mergeSeriesOf(labTasks, rowIdOfUid) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rowIdOfUid only reads researchers
    [labTasks, researchers, onMergeSeries]);
  const canBatchDepartures = !light && !!onResearchersChanged && batchDepartures.length > 0;
  const canMergeSeries = !light && !!onMergeSeries && mergeSeries.length > 0;

  // The assistant (« This page » mode): filters, opens and explains the tasks; changes a status or confirms a departure
  // after approval, through the same routes as the panel, audited as its writes.
  const agentFilters: TaskAgentFilters = {
    status: statusView, lab: labFilter, family: familyFilter, type: typeFilter, query, base: baseFilter, canal: canalFilter, mine,
  };
  // A comment of the assistant: the history of the open task is read again.
  const [historyTick, setHistoryTick] = useState(0);
  const arrivalOf = (x: Task): TaskArrival | string => {
    const r = resolveResearcher(x);
    if (!r) return 'the record of the task is not loaded: open it to complete it';
    const membership = membershipOf(r, Number(x.chercheur) || 0);
    if (!membership) return 'membership not found among the loaded records: complete it on the record';
    const teams = teamsOfLab(structures, membership.structureName || x.labo);
    return { gaps: arrivalGapsOf(membership, teams.length > 0), teams, draft: arrivalDraftOf(r, membership, todayIso()) };
  };
  const liveRef = useRef({ filters: agentFilters, rows });
  liveRef.current = { filters: agentFilters, rows };
  const departureBlocker = (x: Task): string => {
    if (!isOpenStatus(x.statut)) return 'the task is closed';
    const r = resolveResearcher(x);
    if (!r) return 'the record of the task is not loaded: open it to correct it';
    return membershipsToEnd(r, x.labo).length ? '' : 'no open membership of this lab on the record: correct it on the record';
  };
  usePageAgent(hasCapability('HAS_PAGE_CHAT') && tasks ? buildTasksAgent({
    light,
    filters: agentFilters,
    applyFilters: (f) => {
      setStatusView(f.status); setLabFilter(f.lab); setFamilyFilter(f.family); setTypeFilter(f.type); setQuery(f.query);
      if (!light) { setBaseFilter(f.base); setCanalFilter(f.canal); setMine(f.mine); }
    },
    labs: labOptions.map((o) => o.lab),
    families: families.map(([family]) => family),
    types: typeOptions.map(([type]) => type),
    rows,
    openTask,
    openTaskById: (id) => { setNotice(''); setOpenId(id); },
    openRecord: onOpenResearcher,
    transition: (id, status, extra) => panelTransition(id, status, extra, 'assistant'),
    confirmDeparture: onResearchersChanged ? async (x, value) => {
      const ends = membershipsToEnd(resolveResearcher(x)!, x.labo);
      await DirectoryApi.confirmMemberships(ends.map((recordId) => ({ recordId, endDate: value })), 'assistant');
      const resolution = taskActionOf(x.type) === 'doctor'
        ? t`New doctor left the lab, end of membership ${value}` : t`Departure confirmed, end of membership ${value}`;
      await panelTransition(x.id, 'fait', { resolution }, 'assistant');
      afterRecordWritten();
    } : null,
    departureBlocker,
    comment: async (id, text) => {
      await TasksApi.addEvent(id, 'commentaire', text, 'assistant');
      setHistoryTick((n) => n + 1);
    },
    assign: light ? undefined : (id, assignee) => patch(id, { assignee }, 'assistant'),
    me,
    handOver: (id, body) => panelHandOver(id, body, 'assistant'),
    arrivalOf,
    completeArrival: onResearchersChanged ? async (x, completion) => {
      await DirectoryApi.completeMembership({ membershipId: Number(x.chercheur) || 0, ...completion }, 'assistant');
      await panelTransition(x.id, 'fait', { resolution: t`Arrival completed` }, 'assistant');
      afterRecordWritten();
    } : null,
    detection: light ? undefined : {
      running: !!detect?.running,
      last: detectError ? `failed: ${detectError}`
        : detect && !detect.running ? `done: ${detect.created ?? 0} created, ${detect.verified ?? 0} verified, ${detect.resolved ?? 0} resolved, ${detect.reopened ?? 0} reopened` : '',
      start: () => { void runDetection(); },
    },
    batchDepartures: canBatchDepartures ? { count: batchDepartures.length, open: () => setBulkDepartures(batchDepartures) } : undefined,
    mergeSeries: canMergeSeries ? { count: mergeSeries.length, open: () => onMergeSeries!(mergeSeries) } : undefined,
    newTask: light ? undefined : onNewTask,
    live: () => liveRef.current,
  }) : null, { loading });

  const selectCls = 'h-9 py-1 text-[13px] w-auto';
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
      <div ref={scrollRef} className="flex-1 overflow-auto px-4 md:px-7 pb-6 space-y-4" data-page-scroll>
      <div className="pt-2 flex flex-wrap items-center gap-2" data-agent-target="task-filters">
        <div role="group" aria-label={t`Status`} className="inline-flex p-1 rounded-full bg-ink/5 dark:bg-white/10">
          {SEGMENTED_STATUS_VIEWS.map((v) => (
            <button key={v} type="button" aria-pressed={statusView === v} onClick={() => setStatusView(v)}
              className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full font-disp text-[13px] font-semibold transition-colors ${statusView === v ? 'bg-white dark:bg-white/15 shadow-soft text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
              {statusViewLabel(v)}
              {v !== 'closed' && <span className={`font-bold ${v === 'todo' && viewCounts.todo > 0 ? 'text-destructive' : 'text-muted-foreground'}`}>{viewCounts[v]}</span>}
            </button>
          ))}
        </div>
        <NativeSelect value={labFilter} onChange={(e) => setLabFilter(e.target.value)} className={`${selectCls} max-w-[14rem]`} aria-label={t`Lab`}>
          <option value="">{t`All labs`}</option>
          {labOptions.map(({ lab, open }) => (
            <option key={lab} value={lab}>{lab === NO_TASK_LAB ? t`No lab` : lab} ({open})</option>
          ))}
        </NativeSelect>
        <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t`Search (title, name, lab…)`} aria-label={t`Search`} className="h-9 py-1 text-[13px] w-56" />
        <div className="flex-1" />
        {light ? (
          <Button onClick={reload} disabled={loading} title={t`Re-reads the task list`}>
            {loading ? <Spinner /> : <RotateCw className="w-4 h-4" />} <Trans>Refresh</Trans>
          </Button>
        ) : (
          <>
            <DropdownMenu>
              <DropdownMenuTrigger className={toolbarBtnCls}>
                {detect?.running ? <Spinner /> : <Wrench className="w-4 h-4" />} <Trans>Tools</Trans> <ChevronDown className="w-4 h-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80">
                <DropdownMenuItem disabled={loading} onClick={() => { void reload(); }}>
                  {loading ? <Spinner /> : <RotateCw className="w-4 h-4" />} <Trans>Refresh</Trans>
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!!detect?.running} onClick={() => { void runDetection(); }}
                  title={t`Runs the detection rules (two ORCID / IdHAL / Scopus profiles, LDAP departures with an open IdRef affiliation) from the alignment caches; situations gone since the last run are closed automatically`}>
                  {detect?.running ? <Spinner /> : <Radar className="w-4 h-4" />}
                  {detect?.running ? t`Detecting…` : t`Run detection`}
                </DropdownMenuItem>
                {canBatchDepartures && (
                  <DropdownMenuItem onClick={() => setBulkDepartures(batchDepartures)}
                    title={t`Reports the end of employment proposed by the career path on the confirmed or declared departures, after review`}>
                    <CalendarCheck className="w-4 h-4" /> <Trans>Departures in batch ({batchDepartures.length})</Trans>
                  </DropdownMenuItem>
                )}
                {canMergeSeries && (
                  <DropdownMenuItem onClick={() => onMergeSeries!(mergeSeries)}
                    title={t`Opens the merge assistant on each « same person » duplicate in turn: every merge is still reviewed and confirmed`}>
                    <GitMerge className="w-4 h-4" /> <Trans>Merge in series ({mergeSeries.length})</Trans>
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button onClick={onNewTask} variant="primary">
              <Plus className="w-4 h-4" /> <Trans>New task</Trans>
            </Button>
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
          <ToolbarPopover align="left"
            buttonClass={familyPillCls(false)} label={<><SlidersHorizontal className="w-3.5 h-3.5" /> <Trans>More filters</Trans>{moreFilters.length > 0 && <span className="font-bold">· {moreFilters.length}</span>}</>}>
            <div className="w-72 p-1.5 space-y-2.5 text-[13px]">
              <label className="flex flex-col gap-1 font-semibold text-foreground"><Trans>Status</Trans>
                <NativeSelect value={statusView} onChange={(e) => setStatusView(e.target.value as TaskStatusView)} className={selectCls}>
                  {STATUS_VIEWS.map((v) => <option key={v} value={v}>{statusViewLabel(v)}</option>)}
                </NativeSelect>
              </label>
              <label className="flex flex-col gap-1 font-semibold text-foreground"><Trans>Base</Trans>
                <NativeSelect value={baseFilter} onChange={(e) => setBaseFilter(e.target.value as '' | TaskBase)} className={selectCls}>
                  <option value="">{t`All bases`}</option>
                  {TASK_BASES.map((b) => <option key={b} value={b}>{b}</option>)}
                </NativeSelect>
              </label>
              <label className="flex flex-col gap-1 font-semibold text-foreground"><Trans>Channel</Trans>
                <NativeSelect value={canalFilter} onChange={(e) => setCanalFilter(e.target.value as '' | TaskCanal)} className={selectCls}>
                  <option value="">{t`All channels`}</option>
                  {(Object.keys(CANAL_LABELS) as TaskCanal[]).map((c) => <option key={c} value={c}>{i18n._(CANAL_LABELS[c])}</option>)}
                </NativeSelect>
              </label>
              <label className="flex flex-col gap-1 font-semibold text-foreground"><Trans>Task type</Trans>
                {familyFilter ? (
                  <NativeSelect value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className={selectCls}>
                    <option value="">{t`All types`}</option>
                    {typeOptions.map(([type, n]) => <option key={type} value={type}>{typeLabel(type)} ({n})</option>)}
                  </NativeSelect>
                ) : <span className="text-[12px] font-normal text-muted-foreground"><Trans>Choose a family first.</Trans></span>}
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold text-foreground cursor-pointer">
                <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> <Trans>Mine</Trans>
              </label>
            </div>
          </ToolbarPopover>
        )}
      </div>
      {moreFilters.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
          {moreFilters.map((key) => (
            <span key={key} className="inline-flex items-center gap-1 h-7 pl-2.5 pr-1 rounded-full bg-ink/10 dark:bg-white/10 font-semibold text-foreground">
              {moreFilterLabel(key)}
              <button type="button" onClick={() => applyMoreFilters(withoutMoreFilter(filters, key))} aria-label={t`Remove the filter ${moreFilterLabel(key)}`}
                className="inline-flex items-center justify-center w-5 h-5 rounded-full hover:bg-ink/10 dark:hover:bg-white/15"><X className="w-3 h-3" /></button>
            </span>
          ))}
          <button type="button" onClick={() => applyMoreFilters({ ...DEFAULT_TASK_FILTERS, lab: labFilter, family: familyFilter, query })}
            className="px-1.5 font-semibold text-muted-foreground underline underline-offset-2 hover:text-foreground"><Trans>Clear the filters</Trans></button>
        </div>
      )}
      {familyFilter === 'departures' && canBatchDepartures && (
        <div className={batchBannerCls}>
          <span>{t`Departures confirmed by several sources or declared in ORCID: ${batchDepartures.length}. The date is proposed from the career path.`}</span>
          <span className="flex-1" />
          <Button onClick={() => setBulkDepartures(batchDepartures)} variant="primary">
            <CalendarCheck className="w-4 h-4" /> <Trans>Departures in batch ({batchDepartures.length})</Trans>
          </Button>
        </div>
      )}
      {familyFilter === 'central' && canMergeSeries && (
        <div className={batchBannerCls}>
          <span>{t`Duplicates of the same person: ${mergeSeries.length}. The merge assistant opens on each pair in turn, every merge is reviewed and confirmed.`}</span>
          <span className="flex-1" />
          <Button onClick={() => onMergeSeries!(mergeSeries)} variant="primary">
            <GitMerge className="w-4 h-4" /> <Trans>Merge in series ({mergeSeries.length})</Trans>
          </Button>
        </div>
      )}
      {(detectError || (detect && !detect.running && !detect.error)) && (
        <p className={`text-[12px] font-semibold ${detectError ? 'text-destructive' : 'text-muted-foreground'}`}>
          {detectError || t`Detection done: ${detect?.created ?? 0} created, ${detect?.verified ?? 0} verified, ${detect?.resolved ?? 0} resolved automatically, ${detect?.reopened ?? 0} reopened`}
        </p>
      )}

        {error && <p className="text-[13px] font-semibold text-destructive">{error}</p>}
        {!tasks ? (
          <div className="flex flex-col items-center justify-center py-24 text-muted-foreground gap-3">
            <Spinner className="size-8" />
            <p className="text-[13px] font-semibold text-muted-foreground">{t`Loading the tasks…`}</p>
          </div>
        ) : (
          <>
            {notice && (
              <p role="status" className="flex items-center gap-2 rounded-2xl bg-success/10 px-3 py-2 text-[12px] font-semibold text-success">
                <span className="flex-1">{notice}</span>
                <button type="button" onClick={() => setNotice('')} aria-label={t`Close`} className="inline-flex items-center justify-center w-6 h-6 rounded-full hover:bg-ink/10 dark:hover:bg-white/10"><X className="w-3.5 h-3.5" /></button>
              </p>
            )}
            <div className={openTask ? 'grid gap-4 items-start xl:grid-cols-[minmax(0,1fr)_minmax(380px,42%)]' : ''}>
            {rows.length === 0 ? (
              <p className="text-[13px] text-muted-foreground py-8 text-center"><Trans>No task matches these filters.</Trans></p>
            ) : (
              <div className="min-w-0 rounded-2xl border border-border overflow-hidden bg-white/40 dark:bg-white/[.04]" data-agent-target="task-list">
                <table className="w-full text-[13px]">
                  <thead className="text-[11px] uppercase tracking-wide text-muted-foreground bg-white/60 dark:bg-white/5">
                    <tr>
                      <th className="text-left px-3 py-2"><Trans>Task</Trans></th>
                      <th className="text-left px-3 py-2 w-[26%]"><Trans>Person</Trans></th>
                      <th className="text-left px-3 py-2 w-24"><Trans context="tasks">Since</Trans></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((x) => {
                      const others = otherOpen.get(x.id) ?? 0;
                      const clue = light && isTaskType(x.type) && TASK_GUIDANCE[x.type] ? i18n._(TASK_GUIDANCE[x.type]!.why) : taskClue(x) || typeLabel(x.type);
                      const selected = openId === x.id;
                      return (
                        <tr key={x.id} data-task-row={x.id} aria-selected={selected} onClick={() => { setNotice(''); setOpenId(selected ? null : x.id); }}
                          className={`border-t border-ink/5 dark:border-white/5 cursor-pointer ${selected ? 'bg-accent/20' : 'hover:bg-white/60 dark:hover:bg-white/5'}`}>
                          <td className="px-3 py-2.5 align-top min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="font-semibold text-foreground">{taskHeadline(x)}</span>
                              {showStatus && <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap ${STATUS_TONE[x.statut]}`}>{i18n._(STATUS_LABELS[x.statut])}</span>}
                              {!light && isHandedOver(x) && isOpenStatus(x.statut) && <span className="px-1.5 py-0.5 rounded-full bg-ink/10 dark:bg-white/10 text-[11px] text-foreground font-bold" title={t`The lab did not know: the task waits for the central team`}><Trans>sent back by the lab</Trans></span>}
                            </div>
                            <div className="mt-0.5 text-[12px] text-muted-foreground line-clamp-1" title={clue}>{clue}</div>
                            {others > 0 && (
                              <div className="mt-0.5 text-[11px] font-semibold text-muted-foreground">
                                <Plural value={others} one="+ # other task on this record" other="+ # other tasks on this record" />
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            {x.chercheur || x.uid_dyna ? (
                              <button type="button" onClick={(e) => { e.stopPropagation(); onOpenResearcher(x); }} className="inline-flex items-center gap-1 text-left font-semibold text-foreground hover:underline">
                                <User className="w-3.5 h-3.5 shrink-0" /> {x.nom || x.uid_dyna}
                              </button>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-warning" title={t`No Directory record linked to this task`}>
                                <AlertTriangle className="w-3.5 h-3.5" /> <Trans>To complete</Trans>
                              </span>
                            )}
                            {x.labo && <div className="text-[12px] text-muted-foreground">{x.labo}</div>}
                          </td>
                          <td className="px-3 py-2.5 align-top text-muted-foreground whitespace-nowrap" title={fmtDateTime(x.cree_le, SHORT_DATE_TIME)}>{fmtAge(x.cree_le)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {openTask && (
              // Beside the list on a wide screen, kept in sight while the list scrolls; above it on a narrow one.
              <div ref={panelRef} data-agent-target="task-panel" style={{ '--task-panel-max-h': scrollHeight ? `${scrollHeight - 16}px` : '70vh' } as React.CSSProperties}
                className="order-first xl:order-none xl:sticky xl:top-2 xl:max-h-[var(--task-panel-max-h)] xl:overflow-auto rounded-2xl border border-border bg-white/70 dark:bg-white/[.05] shadow-soft p-4">
                <TaskPanel key={openTask.id} task={openTask} position={openIndex >= 0 ? { index: openIndex, total: rows.length } : null}
                  onStep={step} onClose={() => setOpenId(null)} me={me} light={light} researcher={resolveResearcher(openTask)}
                  onTransition={panelTransition} onPatch={patch} onHandOver={panelHandOver} onOpenResearcher={() => onOpenResearcher(openTask)}
                  onWritten={onResearchersChanged ? afterRecordWritten : undefined} structures={structures}
                  mergePairs={onMerge ? mergePairsOf(openTask, rowIdOfUid) : []} onMerge={onMerge} onUidSwitched={onUidSwitched}
                  qualifyRows={qualifyRowsOf(openTask)} onQualify={onQualify} historyKey={historyTick} />
              </div>
            )}
            </div>
            {researchers.length === 0 && <p className="text-[11px] text-muted-foreground"><Trans>Directory not loaded yet: researcher links open once the list is available.</Trans></p>}
          </>
        )}
      </div>
      {bulkDepartures && (
        <BulkDepartureModal tasks={bulkDepartures} resolveResearcher={resolveResearcher} onTransition={transition}
          onClose={() => setBulkDepartures(null)} onWritten={afterRecordWritten} />
      )}
    </div>
  );
};

const toolbarBtnCls = 'inline-flex items-center justify-center gap-2 h-10 px-5 rounded-full font-disp font-semibold text-[13px] shadow-soft transition-colors bg-white/75 dark:bg-white/10 border border-white/80 dark:border-white/15 text-foreground hover:bg-white dark:hover:bg-white/15';
const batchBannerCls = 'flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-accent-strong/60 bg-accent/20 px-4 py-3 text-[13px] text-foreground';
const familyPillCls = (active: boolean): string => `inline-flex items-center gap-1.5 h-8 px-3 rounded-full border font-disp text-[13px] font-semibold transition-colors ${active
  ? 'bg-accent border-accent-strong text-ink'
  : 'bg-white/70 dark:bg-white/10 border-ink/10 dark:border-white/15 text-foreground hover:bg-white dark:hover:bg-white/15'}`;

/** Toolbar button and the panel it opens below it (« More filters »). */
const ToolbarPopover: React.FC<{
  label: React.ReactNode;
  buttonClass: string;
  align: 'left' | 'right';
  children: React.ReactNode;
}> = ({ label, buttonClass, align, children }) => (
  <Popover>
    <PopoverTrigger className={buttonClass}>{label}</PopoverTrigger>
    <PopoverContent align={align === 'right' ? 'end' : 'start'}>{children}</PopoverContent>
  </Popover>
);
