/**
 * @file tasksAgent.ts
 * @description The task list of « To process » and of « My follow-up » as seen by the assistant (lib/pageAgent.ts):
 * the filters, the number of tasks, the first rows and the open task. Filtering and opening only change the display.
 * After the user's approval, through the same routes as the buttons of the task panel: a status, a comment, an
 * assignee, « I don't know » (or the hand back to the lab), a departure confirmed with its date, an arrival completed,
 * the detection rules. The batch departures and the merges in series only open their window. TasksPage connects it
 * with usePageAgent().
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { i18n } from '@lingui/core';
import { flashHighlight, pageAction, type PageAction, type PageAgent } from '../../lib/pageAgent';
import { afterFilters } from '../../lib/pageKits/wait';
import { resolveNames } from '../../lib/globalPageActions';
import {
  CANAL_LABELS, NO_TASK_LAB, STATUS_LABELS, TASK_BASES, isHandedOver, isOpenStatus, isTaskType, nextStatuses, taskTypeLabel, taskLabKey,
  type Task, type TaskBase, type TaskCanal, type TaskStatus,
} from '../../lib/tasks';
import { TASK_GUIDANCE } from '../../lib/followUp';
import { familyOfTaskType, type TaskFamily } from '../../lib/followUpFamilies';
import { completionOf, taskActionOf, typedDate, type ArrivalDraft } from '../../lib/followUpActions';
import type { UnknownField } from '../../lib/followUpQuality';
import type { MembershipCompletion } from '../../lib/directory/ports';
import type { MembershipType } from '../../types';
import { taskHeadline, type TaskStatusView } from '../../lib/taskFilters';

/** Filters of the list the assistant sets (the « More filters » of the central team other than the type stay as they are). */
export interface TaskAgentFilters {
  status: TaskStatusView;
  lab: string;
  family: TaskFamily | '';
  type: string;
  query: string;
  /** « More filters » of the central team (ignored in a correspondent's list). */
  base: TaskBase | '';
  canal: TaskCanal | '';
  mine: boolean;
}

/** The membership a task « new arrival to complete » names: what it misses, the teams of its lab, the values proposed. */
export interface TaskArrival {
  gaps: UnknownField[];
  teams: string[];
  draft: ArrivalDraft;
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
  /** Adds a comment to the history of a task. */
  comment: (id: number, text: string) => Promise<void>;
  /** Assigns a task (central team; absent in a correspondent's list). */
  assign?: (id: number, assignee: string) => Promise<void>;
  /** Username of the user (« assign to me »). */
  me: string;
  /** « I don't know » (a correspondent: the task goes to the central team) or, for the central team, back to the lab. */
  handOver: (id: number, body: { note?: string; back?: boolean }) => Promise<void>;
  /** The arrival a task names, or why it cannot be completed here. */
  arrivalOf: (task: Task) => TaskArrival | string;
  /** Completes the membership of an arrival and closes the task; null = no record writes on this screen. */
  completeArrival: ((task: Task, completion: Omit<MembershipCompletion, 'membershipId'>) => Promise<void>) | null;
  /** Detection rules (central team): running or not, the last result, and the start. */
  detection?: { running: boolean; last: string; start: () => void };
  /** Windows of the « Tools » menu (central team), with the number of tasks or pairs they take. */
  batchDepartures?: { count: number; open: () => void };
  mergeSeries?: { count: number; open: () => void };
  /** Opens the « New task » form (central team). */
  newTask?: () => void;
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

export const MEMBERSHIP: Record<string, MembershipType> = { statutory: 'stat_mmb', associate: 'assoc_mmb', secondary: 'second_mmb', visiting: 'visit_mmb' };
export const ARRIVAL_FIELDS = ['membership_type', 'arrival_date', 'team'] as const;
const CANALS = Object.keys(CANAL_LABELS) as [TaskCanal, ...TaskCanal[]];

const clip = (text: string) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text);
const typeLabel = (type: string) => taskTypeLabel(i18n, type);

