import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRightLeft, ChevronLeft, ChevronRight, ExternalLink, GitMerge, MessageSquare, User, X } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Researcher, Structure } from '../../types';
import {
  CANAL_LABELS, EVENT_ACTION_LABELS, PRIORITY_LABELS, STATUS_LABELS, TASK_TYPES, TasksApi, isTaskType, uidSwitchOf,
  type Task, type TaskEvent, type TaskEventAction, type TaskCanal, type TaskPriority, type TaskStatus,
} from '../../lib/tasks';
import type { TasksState } from '../../hooks/useTasks';
import { apiErrorText } from '../../lib/apiErrors';
import { hasTaskEmail } from '../../lib/taskEmailTemplates';
import { GristService } from '../../lib/gristService';
import { SHORT_DATE_TIME, fmtDateTime } from '../../lib/format';
import { TASK_GUIDANCE, familyLabel } from '../../lib/followUp';
import { familyOfTaskType } from '../../lib/followUpFamilies';
import { taskHeadline } from '../../lib/taskFilters';
import { PRIMARY_ACTION as PRIMARY, primaryActionOf, secondaryStatusesOf } from '../../lib/taskPanel';
import { Button, buttonVariants } from '../ui/button';
import { cn } from '../../lib/utils';
import { AssigneeSelect } from './AssigneeSelect';
import { DuplicateQualifyPanel, type QualifyMode } from './DuplicateQualifyPanel';
import { TaskEmailPanel } from './TaskEmailPanel';
import { TaskFollowUpActions } from './TaskFollowUpActions';
import { Tooltip } from '../ui/tooltip';
import { Input } from '../ui/input';
import { usePageSection } from '../../hooks/usePageAgent';
import type { AuditOrigin } from '../../lib/auditOrigin';
import { buildTaskPanelSection } from './taskPanelAgent';

export type QualifyHandler = (args: { rowIds: number[]; principalRowId?: number; mode: QualifyMode; endDate?: string }, origin?: AuditOrigin) => Promise<void>;
/** Rows of a person to qualify: one loaded record per unqualified directory row (lib/directory/people.ts groupQualifiedRows). */
export type QualifyRow = { gristRowId: number; name: string; labo: string; confirmedOn: string };

export const STATUS_TONE: Record<TaskStatus, string> = {
  a_faire: 'bg-destructive/15 text-destructive',
  en_cours: 'bg-warning/15 text-warning',
  en_attente: 'bg-white/70 dark:bg-white/10 text-foreground border border-border',
  fait: 'bg-success/15 text-success',
  abandonnee: 'bg-ink/5 dark:bg-white/5 text-muted-foreground',
  resolue_auto: 'bg-success/15 text-success',
};

type PendingAction = { statut: TaskStatus } | null;

interface Props {
  task: Task;
  /** Place of the task in the list (0-based), null when the filters hide it. */
  position: { index: number; total: number } | null;
  onStep: (delta: 1 | -1) => void;
  onClose: () => void;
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
  /** Changes when a comment was added from elsewhere (the assistant): the history is read again. */
  historyKey?: number;
}

/**
 * Panel of the open task, next to the list (docs/domaines/taches-doublons.md): who and why, the clues, the one action
 * that concludes the task (lib/taskPanel.ts primaryActionOf), the other status changes as links, then the history and
 * the details, folded. Closing the task opens the next one (TasksPage).
 */
