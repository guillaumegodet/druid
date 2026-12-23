import { describe, expect, it } from 'vitest';
import { buildTaskFormSection } from '../../components/researchers/taskFormAgent';
import { dismissChange, runToolCall, undoChange } from '../pageAgent';
import { taskFormDeps } from './fixtures/pageAgents';

const run = (form: ReturnType<typeof taskFormDeps>, name: string, args: unknown, approve = true) =>
  runToolCall({ id: 'c', name, arguments: JSON.stringify(args) }, { actions: buildTaskFormSection(form.deps()).actions, approve: async () => approve });

describe('task form section', () => {
  it('fills in the form, the type setting its channel, and undoes it', async () => {
    const form = taskFormDeps();
    const record = await run(form, 'fill_task_form', { type: 'orcid_absent', person: 'jeanne martin', description: 'No ORCID yet', priority: 'haute' });
    expect(record.status).toBe('done');
    expect(form.state.values).toMatchObject({ type: 'orcid_absent', canal: 'email_chercheur', priority: 'haute', description: 'No ORCID yet' });
    expect(form.state.values.researcher?.lastName).toBe('Martin');
    expect(record.output).toEqual({ type: 'orcid_absent', person: 'Jeanne Martin (LS2N)', channel: 'email_chercheur' });
    undoChange();
    expect(form.state.values.type).toBe('idref_ajouter_orcid');
    expect((await run(form, 'fill_task_form', { person: 'Dupont' })).error).toMatch(/several records.*ask/);
    expect((await run(form, 'fill_task_form', { link: 'orcid.org/x' })).error).toMatch(/https/);
    dismissChange();
  });

  it('creates the task after approval, with its type and person on the card', async () => {
    const form = taskFormDeps();
    await run(form, 'fill_task_form', { person: 'Paul Dupont' });
    dismissChange();
    const denied = await run(form, 'create_task', {}, false);
    expect(denied.status).toBe('denied');
    expect(form.state.created).toBe(0);
    const record = await run(form, 'create_task', {});
    expect(record.preview?.changes?.[1]).toEqual({ field: 'Researcher', before: '', after: 'Paul Dupont (LS2N)' });
    expect(form.state.created).toBe(1);
  });
});