/** One row of the list for the model: no e-mail, no description (open the task for it). */
const rowOf = (x: Task) => ({
  id: x.id, title: taskHeadline(x), type: x.type, person: x.nom || x.uid_dyna || '', lab: x.labo || '',
  status: statusKeyOf(x.statut), created: (x.cree_le || '').slice(0, 10),
});

/** What the model needs to explain a task and act on it. */
const detailOf = (x: Task, blocker: string, arrival: TaskArrival | string | null) => {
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
    ...(action === 'departure' || action === 'doctor'
      ? { departure: blocker ? `cannot be confirmed here: ${blocker}` : 'can be confirmed with confirm_departure' } : {}),
    ...(arrival ? { arrival: typeof arrival === 'string' ? `cannot be completed here: ${arrival}` : {
      to_complete: arrival.gaps,
      ...(arrival.gaps.includes('team') ? { teams: arrival.teams } : {}),
      proposed: { membership_type: Object.keys(MEMBERSHIP).find((k) => MEMBERSHIP[k] === arrival.draft.membershipType) ?? null, arrival_date: arrival.draft.arrivalDate || null },
    } } : {}),
    ...(isHandedOver(x) ? { sent_to_central_team: true } : {}),
    ...(x.assignee ? { assignee: x.assignee } : {}),
  };
};

