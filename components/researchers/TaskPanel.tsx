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
import { primaryActionOf, secondaryStatusesOf } from '../../lib/taskPanel';
import { PixelBtn } from './alignAtoms';
import { AssigneeSelect } from './AssigneeSelect';
import { DuplicateQualifyPanel, type QualifyMode } from './DuplicateQualifyPanel';
import { TaskEmailPanel } from './TaskEmailPanel';
import { TaskFollowUpActions } from './TaskFollowUpActions';

export type QualifyHandler = (args: { rowIds: number[]; principalRowId?: number; mode: QualifyMode; endDate?: string }) => Promise<void>;
/** Rows of a person to qualify: one loaded record per unqualified directory row (lib/directory/people.ts groupQualifiedRows). */
export type QualifyRow = { gristRowId: number; name: string; labo: string; confirmedOn: string };

export const STATUS_TONE: Record<TaskStatus, string> = {
  a_faire: 'bg-[rgba(231,111,154,.2)] text-[#b23b3b] dark:text-[#f08c8c]',
  en_cours: 'bg-[rgba(224,158,42,.25)] text-[#9a6a12] dark:text-[#f0c266]',
  en_attente: 'bg-white/70 dark:bg-white/10 text-ink dark:text-[#f5f2ea] border border-ink/10 dark:border-white/10',
  fait: 'bg-[rgba(31,122,77,.15)] text-[#1f7a4d] dark:text-[#5fd39a]',
  abandonnee: 'bg-ink/5 dark:bg-white/5 text-muted dark:text-[#8f897c]',
  resolue_auto: 'bg-[rgba(31,122,77,.15)] text-[#1f7a4d] dark:text-[#5fd39a]',
};

/** Marks the button Enter presses (TasksPage shortcuts): the main action of the task. */
const PRIMARY = { 'data-task-primary': '' };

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
}

/**
 * Panel of the open task, next to the list (docs/domaines/taches-doublons.md): who and why, the clues, the one action
 * that concludes the task (lib/taskPanel.ts primaryActionOf), the other status changes as links, then the history and
 * the details, folded. Closing the task opens the next one (TasksPage).
 */
