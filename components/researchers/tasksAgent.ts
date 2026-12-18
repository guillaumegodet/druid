/**
 * @file tasksAgent.ts
 * @description The task list of « To process » and of « My follow-up » as seen by the assistant (lib/pageAgent.ts):
 * the filters, the number of tasks, the first rows and the open task. Filtering and opening only change the display;
 * changing the status of a task and confirming a departure write to the database, after the user's approval, through
 * the same routes as the buttons of the task panel. TasksPage connects it with usePageAgent().
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { i18n } from '@lingui/core';
import { flashHighlight, pageAction, type PageAction, type PageAgent } from '../../lib/pageAgent';
import { resolveNames } from '../../lib/globalPageActions';
import { NO_TASK_LAB, STATUS_LABELS, TASK_TYPES, isTaskType, nextStatuses, taskLabKey, type Task, type TaskStatus } from '../../lib/tasks';
import { TASK_GUIDANCE } from '../../lib/followUp';
import { familyOfTaskType, type TaskFamily } from '../../lib/followUpFamilies';
import { taskActionOf, typedDate } from '../../lib/followUpActions';
import { taskHeadline, type TaskStatusView } from '../../lib/taskFilters';

/** Filters of the list the assistant sets (the « More filters » of the central team other than the type stay as they are). */
export interface TaskAgentFilters {
  status: TaskStatusView;
  lab: string;
  family: TaskFamily | '';
  type: string;
  query: string;
}

export interface TasksAgentDeps {
  /** Correspondent of « My follow-up »: the tasks of its labs, no « open » / « all » views, no type filter. */
  light: boolean;
  filters: TaskAgentFilters;
  applyFilters: (filters: TaskAgentFilters) => void;
  /** Labs of the list (taskLabKey; NO_TASK_LAB for the tasks without a lab), families present, types of the family. */
  labs: string[];
  families: TaskFamily[];
  types: string[];
  /** Tasks of the list as filtered, in their order. */
  rows: Task[];
  openTask: Task | undefined;
  openTaskById: (id: number | null) => void;
  /** Opens the record of the task's researcher (another screen). */
  openRecord: (task: Task) => void;
  /** Changes the status of a task (audited as made by the assistant). */
  transition: (id: number, status: TaskStatus, extra: { motif?: string; resolution?: string }) => Promise<void>;
  /** Ends the open memberships of the task's lab at `date` and closes the task; null = no record writes on this screen. */
  confirmDeparture: ((task: Task, date: string) => Promise<void>) | null;
  /** Why a departure cannot be confirmed from the list for this task ('' = it can). */
  departureBlocker: (task: Task) => string;
  /** Live state, read after a change (the list follows the filters at the next render). */
  live: () => { filters: TaskAgentFilters; rows: Task[] };
}

const FILTERS = '[data-agent-target="task-filters"]';
const LIST = '[data-agent-target="task-list"]';
const PANEL = '[data-agent-target="task-panel"]';
const MAX_ROWS = 10;
const MAX_TEXT = 600;

const STATUS = { to_do: 'a_faire', in_progress: 'en_cours', waiting: 'en_attente', done: 'fait', dropped: 'abandonnee' } as const;
type StatusKey = keyof typeof STATUS;
const statusKeyOf = (s: TaskStatus): string => (Object.keys(STATUS) as StatusKey[]).find((k) => STATUS[k] === s) ?? s;

const clip = (text: string) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text);
const typeLabel = (type: string) => (isTaskType(type) ? i18n._(TASK_TYPES[type].label) : type);

/** One row of the list for the model: no e-mail, no description (open the task for it). */
const rowOf = (x: Task) => ({
  id: x.id, title: taskHeadline(x), type: x.type, person: x.nom || x.uid_dyna || '', lab: x.labo || '',
  status: statusKeyOf(x.statut), created: (x.cree_le || '').slice(0, 10),
});

/** What the model needs to explain a task and act on it. */
const detailOf = (x: Task, blocker: string) => {
  const guidance = isTaskType(x.type) ? TASK_GUIDANCE[x.type] : undefined;
  const action = taskActionOf(x.type);
  return {
    ...rowOf(x),
    type_label: typeLabel(x.type),
    family: familyOfTaskType(x.type),
    description: clip(x.description || ''),
    ...(guidance ? { why: i18n._(guidance.why), what_to_do: i18n._(guidance.todo) } : {}),
    ...(x.attente_motif ? { waiting_reason: x.attente_motif } : {}),
    ...(x.resolution ? { resolution: x.resolution } : {}),
    has_record: !!(x.chercheur || x.uid_dyna),
    allowed_statuses: nextStatuses(x.statut).map(statusKeyOf).filter((k) => k in STATUS),
    ...(action === 'departure' ? { departure: blocker ? `cannot be confirmed here: ${blocker}` : 'can be confirmed with confirm_departure' } : {}),
  };
};

