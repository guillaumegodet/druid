import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  MAX_ACTIONS, currentActions, currentContext, dismissChange, getPageAgentState, hiddenActionNames, liveAction,
  pageAction, registerGlobalActions, registerPageAgent, registerPageSection, runToolCall, toolDefinitions,
  isUndone, registerLoadingScreen, toolResultContent, undoChange, waitForScreenChange,
  type PageAction, type PageActionKind, type PageAgent,
} from '../pageAgent';

function dashboardAgent(log: string[] = []): PageAgent {
  let tab = 'production';
  return {
    id: 'dashboard',
    title: 'Dashboard',
    getContext: () => ({ tab }),
    actions: [
      pageAction({
        name: 'set_tab',
        label: 'Open a tab',
        description: 'Opens a tab of the dashboard.',
        kind: 'read',
        params: z.object({ tab: z.enum(['production', 'impact']) }),
        run: ({ tab: next }) => {
          const before = tab;
          tab = next;
          log.push(`tab=${next}`);
          return { output: { tab: next }, change: `${next} tab opened`, undo: () => { tab = before; log.push(`undo=${before}`); } };
        },
      }),
      pageAction({
        name: 'close_task',
        label: 'Close a task',
        description: 'Closes a task.',
        kind: 'write',
        params: z.object({ task_id: z.string().min(1) }),
        run: ({ task_id }) => { log.push(`closed=${task_id}`); return { output: { closed: task_id } }; },
      }),
    ],
  };
}

const call = (name: string, args: unknown, id = 'c1') => ({ id, name, arguments: typeof args === 'string' ? args : JSON.stringify(args) });
const never = () => Promise.reject(new Error('approval should not be asked'));