export const TaskPanel: React.FC<Props> = ({
  task, position, onStep, onClose, me, researcher, onTransition, onPatch, onHandOver, onOpenResearcher, onWritten, structures,
  mergePairs, onMerge, onUidSwitched, qualifyRows, onQualify, light,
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
  useEffect(() => { loadEvents(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [task.id, task.statut, task.assignee]);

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
  const qualify = (args: { mode: QualifyMode; principalRowId?: number; endDate?: string }) => run(async () => {
    await onQualify!({ rowIds: qualifyRows.map((r) => r.gristRowId), ...args });
    const main = qualifyRows.find((r) => r.gristRowId === args.principalRowId);
    await onTransition(task.id, 'fait', {
      resolution: args.mode === 'a_revoir' ? t`Set aside (to review)` : args.mode === 'concomitant'
        ? t`Concurrent affiliations, main row ${main?.labo || '∅'}` : t`Successive affiliations, main row ${main?.labo || '∅'}`,
    });
  });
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
  const linkCls = 'font-semibold text-muted dark:text-[#8f897c] underline underline-offset-2 hover:text-ink dark:hover:text-[#f5f2ea] disabled:opacity-50';
  const metaRow = (label: React.ReactNode, value: React.ReactNode) => (
    <><dt className="text-muted dark:text-[#8f897c]">{label}</dt><dd className="text-ink dark:text-[#f5f2ea] min-w-0 break-words">{value}</dd></>
  );

  return (
    <div className="space-y-4 text-[13px]">
      <div className="flex items-center gap-2 text-[12px] font-semibold text-muted dark:text-[#8f897c]">
        <span className="truncate">{family ? familyLabel(family) : typeLabel}</span>
        {position && <span className="whitespace-nowrap">· {position.index + 1} / {position.total}</span>}
        <span className="flex-1" />
        <button type="button" onClick={() => onStep(-1)} disabled={!position || position.index === 0} aria-label={t`Previous task`} title={t`Previous task (K)`}
          className="inline-flex items-center justify-center w-8 h-8 rounded-full hover:bg-ink/10 dark:hover:bg-white/10 disabled:opacity-40"><ChevronLeft className="w-4 h-4" /></button>
        <button type="button" onClick={() => onStep(1)} disabled={!!position && position.index >= position.total - 1} aria-label={t`Next task`} title={t`Next task (J)`}
          className="inline-flex items-center justify-center w-8 h-8 rounded-full hover:bg-ink/10 dark:hover:bg-white/10 disabled:opacity-40"><ChevronRight className="w-4 h-4" /></button>
        <button type="button" onClick={onClose} aria-label={t`Close the panel`}
          className="inline-flex items-center justify-center w-8 h-8 rounded-full hover:bg-ink/10 dark:hover:bg-white/10"><X className="w-4 h-4" /></button>
      </div>

      <div className="space-y-1">
        <h3 className="font-disp text-[17px] font-bold leading-snug text-ink dark:text-[#f5f2ea]">{taskHeadline(task)}</h3>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {task.chercheur || task.uid_dyna ? (
            <span className="inline-flex items-center gap-1 font-semibold text-ink dark:text-[#f5f2ea]">
              <User className="w-3.5 h-3.5 shrink-0" /> {task.nom || task.uid_dyna}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[12px] font-bold text-[#9a6a12] dark:text-[#f0c266]" title={t`No Directory record linked to this task`}>
              <AlertTriangle className="w-3.5 h-3.5" /> <Trans>To complete</Trans>
            </span>
          )}
          {task.labo && <span className="text-muted dark:text-[#8f897c]">· {task.labo}</span>}
          {(task.chercheur || task.uid_dyna) && (
            <button type="button" onClick={onOpenResearcher} className={`text-[12px] ${linkCls}`}><Trans>Open the record</Trans></button>
          )}
          {task.statut !== 'a_faire' && task.statut !== 'en_cours' && (
            <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap ${STATUS_TONE[task.statut]}`}>{i18n._(STATUS_LABELS[task.statut])}</span>
          )}
        </div>
      </div>

      {guidance ? (
        <div className="rounded-2xl bg-accent/10 px-3 py-2 space-y-1 text-ink dark:text-[#f5f2ea]">
          <p>{i18n._(guidance.why)}</p>
          <p className="font-semibold">{i18n._(guidance.todo)}</p>
        </div>
      ) : (
        <p className="font-semibold text-ink dark:text-[#f5f2ea]">{typeLabel}</p>
      )}
      {task.description && <p className="whitespace-pre-wrap text-ink dark:text-[#f5f2ea]">{task.description}</p>}
      {task.lien && (
        <a href={task.lien} target="_blank" rel="noopener noreferrer" className="btn-pill h-8 text-[12px] w-fit"><ExternalLink className="w-3.5 h-3.5" /> <Trans>Open the link</Trans></a>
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
            <button type="button" onClick={() => onMerge([qualifyRows[0].gristRowId, qualifyRows[1].gristRowId])} className="btn-pill h-8 text-[12px]"
              title={t`Same person entered twice in the same lab: merge the two rows instead of qualifying them`}>
              <GitMerge className="w-3.5 h-3.5" /> <Trans>Open the merge assistant</Trans>
            </button>
          )}
          <DuplicateQualifyPanel rows={qualifyRows} busy={busy} onQualify={qualify} />
        </>
      )}
      {primary === 'merge' && onMerge && (
        <div className="flex flex-wrap gap-2">
          {mergePairs.map((p, i) => (
            <PixelBtn key={p.uids.join('+')} onClick={() => onMerge(p.rowIds)} {...(i === 0 ? PRIMARY : {})}
              tone={i === 0 ? 'bg-ink text-white hover:bg-black dark:bg-accent dark:text-ink dark:hover:bg-accent-strong' : undefined}
              title={t`The task closes itself at the next detection, once the records are merged`}>
              <GitMerge className="w-4 h-4" /> {mergePairs.length > 1 ? t`Merge ${p.uids[0]} + ${p.uids[1]}` : t`Open the merge assistant`}
            </PixelBtn>
          ))}
        </div>
      )}
      {primary === 'uid_switch' && (!confirmSwitch ? (
        <PixelBtn onClick={() => setConfirmSwitch(true)} disabled={busy} {...PRIMARY} tone="bg-ink text-white hover:bg-black dark:bg-accent dark:text-ink dark:hover:bg-accent-strong">
          <ArrowRightLeft className="w-4 h-4" /> <Trans>Switch to the LDAP uid</Trans>
        </PixelBtn>
      ) : (
        <div className="flex flex-col gap-2 rounded-2xl border border-ink/10 dark:border-white/10 p-3 bg-white/60 dark:bg-white/5">
          <p className="text-[12px] text-ink dark:text-[#f5f2ea]">
            <Trans>Every row of the record moves from <b className="font-mono">{switchFrom}</b> to <b className="font-mono">{switchTo}</b>. Check the warnings above first.</Trans>
            {' '}<Trans>If CRISalid knows the record under its former key, a task « Rename in CRISalid » is opened.</Trans>
          </p>
          <div className="flex gap-2 justify-end">
            <button className="btn-pill h-8 text-[12px]" onClick={() => setConfirmSwitch(false)} disabled={busy}><Trans>Cancel</Trans></button>
            <button className="btn-pill-dark h-8 text-[12px]" onClick={() => switchUid(switchTo)} disabled={busy} {...PRIMARY}><Trans>Switch to {switchTo}</Trans></button>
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
        <PixelBtn disabled={busy} onClick={() => changeStatus('fait')} {...PRIMARY} tone="bg-[#1f7a4d] text-white hover:bg-[#186540]">
          <Trans>Mark as done</Trans>
        </PixelBtn>
      )}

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
      {secondary.length > 0 && !pending && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]">
          {secondary.map((s) => (
            <button key={s} type="button" disabled={busy} onClick={() => changeStatus(s)} className={linkCls}>{actionLabel(s)}</button>
          ))}
        </div>
      )}
      {error && <p className="font-semibold text-[#b23b3b] dark:text-[#f08c8c]">{error}</p>}

      <details className="group rounded-2xl border border-ink/10 dark:border-white/10 bg-white/40 dark:bg-white/[.03]">
        <summary className="cursor-pointer select-none px-3 py-2 font-semibold text-ink dark:text-[#f5f2ea] flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-muted-lighter" /> {events ? t`History (${events.length})` : t`History`}
        </summary>
        <div className="px-3 pb-3 space-y-2">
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
              onKeyDown={(e) => { if (e.key === 'Enter' && comment.trim()) sendComment(); }} />
            <button className="btn-pill h-8 text-[12px]" disabled={busy || !comment.trim()} onClick={sendComment}><Trans>Send</Trans></button>
          </div>
        </div>
      </details>

      <details className="rounded-2xl border border-ink/10 dark:border-white/10 bg-white/40 dark:bg-white/[.03]">
        <summary className="cursor-pointer select-none px-3 py-2 font-semibold text-ink dark:text-[#f5f2ea]"><Trans context="tasks">Details</Trans></summary>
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
              <AssigneeSelect value={assignee} onChange={setAssignee} className="input-soft !h-8 !py-1 text-[12px] w-56" />
              <button className="btn-pill h-8 text-[12px]" disabled={busy || assignee.trim() === (task.assignee || '')} onClick={() => run(() => onPatch(task.id, { assignee: assignee.trim() }))}><Trans>Reassign</Trans></button>
              {me && assignee.trim() !== me && <button className="btn-pill h-8 text-[12px]" disabled={busy} onClick={() => { setAssignee(me); run(() => onPatch(task.id, { assignee: me })); }}><Trans>Assign to me</Trans></button>}
            </div>
          )}
        </div>
      </details>

      <p className="text-[11px] text-muted-light dark:text-[#8f897c]"><Trans>J / K: next / previous task · Enter: main action</Trans></p>
    </div>
  );
};
