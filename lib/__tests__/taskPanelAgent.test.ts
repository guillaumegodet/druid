import { describe, expect, it } from 'vitest';
import { buildTaskPanelSection } from '../../components/researchers/taskPanelAgent';
import { runToolCall, type PageSection } from '../pageAgent';
import { taskPanelDeps } from './fixtures/pageAgents';

const call = (section: PageSection, name: string, args: unknown, approve = true) =>
  runToolCall({ id: 'c', name, arguments: JSON.stringify(args) }, { actions: section.actions, approve: async () => approve });

describe('task panel section', () => {
  it('qualifies the memberships after approval, the latest confirmed row being the main one by default', async () => {
    const panel = taskPanelDeps();
    const section = buildTaskPanelSection(panel.deps())!;
    expect(section.actions.map((a) => a.name)).toEqual(['qualify_duplicate', 'prepare_task_merge']);
    expect((await call(section, 'qualify_duplicate', { mode: 'concurrent' }, false)).status).toBe('denied');
    expect(panel.calls).toEqual([]);
    const record = await call(section, 'qualify_duplicate', { mode: 'successive', end_date: '2026-08-31' });
    expect(record.preview?.items).toEqual(['MARTIN Jeanne — IMN : HISTORIQUE', 'MARTIN Jeanne — LS2N : main row']);
    expect(panel.calls).toEqual([['qualify', { mode: 'successif', principalRowId: 12, endDate: '2026-08-31' }]]);
    await call(section, 'qualify_duplicate', { mode: 'concurrent', main_lab: 'imn' });
    await call(section, 'qualify_duplicate', { mode: 'to_review' });
    expect(panel.calls.slice(1)).toEqual([['qualify', { mode: 'concomitant', principalRowId: 11 }], ['qualify', { mode: 'a_revoir' }]]);
    expect((await call(section, 'qualify_duplicate', { mode: 'concurrent', end_date: '2026-08-31' })).error).toMatch(/successive only/);
  });

  it('opens the merge assistant and the uid switch confirmation, nothing when the task has neither', async () => {
    const panel = taskPanelDeps({
      qualifyRows: [], qualify: undefined, mergePairs: [{ uids: ['jmartin', 'ext_1'], rowIds: [11, 12] }],
      uidSwitch: { from: 'ext_1', to: 'jmartin' }, confirmUidSwitch: () => { panel.calls.push(['switch']); },
    });
    const section = buildTaskPanelSection(panel.deps())!;
    expect(section.getContext?.()).toEqual({ task: 5, conclude_with: ['prepare_task_merge', 'prepare_uid_switch'], merge_pairs: [['jmartin', 'ext_1']], uid_switch: { from: 'ext_1', to: 'jmartin' } });
    await call(section, 'prepare_task_merge', {});
    await call(section, 'prepare_uid_switch', {});
    expect(panel.calls).toEqual([['merge', [11, 12]], ['switch']]);
    expect(buildTaskPanelSection(taskPanelDeps({ qualifyRows: [], qualify: undefined, openMerge: undefined }).deps())).toBeNull();
  });
});
