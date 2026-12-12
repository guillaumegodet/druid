/**
 * « Mon suivi » page (components/followUp/FollowUpPage.tsx): what the page derives from the summary of
 * /api/follow-up/summary (lib/followUpSummary.ts) — totals per lab and per family, the families shown for the roles
 * held, the columns of the per-lab table, the badge of the navigation bar. No text here: lib/followUp.ts holds them.
 */
import type { FollowUpLabSummary, FollowUpSummary } from './followUpSummary';
import { TASK_FAMILIES, type FollowUpAudience, type FollowUpFamily, type TaskFamily } from './followUpFamilies';

/** Cards of each block, in display order (the keys of lib/followUp.ts FOLLOW_UP_CARDS, by audience). */
export const FAMILIES_BY_AUDIENCE: Record<Exclude<FollowUpAudience, 'central'>, FollowUpFamily[]> = {
  management: ['arrivals', 'new_arrivals', 'departures', 'undated_departures', 'still_here', 'new_doctors', 'records'],
  identifiers: ['proposed', 'review', 'contact', 'doubtful'],
};

/** Columns of the per-lab table: a few families gathered under one heading. */
export type FollowUpColumn = 'arrivals' | 'departures' | 'doctors' | 'records' | 'identifiers';
export const TABLE_COLUMNS: Record<FollowUpColumn, FollowUpFamily[]> = {
  arrivals: ['arrivals', 'new_arrivals'],
  departures: ['departures', 'undated_departures', 'still_here'],
  doctors: ['new_doctors'],
  records: ['records'],
  identifiers: ['proposed', 'review', 'contact', 'doubtful'],
};

/** Actions of one lab (its cards, for the roles held there). */
export const labTotal = (lab: FollowUpLabSummary): number =>
  Object.values(lab.actions).reduce<number>((n, v) => n + (v ?? 0), 0);

/** Actions of one family over the labs given. */
export const familyTotal = (labs: FollowUpLabSummary[], family: FollowUpFamily): number =>
  labs.reduce((n, l) => n + (l.actions[family] ?? 0), 0);

/** Actions of one column of the table, for one lab. */
export const columnTotal = (lab: FollowUpLabSummary, column: FollowUpColumn): number =>
  TABLE_COLUMNS[column].reduce((n, f) => n + (lab.actions[f] ?? 0), 0);

/** Audiences held in at least one of the labs given, in the order of the page (management first). */
export const audiencesOf = (labs: FollowUpLabSummary[]): Exclude<FollowUpAudience, 'central'>[] =>
  (['management', 'identifiers'] as const).filter((a) => labs.some((l) => l.roles.includes(a)));

/** Columns of the table worth showing: those of the roles held. */
export const columnsOf = (labs: FollowUpLabSummary[]): FollowUpColumn[] => {
  const audiences = audiencesOf(labs);
  return (Object.keys(TABLE_COLUMNS) as FollowUpColumn[])
    .filter((c) => (c === 'identifiers' ? audiences.includes('identifiers') : audiences.includes('management')));
};

/** Cases settled over the last 30 days, for the labs given. */
export const settledTotal = (labs: FollowUpLabSummary[]): number =>
  labs.reduce((n, l) => n + l.settled.tasks + l.settled.tasksAuto + l.settled.alignment + l.settled.confirmations, 0);

/** Memberships of the labs given (role management): the confirmation gauge, summed. */
export const membershipsOf = (labs: FollowUpLabSummary[]) => labs.reduce(
  (m, l) => (l.memberships
    ? { current: m.current + l.memberships.current, notConfirmed: m.notConfirmed + l.memberships.notConfirmed,
      toReconfirm: m.toReconfirm + l.memberships.toReconfirm, recentNotConfirmed: m.recentNotConfirmed + l.memberships.recentNotConfirmed }
    : m),
  { current: 0, notConfirmed: 0, toReconfirm: 0, recentNotConfirmed: 0 },
);

/** Labs of the table: most actions first, then by acronym. */
export const labsByTotal = (labs: FollowUpLabSummary[]): FollowUpLabSummary[] =>
  [...labs].sort((a, b) => labTotal(b) - labTotal(a) || a.lab.localeCompare(b.lab));

/**
 * Number of the badge in the navigation bar: every action of the viewer's labs. The quality gauges and the
 * memberships never count (D7, D10). null when there is nothing to show: no summary, or an institution-wide view
 * (all the labs: a four-digit total would mean nothing, principle 5 of the plan).
 */
export const badgeCount = (summary: FollowUpSummary | null, institutionWide: boolean): number | null =>
  !summary || institutionWide ? null : summary.labs.reduce((n, l) => n + labTotal(l), 0);

// --- Direct links -------------------------------------------------------------------------------------------------
// The cards open the existing screens already filtered; the filters live in the URL so that a link can be shared and
// survives a reload. Not the `lab` key of the People filters: URL keys survive navigation, and the People lab would
// filter the tasks too.

/** Lab of the task list (lib/tasks.ts taskLabKey). */
export const TASK_LAB_URL_KEY = 'taskLab';
/** Family of « Mon suivi » of the task list (scripts/lib/follow_up.mjs TASK_FAMILIES). */
export const TASK_FAMILY_URL_KEY = 'taskFamily';

export const isTaskFamily = (value: string): value is TaskFamily => Object.prototype.hasOwnProperty.call(TASK_FAMILIES, value);

/** Value of a key of the current URL ('' when absent). */
export const readUrlKey = (key: string): string => new URLSearchParams(window.location.search).get(key) ?? '';

/** Sets (or removes, when empty) a key of the current URL, without a history entry. */
export const writeUrlKey = (key: string, value: string): void => {
  const p = new URLSearchParams(window.location.search);
  if (value) p.set(key, value); else p.delete(key);
  window.history.replaceState(window.history.state, '', `${window.location.pathname}?${p.toString()}`);
};

/** Open tasks one card of « Mon suivi » counts: its family, in one lab or in every lab. */
export const openTasksOf = <T extends { type: string; labo: string; statut: string }>(tasks: T[], family: TaskFamily, lab: string | null, labKey: (labo: string) => string, isOpen: (statut: T['statut']) => boolean): T[] =>
  tasks.filter((x) => isOpen(x.statut) && TASK_FAMILIES[family].types.includes(x.type as never) && (!lab || labKey(x.labo) === lab));
