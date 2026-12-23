import { describe, expect, it, vi } from 'vitest';
import { buildCareerPathSection, buildSuggestionsSection } from '../../components/researchers/recordSectionsAgent';
import type { AhEntry } from '../affiliationHistory';
import { runToolCall } from '../pageAgent';
import type { Suggestion } from '../suggestions';

const entry = {
  computedAt: '2026-12-20T03:00:00Z',
  signals: [
    { type: 'arrivee', strength: 'medium', date: '2015' },
    { type: 'depart_observe', strength: 'strong', date: '2024', destination: 'Université de Lille' },
  ],
} as unknown as AhEntry;

const suggestion = (id: Suggestion['id'], patch: Partial<Suggestion> = {}): Suggestion =>
  ({ id, priority: 1, rank: 1, taskType: 'orcid_absent', data: {}, task: null, ...patch });

const run = (actions: ReturnType<typeof buildSuggestionsSection>['actions'], name: string, args: unknown) =>
  runToolCall({ id: 'c', name, arguments: JSON.stringify(args) }, { actions, approve: async () => true });

describe('career path section', () => {
  it('summarises the signals and the suggested dates, and recomputes the path as a job', async () => {
    const refresh = vi.fn(async () => {});
    const section = buildCareerPathSection({ state: 'ready', entry, employment: { start: '', end: '' }, refresh });
    expect(section.getContext!()).toEqual({
      state: 'ready', computed_on: '2026-12-20',
      signals: [{ type: 'depart_observe', date: '2024', towards: 'Université de Lille' }],
      suggested_employment_end: '2024', suggested_employment_start: '2015',
    });
    const record = await run(section.actions, 'refresh_career_path', {});
    expect(record.kind).toBe('job');
    expect(record.preview?.cost).toMatch(/ten seconds/);
    expect(refresh).toHaveBeenCalledOnce();
    expect(buildCareerPathSection({ state: 'missing', entry: null, employment: { start: '', end: '' }, refresh }).getContext!())
      .toEqual({ state: 'not_computed' });
  });
});

describe('suggestions section', () => {
  it('creates the task of a suggestion or hides it, and refuses a second task', async () => {
    const act = vi.fn(async () => {});
    const section = buildSuggestionsSection({
      suggestions: [suggestion('orcid_creer'), suggestion('idhal_creer', { task: { id: 3, statut: 'a_faire' } })], canAct: true, act,
    });
    expect(section.getContext!()).toEqual({ suggestions: [
      { id: 'orcid_creer', priority: 1, task_in_progress: false, can_create_task: true },
      { id: 'idhal_creer', priority: 1, task_in_progress: true, can_create_task: false },
    ] });
    expect((await run(section.actions, 'act_on_suggestion', { suggestion: 'orcid_creer', action: 'create_task' })).status).toBe('done');
    expect(act).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'orcid_creer' }), 'task', { reason: undefined });
    expect((await run(section.actions, 'act_on_suggestion', { suggestion: 'idhal_creer', action: 'create_task' })).error).toMatch(/already in progress/);
    await run(section.actions, 'act_on_suggestion', { suggestion: 'idhal_creer', action: 'hide', reason: 'already done' });
    expect(act).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'idhal_creer' }), 'dismiss', { reason: 'already done' });
  });

  it('offers no action to a viewer who may not act', () => {
    expect(buildSuggestionsSection({ suggestions: [suggestion('orcid_creer')], canAct: false, act: vi.fn() }).actions).toEqual([]);
  });
});
