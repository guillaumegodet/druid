// Filters of the task list (components/researchers/TasksPage.tsx, central team and correspondent views): the status
// view, the lab, the family pills, the search, and the criteria kept under « More filters » (base, channel, type,
// « mine »). Pure functions, tested in lib/__tests__/taskFilters.test.ts. See docs/domaines/taches-doublons.md.
import { isOpenStatus, taskLabKey, type Task, type TaskBase, type TaskCanal, type TaskStatus } from './tasks';
import { familyOfTaskType, type TaskFamily } from './followUpFamilies';

/** Status view of the list. The first three are the segmented control; `open` and `all` are under « More filters ». */
export type TaskStatusView = 'todo' | 'waiting' | 'closed' | 'open' | 'all';
export type SegmentedStatusView = 'todo' | 'waiting' | 'closed';
export const SEGMENTED_STATUS_VIEWS: readonly SegmentedStatusView[] = ['todo', 'waiting', 'closed'];
export const STATUS_VIEWS: readonly TaskStatusView[] = [...SEGMENTED_STATUS_VIEWS, 'open', 'all'];

/** Does a status belong to a view? « In progress » counts as « to do »: the screen no longer shows it apart. */
export const inStatusView = (view: TaskStatusView, status: TaskStatus): boolean => {
  if (view === 'todo') return status === 'a_faire' || status === 'en_cours';
  if (view === 'waiting') return status === 'en_attente';
  if (view === 'closed') return !isOpenStatus(status);
  if (view === 'open') return isOpenStatus(status);
  return true;
};

export interface TaskListFilters {
  status: TaskStatusView;
  /** taskLabKey of the lab, '' = all labs. */
  lab: string;
  family: TaskFamily | '';
  base: TaskBase | '';
  canal: TaskCanal | '';
  type: string;
  /** Tasks assigned to or taken over by `me`. */
  mine: boolean;
  query: string;
}

export const DEFAULT_TASK_FILTERS: TaskListFilters = { status: 'todo', lab: '', family: '', base: '', canal: '', type: '', mine: false, query: '' };

/** Criteria of « More filters » that differ from the defaults: the count on the button and the removable pills. */
export type MoreFilterKey = 'status' | 'base' | 'canal' | 'type' | 'mine';
export const activeMoreFilters = (f: TaskListFilters): MoreFilterKey[] => {
  const keys: MoreFilterKey[] = [];
  if (!(SEGMENTED_STATUS_VIEWS as readonly string[]).includes(f.status)) keys.push('status');
  if (f.base) keys.push('base');
  if (f.canal) keys.push('canal');
  if (f.type) keys.push('type');
  if (f.mine) keys.push('mine');
  return keys;
};

/** The filters without one criterion of « More filters » (the cross of its pill). */
export const withoutMoreFilter = (f: TaskListFilters, key: MoreFilterKey): TaskListFilters =>
  key === 'mine' ? { ...f, mine: false } : { ...f, [key]: DEFAULT_TASK_FILTERS[key] };

const inLab = (f: TaskListFilters, x: Task): boolean => !f.lab || taskLabKey(x.labo) === f.lab;
const inFamily = (f: TaskListFilters, x: Task): boolean => !f.family || familyOfTaskType(x.type) === f.family;

/** Count of each segmented view, for the lab and the family chosen (the other criteria do not change it). */
export const statusViewCounts = (tasks: Task[], f: TaskListFilters): Record<SegmentedStatusView, number> => {
  const c = { todo: 0, waiting: 0, closed: 0 };
  for (const x of tasks) {
    if (!inLab(f, x) || !inFamily(f, x)) continue;
    if (inStatusView('todo', x.statut)) c.todo++;
    else if (inStatusView('waiting', x.statut)) c.waiting++;
    else c.closed++;
  }
  return c;
};

