import { describe, expect, it, vi } from 'vitest';
import { buildTasksAgent, type TaskAgentFilters, type TasksAgentDeps } from '../../components/researchers/tasksAgent';
import { runToolCall } from '../pageAgent';
import { NO_TASK_LAB, type Task } from '../tasks';

const task = (id: number, patch: Partial<Task> = {}): Task => ({
  id, cle: `k${id}`, type: 'parcours_depart_confirme', base: 'annuaire', canal: 'interne', titre: `Departure to confirm — Martin Jeanne`,
  description: 'ORCID and publications say she left.', chercheur: 10 + id, uid_dyna: `jmartin${id}`, nom: 'Martin Jeanne', labo: 'LS2N',
  lien: '', statut: 'a_faire', assignee: '', priorite: 'normale', origine: 'regle', cree_par: 'job', cree_le: '2026-12-01T08:00:00Z',
  pris_par: '', pris_le: '', attente_motif: '', fait_par: '', fait_le: '', resolution: '', verifie_le: '', ...patch,
});

/** A task list whose filters take effect at once, like the screen after its next render. */
function deps(patch: Partial<TasksAgentDeps> = {}): TasksAgentDeps {
  const rows = [task(1), task(2, { type: 'orcid_absent', titre: 'ORCID missing', statut: 'en_attente', attente_motif: 'asked' })];
  const state = { filters: { status: 'todo', lab: '', family: '', type: '', query: '' } as TaskAgentFilters, rows };
  return {
    light: false,
    filters: state.filters,
    applyFilters: vi.fn((f: TaskAgentFilters) => { state.filters = f; state.rows = rows.slice(0, 1); }),
    labs: ['LS2N', 'IMN', NO_TASK_LAB],
    families: ['departures', 'contact'],
    types: ['parcours_depart_confirme', 'rh_depart'],
    rows,
    openTask: undefined,
    openTaskById: vi.fn(),
    openRecord: vi.fn(),
    transition: vi.fn(async () => {}),
    confirmDeparture: vi.fn(async () => {}),
    departureBlocker: () => '',
    live: () => state,
    ...patch,
  };
}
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
    expect(d.applyFilters).toHaveBeenLastCalledWith({ status: 'all', lab: 'LS2N', family: 'departures', type: 'rh_depart', query: '' });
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
    const closed = deps({ rows: [task(3, { statut: 'fait' })] });
    const refused = await run(closed, 'set_task_status', { task_id: 3, status: 'waiting' });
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
});
