/**
 * @file recordSectionsAgent.ts
 * @description Two sections of the researcher record as seen by the assistant (lib/pageAgent.ts, usePageSection):
 * - « Career path » (AffiliationHistorySection): the signals of the path and the dates it suggests, read; recomputing
 *   the path is a job, after approval;
 * - « Suggestions of the institution » (SuggestionsSection): the suggestions shown, read; creating the task of one or
 *   hiding it is a write, after approval.
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { flashHighlight, pageAction, type PageSection } from '../../lib/pageAgent';
import { sortSignals, suggestedEndDate, suggestedStartDate, type AhEntry } from '../../lib/affiliationHistory';
import type { Suggestion } from '../../lib/suggestions';

const PATH = '[data-agent-target="researcher-career-path"]';
const SUGGESTIONS = '[data-agent-target="researcher-suggestions"]';

export interface CareerPathSectionDeps {
  state: 'loading' | 'ready' | 'missing' | 'error';
  entry: AhEntry | null;
  employment: { start: string; end: string };
  /** « Refresh »: recomputes the path from the identifiers of the record (about ten seconds). */
  refresh: () => Promise<void>;
}

export function buildCareerPathSection(deps: CareerPathSectionDeps): PageSection {
  return {
    id: 'career_path',
    getContext: () => {
      const signals = deps.entry ? sortSignals(deps.entry.signals) : [];
      return {
        state: deps.state === 'missing' ? 'not_computed' : deps.state,
        ...(deps.entry ? {
          computed_on: deps.entry.computedAt.slice(0, 10),
          signals: signals.filter((s) => s.type !== 'arrivee').map((s) => ({
            type: s.type, ...(s.date ? { date: s.date } : {}), ...(s.destination ? { towards: s.destination } : {}),
          })),
          suggested_employment_end: suggestedEndDate(signals, deps.employment.end),
          suggested_employment_start: suggestedStartDate(signals, deps.employment.start),
        } : {}),
      };
    },
    actions: [pageAction({
      name: 'refresh_career_path',
      label: t`Recompute the career path`,
      description: 'Recomputes the career path of the record now (publications, ORCID, Scopus) from its identifiers, as ' +
        '« Refresh » does. A suggested date is filled with set_employment, never written by the path.',
      kind: 'job',
      params: z.object({}),
      preview: () => ({ cost: t`About ten seconds, from the identifiers of the record.` }),
      run: async () => {
        await deps.refresh();
        flashHighlight(PATH);
        return { output: { recomputed: true } };
      },
    })],
  };
}

export interface SuggestionsSectionDeps {
  suggestions: Suggestion[];
  /** The viewer may create a task or hide a suggestion. */
  canAct: boolean;
  act: (s: Suggestion, action: 'task' | 'dismiss', extra: { reason?: string }) => Promise<void>;
}

export function buildSuggestionsSection(deps: SuggestionsSectionDeps): PageSection {
  const ids = deps.suggestions.map((s) => s.id);
  const params = z.object({
    suggestion: z.enum(ids as [string, ...string[]]),
    action: z.enum(['create_task', 'hide']),
    reason: z.string().max(300).optional().describe('Why it is hidden (already done, not relevant…)'),
  });
  const find = (id: string) => deps.suggestions.find((s) => s.id === id)!;
  return {
    id: 'suggestions',
    getContext: () => ({
      suggestions: deps.suggestions.map((s) => ({
        id: s.id, priority: s.priority, task_in_progress: !!s.task, can_create_task: deps.canAct && !!s.taskType && !s.task,
      })),
    }),
    actions: deps.canAct && ids.length ? [pageAction({
      name: 'act_on_suggestion',
      label: t`Act on a suggestion`,
      description: 'Creates the task of a suggestion of the institution (« Create a task », to follow it in To do), or ' +
        'hides it with a reason (« Hide »). Never sends an email.',
      kind: 'write',
      params,
      check: ({ suggestion, action }) => {
        const s = find(suggestion);
        if (action === 'create_task' && (!s.taskType || s.task)) throw new Error(s.task ? 'a task is already in progress' : 'this suggestion has no task');
      },
      run: async ({ suggestion, action, reason }) => {
        await deps.act(find(suggestion), action === 'create_task' ? 'task' : 'dismiss', { reason: reason?.trim() || undefined });
        flashHighlight(SUGGESTIONS);
        return { output: { suggestion, done: action } };
      },
    })] : [],
  };
}