describe('pageAgent', () => {
  let cleanup: (() => void)[] = [];
  afterEach(() => { cleanup.forEach((f) => f()); cleanup = []; dismissChange(); });

  it('connects a screen, then forgets it on disconnection, but not a newer one', () => {
    const first = registerPageAgent(dashboardAgent());
    const second = dashboardAgent();
    cleanup.push(registerPageAgent(second));
    first();
    expect(getPageAgentState().agent).toBe(second);
    cleanup.pop()!();
    expect(getPageAgentState().agent).toBeNull();
    expect(currentContext()).toEqual({ screen: null });
  });

  it('merges the actions of the screen with the global ones, the screen winning on a shared name', () => {
    const global = [
      pageAction({ name: 'open_view', label: 'Open a view', description: 'Opens a view.', kind: 'read', params: z.object({}), run: () => undefined }),
      pageAction({ name: 'set_tab', label: 'Global tab', description: '-', kind: 'read', params: z.object({}), run: () => undefined }),
    ];
    cleanup.push(registerGlobalActions(global));
    cleanup.push(registerPageAgent(dashboardAgent()));
    expect(currentActions().map((a) => `${a.name}:${a.label}`)).toEqual(['set_tab:Open a tab', 'close_task:Close a task', 'open_view:Open a view']);
    expect(currentContext()).toEqual({ screen: 'dashboard', title: 'Dashboard', tab: 'production' });
  });

  it('describes the actions as OpenAI tools with a JSON Schema and a note on writes', () => {
    const [read, write] = toolDefinitions(dashboardAgent().actions);
    expect(read.function.name).toBe('set_tab');
    expect(read.function.parameters).toMatchObject({
      type: 'object',
      properties: { tab: { type: 'string', enum: ['production', 'impact'] } },
      required: ['tab'],
    });
    expect(read.function.parameters).not.toHaveProperty('$schema');
    expect(write.function.description).toMatch(/approve/);
  });

  it('runs a read action at once and offers to undo it', async () => {
    const log: string[] = [];
    const agent = dashboardAgent(log);
    cleanup.push(registerPageAgent(agent));
    const record = await runToolCall({ ...call('set_tab', { tab: 'impact' }), id: 'undone-1' }, { approve: never });
    expect(toolResultContent(record)).toBe('{"ok":true,"result":{"tab":"impact"}}');
    expect(record).toMatchObject({ status: 'done', label: 'Open a tab', args: { tab: 'impact' }, output: { tab: 'impact' } });
    expect(agent.getContext()).toEqual({ tab: 'impact' });
    expect(getPageAgentState().change?.text).toBe('impact tab opened');
    undoChange();
    expect(log).toEqual(['tab=impact', 'undo=production']);
    expect(getPageAgentState().change).toBeNull();
    // The model must not take the change as still in place.
    expect(isUndone(record)).toBe(true);
    expect(JSON.parse(toolResultContent(record))).toMatchObject({ ok: true, undone_by_user: true });
  });

  it('refuses an unknown action, invalid JSON and arguments outside the schema, without running anything', async () => {
    const log: string[] = [];
    cleanup.push(registerPageAgent(dashboardAgent(log)));
    const unknown = await runToolCall(call('drop_database', {}), { approve: never });
    const notJson = await runToolCall(call('set_tab', '{"tab":'), { approve: never });
    const outside = await runToolCall(call('set_tab', { tab: 'everything' }), { approve: never });
    expect([unknown.status, notJson.status, outside.status]).toEqual(['error', 'error', 'error']);
    expect(unknown.error).toMatch(/unknown_action/);
    expect(notJson.error).toMatch(/not valid JSON/);
    expect(outside.error).toMatch(/^invalid_arguments: tab:/);
    expect(log).toEqual([]);
    expect(JSON.parse(toolResultContent(outside))).toMatchObject({ ok: false });
  });

  it('asks for approval before a write and runs it only when approved', async () => {
    const log: string[] = [];
    cleanup.push(registerPageAgent(dashboardAgent(log)));
    const seen: string[] = [];
    const approved = await runToolCall(call('close_task', { task_id: 't-41' }), {
      approve: async (r) => { seen.push(`ask:${r.status}:${r.args?.task_id}`); return true; },
      onUpdate: (r) => seen.push(r.status),
    });
    expect(approved.status).toBe('done');
    expect(seen).toEqual(['awaiting', 'ask:awaiting:t-41', 'done']);
    expect(log).toEqual(['closed=t-41']);
  });

  it('does not run a write refused in the chat, and says so to the model', async () => {
    const log: string[] = [];
    cleanup.push(registerPageAgent(dashboardAgent(log)));
    const denied = await runToolCall(call('close_task', { task_id: 't-41' }), { approve: async () => false });
    expect(denied.status).toBe('denied');
    expect(log).toEqual([]);
    expect(toolResultContent(denied)).toBe('{"ok":false,"error":"refused_by_user"}');
    const failedApproval = await runToolCall(call('close_task', { task_id: 't-42' }), { approve: () => Promise.reject(new Error('gone')) });
    expect(failedApproval.status).toBe('denied');
  });

  it('reports the error of an action that throws', async () => {
    const agent: PageAgent = {
      id: 'x', title: 'X', getContext: () => ({}),
      actions: [pageAction({ name: 'boom', label: 'Boom', description: '-', kind: 'read', params: z.object({}), run: () => { throw new Error('no such record'); } })],
    };
    cleanup.push(registerPageAgent(agent));
    const record = await runToolCall(call('boom', ''), { approve: never });
    expect(record).toMatchObject({ status: 'error', error: 'no such record' });
  });

  it('keeps a summary error out of the context: a screen that cannot summarise itself still has its id', () => {
    const spy = vi.fn(() => { throw new Error('not loaded'); });
    cleanup.push(registerPageAgent({ id: 'researcher', title: 'Record', getContext: spy, actions: [] }));
    expect(currentContext()).toEqual({ screen: 'researcher', title: 'Record' });
  });
});

