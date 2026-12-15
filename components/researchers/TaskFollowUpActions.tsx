import React, { useEffect, useState } from 'react';
import { CalendarCheck, HelpCircle, Undo2, UserCheck, UserRound } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Researcher, Structure } from '../../types';
import { isHandedOver, isOpenStatus, type Task } from '../../lib/tasks';
import type { TasksState } from '../../hooks/useTasks';
import { AffiliationHistoryApi, affiliationHistoryKey, suggestedEndDate } from '../../lib/affiliationHistory';
import {
  arrivalDraftOf, arrivalGapsOf, completionOf, defenceDateOf, membershipOf, membershipsToEnd, taskActionOf, teamsOfLab, typedDate, type ArrivalDraft,
} from '../../lib/followUpActions';
import { DirectoryApi } from '../../lib/directoryApi';
import { todayIso } from '../../lib/dates';
import { ArrivalFields } from '../followUp/ArrivalFields';
import { GristService } from '../../lib/gristService';
import { apiErrorText } from '../../lib/apiErrors';
import { SHORT_DATE_TIME, fmtDateTime } from '../../lib/format';
import { PixelBtn } from './alignAtoms';
import { PRIMARY_ACTION } from '../../lib/taskPanel';

interface Props {
  task: Task;
  researcher?: Researcher;
  onTransition: TasksState['transition'];
  onHandOver: TasksState['handOver'];
  /** Opens the record (status or membership to change there). */
  onOpenResearcher: () => void;
  /** After a record was written: reload of the directory. Absent = read-only instance (no write gesture). */
  onWritten?: () => void;
  /** Correspondent of « Mon suivi »: « I don't know » sends the task to the central team. */
  correspondent: boolean;
  /** Super admin: hands a task sent back by a lab back to it. */
  centralTeam: boolean;
  /** Structures (the teams of a new arrival's lab). */
  structures?: Structure[];
}

/**
 * « Mon suivi » (docs/domaines/taches-doublons.md, § « Chaque action demande la valeur qui la conclut »): the value that
 * closes a task, asked for before the task is closed. A departure is confirmed with its date (proposed by the career
 * path) and written as the end of the person's open memberships in the task's lab; a new doctor leaves (date proposed:
 * the defence) or stays (status changed on the record); an ended record still active locally is gone for good or
 * corrected on the record. « I don't know » sends the task to the central team (decision D13).
 */
