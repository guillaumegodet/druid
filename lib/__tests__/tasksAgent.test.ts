import { describe, expect, it, vi } from 'vitest';
import { buildTasksAgent, type TasksAgentDeps } from '../../components/researchers/tasksAgent';
import { runToolCall } from '../pageAgent';
import { NO_TASK_LAB } from '../tasks';
import { task, tasksDeps as deps } from './fixtures/pageAgents';

const run = (d: TasksAgentDeps, name: string, args: unknown, approve = true) => {
  const asked = vi.fn(async () => approve);
  return runToolCall({ id: 'c', name, arguments: JSON.stringify(args) }, { actions: buildTasksAgent(d).actions, approve: asked })
    .then((record) => ({ ...record, asked: asked.mock.calls.length }));
};

describe('tasks agent', () => {
  it('replaces the filters, with the lab found by name, and returns the tasks shown', async () => {
    const d = deps();
    const record = await run(d, 'filter_tasks', { lab: 'ls2n', family: 'departures', type: 'rh_depart', status: 'all' });
    expect(record.status).toBe('done');
    expect(d.applyFilters).toHaveBeenLastCalledWith({ status: 'all', lab: 'LS2N', family: 'departures', type: 'rh_depart', query: '', base: '', canal: '', mine: false });
    expect(record.output).toMatchObject({ results: 1, first_rows: [{ id: 1, title: 'Departure to confirm', person: 'Martin Jeanne', status: 'to_do' }] });
    expect((await run(d, 'filter_tasks', { type: 'rh_depart' })).error).toMatch(/needs a family/);
    expect((await run(d, 'filter_tasks', { lab: 'none' })).status).toBe('done');
    expect(d.applyFilters).toHaveBeenLastCalledWith(expect.objectContaining({ lab: NO_TASK_LAB }));
  });

  it('gives a correspondent neither the « all » view nor the type filter', async () => {
    const d = deps({ light: true });
    expect((await run(d, 'filter_tasks', { status: 'all' })).error).toMatch(/invalid_arguments/);
    expect(buildTasksAgent(d).id).toBe('follow_up_tasks');
  });

  it('opens a task of the list with what the model needs to explain it', async () => {
    const d = deps({ departureBlocker: () => 'no open membership of this lab on the record' });
    const record = await run(d, 'open_task', { task_id: 1 });
    expect(d.openTaskById).toHaveBeenCalledWith(1);
    expect(record.output).toMatchObject({
      id: 1, family: 'departures', allowed_statuses: ['in_progress', 'waiting', 'done', 'dropped'],
      departure: 'cannot be confirmed here: no open membership of this lab on the record',
    });
    expect((await run(d, 'open_task', { task_id: 99 })).error).toMatch(/not in the list shown/);
  });

  it('changes a status only after approval, and refuses a forbidden one before asking', async () => {
    const d = deps();
    const denied = await run(d, 'set_task_status', { task_id: 2, status: 'done', note: 'ORCID added' }, false);
    expect(denied.status).toBe('denied');
    expect(d.transition).not.toHaveBeenCalled();
    const done = await run(d, 'set_task_status', { task_id: 1, status: 'waiting', note: 'mail sent to the lab' });
    expect(done.status).toBe('done');
    expect(d.transition).toHaveBeenCalledWith(1, 'en_attente', { motif: 'mail sent to the lab' });
    const closed = deps({ rows: [task(5, { statut: 'fait' })] });
    const refused = await run(closed, 'set_task_status', { task_id: 5, status: 'waiting' });
    expect(refused).toMatchObject({ status: 'error', asked: 0 });
    expect(refused.error).toMatch(/cannot become « waiting »/);
  });

  it('confirms a departure with its date after approval; a task it cannot confirm is refused before asking', async () => {
    const d = deps();
    const record = await run(d, 'confirm_departure', { task_id: 1, date: '08/2025' });
    expect(record).toMatchObject({ status: 'done', asked: 1, output: { end_date: '2025-08', status: 'done' } });
    expect(d.confirmDeparture).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), '2025-08');
    expect((await run(d, 'confirm_departure', { task_id: 2, date: '2025' })).error).toMatch(/does not report a departure/);
    expect((await run(d, 'confirm_departure', { task_id: 1, date: 'end of summer' })).error).toMatch(/not a date/);
    const blocked = deps({ departureBlocker: () => 'the record of the task is not loaded' });
    expect(await run(blocked, 'confirm_departure', { task_id: 1, date: '2025' })).toMatchObject({ status: 'error', asked: 0 });
    expect(buildTasksAgent(deps({ confirmDeparture: null })).actions.map((a) => a.name)).not.toContain('confirm_departure');
  });

  it('sets the filters of the central team, never those of a correspondent', async () => {
    const d = deps();
    await run(d, 'filter_tasks', { base: 'ORCID', channel: 'email_chercheur', mine: true });
    expect(d.applyFilters).toHaveBeenLastCalledWith(expect.objectContaining({ base: 'ORCID', canal: 'email_chercheur', mine: true }));
    const light = buildTasksAgent(deps({ light: true })).actions[0];
    expect(light.params.safeParse({ base: 'ORCID', mine: true }).data).toEqual({});
  });

  it('comments and assigns a task after approval, « me » being the user', async () => {
    const d = deps();
    expect((await run(d, 'comment_task', { task_id: 2, comment: 'Mail sent to the lab' })).status).toBe('done');
    expect(d.comment).toHaveBeenCalledWith(2, 'Mail sent to the lab');
    await run(d, 'assign_task', { task_id: 1, assignee: 'me' });
    expect(d.assign).toHaveBeenCalledWith(1, 'gestionnaire');
    expect((await run(d, 'comment_task', { task_id: 99, comment: 'x' })).error).toMatch(/not in the list shown/);
    expect(buildTasksAgent(deps({ light: true, assign: undefined })).actions.map((a) => a.name)).not.toContain('assign_task');
  });

  it('sends a task to the central team (correspondent) or hands it back to the lab (central team)', async () => {
    const light = deps({ light: true });
    expect((await run(light, 'hand_over_task', { task_id: 1, note: 'not ours' })).status).toBe('done');
    expect(light.handOver).toHaveBeenCalledWith(1, { note: 'not ours' });
    expect((await run(light, 'hand_over_task', { task_id: 4 })).error).toMatch(/already with the central team/);
    const central = deps();
    expect((await run(central, 'hand_over_task', { task_id: 1 })).error).toMatch(/did not send/);
    await run(central, 'hand_over_task', { task_id: 4 });
    expect(central.handOver).toHaveBeenCalledWith(4, { back: true });
  });

  it('confirms the departure of a new doctor too', async () => {
    const d = deps();
    expect((await run(d, 'confirm_departure', { task_id: 4, date: '2026-10' })).status).toBe('done');
    expect(d.confirmDeparture).toHaveBeenLastCalledWith(expect.objectContaining({ id: 4 }), '2026-10');
  });

  it('completes an arrival with the proposals and the values given, before and after on the card', async () => {
    const d = deps();
    const opened = await run(d, 'open_task', { task_id: 3 });
    expect(opened.output).toMatchObject({ arrival: { to_complete: ['membership_type', 'arrival_date', 'team'], teams: ['DUKe', 'TASC'], proposed: { membership_type: 'statutory', arrival_date: '2026-09' } } });
    expect((await run(d, 'complete_arrival', { task_id: 3 })).error).toMatch(/answer every field/);
    const record = await run(d, 'complete_arrival', { task_id: 3, team: 'tasc' });
    expect(record.status).toBe('done');
    expect(record.preview?.changes?.map((c) => c.after)).toEqual(['stat_mmb', '2026-09', 'TASC']);
    expect(d.completeArrival).toHaveBeenCalledWith(expect.objectContaining({ id: 3 }), { membershipType: 'stat_mmb', arrivalDate: '2026-09', team: 'TASC' });
    await run(d, 'complete_arrival', { task_id: 3, membership_type: 'associate', arrival_date: '2025-01', unknown: ['team'] });
    expect(d.completeArrival).toHaveBeenLastCalledWith(expect.anything(), { membershipType: 'assoc_mmb', arrivalDate: '2025-01', unknown: ['team'] });
    expect((await run(d, 'complete_arrival', { task_id: 3, team: 'PMN' })).error).toMatch(/no team « PMN »/);
    expect((await run(d, 'complete_arrival', { task_id: 1, team: 'TASC' })).error).toMatch(/not a new arrival/);
    expect(buildTasksAgent(deps({ rows: [task(1)] })).actions.map((a) => a.name)).not.toContain('complete_arrival');
  });

  it('runs the detection after approval, once, and opens the batch windows', async () => {
    const d = deps();
    const record = await run(d, 'run_detection', {});
    expect(record).toMatchObject({ status: 'done', kind: 'job', output: { started: true } });
    expect(record.preview?.cost).toMatch(/few minutes/);
    expect(d.detection!.start).toHaveBeenCalledOnce();
    expect((await run(deps({ detection: { running: true, last: '', start: vi.fn() } }), 'run_detection', {})).error).toMatch(/already running/);
    expect((await run(d, 'prepare_batch_departures', {})).output).toEqual({ tasks: 3 });
    expect((await run(d, 'prepare_merge_series', {})).output).toEqual({ pairs: 2 });
    await run(d, 'new_task', {});
    expect(d.newTask).toHaveBeenCalled();
    const light = buildTasksAgent(deps({ light: true, detection: undefined, batchDepartures: undefined, mergeSeries: undefined, newTask: undefined }));
    expect(light.actions.map((a) => a.name)).not.toEqual(expect.arrayContaining(['run_detection']));
    expect(light.actions.map((a) => a.name)).not.toContain('new_task');
  });
});
