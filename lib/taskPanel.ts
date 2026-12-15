// Task panel of the task list (components/researchers/TaskPanel.tsx): the one action that concludes a task, the
// secondary status changes, and the move from one task to the next. Pure functions, tested in
// lib/__tests__/taskPanel.test.ts. See docs/domaines/taches-doublons.md.
import { isHandedOver, isOpenStatus, nextStatuses, type Task, type TaskStatus } from './tasks';
import { taskActionOf } from './followUpActions';

/** The action shown first in the panel, by task type:
 * - `follow_up`: the value that closes the task (departure date, arrival fields…, TaskFollowUpActions);
 * - `qualify`: the rows of a person to qualify (DuplicateQualifyPanel);
 * - `merge`: the merge assistant on the records sharing an identifier;
 * - `uid_switch`: the switch of the record to its LDAP uid;
 * - `email`: the email to the researcher, prepared on demand;
 * - `mark_done`: « Mark as done » with an optional resolution (external link, IdRef, SoVisu+…);
 * - `none`: a closed task (only « Reopen » is left). */
/** Marks the element Enter presses in the panel (hooks/useTaskShortcuts.ts): the main action of the open task. */
export const PRIMARY_ACTION = { 'data-task-primary': '' } as const;

export type PrimaryAction = 'follow_up' | 'qualify' | 'merge' | 'uid_switch' | 'email' | 'mark_done' | 'none';

export interface PrimaryActionContext {
  /** Records can be written from the screen (absent on a read-only instance). */
  canWrite: boolean;
  /** Rows of the person to qualify (« affiliations to qualify »), when the qualification is available. */
  qualifyRows: number;
  /** Record pairs the merge assistant can open. */
  mergePairs: number;
  /** Switch to the LDAP uid offered (central team, annuaire_uid_ldap task). */
  uidSwitch: boolean;
  /** The task type has an email template. */
  email: boolean;
}

export const primaryActionOf = (task: Pick<Task, 'type' | 'statut' | 'renvoye_le'>, ctx: PrimaryActionContext): PrimaryAction => {
  if (!isOpenStatus(task.statut)) return 'none';
  // A task the lab sent back is the central team's: no value asked for, it is closed by hand.
  if (ctx.canWrite && taskActionOf(String(task.type)) && !isHandedOver(task)) return 'follow_up';
  if (ctx.qualifyRows > 1) return 'qualify';
  if (ctx.mergePairs > 0) return 'merge';
  if (ctx.uidSwitch) return 'uid_switch';
  if (ctx.email) return 'email';
  return 'mark_done';
};

/** Status changes offered as secondary links. « In progress » is no longer offered (the screen shows it with « to do »),
 * nor « back to to do » from it; « done » is the main button of `mark_done`; a correspondent closes a follow-up task
 * through the value it asks for, never with a bare « done » or « drop ». */
export const secondaryStatusesOf = (task: Pick<Task, 'type' | 'statut'>, primary: PrimaryAction, light: boolean): TaskStatus[] =>
  nextStatuses(task.statut).filter((s) => s !== 'en_cours'
    && !(s === 'a_faire' && task.statut === 'en_cours')
    && !(s === 'fait' && primary === 'mark_done')
    && !(light && taskActionOf(String(task.type)) && (s === 'fait' || s === 'abandonnee')));

/** Task `delta` rows away from `id` in the list (J / K): the first (or the last) one when none is open or the open one is
 * not in the list; null on an empty list or past either end. */
export const stepTask = (rows: Pick<Task, 'id'>[], id: number | null, delta: 1 | -1): number | null => {
  if (!rows.length) return null;
  const i = id == null ? -1 : rows.findIndex((x) => x.id === id);
  if (i < 0) return (delta > 0 ? rows[0] : rows[rows.length - 1]).id;
  return rows[i + delta]?.id ?? null;
};

/** Task opened once `id` leaves the list (closed, on hold, sent to the central team): the next one, or the previous
 * one at the end of the list. */
export const taskAfterClose = (rows: Pick<Task, 'id'>[], id: number): number | null => {
  const i = rows.findIndex((x) => x.id === id);
  if (i < 0) return null;
  return rows[i + 1]?.id ?? rows[i - 1]?.id ?? null;
};