export const TaskPanel: React.FC<Props> = ({
  task, position, onStep, onClose, me, researcher, onTransition, onPatch, onHandOver, onOpenResearcher, onWritten, structures,
  mergePairs, onMerge, onUidSwitched, qualifyRows, onQualify, light, historyKey = 0,
}) => {
  const { t, i18n } = useLingui();
  const [events, setEvents] = useState<TaskEvent[] | null>(null);
  const [pending, setPending] = useState<PendingAction>(null);
  const [text, setText] = useState('');
  const [comment, setComment] = useState('');
  const [assignee, setAssignee] = useState(task.assignee);
  const [confirmSwitch, setConfirmSwitch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadEvents = () => TasksApi.events(task.id).then(setEvents).catch((e) => setError(apiErrorText(e)));
  useEffect(() => { loadEvents(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [task.id, task.statut, task.assignee, historyKey]);
  // An assignment made elsewhere (the assistant) shows in the field.
  useEffect(() => { setAssignee(task.assignee); }, [task.assignee]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try { await fn(); setPending(null); setText(''); }
    catch (e) { setError(apiErrorText(e) || t`Action failed`); }
    finally { setBusy(false); }
  };

  // « Switch to the LDAP uid » (annuaire_uid_ldap, docs/decisions/0008-statut-en-trois-axes.md): rewrites uid_dyna on
  // every row of the record, then closes the task. The command opens « Rename in CRISalid » when CRISalid knows the
  // former key (lib/directory/pg/crisalidRename.ts).
  const uidSwitch = light ? null : uidSwitchOf(task);
  const canQualify = !!onQualify && qualifyRows.length > 1;
  const primary = primaryActionOf(task, {
    canWrite: !!onWritten, qualifyRows: canQualify ? qualifyRows.length : 0, mergePairs: onMerge ? mergePairs.length : 0,
    uidSwitch: !!uidSwitch, email: hasTaskEmail(task.type),
  });
  const secondary = secondaryStatusesOf(task, primary, light);
  const guidance = isTaskType(task.type) ? TASK_GUIDANCE[task.type] : undefined;
  const typeLabel = isTaskType(task.type) ? i18n._(TASK_TYPES[task.type].label) : task.type;

  const switchFrom = task.uid_dyna || '—';
  const switchTo = uidSwitch?.to ?? '';
  const switchUid = (to: string) => run(async () => {
    const from = task.uid_dyna;
    await GristService.switchAnnuaireUid({ fromUid: from, rowId: task.chercheur || undefined, toUid: to, author: me });
    await onTransition(task.id, 'fait', { resolution: `uid ${from || '(vide)'} → ${to}` });
    setConfirmSwitch(false);
    onUidSwitched?.();
  });
  // Qualifies the rows then closes the task; `origin` for the assistant (throws: the assistant reports the error).
  const qualifyRowsOf = async (args: { mode: QualifyMode; principalRowId?: number; endDate?: string }, origin?: AuditOrigin) => {
    await onQualify!({ rowIds: qualifyRows.map((r) => r.gristRowId), ...args }, origin);
    const main = qualifyRows.find((r) => r.gristRowId === args.principalRowId);
    await onTransition(task.id, 'fait', {
      resolution: args.mode === 'a_revoir' ? t`Set aside (to review)` : args.mode === 'concomitant'
        ? t`Concurrent affiliations, main row ${main?.labo || '∅'}` : t`Successive affiliations, main row ${main?.labo || '∅'}`,
    }, origin);
  };
  const qualify = (args: { mode: QualifyMode; principalRowId?: number; endDate?: string }) => run(() => qualifyRowsOf(args));

  usePageSection(buildTaskPanelSection({
    taskId: task.id,
    qualifyRows: primary === 'qualify' && canQualify ? qualifyRows : [],
    qualify: primary === 'qualify' && canQualify && !busy ? (args) => qualifyRowsOf(args, 'assistant') : undefined,
    mergePairs: primary === 'merge' ? mergePairs : [],
    openMerge: (primary === 'merge' || (primary === 'qualify' && qualifyRows.length === 2)) ? onMerge : undefined,
    uidSwitch: primary === 'uid_switch' && uidSwitch ? { from: switchFrom, to: switchTo } : null,
    confirmUidSwitch: primary === 'uid_switch' && !busy ? () => setConfirmSwitch(true) : undefined,
  }));
  const needsText = (s: TaskStatus) => s === 'en_attente' || s === 'fait' || s === 'abandonnee';
  const changeStatus = (s: TaskStatus) => (needsText(s) ? setPending({ statut: s }) : run(() => onTransition(task.id, s)));
  const confirmPending = () => {
    if (!pending || (pending.statut === 'en_attente' && !text.trim())) return;
    const extra = pending.statut === 'en_attente' ? { motif: text.trim() } : { resolution: text.trim() };
    run(() => onTransition(task.id, pending.statut, extra));
  };
  const actionLabel = (s: TaskStatus): string => {
    if (s === 'en_attente') return t`Put on hold`;
    if (s === 'fait') return t`Mark as done`;
    if (s === 'abandonnee') return t`Drop`;
    if (s === 'a_faire') return task.statut === 'en_attente' ? t`Back to “to do”` : t`Reopen`;
    return i18n._(STATUS_LABELS[s]);
  };
  const sendComment = () => run(async () => { await TasksApi.addEvent(task.id, 'commentaire', comment.trim()); setComment(''); await loadEvents(); });

  const family = familyOfTaskType(task.type);
  const linkCls = 'font-semibold text-muted-foreground underline underline-offset-2 hover:text-foreground disabled:opacity-50';
  const metaRow = (label: React.ReactNode, value: React.ReactNode) => (
    <><dt className="text-muted-foreground">{label}</dt><dd className="text-foreground min-w-0 break-words">{value}</dd></>
  );

  return (
    <div className="space-y-4 text-[13px]" data-agent-target="task-panel">
      <div className="flex items-center gap-2 text-[12px] font-semibold text-muted-foreground">
        <span className="truncate">{family ? familyLabel(family) : typeLabel}</span>
        {position && <span className="whitespace-nowrap">· {position.index + 1} / {position.total}</span>}
        <span className="flex-1" />
        <Tooltip label={t`Previous task (K)`}><button type="button" onClick={() => onStep(-1)} disabled={!position || position.index === 0} aria-label={t`Previous task`}
          className="inline-flex items-center justify-center w-8 h-8 rounded-full hover:bg-ink/10 dark:hover:bg-white/10 disabled:opacity-40"><ChevronLeft className="w-4 h-4" /></button></Tooltip>
        <button type="button" onClick={() => onStep(1)} disabled={!!position && position.index >= position.total - 1} aria-label={t`Next task`} title={t`Next task (J)`}
          className="inline-flex items-center justify-center w-8 h-8 rounded-full hover:bg-ink/10 dark:hover:bg-white/10 disabled:opacity-40"><ChevronRight className="w-4 h-4" /></button>
        <button type="button" onClick={onClose} aria-label={t`Close the panel`}
          className="inline-flex items-center justify-center w-8 h-8 rounded-full hover:bg-ink/10 dark:hover:bg-white/10"><X className="w-4 h-4" /></button>
      </div>

      <div className="space-y-1">
        <h3 className="font-disp text-[17px] font-bold leading-snug text-foreground">{taskHeadline(task)}</h3>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {task.chercheur || task.uid_dyna ? (
            <span className="inline-flex items-center gap-1 font-semibold text-foreground">
              <User className="w-3.5 h-3.5 shrink-0" /> {task.nom || task.uid_dyna}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[12px] font-bold text-warning" title={t`No Directory record linked to this task`}>
              <AlertTriangle className="w-3.5 h-3.5" /> <Trans>To complete</Trans>
            </span>
          )}
          {task.labo && <span className="text-muted-foreground">· {task.labo}</span>}
          {(task.chercheur || task.uid_dyna) && (
            <button type="button" onClick={onOpenResearcher} className={`text-[12px] ${linkCls}`}><Trans>Open the record</Trans></button>
          )}
          {task.statut !== 'a_faire' && task.statut !== 'en_cours' && (
            <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap ${STATUS_TONE[task.statut]}`}>{i18n._(STATUS_LABELS[task.statut])}</span>
          )}
        </div>
      </div>

      {guidance ? (
        <div className="rounded-2xl bg-accent/10 px-3 py-2 space-y-1 text-foreground">
          <p>{i18n._(guidance.why)}</p>
          <p className="font-semibold">{i18n._(guidance.todo)}</p>
        </div>
      ) : (
        <p className="font-semibold text-foreground">{typeLabel}</p>
      )}
      {task.description && <p className="whitespace-pre-wrap text-foreground">{task.description}</p>}
      {task.lien && (
        <a href={task.lien} target="_blank" rel="noopener noreferrer" className={cn(buttonVariants({ size: 'sm' }), 'w-fit')}><ExternalLink className="w-3.5 h-3.5" /> <Trans>Open the link</Trans></a>
      )}
      {task.statut === 'en_attente' && task.attente_motif && <p><Trans>Waiting for:</Trans> <i>{task.attente_motif}</i></p>}
      {task.resolution && <p><Trans>Resolution:</Trans> <i>{task.resolution}</i></p>}

      {/* The action that concludes the task. TaskFollowUpActions also says when the lab sent the task back, and offers a
          correspondent « I don't know »: it is shown whatever the main action. */}
      <TaskFollowUpActions task={task} researcher={researcher} onTransition={onTransition} onHandOver={onHandOver}
        onOpenResearcher={onOpenResearcher} onWritten={onWritten} correspondent={light} centralTeam={!light} structures={structures} />
      {primary === 'qualify' && (
        <>
          {onMerge && qualifyRows.length === 2 && (
            <Button size="sm" onClick={() => onMerge([qualifyRows[0].gristRowId, qualifyRows[1].gristRowId])}
              title={t`Same person entered twice in the same lab: merge the two rows instead of qualifying them`}>
              <GitMerge className="w-3.5 h-3.5" /> <Trans>Open the merge assistant</Trans>
            </Button>
          )}
          <DuplicateQualifyPanel rows={qualifyRows} busy={busy} onQualify={qualify} />
        </>
      )}
      {primary === 'merge' && onMerge && (
        <div className="flex flex-wrap gap-2">
          {mergePairs.map((p, i) => (
            <Button key={p.uids.join('+')} onClick={() => onMerge(p.rowIds)} {...(i === 0 ? PRIMARY : {})}
              variant={i === 0 ? 'primary' : 'default'}
              title={t`The task closes itself at the next detection, once the records are merged`}>
              <GitMerge className="w-4 h-4" /> {mergePairs.length > 1 ? t`Merge ${p.uids[0]} + ${p.uids[1]}` : t`Open the merge assistant`}
            </Button>
          ))}
        </div>
      )}
      {primary === 'uid_switch' && (!confirmSwitch ? (
        <Button onClick={() => setConfirmSwitch(true)} disabled={busy} {...PRIMARY} variant="primary">
          <ArrowRightLeft className="w-4 h-4" /> <Trans>Switch to the LDAP uid</Trans>
        </Button>
      ) : (
        <div className="flex flex-col gap-2 rounded-2xl border border-border p-3 bg-white/60 dark:bg-white/5">
          <p className="text-[12px] text-foreground">
            <Trans>Every row of the record moves from <b className="font-mono">{switchFrom}</b> to <b className="font-mono">{switchTo}</b>. Check the warnings above first.</Trans>
            {' '}<Trans>If CRISalid knows the record under its former key, a task « Rename in CRISalid » is opened.</Trans>
          </p>
          <div className="flex gap-2 justify-end">
            <Button size="sm" onClick={() => setConfirmSwitch(false)} disabled={busy}><Trans>Cancel</Trans></Button>
            <Button variant="primary" size="sm" onClick={() => switchUid(switchTo)} disabled={busy} {...PRIMARY}><Trans>Switch to {switchTo}</Trans></Button>
          </div>
        </div>
      ))}
      {hasTaskEmail(task.type) && primary !== 'none' && (
        <TaskEmailPanel task={task} researcher={researcher} busy={busy} primary={primary === 'email'} onSent={(subject) => run(async () => {
          await TasksApi.addEvent(task.id, 'email_prepare', subject);
          // The email leaves the task waiting for the researcher's answer: the transition also refreshes the row (and
          // thus the log) through the parent state.
          if (task.statut === 'a_faire' || task.statut === 'en_cours') await onTransition(task.id, 'en_attente', { motif: t`Email sent to the researcher` });
          else await loadEvents();
        })} />
      )}
      {primary === 'mark_done' && !pending && (
        <Button disabled={busy} onClick={() => changeStatus('fait')} {...PRIMARY} variant="success">
          <Trans>Mark as done</Trans>
        </Button>
      )}

      {pending && (
        <div className="flex flex-col gap-2 rounded-2xl border border-border p-3 bg-white/60 dark:bg-white/5">
          <label className="text-[12px] text-muted-foreground">
            {pending.statut === 'en_attente' ? t`Waiting for what? (researcher's answer, ABES batch, external support…)` : t`Resolution (optional)`}
          </label>
          <Input value={text} onChange={(e) => setText(e.target.value)} autoFocus onKeyDown={(e) => { if (e.key === 'Enter') confirmPending(); }} />
          <div className="flex gap-2 justify-end">
            <Button size="sm" onClick={() => setPending(null)} disabled={busy}><Trans>Cancel</Trans></Button>
            <Button variant="primary" size="sm" onClick={confirmPending} disabled={busy || (pending.statut === 'en_attente' && !text.trim())}>{actionLabel(pending.statut)}</Button>
          </div>
        </div>
      )}
      {secondary.length > 0 && !pending && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]">
          {secondary.map((s) => (
            <button key={s} type="button" disabled={busy} onClick={() => changeStatus(s)} className={linkCls}>{actionLabel(s)}</button>
          ))}
        </div>
      )}
      {error && <p className="font-semibold text-destructive">{error}</p>}

      <details className="group rounded-2xl border border-border bg-white/40 dark:bg-white/[.03]">
        {/* No flex on <summary>: it would hide the disclosure triangle that « Details » shows. */}
        <summary className="cursor-pointer select-none px-3 py-2 font-semibold text-foreground">
          <MessageSquare className="inline w-4 h-4 mr-1.5 -mt-0.5 text-muted-foreground" />{events ? t`History (${events.length})` : t`History`}
        </summary>
        <div className="px-3 pb-3 space-y-2">
          {!events ? (
            <p className="text-[12px] text-muted-foreground">{t`Loading…`}</p>
          ) : (
            <ul className="space-y-1.5 max-h-64 overflow-auto pr-1">
              {events.map((ev) => (
                <li key={ev.id} className="text-[12px]">
                  <span className="text-muted-foreground">{fmtDateTime(ev.date, SHORT_DATE_TIME)}</span> · <b className="text-foreground">{ev.auteur}</b> · {ev.action in EVENT_ACTION_LABELS ? i18n._(EVENT_ACTION_LABELS[ev.action as TaskEventAction]) : ev.action}
                  {ev.detail && <div className="text-muted-foreground whitespace-pre-wrap pl-2 border-l border-border ml-1">{ev.detail}</div>}
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <Input value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t`Add a comment…`} className="h-8 py-1 text-[12px] flex-1"
              onKeyDown={(e) => { if (e.key === 'Enter' && comment.trim()) sendComment(); }} />
            <Button size="sm" disabled={busy || !comment.trim()} onClick={sendComment}><Trans>Send</Trans></Button>
          </div>
        </div>
      </details>

      <details className="rounded-2xl border border-border bg-white/40 dark:bg-white/[.03]">
        <summary className="cursor-pointer select-none px-3 py-2 font-semibold text-foreground"><Trans context="tasks">Details</Trans></summary>
        <div className="px-3 pb-3 space-y-3">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
            {metaRow(<Trans>Type</Trans>, typeLabel)}
            {!light && metaRow(<Trans>Base</Trans>, task.base)}
            {!light && metaRow(<Trans>Channel</Trans>, task.canal in CANAL_LABELS ? i18n._(CANAL_LABELS[task.canal as TaskCanal]) : task.canal)}
            {metaRow(<Trans>Origin</Trans>, <>
              {task.origine || '—'}
              {task.origine.startsWith('regle:') && <span className="ml-2 px-1.5 py-0.5 rounded-full bg-accent/20 font-bold" title={t`Generated by a detection rule — closed automatically when the situation disappears`}><Trans>auto</Trans></span>}
            </>)}
            {metaRow(<Trans>Created by</Trans>, <>{task.cree_par} · {fmtDateTime(task.cree_le, SHORT_DATE_TIME)}</>)}
            {task.pris_par && metaRow(<Trans>Taken over by</Trans>, <>{task.pris_par} · {fmtDateTime(task.pris_le, SHORT_DATE_TIME)}</>)}
            {task.fait_par && metaRow(<Trans>Closed by</Trans>, <>{task.fait_par} · {fmtDateTime(task.fait_le, SHORT_DATE_TIME)}</>)}
            {task.verifie_le && metaRow(<Trans>Verified</Trans>, fmtDateTime(task.verifie_le, SHORT_DATE_TIME))}
            {!light && metaRow(<Trans>Priority</Trans>, task.priorite in PRIORITY_LABELS ? i18n._(PRIORITY_LABELS[task.priorite as TaskPriority]) : task.priorite)}
          </dl>
          {!light && (
            <div className="flex flex-wrap items-center gap-2">
              <AssigneeSelect value={assignee} onChange={setAssignee} className="h-8 py-1 text-[12px] w-56" />
              <Button size="sm" disabled={busy || assignee.trim() === (task.assignee || '')} onClick={() => run(() => onPatch(task.id, { assignee: assignee.trim() }))}><Trans>Reassign</Trans></Button>
              {me && assignee.trim() !== me && <Button size="sm" disabled={busy} onClick={() => { setAssignee(me); run(() => onPatch(task.id, { assignee: me })); }}><Trans>Assign to me</Trans></Button>}
            </div>
          )}
        </div>
      </details>

      <p className="text-[11px] text-muted-foreground"><Trans>J / K: next / previous task · Enter: main action</Trans></p>
    </div>
  );
};