export const TaskFollowUpActions: React.FC<Props> = ({ task, researcher, onTransition, onHandOver, onOpenResearcher, onWritten, correspondent, centralTeam, structures = [] }) => {
  const { t } = useLingui();
  const action = taskActionOf(String(task.type));
  const open = isOpenStatus(task.statut);
  const [date, setDate] = useState(() => (action === 'doctor' ? defenceDateOf(task.description) : ''));
  const [proposedBy, setProposedBy] = useState<'career' | 'defence' | null>(() => (date ? 'defence' : null));
  const [unknown, setUnknown] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // New arrival to complete: the membership the task names (its directory row), what it misses, the values typed.
  const membershipId = Number(task.chercheur) || 0;
  const membership = action === 'arrival' && researcher ? membershipOf(researcher, membershipId) : undefined;
  const teams = membership ? teamsOfLab(structures, membership.structureName || task.labo) : [];
  const gaps = membership ? arrivalGapsOf(membership, teams.length > 0) : [];
  const [draft, setDraft] = useState<ArrivalDraft | null>(null);
  useEffect(() => {
    setDraft(membership && researcher ? arrivalDraftOf(researcher, membership, todayIso()) : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- per task, once its record is loaded
  }, [task.id, !!membership]);

  // Departure date proposed by the career path (same date as the « Report the departures in batch » window).
  useEffect(() => {
    if (action !== 'departure' || !open || !researcher) return;
    const key = affiliationHistoryKey(researcher);
    if (!key) return;
    let cancelled = false;
    AffiliationHistoryApi.get(key).then(({ entry }) => {
      const proposed = suggestedEndDate(entry.signals, researcher.employment?.endDate);
      if (!cancelled && proposed) {
        setDate((d) => d || proposed);
        setProposedBy('career');
      }
    }).catch(() => { /* no career path: the date is typed */ });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per task
  }, [task.id]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try { await fn(); }
    catch (e) { setError(apiErrorText(e) || t`Action failed`); }
    finally { setBusy(false); }
  };

  if (!open) return null;
  if (isHandedOver(task)) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-ink/5 dark:bg-white/5 px-3 py-2 text-[12px] text-ink dark:text-[#f5f2ea]">
        <HelpCircle className="w-4 h-4 shrink-0" />
        <span><Trans>Sent to the central team by {task.renvoye_par} on {fmtDateTime(task.renvoye_le, SHORT_DATE_TIME)}: the lab did not know.</Trans></span>
        {centralTeam && (
          <button type="button" className="btn-pill h-8 text-[12px] ml-auto" disabled={busy} onClick={() => run(() => onHandOver(task.id, { back: true }))}>
            <Undo2 className="w-3.5 h-3.5" /> <Trans>Hand back to the lab</Trans>
          </button>
        )}
        {error && <p className="w-full text-[#b23b3b] dark:text-[#f08c8c]">{error}</p>}
      </div>
    );
  }
  if (!action && !correspondent) return null;

  const value = typedDate(date);
  const ends = researcher ? membershipsToEnd(researcher, task.labo) : [];
  const canWriteEnd = !!onWritten && !!researcher && ends.length > 0;
  const endMemberships = (resolution: string) => run(async () => {
    await GristService.confirmMemberships(ends.map((recordId) => ({ recordId, endDate: value })));
    await onTransition(task.id, 'fait', { resolution });
    onWritten?.();
  });
  const confirmDeparture = () => endMemberships(t`Departure confirmed, end of membership ${value}`);
  const doctorLeaves = () => endMemberships(t`New doctor left the lab, end of membership ${value}`);

  // Enter in the date field confirms, as Enter elsewhere in the panel presses the main action.
  const dateField = (label: React.ReactNode, onConfirm: () => void) => (
    <label className="flex flex-col gap-1 text-[12px] text-muted dark:text-[#8f897c]">
      <span className="font-semibold text-ink dark:text-[#f5f2ea]">{label}</span>
      <input type="text" value={date} onChange={(e) => setDate(e.target.value)} disabled={busy}
        onKeyDown={(e) => { if (e.key === 'Enter' && value && canWriteEnd && !busy) { e.preventDefault(); onConfirm(); } }} placeholder={t`YYYY, YYYY-MM or YYYY-MM-DD`}
        className="input-soft !h-9 w-64" aria-invalid={!!date && !value} />
      <span>
        {proposedBy === 'career' && <Trans>Proposed from the career path; the year or the month is enough.</Trans>}
        {proposedBy === 'defence' && <Trans>Proposed: the defence date; the year or the month is enough.</Trans>}
        {!proposedBy && <Trans>The year or the month is enough.</Trans>}
      </span>
      {!!date && !value && <span className="text-[#b23b3b] dark:text-[#f08c8c]"><Trans>Not a date.</Trans></span>}
    </label>
  );
  const noRow = researcher && !ends.length
    ? <p className="text-[12px] text-muted dark:text-[#8f897c]"><Trans>No open membership of this lab on the record: correct it on the record.</Trans></p>
    : null;

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-ink/10 dark:border-white/10 p-3 bg-white/60 dark:bg-white/5">
      {action === 'departure' && onWritten && (
        <>
          {dateField(<Trans>Departure date</Trans>, confirmDeparture)}
          {noRow}
          <div className="flex flex-wrap gap-2">
            <PixelBtn disabled={busy || !value || !canWriteEnd} onClick={confirmDeparture} {...PRIMARY_ACTION}
              tone="bg-[#1f7a4d] text-white hover:bg-[#186540]">
              <CalendarCheck className="w-4 h-4" /> <Trans>Confirm the departure</Trans>
            </PixelBtn>
            <PixelBtn disabled={busy} onClick={() => run(() => onTransition(task.id, 'abandonnee', { resolution: t`Still in the lab` }))}>
              <Trans>Still in the lab</Trans>
            </PixelBtn>
          </div>
        </>
      )}
      {action === 'doctor' && onWritten && (
        <>
          {dateField(<Trans>Leaves the lab on</Trans>, doctorLeaves)}
          {noRow}
          <div className="flex flex-wrap gap-2">
            <PixelBtn disabled={busy || !value || !canWriteEnd} onClick={doctorLeaves} {...PRIMARY_ACTION}
              tone="bg-[#1f7a4d] text-white hover:bg-[#186540]">
              <CalendarCheck className="w-4 h-4" /> <Trans>Leaves the lab</Trans>
            </PixelBtn>
            <PixelBtn disabled={busy} onClick={onOpenResearcher}
              title={t`Post-doc, ATER, lecturer…: change the employment type and the grade on the record; the task closes itself once the record no longer says PhD student`}>
              <UserRound className="w-4 h-4" /> <Trans>Stays: change the status on the record</Trans>
            </PixelBtn>
          </div>
        </>
      )}
      {action === 'still_here' && onWritten && (
        <div className="flex flex-wrap gap-2">
          <PixelBtn disabled={busy} onClick={() => run(() => onTransition(task.id, 'fait', { resolution: t`Gone: the end date is right` }))} {...PRIMARY_ACTION}
            tone="bg-[#1f7a4d] text-white hover:bg-[#186540]">
            <Trans>Gone: the end date is right</Trans>
          </PixelBtn>
          <PixelBtn disabled={busy} onClick={onOpenResearcher}
            title={t`Back in the lab, or end entered too early: correct the membership on the record (new membership with its arrival date, or end date)`}>
            <UserRound className="w-4 h-4" /> <Trans>Still here or back: correct the record</Trans>
          </PixelBtn>
        </div>
      )}
      {action === 'arrival' && onWritten && (!membership || !draft ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[12px] text-muted dark:text-[#8f897c]"><Trans>Membership not found among the loaded records: complete it on the record.</Trans></p>
          <PixelBtn disabled={busy} onClick={onOpenResearcher}><UserRound className="w-4 h-4" /> <Trans>Open the record</Trans></PixelBtn>
        </div>
      ) : gaps.length ? (
        <>
          <ArrivalFields draft={draft} onChange={setDraft} fields={gaps} teams={teams} disabled={busy} />
          <div>
            <PixelBtn disabled={busy || !completionOf(draft, gaps, teams)} {...PRIMARY_ACTION} tone="bg-[#1f7a4d] text-white hover:bg-[#186540]"
              onClick={() => run(async () => {
                await DirectoryApi.completeMembership({ membershipId, ...completionOf(draft, gaps, teams)! });
                await onTransition(task.id, 'fait', { resolution: t`Arrival completed` });
                onWritten();
              })}>
              <UserCheck className="w-4 h-4" /> <Trans>Save the arrival</Trans>
            </PixelBtn>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[12px] text-muted dark:text-[#8f897c]"><Trans>Nothing left to complete on this membership.</Trans></p>
          <PixelBtn disabled={busy} onClick={() => run(() => onTransition(task.id, 'fait', { resolution: t`Arrival completed` }))} {...PRIMARY_ACTION}><Trans>Close the task</Trans></PixelBtn>
        </div>
      ))}
      {correspondent && (unknown === null ? (
        <div>
          <button type="button" className="btn-pill h-8 text-[12px]" disabled={busy} onClick={() => setUnknown('')}
            title={t`The task goes to the central team and leaves your list`}>
            <HelpCircle className="w-3.5 h-3.5" /> <Trans>I don't know</Trans>
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <label className="text-[12px] text-muted dark:text-[#8f897c]"><Trans>The task goes to the central team. What do you know? (optional)</Trans></label>
          <input type="text" value={unknown} onChange={(e) => setUnknown(e.target.value)} className="input-soft" autoFocus disabled={busy} />
          <div className="flex gap-2 justify-end">
            <button className="btn-pill h-8 text-[12px]" onClick={() => setUnknown(null)} disabled={busy}><Trans>Cancel</Trans></button>
            <button className="btn-pill-dark h-8 text-[12px]" disabled={busy} onClick={() => run(() => onHandOver(task.id, { note: unknown.trim() }))}>
              <Trans>Send to the central team</Trans>
            </button>
          </div>
        </div>
      ))}
      {error && <p className="text-[12px] text-[#b23b3b] dark:text-[#f08c8c]">{error}</p>}
    </div>
  );
};