/** Resolves when the list shows `wanted` filters (next render), at the latest after `timeoutMs`. */
function afterRender(live: TasksAgentDeps['live'], wanted: TaskAgentFilters, timeoutMs = 2000): Promise<{ rows: Task[] }> {
  const key = JSON.stringify(wanted);
  const started = Date.now();
  return new Promise((resolve) => {
    const check = () => {
      const state = live();
      if (JSON.stringify(state.filters) === key || Date.now() - started > timeoutMs) resolve(state);
      else setTimeout(check, 50);
    };
    check();
  });
}

export function buildTasksAgent(deps: TasksAgentDeps): PageAgent {
  /** A task the user can see: in the list as filtered, or open in the panel. */
  const visibleTask = (id: number): Task => {
    const task = deps.rows.find((x) => x.id === id) ?? (deps.openTask?.id === id ? deps.openTask : undefined);
    if (!task) throw new Error(`task ${id} is not in the list shown: filter the list or open the task first`);
    return task;
  };
  const statusViews: TaskStatusView[] = deps.light ? ['todo', 'waiting', 'closed'] : ['todo', 'waiting', 'closed', 'open', 'all'];
  const labNames = deps.labs.filter((l) => l !== NO_TASK_LAB);

  const filterParams = z.object({
    status: z.enum(statusViews as [TaskStatusView, ...TaskStatusView[]]).optional()
      .describe('todo (default: to do and in progress), waiting (on hold), closed' + (deps.light ? '' : ', open (to do and on hold), all')),
    lab: z.string().optional().describe(`Lab acronym; "none" for the tasks without a lab. Known: ${labNames.slice(0, 40).join(', ')}`),
    family: z.enum(['', ...deps.families] as [string, ...string[]]).optional().describe('Family of tasks (empty = all)'),
    ...(deps.light ? {} : { type: z.string().optional().describe('Task type within the family (needs a family)') }),
    search: z.string().optional().describe('Words searched in the title, the name, the lab'),
  });

  const actions: PageAction[] = [
    pageAction({
      name: 'filter_tasks',
      label: t`Filter the tasks`,
      description: 'Filters the task list. The filters given replace ALL the current ones (search included): repeat a ' +
        'current filter to keep it. Returns the number of tasks and the first rows (id, title, type, person, lab, status).',
      kind: 'read',
      params: filterParams,
      run: async (parsed) => {
        // `type` exists only for the central team (absent from the parameters of a correspondent's list).
        const args = parsed as z.infer<typeof filterParams> & { type?: string };
        const before = deps.filters;
        const lab = !args.lab ? '' : args.lab.trim().toLowerCase() === 'none' ? NO_TASK_LAB : taskLabKey(resolveNames(labNames, [args.lab], 'lab')[0]);
        const family = (args.family || '') as TaskFamily | '';
        let type = '';
        if (args.type) {
          if (!family) throw new Error('a task type needs a family');
          if (!deps.types.includes(args.type)) throw new Error(`unknown type in this family; known: ${deps.types.join(', ')}`);
          type = args.type;
        }
        const next: TaskAgentFilters = { status: args.status ?? 'todo', lab, family, type, query: args.search ?? '' };
        deps.applyFilters(next);
        flashHighlight(FILTERS);
        const shown = await afterRender(deps.live, next);
        return {
          output: { results: shown.rows.length, first_rows: shown.rows.slice(0, 5).map(rowOf) },
          change: t`tasks filtered: ${shown.rows.length}`,
          undo: () => deps.applyFilters(before),
        };
      },
    }),
    pageAction({
      name: 'open_task',
      label: t`Open a task`,
      description: 'Opens a task of the list beside it and returns its details: why it exists, what to do, the ' +
        'statuses it may take, and whether a departure can be confirmed from here.',
      kind: 'read',
      params: z.object({ task_id: z.number().int().describe('id of the task, from the rows') }),
      run: ({ task_id }) => {
        const task = visibleTask(task_id);
        const before = deps.openTask?.id ?? null;
        deps.openTaskById(task.id);
        setTimeout(() => flashHighlight(PANEL), 50);
        return {
          output: detailOf(task, deps.departureBlocker(task)),
          change: t`task opened: ${taskHeadline(task)}`,
          undo: () => deps.openTaskById(before),
        };
      },
    }),
    pageAction({
      name: 'open_task_record',
      navigates: true,
      label: t`Open the record of a task`,
      description: 'Opens the record of the researcher a task is about (another screen).',
      kind: 'read',
      params: z.object({ task_id: z.number().int() }),
      run: ({ task_id }) => {
        const task = visibleTask(task_id);
        if (!task.chercheur && !task.uid_dyna) throw new Error('this task is linked to no record');
        deps.openRecord(task);
        return { change: t`record opened: ${task.nom || task.uid_dyna}`, undo: () => window.history.back() };
      },
    }),
    pageAction({
      name: 'set_task_status',
      label: t`Change the status of a task`,
      description: 'Changes the status of one task: to_do, in_progress, waiting (give the reason as note), done or ' +
        'dropped (give what was done or why as note). Only the statuses listed by open_task are allowed. For a ' +
        'departure to confirm with its date, use confirm_departure instead of done.',
      kind: 'write',
      params: z.object({
        task_id: z.number().int(),
        status: z.enum(Object.keys(STATUS) as [StatusKey, ...StatusKey[]]),
        note: z.string().max(500).optional().describe('Reason of the wait, or resolution of a closed task'),
      }),
      check: ({ task_id, status }) => {
        const task = visibleTask(task_id);
        if (!nextStatuses(task.statut).includes(STATUS[status])) {
          throw new Error(`a task « ${statusKeyOf(task.statut)} » cannot become « ${status} »; allowed: ${nextStatuses(task.statut).map(statusKeyOf).join(', ')}`);
        }
      },
      run: async ({ task_id, status, note }) => {
        const task = visibleTask(task_id);
        const to = STATUS[status];
        const extra = to === 'en_attente' ? { motif: note ?? '' } : to === 'fait' || to === 'abandonnee' ? { resolution: note ?? '' } : {};
        await deps.transition(task.id, to, extra);
        flashHighlight(LIST);
        return {
          output: { task_id: task.id, status },
          change: t`task « ${taskHeadline(task)} »: ${i18n._(STATUS_LABELS[to])}`,
        };
      },
    }),
  ];
  if (deps.confirmDeparture) {
    const endMemberships = deps.confirmDeparture;
    actions.push(pageAction({
      name: 'confirm_departure',
      label: t`Confirm a departure`,
      description: 'Confirms the departure a task reports: ends the open memberships of the task\'s lab on the record ' +
        'at the date given, and closes the task. Only for the departure tasks open_task says can be confirmed here.',
      kind: 'write',
      params: z.object({
        task_id: z.number().int(),
        date: z.string().describe('Departure date: YYYY, YYYY-MM or YYYY-MM-DD'),
      }),
      check: ({ task_id, date }) => {
        const task = visibleTask(task_id);
        if (taskActionOf(task.type) !== 'departure') throw new Error('this task does not report a departure');
        const blocker = deps.departureBlocker(task);
        if (blocker) throw new Error(blocker);
        if (!typedDate(date)) throw new Error(`« ${date} » is not a date: write YYYY, YYYY-MM or YYYY-MM-DD`);
      },
      run: async ({ task_id, date }) => {
        const task = visibleTask(task_id);
        const value = typedDate(date);
        await endMemberships(task, value);
        flashHighlight(LIST);
        const name = task.nom || task.uid_dyna;
        return { output: { task_id: task.id, end_date: value, status: 'done' }, change: t`departure of ${name} confirmed: ${value}` };
      },
    }));
  }

  return {
    id: deps.light ? 'follow_up_tasks' : 'tasks',
    title: deps.light ? t`My follow-up: tasks` : t`Tasks to process`,
    getContext: () => ({
      filters: { status: deps.filters.status, lab: deps.filters.lab === NO_TASK_LAB ? 'none' : deps.filters.lab, family: deps.filters.family, ...(deps.light ? {} : { type: deps.filters.type }), search: deps.filters.query },
      results: deps.rows.length,
      first_rows: deps.rows.slice(0, MAX_ROWS).map(rowOf),
      families: deps.families,
      open_task: deps.openTask ? detailOf(deps.openTask, deps.departureBlocker(deps.openTask)) : null,
    }),
    actions,
    suggestions: [
      t`Which departures are waiting for a date?`,
      t`Explain the open task`,
      t`Show the tasks of the LS2N on hold`,
    ],
  };
}
