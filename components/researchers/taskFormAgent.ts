/**
 * @file taskFormAgent.ts
 * @description The « New task » form as seen by the assistant (lib/pageAgent.ts, usePageSection, `dialog` layer): the
 * values typed so far, `fill_task_form` to fill it in and `create_task` to create the task after approval, as « Create
 * the task » does. TaskForm connects it.
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { i18n } from '@lingui/core';
import { flashHighlight, pageAction, type PageSection } from '../../lib/pageAgent';
import { findByName, researcherLabel } from '../../lib/globalPageActions';
import { PRIORITY_LABELS, TASK_TYPES, TASK_TYPE_IDS, CANAL_LABELS, type TaskCanal, type TaskPriority, type TaskType } from '../../lib/tasks';
import type { Researcher } from '../../types';

export interface TaskFormValues {
  type: TaskType;
  canal: TaskCanal;
  priority: TaskPriority;
  researcher: Researcher | null;
  title: string;
  description: string;
  link: string;
  assignee: string;
}

export interface TaskFormSectionDeps {
  values: TaskFormValues;
  set: (values: TaskFormValues) => void;
  /** Records the person of the task is chosen among. */
  researchers: Researcher[];
  /** Creates the task and closes the form; throws on failure. */
  create: () => Promise<void>;
}

const FORM = '[data-agent-target="task-form"]';
const MAX_TEXT = 300;
const CANALS = Object.keys(CANAL_LABELS) as [TaskCanal, ...TaskCanal[]];
const PRIORITIES = Object.keys(PRIORITY_LABELS) as [TaskPriority, ...TaskPriority[]];

/** The one record matching a name, else an error the model can act on. */
function pickResearcher(researchers: Researcher[], name: string): Researcher {
  const found = findByName(researchers, name, (r) => [`${r.firstName} ${r.lastName}`, `${r.lastName} ${r.firstName}`, r.uid || '']);
  if (found.length === 1) return found[0];
  if (found.length) throw new Error(`several records match « ${name} »: ${found.slice(0, 8).map(researcherLabel).join(', ')} — ask which one`);
  throw new Error(`no record matches « ${name} »`);
}

export function buildTaskFormSection(deps: TaskFormSectionDeps): PageSection {
  const v = deps.values;
  const params = z.object({
    type: z.enum(TASK_TYPE_IDS as [TaskType, ...TaskType[]]).optional()
      .describe('Task type: base_action (idref_ajouter_orcid = add the ORCID to the IdRef record…)'),
    person: z.string().max(100).optional().describe('Researcher the task is about, by name or uid; "" for none'),
    title: z.string().max(200).optional().describe('Empty: generated from the type and the name'),
    description: z.string().max(2000).optional().describe('What has to be done, and any useful detail'),
    link: z.string().max(500).optional().describe('Address of the record or profile concerned'),
    priority: z.enum(PRIORITIES).optional(),
    channel: z.enum(CANALS).optional().describe('Default: the channel of the type'),
    assignee: z.string().max(100).optional().describe('Username of the central team; "" for nobody'),
  });
  return {
    id: 'task_form',
    layer: 'dialog',
    getContext: () => ({
      type: v.type,
      person: v.researcher ? researcherLabel(v.researcher) : null,
      title: v.title || null,
      description: v.description ? v.description.slice(0, MAX_TEXT) : null,
      link: v.link || null,
      priority: v.priority,
      channel: v.canal,
      assignee: v.assignee || null,
    }),
    actions: [
      pageAction({
        name: 'fill_task_form',
        label: t`Fill in the task form`,
        description: 'Fills in the « New task » form; only the values given change. Choosing a type also sets its ' +
          'channel. Nothing is created before create_task.',
        kind: 'prefill',
        params,
        run: (args) => {
          if (args.link && !/^https?:\/\//.test(args.link.trim())) throw new Error('link: give an address starting with https://');
          const type = args.type ?? v.type;
          const next: TaskFormValues = {
            type,
            canal: args.channel ?? (args.type ? TASK_TYPES[type].canal : v.canal),
            priority: args.priority ?? v.priority,
            researcher: args.person === undefined ? v.researcher : args.person.trim() ? pickResearcher(deps.researchers, args.person) : null,
            title: args.title?.trim() ?? v.title,
            description: args.description?.trim() ?? v.description,
            link: args.link?.trim() ?? v.link,
            assignee: args.assignee?.trim() ?? v.assignee,
          };
          deps.set(next);
          flashHighlight(FORM);
          return {
            output: { type: next.type, person: next.researcher ? researcherLabel(next.researcher) : null, channel: next.canal },
            change: t`task form filled in — not created`,
            undo: () => deps.set(v),
          };
        },
      }),
      pageAction({
        name: 'create_task',
        label: t`Create the task`,
        description: 'Creates the task as the form shows it, as « Create the task ».',
        kind: 'write',
        params: z.object({}),
        preview: () => ({
          changes: [
            { field: t`Type`, before: '', after: i18n._(TASK_TYPES[v.type].label) },
            { field: t`Researcher`, before: '', after: v.researcher ? researcherLabel(v.researcher) : '—' },
            ...(v.title ? [{ field: t`Title`, before: '', after: v.title }] : []),
            ...(v.assignee ? [{ field: t`Assigned to`, before: '', after: v.assignee }] : []),
          ],
        }),
        run: async () => {
          await deps.create();
          return { output: { created: true, type: v.type } };
        },
      }),
    ],
  };
}