describe('waitForScreenChange', () => {
  it('resolves as soon as another screen connects', async () => {
    const first = dashboardAgent();
    const disconnect = registerPageAgent(first);
    const waiting = waitForScreenChange(first, { timeoutMs: 5000 });
    disconnect();
    const second = { ...dashboardAgent(), id: 'researcher' };
    const disconnectSecond = registerPageAgent(second);
    await waiting;
    expect(getPageAgentState().agent).toBe(second);
    disconnectSecond();
  });

  it('gives up after the settle delay when the new page connects no screen', async () => {
    const started = Date.now();
    await waitForScreenChange(null, { timeoutMs: 5000, settleMs: 20 });
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('waits longer for a screen that says it is loading, then for its actions', async () => {
    const loaded = registerLoadingScreen();
    let connected = false;
    const agent = dashboardAgent();
    let disconnect = () => {};
    setTimeout(() => { loaded(); disconnect = registerPageAgent(agent); connected = true; }, 60);
    await waitForScreenChange(null, { timeoutMs: 10, settleMs: 5 });
    expect(connected).toBe(true);
    expect(getPageAgentState().loadingScreens).toBe(0);
    disconnect();
    const stuck = registerLoadingScreen();
    const started = Date.now();
    await waitForScreenChange(null, { timeoutMs: 10, settleMs: 5, loadingTimeoutMs: 40 });
    expect(Date.now() - started).toBeLessThan(1000);
    stuck();
  });

  it('gives up after the timeout when the same screen stays connected', async () => {
    const agent = dashboardAgent();
    const disconnect = registerPageAgent(agent);
    const started = Date.now();
    await waitForScreenChange(agent, { timeoutMs: 30, settleMs: 5000 });
    expect(Date.now() - started).toBeLessThan(1000);
    disconnect();
  });
});

/** An action that only records its call. */
const simple = (name: string, kind: PageActionKind = 'read', extra: Partial<PageAction> = {}): PageAction => pageAction({
  name,
  label: name,
  description: `Does ${name}.`,
  kind,
  params: z.object({}),
  run: () => ({ output: { ran: name } }),
  ...extra,
});

describe('sections of a screen', () => {
  let cleanup: (() => void)[] = [];
  afterEach(() => { cleanup.forEach((f) => f()); cleanup = []; });

  it('offers the dialogs first, then the sections, the screen and the global actions', () => {
    cleanup.push(registerGlobalActions([simple('open_view')]));
    cleanup.push(registerPageAgent({ id: 'researcher', title: 'Record', getContext: () => ({}), actions: [simple('fill_record', 'prefill')] }));
    cleanup.push(registerPageSection({ id: 'memberships', actions: [simple('add_membership', 'prefill')] }));
    const removeDialog = registerPageSection({ id: 'delete_dialog', layer: 'dialog', actions: [simple('fill_deletion_note', 'prefill')] });
    cleanup.push(registerPageSection({ id: 'history', actions: [simple('expand_history')] }));
    expect(currentActions().map((a) => a.name)).toEqual(
      ['fill_deletion_note', 'expand_history', 'add_membership', 'fill_record', 'open_view'],
    );
    removeDialog();
    expect(currentActions().map((a) => a.name)).not.toContain('fill_deletion_note');
  });

  it('replaces a section mounted again under the same id, and the first one wins on a shared name', () => {
    cleanup.push(registerPageAgent({ id: 'tasks', title: 'Tasks', getContext: () => ({}), actions: [simple('filter_tasks')] }));
    registerPageSection({ id: 'panel', actions: [simple('old_action')] });
    const shared = simple('filter_tasks', 'read', { label: 'from the section' });
    cleanup.push(registerPageSection({ id: 'panel', actions: [simple('comment_task', 'write'), shared] }));
    expect(getPageAgentState().sections).toHaveLength(1);
    expect(currentActions().map((a) => a.name)).toEqual(['comment_task', 'filter_tasks']);
    expect(currentActions().find((a) => a.name === 'filter_tasks')?.label).toBe('from the section');
  });

  it('keeps MAX_ACTIONS actions and names the others in the context', () => {
    const many = Array.from({ length: MAX_ACTIONS + 3 }, (_, i) => simple(`action_${i}`));
    cleanup.push(registerPageAgent({ id: 'list', title: 'List', getContext: () => ({ rows: 3 }), actions: many }));
    expect(currentActions()).toHaveLength(MAX_ACTIONS);
    expect(hiddenActionNames()).toEqual(['action_20', 'action_21', 'action_22']);
    expect(currentContext()).toMatchObject({ screen: 'list', rows: 3, hidden_actions: ['action_20', 'action_21', 'action_22'] });
  });

  it('adds the summaries of the sections, dropping the least urgent beyond the size allowed', () => {
    cleanup.push(registerPageAgent({ id: 'researcher', title: 'Record', getContext: () => ({ name: 'Jeanne Martin' }), actions: [] }));
    cleanup.push(registerPageSection({ id: 'big', getContext: () => ({ text: 'x'.repeat(7500) }), actions: [] }));
    cleanup.push(registerPageSection({ id: 'dialog', layer: 'dialog', getContext: () => ({ open: true }), actions: [] }));
    cleanup.push(registerPageSection({ id: 'silent', actions: [] }));
    const context = currentContext();
    expect(context.sections).toEqual({ dialog: { open: true } });
    expect(context.sections_truncated).toBe(true);
    expect(context.name).toBe('Jeanne Martin');
  });

  it('keeps the sections when no screen is connected', () => {
    cleanup.push(registerPageSection({ id: 'dialog', layer: 'dialog', getContext: () => ({ open: true }), actions: [simple('fill_note', 'prefill')] }));
    expect(currentContext()).toEqual({ screen: null, sections: { dialog: { open: true } } });
    expect(currentActions().map((a) => a.name)).toEqual(['fill_note']);
  });
});

describe('kinds of actions', () => {
  it('asks approval for a job, not for an export or a prepared dialog', async () => {
    for (const kind of ['export', 'prepare'] as const) {
      const record = await runToolCall(call(`do_${kind}`, {}), { approve: never, actions: [simple(`do_${kind}`, kind)] });
      expect(record.status).toBe('done');
    }
    const approve = vi.fn(async () => false);
    const job = await runToolCall(call('run_search', {}), { approve, actions: [simple('run_search', 'job')] });
    expect(approve).toHaveBeenCalledTimes(1);
    expect(job.status).toBe('denied');
  });

  it('tells the model that a prepared dialog is not done yet', async () => {
    const record = await runToolCall(call('prepare_deletion', {}), { approve: never, actions: [simple('prepare_deletion', 'prepare')] });
    expect(JSON.parse(toolResultContent(record))).toMatchObject({ ok: true, note: expect.stringContaining('prepared_not_done') });
  });

  it('describes the new kinds to the model', () => {
    const descriptions = toolDefinitions([simple('x', 'export'), simple('p', 'prepare'), simple('j', 'job')]).map((d) => d.function.description);
    expect(descriptions[0]).toContain('Downloads a file');
    expect(descriptions[1]).toContain('confirmation dialog');
    expect(descriptions[2]).toContain('long job');
  });
});

describe('preview before approval', () => {
  it('shows what a write would do on the record that waits for approval', async () => {
    const seen: unknown[] = [];
    const save = simple('save_record', 'write', {
      preview: () => ({ changes: [{ field: 'ORCID', before: '', after: '0000-0002-1825-0097' }] }),
    });
    const record = await runToolCall(call('save_record', {}), {
      approve: async (r) => { seen.push(r.preview); return true; },
      actions: [save],
    });
    expect(seen).toEqual([{ changes: [{ field: 'ORCID', before: '', after: '0000-0002-1825-0097' }] }]);
    expect(record.status).toBe('done');
    expect(record.preview?.changes).toHaveLength(1);
    expect(toolResultContent(record)).not.toContain('0000-0002-1825-0097');
  });

  it('refuses a batch longer than 50 items without asking', async () => {
    const batch = simple('end_memberships', 'write', { preview: () => ({ items: Array.from({ length: 51 }, (_, i) => `P${i}`) }) });
    const record = await runToolCall(call('end_memberships', {}), { approve: never, actions: [batch] });
    expect(record.status).toBe('error');
    expect(record.error).toMatch(/^too_many_items: 51 items/);
  });

  it('reports a preview that fails as an error, without asking', async () => {
    const broken = simple('save_record', 'write', { preview: () => { throw new Error('record changed meanwhile'); } });
    const record = await runToolCall(call('save_record', {}), { approve: never, actions: [broken] });
    expect(record).toMatchObject({ status: 'error', error: 'record changed meanwhile' });
  });
});

describe('liveAction', () => {
  it('reads every field from the latest render, navigation flag and check included', () => {
    let latest: PageAction[] = [simple('open_person', 'read', { navigates: true, label: 'Open' })];
    const live = liveAction(latest[0], () => latest);
    expect(live.navigates).toBe(true);
    const check = () => { throw new Error('not here'); };
    latest = [simple('open_person', 'read', { navigates: true, label: 'Open a record', check })];
    expect(live.label).toBe('Open a record');
    expect(live.check).toBe(check);
  });
});
