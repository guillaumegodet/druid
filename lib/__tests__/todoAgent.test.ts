import { describe, expect, it } from 'vitest';
import { buildMergeLogSection, buildTodoAgent, buildTodoTabsSection } from '../../components/researchers/todoAgent';
import { dismissChange, runToolCall, undoChange, type PageAction } from '../pageAgent';
import { mergeLogDeps, todoDeps } from './fixtures/pageAgents';

const call = (actions: PageAction[], name: string, args: unknown) =>
  runToolCall({ id: 'c', name, arguments: JSON.stringify(args) }, { actions, approve: async () => true });

describe('« To process » screen', () => {
  it('opens a tab, with the counters in the context, and undoes it', async () => {
    const todo = todoDeps();
    const agent = buildTodoAgent(todo.deps());
    expect(agent.getContext()).toEqual({
      tab: 'conflits',
      tabs: [{ tab: 'taches', count: 12 }, { tab: 'conflits', count: 4 }, { tab: 'valeurs', count: 9 }, { tab: 'fusions' }],
    });
    const record = await call(agent.actions, 'set_todo_tab', { tab: 'fusions' });
    expect(record.status).toBe('done');
    expect(todo.state.tab).toBe('fusions');
    undoChange();
    expect(todo.state.tab).toBe('conflits');
    dismissChange();
  });

  it('sums up the off-reference values on their tab only', () => {
    expect(buildTodoAgent(todoDeps({ current: 'valeurs' }).deps()).getContext()).toMatchObject({
      off_reference: { records: 9, grades: [{ value: 'MCF HC', count: 5 }], labs_without_teams: [{ lab: 'IMN', labels: 1, records: 1 }] },
    });
  });

  it('offers the tabs as a section on « Tasks », none when it is the only tab', () => {
    const todo = todoDeps({ current: 'taches' });
    expect(buildTodoTabsSection(todo.deps())?.actions.map((a) => a.name)).toEqual(['set_todo_tab']);
    expect(buildTodoTabsSection({ ...todo.deps(), tabs: [{ key: 'taches', label: 'Tâches' }] })).toBeNull();
  });
});

describe('merge log section', () => {
  it('lists the latest entries and opens « Restore » by name or id', async () => {
    const log = mergeLogDeps();
    const section = buildMergeLogSection(log.deps());
    expect(section.getContext?.()).toMatchObject({
      entries: 3,
      latest: [
        { id: 1, name: 'MARTIN Jeanne', merged: 'G-21 → G-11', date: '2026-12-20' },
        { id: 2, deleted: 'G-22' },
        { id: 3, restored: 'G-33' },
      ],
    });
    expect((await call(section.actions, 'prepare_restore_merge', { entry: 'Jeanne Martin' })).status).toBe('done');
    expect((await call(section.actions, 'prepare_restore_merge', { entry: 2 })).status).toBe('done');
    expect(log.restored).toEqual([1, 2]);
    expect((await call(section.actions, 'prepare_restore_merge', { entry: 3 })).error).toMatch(/already restored/);
    expect((await call(section.actions, 'prepare_restore_merge', { entry: 'Durand' })).error).toMatch(/no entry/);
  });
});
