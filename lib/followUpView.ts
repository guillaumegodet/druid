/**
 * « Mon suivi » page (components/followUp/FollowUpPage.tsx): what the page derives from the summary of
 * /api/follow-up/summary (lib/followUpSummary.ts) — totals per lab and per family, the families shown for the roles
 * held, the columns of the per-lab table, the badge of the navigation bar. No text here: lib/followUp.ts holds them.
 */
import type { FollowUpLabSummary, FollowUpSummary } from './followUpSummary';
import { TASK_FAMILIES, alignCellFamilies, type AlignFamily, type FollowUpAudience, type FollowUpFamily, type TaskFamily } from './followUpFamilies';
import type { PersonAlignCell, PersonAlignRow } from './directory/alignments';
import { normalizeAcronym } from './normalize';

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

/** Cards of the page for the labs given, by block: the families of each role held, counted over the labs where it is
 * held. The arrivals need LDAP, the alignment families its count. */
export const cardsOf = (summary: Pick<FollowUpSummary, 'arrivalsAt' | 'alignmentAt'>, labs: FollowUpLabSummary[]) =>
  audiencesOf(labs).map((audience) => {
    const held = labs.filter((l) => l.roles.includes(audience));
    return {
      audience,
      cards: FAMILIES_BY_AUDIENCE[audience]
        .filter((f) => (f === 'arrivals' ? summary.arrivalsAt !== null : ['proposed', 'review'].includes(f) ? summary.alignmentAt !== null : true))
        .map((family) => ({ family, count: familyTotal(held, family) })),
    };
  });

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

/** Lab chosen on « Mon suivi » itself: the page opens on it again when « ← Mon suivi » brings the viewer back. */
export const FOLLOW_UP_LAB_URL_KEY = 'followLab';
/** Lab of the task list (lib/tasks.ts taskLabKey). */
export const TASK_LAB_URL_KEY = 'taskLab';
/** Family of « Mon suivi » of the task list (scripts/lib/follow_up.mjs TASK_FAMILIES). */
export const TASK_FAMILY_URL_KEY = 'taskFamily';
/** Task open in the panel of the task list (its id): a link to a task opens on it. */
export const TASK_URL_KEY = 'task';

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

// --- Alignment page -----------------------------------------------------------------------------------------------
// The two alignment cards open the unified alignment page (components/researchers/UnifiedAlignPage.tsx) on one lab and
// one family; the page also keeps its group and source filters there.

/** Lab of the alignment page: the follow-up key (normalized acronym) or a label of the diff. */
export const ALIGN_LAB_URL_KEY = 'alignLab';
/** Family of « Mon suivi » (lib/followUpFamilies.ts AlignFamily) shown by the alignment page. */
export const ALIGN_KIND_URL_KEY = 'alignKind';
export const ALIGN_GROUP_URL_KEY = 'alignGroup';
export const ALIGN_SOURCE_URL_KEY = 'alignSource';

/** Keys a card of « Mon suivi » leaves in the URL, cleared when the navigation bar opens another screen. The task lab
 * stays: the task list also sets it on its own. */
export const FOLLOW_UP_URL_KEYS = [TASK_FAMILY_URL_KEY, ALIGN_LAB_URL_KEY, ALIGN_KIND_URL_KEY, ALIGN_GROUP_URL_KEY, ALIGN_SOURCE_URL_KEY];

export const isAlignFamily = (value: string): value is AlignFamily => value === 'proposed' || value === 'review';

/** Lab of the alignment page for a URL value: the label of the diff whose normalized acronym matches it; the only lab
 * of a restricted page when the URL names none (a correspondent of one lab). */
export const alignLabOf = (options: string[], urlValue: string, onlyOne: boolean): string => {
  const wanted = normalizeAcronym(urlValue.trim());
  if (wanted) return options.find((l) => normalizeAcronym(l.trim()) === wanted) ?? '';
  return onlyOne && options.length === 1 ? options[0] : '';
};

/** Whether a cell (person × source) belongs to the family of a card; staff without research duty are not followed
 * (lib/followUpFamilies.ts alignRowFamilies). */
export const cellInFamily = (row: Pick<PersonAlignRow, 'group'>, cell: PersonAlignCell | undefined, family: AlignFamily): boolean =>
  row.group !== 'hors_recherche' && alignCellFamilies(cell).includes(family);