export function buildTasksAgent(deps: TasksAgentDeps): PageAgent {
  const arrivalOf = (x: Task) => (taskActionOf(x.type) === 'arrival' ? deps.arrivalOf(x) : null);
  const detail = (x: Task) => detailOf(x, deps.departureBlocker(x), arrivalOf(x));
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
    ...(deps.light ? {} : {
      base: z.enum(TASK_BASES as [TaskBase, ...TaskBase[]]).optional().describe('Base the task is about: the filter for « the ORCID / IdRef / HAL… tasks »'),
      channel: z.enum(CANALS).optional()
        .describe('correspondant_idref (authorities correspondent), lot_abes (ABES batch), email_chercheur, support_externe, interne'),
      mine: z.boolean().optional().describe('Only the tasks assigned to or taken over by the user'),
    }),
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
        const args = parsed as z.infer<typeof filterParams> & { type?: string; base?: TaskBase; channel?: TaskCanal; mine?: boolean };
        const before = deps.filters;
        const lab = !args.lab ? '' : args.lab.trim().toLowerCase() === 'none' ? NO_TASK_LAB : taskLabKey(resolveNames(labNames, [args.lab], 'lab')[0]);
        const family = (args.family || '') as TaskFamily | '';
        let type = '';
        if (args.type) {
          if (!family) throw new Error('a task type needs a family');
          if (!deps.types.includes(args.type)) throw new Error(`unknown type in this family; known: ${deps.types.join(', ')}`);
          type = args.type;
        }
        const next: TaskAgentFilters = {
          status: args.status ?? 'todo', lab, family, type, query: args.search ?? '',
          base: args.base ?? '', canal: args.channel ?? '', mine: !!args.mine,
        };
        deps.applyFilters(next);
        flashHighlight(FILTERS);
        const shown = await afterFilters(deps.live, next);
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
          output: detail(task),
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
      description: 'Confirms the departure a task reports (a departure, or a new doctor who left the lab): ends the open ' +
        'memberships of the task\'s lab on the record at the date given, and closes the task. Only for the tasks ' +
        'open_task says can be confirmed here.',
      kind: 'write',
      params: z.object({
        task_id: z.number().int(),
        date: z.string().describe('Departure date: YYYY, YYYY-MM or YYYY-MM-DD'),
      }),
      check: ({ task_id, date }) => {
        const task = visibleTask(task_id);
        const action = taskActionOf(task.type);
        if (action !== 'departure' && action !== 'doctor') throw new Error('this task does not report a departure');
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

  const taskId = z.number().int().describe('id of the task, from the rows');
  actions.push(pageAction({
    name: 'comment_task',
    label: t`Comment a task`,
    description: 'Adds a comment to the history of a task (what was done, who was contacted…). The status does not change.',
    kind: 'write',
    params: z.object({ task_id: taskId, comment: z.string().trim().min(1).max(1000) }),
    check: ({ task_id }) => { visibleTask(task_id); },
    run: async ({ task_id, comment }) => {
      await deps.comment(task_id, comment);
      return { output: { task_id, commented: true } };
    },
  }));
  if (deps.assign) {
    const assign = deps.assign;
    actions.push(pageAction({
      name: 'assign_task',
      label: t`Assign a task`,
      description: 'Assigns a task to someone of the central team, by username; "me" for the user. An empty assignee ' +
        'removes the assignment.',
      kind: 'write',
      params: z.object({ task_id: taskId, assignee: z.string().trim().max(100) }),
      check: ({ task_id }) => { visibleTask(task_id); },
      run: async ({ task_id, assignee }) => {
        const who = assignee.toLowerCase() === 'me' ? deps.me : assignee;
        await assign(task_id, who);
        flashHighlight(LIST);
        return { output: { task_id, assignee: who || null } };
      },
    }));
  }
  actions.push(pageAction({
    name: 'hand_over_task',
    label: deps.light ? t`Send a task to the central team` : t`Hand a task back to the lab`,
    description: deps.light
      ? '« I don\'t know »: sends an open task to the central team, with what the user knows as note; it leaves the list.'
      : 'Hands a task the lab sent to the central team (« I don\'t know ») back to the lab.',
    kind: 'write',
    params: deps.light
      ? z.object({ task_id: taskId, note: z.string().max(500).optional().describe('What the user knows') })
      : z.object({ task_id: taskId }),
    check: ({ task_id }) => {
      const task = visibleTask(task_id);
      if (!isOpenStatus(task.statut)) throw new Error('the task is closed');
      if (deps.light && isHandedOver(task)) throw new Error('the task is already with the central team');
      if (!deps.light && !isHandedOver(task)) throw new Error('the lab did not send this task to the central team');
    },
    run: async (args: { task_id: number; note?: string }) => {
      await deps.handOver(args.task_id, deps.light ? { note: args.note?.trim() ?? '' } : { back: true });
      flashHighlight(LIST);
      return { output: { task_id: args.task_id, sent_to: deps.light ? 'central_team' : 'lab' } };
    },
  }));

  if (deps.completeArrival && [...deps.rows, ...(deps.openTask ? [deps.openTask] : [])].some((x) => taskActionOf(x.type) === 'arrival')) {
    const complete = deps.completeArrival;
    const arrivalParams = z.object({
      task_id: taskId,
      membership_type: z.enum(Object.keys(MEMBERSHIP) as [string, ...string[]]).optional(),
      arrival_date: z.string().max(10).optional().describe('YYYY-MM or YYYY-MM-DD (the year alone is not enough)'),
      team: z.string().max(100).optional().describe('A team of the lab, as listed by open_task'),
      unknown: z.array(z.enum(ARRIVAL_FIELDS)).optional().describe('Fields the user says nobody knows'),
    });
    /** The values sent for an arrival: the proposals of the task, replaced by what the model gives. */
    const completion = (args: z.infer<typeof arrivalParams>) => {
      const task = visibleTask(args.task_id);
      if (taskActionOf(task.type) !== 'arrival') throw new Error('this task is not a new arrival to complete');
      const arrival = deps.arrivalOf(task);
      if (typeof arrival === 'string') throw new Error(arrival);
      if (!arrival.gaps.length) throw new Error('nothing left to complete: close the task with set_task_status done');
      const team = args.team ? arrival.teams.find((x) => x.toLowerCase() === args.team!.trim().toLowerCase()) : undefined;
      if (args.team && !team) throw new Error(`no team « ${args.team} » in this lab; teams: ${arrival.teams.join(', ') || 'none'}`);
      const draft: ArrivalDraft = {
        membershipType: args.membership_type ? MEMBERSHIP[args.membership_type] : arrival.draft.membershipType,
        arrivalDate: args.arrival_date ?? arrival.draft.arrivalDate,
        team: team ?? arrival.draft.team,
        unknown: args.unknown ?? [],
      };
      const out = completionOf(draft, arrival.gaps, arrival.teams);
      if (!out) throw new Error(`answer every field to complete (${arrival.gaps.join(', ')}), or give it as unknown`);
      return { task, out };
    };
    actions.push(pageAction({
      name: 'complete_arrival',
      label: t`Complete an arrival`,
      description: 'Completes the membership of a task « new arrival to complete » (the fields open_task lists in ' +
        'to_complete; the proposed values are used when none is given) and closes the task.',
      kind: 'write',
      params: arrivalParams,
      check: (args) => { completion(args); },
      preview: (args) => {
        const { out } = completion(args);
        return { changes: [
          ...(out.membershipType ? [{ field: t`Membership type`, before: '', after: out.membershipType }] : []),
          ...(out.arrivalDate ? [{ field: t`Arrival date`, before: '', after: out.arrivalDate }] : []),
          ...(out.team ? [{ field: t`Team`, before: '', after: out.team }] : []),
          ...(out.unknown ?? []).map((f) => ({ field: f, before: '', after: t`unknown` })),
        ] };
      },
      run: async (args) => {
        const { task, out } = completion(args);
        await complete(task, out);
        flashHighlight(LIST);
        return { output: { task_id: task.id, completed: out, status: 'done' } };
      },
    }));
  }

  if (deps.detection) {
    const detection = deps.detection;
    actions.push(pageAction({
      name: 'run_detection',
      label: t`Run the detection`,
      description: 'Runs the detection rules (two ORCID / IdHAL / Scopus profiles, LDAP departures with an open IdRef ' +
        'affiliation…): creates the new tasks and closes those whose situation is gone. The list reloads at the end.',
      kind: 'job',
      params: z.object({}),
      check: () => { if (detection.running) throw new Error('the detection is already running'); },
      preview: () => ({ cost: t`A few minutes, from the alignment caches; the list reloads at the end.` }),
      run: () => {
        detection.start();
        return { output: { started: true } };
      },
    }));
  }
  if (deps.batchDepartures?.count) {
    const batch = deps.batchDepartures;
    actions.push(pageAction({
      name: 'prepare_batch_departures',
      label: t`Prepare the departures in batch`,
      description: `Opens « Departures in batch » on the ${batch.count} confirmed or declared departures of the lab and ` +
        'family shown, with the dates proposed by the career path; the user reviews and confirms there.',
      kind: 'prepare',
      params: z.object({}),
      run: () => { batch.open(); return { output: { tasks: batch.count } }; },
    }));
  }
  if (deps.mergeSeries?.count) {
    const series = deps.mergeSeries;
    actions.push(pageAction({
      name: 'prepare_merge_series',
      label: t`Prepare the merges in series`,
      description: `Opens the merge assistant on each of the ${series.count} « same person » duplicates in turn; the user ` +
        'reviews and confirms every merge.',
      kind: 'prepare',
      params: z.object({}),
      run: () => { series.open(); return { output: { pairs: series.count } }; },
    }));
  }
  if (deps.newTask) {
    const open = deps.newTask;
    actions.push(pageAction({
      name: 'new_task',
      label: t`New task`,
      description: 'Opens the « New task » form; it can then be filled in (fill_task_form) and created (create_task).',
      kind: 'read',
      params: z.object({}),
      run: () => { open(); return { output: { opened: 'task_form' } }; },
    }));
  }

  return {
    id: deps.light ? 'follow_up_tasks' : 'tasks',
    title: deps.light ? t`My follow-up: tasks` : t`Tasks to process`,
    getContext: () => ({
      filters: {
        status: deps.filters.status, lab: deps.filters.lab === NO_TASK_LAB ? 'none' : deps.filters.lab, family: deps.filters.family,
        ...(deps.light ? {} : { type: deps.filters.type, base: deps.filters.base, channel: deps.filters.canal, mine: deps.filters.mine }),
        search: deps.filters.query,
      },
      ...(deps.detection ? { detection: deps.detection.running ? 'running' : deps.detection.last || 'not run in this session' } : {}),
      results: deps.rows.length,
      first_rows: deps.rows.slice(0, MAX_ROWS).map(rowOf),
      families: deps.families,
      open_task: deps.openTask ? detail(deps.openTask) : null,
    }),
    actions,
    suggestions: [
      t`Which departures are waiting for a date?`,
      t`Explain the open task`,
      t`Show the tasks of the LS2N on hold`,
    ],
  };
}
