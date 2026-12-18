import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  currentActions, currentContext, dismissChange, getPageAgentState, pageAction, registerGlobalActions,
  registerPageAgent, runToolCall, toolDefinitions, toolResultContent, undoChange, waitForScreenChange,
  type PageAgent,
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
    const record = await runToolCall(call('set_tab', { tab: 'impact' }), { approve: never });
    expect(record).toMatchObject({ status: 'done', label: 'Open a tab', args: { tab: 'impact' }, output: { tab: 'impact' } });
    expect(agent.getContext()).toEqual({ tab: 'impact' });
    expect(getPageAgentState().change?.text).toBe('impact tab opened');
    undoChange();
    expect(log).toEqual(['tab=impact', 'undo=production']);
    expect(getPageAgentState().change).toBeNull();
    expect(toolResultContent(record)).toBe('{"ok":true,"result":{"tab":"impact"}}');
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

  it('gives up after the timeout when the same screen stays connected', async () => {
    const agent = dashboardAgent();
    const disconnect = registerPageAgent(agent);
    const started = Date.now();
    await waitForScreenChange(agent, { timeoutMs: 30, settleMs: 5000 });
    expect(Date.now() - started).toBeLessThan(1000);
    disconnect();
  });
});