/** Families of the lab chosen, in the status view, most tasks first. The family chosen stays listed, at 0 if need be. */
export const familyCounts = (tasks: Task[], f: TaskListFilters): [TaskFamily, number][] => {
  const c = new Map<TaskFamily, number>();
  for (const x of tasks) {
    if (!inLab(f, x) || !inStatusView(f.status, x.statut)) continue;
    const family = familyOfTaskType(x.type);
    c.set(family, (c.get(family) || 0) + 1);
  }
  if (f.family && !c.has(f.family)) c.set(f.family, 0);
  return [...c.entries()].sort((a, b) => b[1] - a[1]);
};

/** Types of the family chosen, in the lab and the status view, most tasks first (the type filter needs a family). */
export const typeCounts = (tasks: Task[], f: TaskListFilters): [string, number][] => {
  if (!f.family) return [];
  const c = new Map<string, number>();
  for (const x of tasks) {
    if (inLab(f, x) && inFamily(f, x) && inStatusView(f.status, x.statut)) c.set(x.type, (c.get(x.type) || 0) + 1);
  }
  if (f.type && !c.has(f.type)) c.set(f.type, 0);
  return [...c.entries()].sort((a, b) => b[1] - a[1]);
};

/** Rows of the list: every criterion; the open tasks first, the oldest first (they wait the longest), then the closed
 * ones, the most recently closed first. */
export const filterTasks = (tasks: Task[], f: TaskListFilters, me: string): Task[] => {
  const q = f.query.trim().toLowerCase();
  return tasks
    .filter((x) => inLab(f, x) && inFamily(f, x) && inStatusView(f.status, x.statut))
    .filter((x) => (!f.base || x.base === f.base) && (!f.canal || x.canal === f.canal) && (!f.type || x.type === f.type))
    .filter((x) => !f.mine || x.assignee === me || x.pris_par === me)
    .filter((x) => !q || `${x.titre} ${x.nom} ${x.labo} ${x.description} ${x.uid_dyna}`.toLowerCase().includes(q))
    .sort((a, b) => {
      const openA = isOpenStatus(a.statut);
      if (openA !== isOpenStatus(b.statut)) return openA ? -1 : 1;
      return openA ? String(a.cree_le).localeCompare(String(b.cree_le))
        : String(b.fait_le || b.cree_le).localeCompare(String(a.fait_le || a.cree_le));
    });
};

/** Title of a task without the person's name the detection rules append (« … — MARTIN Paul »): the list shows the
 * person in a column of its own. */
export const taskHeadline = (x: Pick<Task, 'titre' | 'nom'>): string => {
  const name = x.nom.trim();
  const suffix = ` — ${name}`;
  return name && x.titre.toLowerCase().endsWith(suffix.toLowerCase()) ? x.titre.slice(0, -suffix.length).trimEnd() : x.titre;
};

/** First line of the description of a task: the clue the list shows under its title ('' when there is none). */
export const taskClue = (x: Pick<Task, 'description'>): string => String(x.description ?? '').split('\n').map((l) => l.trim()).find(Boolean) ?? '';

/** Key of the record a task is about (its uid, or its directory row), '' when it names none. */
const recordKeyOf = (x: Task): string => (x.uid_dyna ? `u:${x.uid_dyna.toLowerCase()}` : x.chercheur ? `r:${x.chercheur}` : '');

/** For each task, how many other open tasks the same record has (« + 1 other task » in the list). */
export const otherOpenTasksOf = (tasks: Task[]): Map<number, number> => {
  const byRecord = new Map<string, number>();
  for (const x of tasks) {
    const key = recordKeyOf(x);
    if (key && isOpenStatus(x.statut)) byRecord.set(key, (byRecord.get(key) || 0) + 1);
  }
  const others = new Map<number, number>();
  for (const x of tasks) {
    const n = (byRecord.get(recordKeyOf(x)) || 0) - (isOpenStatus(x.statut) ? 1 : 0);
    if (recordKeyOf(x) && n > 0) others.set(x.id, n);
  }
  return others;
};
