import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { pageAction, registerGlobalActions, registerLoadingScreen, registerPageAgent, type ActionRecord, type PageAgent } from '../pageAgent';
import {
  applyStreamPayload, closeInterruptedApprovals, MAX_ROUNDS, newStreamState, PageChatError, runPageTurn,
  streamToolCalls, toModelMessages, type PageChatMessage,
} from '../pageChat';

/** An SSE answer of /api/page-chat, cut in uneven pieces like a real stream. */
function sse(events: unknown[]): Response {
  const text = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n';
  const bytes = new TextEncoder().encode(text);
  return new Response(new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7));
      controller.close();
    },
  }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}
const text = (content: string) => ({ choices: [{ delta: { content } }] });
const toolCall = (index: number, id: string, name: string, args: string) => [
  { choices: [{ delta: { tool_calls: [{ index, id, type: 'function', function: { name, arguments: '' } }] } }] },
  { choices: [{ delta: { tool_calls: [{ index, function: { arguments: args.slice(0, 5) } }] } }] },
  { choices: [{ delta: { tool_calls: [{ index, function: { arguments: args.slice(5) } }] } }] },
];

function screen(id: string, log: string[]): PageAgent {
  return {
    id,
    title: id,
    getContext: () => ({ view: id }),
    actions: [
      pageAction({
        name: 'set_tab', label: 'Open a tab', description: 'Opens a tab.', kind: 'read',
        params: z.object({ tab: z.string() }),
        run: ({ tab }) => { log.push(`${id}:tab=${tab}`); return { output: { tab } }; },
      }),
      pageAction({
        name: 'close_task', label: 'Close a task', description: 'Closes a task.', kind: 'write',
        params: z.object({ task_id: z.string() }),
        run: ({ task_id }) => { log.push(`${id}:closed=${task_id}`); },
      }),
    ],
  };
}

describe('stream of /api/page-chat', () => {
  it('gathers text and tool calls sent in pieces, by index', () => {
    const s = newStreamState();
    for (const e of [text('Here '), ...toolCall(1, 'b', 'set_period', '{"from":2020}'), ...toolCall(0, 'a', 'set_tab', '{"tab":"impact"}'), text('it is.')]) {
      applyStreamPayload(s, JSON.stringify(e));
    }
    applyStreamPayload(s, '[DONE]');
    applyStreamPayload(s, '{"choices":');
    expect(s.content).toBe('Here it is.');
    expect(streamToolCalls(s, 0)).toEqual([
      { id: 'a', name: 'set_tab', arguments: '{"tab":"impact"}' },
      { id: 'b', name: 'set_period', arguments: '{"from":2020}' },
    ]);
  });

  it('gives an id to a call that has none', () => {
    const s = newStreamState();
    applyStreamPayload(s, JSON.stringify({ choices: [{ delta: { tool_calls: [{ function: { name: 'set_tab', arguments: '{}' } }] } }] }));
    expect(streamToolCalls(s, 2)).toEqual([{ id: 'call_2_0', name: 'set_tab', arguments: '{}' }]);
  });
});

describe('history sent to the model', () => {
  const record = (patch: Partial<ActionRecord>): ActionRecord => ({
    id: 'c1', name: 'close_task', label: 'Close a task', kind: 'write', rawArgs: '{"task_id":"t-41"}', status: 'done', ...patch,
  });

  it('turns the actions of an answer into tool_calls followed by one tool message each', () => {
    const messages: PageChatMessage[] = [
      { role: 'user', content: 'close it' },
      { role: 'assistant', content: '', actions: [record({ status: 'denied' })] },
      { role: 'assistant', content: 'Not closed.' },
    ];
    expect(toModelMessages(messages)).toEqual([
      { role: 'user', content: 'close it' },
      { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'close_task', arguments: '{"task_id":"t-41"}' } }] },
      { role: 'tool', tool_call_id: 'c1', content: '{"ok":false,"error":"refused_by_user"}' },
      { role: 'assistant', content: 'Not closed.' },
    ]);
  });

  it('starts the history on a message of the user and drops empty answers', () => {
    const long: PageChatMessage[] = [];
    for (let i = 0; i < 10; i++) long.push({ role: 'user', content: `q${i}` }, { role: 'assistant', content: i === 9 ? '' : `a${i}` });
    const sent = toModelMessages(long);
    expect(sent[0]).toEqual({ role: 'user', content: 'q4' });
    expect(sent.at(-1)).toEqual({ role: 'user', content: 'q9' });
  });

  it('closes the approvals left open by a reload, without touching the others', () => {
    const closed = closeInterruptedApprovals([
      { role: 'user', content: 'x' },
      { role: 'assistant', content: '', actions: [record({ status: 'awaiting' }), record({ id: 'c2', status: 'done' }), record({ id: 'c3', status: 'running' })] },
    ]);
    const actions = (closed[1] as Extract<PageChatMessage, { role: 'assistant' }>).actions!;
    expect(actions.map((a) => a.status)).toEqual(['interrupted', 'done', 'interrupted']);
    expect(JSON.parse(toModelMessages(closed)[2].content as string)).toEqual({ ok: false, error: 'not_run_approval_interrupted' });
  });
});

describe('runPageTurn', () => {
  let cleanup: (() => void)[] = [];
  afterEach(() => { cleanup.forEach((f) => f()); cleanup = []; });

  it('runs the actions asked by the model, sends their results back, and ends on its text', async () => {
    const log: string[] = [];
    cleanup.push(registerPageAgent(screen('dashboard', log)));
    const bodies: { messages: { role: string }[]; context: unknown; tools: { function: { name: string } }[]; lang: string }[] = [];
    const answers = [
      sse([text(''), ...toolCall(0, 'a', 'set_tab', '{"tab":"impact"}')]),
      sse([text('Impact '), text('tab opened.')]),
    ];
    const seen: PageChatMessage[][] = [];
    const turn = await runPageTurn({
      history: [{ role: 'user', content: 'show the impact' }],
      lang: 'fr',
      approve: () => Promise.reject(new Error('no write here')),
      onMessages: (m) => seen.push(m),
      fetchImpl: async (_url, init) => { bodies.push(JSON.parse(String(init?.body))); return answers.shift()!; },
    });
    expect(log).toEqual(['dashboard:tab=impact']);
    expect(turn).toHaveLength(2);
    expect(turn[0]).toMatchObject({ role: 'assistant', content: '', actions: [{ name: 'set_tab', status: 'done', label: 'Open a tab' }] });
    expect(turn[1]).toEqual({ role: 'assistant', content: 'Impact tab opened.' });
    expect(bodies[0]).toMatchObject({ lang: 'fr', context: { screen: 'dashboard', view: 'dashboard' } });
    expect(bodies[0].tools.map((t) => t.function.name)).toEqual(['set_tab', 'close_task']);
    expect(bodies[1].messages.map((m) => m.role)).toEqual(['user', 'assistant', 'tool']);
    expect(seen.some((m) => m[0]?.role === 'assistant' && m[0].actions?.[0]?.status === 'running')).toBe(true);
  });

  it('waits for the approval of a write, and runs it only once approved', async () => {
    const log: string[] = [];
    cleanup.push(registerPageAgent(screen('tasks', log)));
    const answers = [sse(toolCall(0, 'w', 'close_task', '{"task_id":"t-41"}')), sse([text('Closed.')])];
    let asked: ActionRecord | null = null;
    const turn = await runPageTurn({
      history: [{ role: 'user', content: 'close it' }],
      lang: 'en',
      approve: async (r) => { asked = r; expect(log).toEqual([]); return true; },
      onMessages: () => undefined,
      fetchImpl: async () => answers.shift()!,
    });
    expect(asked).toMatchObject({ name: 'close_task', status: 'awaiting' });
    expect(log).toEqual(['tasks:closed=t-41']);
    expect(turn.at(-1)).toEqual({ role: 'assistant', content: 'Closed.' });
  });

  it('sends the next round with the screen that an action opened', async () => {
    const log: string[] = [];
    let disconnect = registerPageAgent(screen('dashboard', log));
    const navigate = pageAction({
      name: 'open_record', label: 'Open a record', description: '-', kind: 'read', params: z.object({}),
      run: () => { disconnect(); disconnect = registerPageAgent(screen('researcher', log)); },
    });
    cleanup.push(() => disconnect());
    cleanup.push(registerGlobalActions([navigate]));
    const contexts: unknown[] = [];
    const answers = [sse(toolCall(0, 'n', 'open_record', '{}')), sse([text('Opened.')])];
    await runPageTurn({
      history: [{ role: 'user', content: 'open it' }],
      lang: 'en',
      approve: async () => false,
      onMessages: () => undefined,
      fetchImpl: async (_url, init) => { contexts.push(JSON.parse(String(init?.body)).context); return answers.shift()!; },
    });
    expect(contexts).toEqual([
      { screen: 'dashboard', title: 'dashboard', view: 'dashboard' },
      { screen: 'researcher', title: 'researcher', view: 'researcher' },
    ]);
  });

  it('does not run the calls that follow a navigation, and waits for the new screen', async () => {
    const log: string[] = [];
    let disconnect = registerPageAgent(screen('researcher', log));
    const navigate = pageAction({
      name: 'open_view', label: 'Open a view', description: '-', kind: 'read', navigates: true, params: z.object({}),
      // Like a lazily loaded screen: the page is left at once, the new screen connects a little later.
      run: () => {
        disconnect();
        setTimeout(() => { disconnect = registerPageAgent(screen('dashboard', log)); }, 30);
      },
    });
    cleanup.push(() => disconnect());
    cleanup.push(registerGlobalActions([navigate]));
    const bodies: { context: unknown; messages: { role: string; content?: string }[] }[] = [];
    const answers = [
      sse([...toolCall(0, 'n', 'open_view', '{}'), ...toolCall(1, 's', 'set_tab', '{"tab":"impact"}')]),
      sse(toolCall(0, 't', 'set_tab', '{"tab":"impact"}')),
      sse([text('Done.')]),
    ];
    const turn = await runPageTurn({
      history: [{ role: 'user', content: 'dashboard, impact tab' }],
      lang: 'en',
      approve: async () => false,
      onMessages: () => undefined,
      fetchImpl: async (_url, init) => { bodies.push(JSON.parse(String(init?.body))); return answers.shift()!; },
    });
    expect(log).toEqual(['dashboard:tab=impact']);
    expect(turn[0]).toMatchObject({ actions: [{ name: 'open_view', status: 'done' }, { name: 'set_tab', status: 'skipped' }] });
    expect(bodies[1].context).toMatchObject({ screen: 'dashboard' });
    const skipped = bodies[1].messages.filter((m) => m.role === 'tool')[1];
    expect(JSON.parse(skipped.content!)).toMatchObject({ ok: false, error: 'not_run_screen_changed' });
  });

  it('waits for a screen still loading before asking the model, and holds back a call of a tab not open yet', async () => {
    const log: string[] = [];
    const loaded = registerLoadingScreen();
    setTimeout(() => { loaded(); cleanup.push(registerPageAgent(screen('alignment', log))); }, 40);
    const bodies: { context: unknown }[] = [];
    const answers = [
      sse([...toolCall(0, 'a', 'set_tab', '{"tab":"identifiers"}'), ...toolCall(1, 'b', 'add_identifier', '{"value":"x"}')]),
      sse([text('Done.')]),
    ];
    const turn = await runPageTurn({
      history: [{ role: 'user', content: 'add an identifier' }],
      lang: 'en',
      approve: async () => false,
      onMessages: () => undefined,
      fetchImpl: async (_url, init) => { bodies.push(JSON.parse(String(init?.body))); return answers.shift()!; },
    });
    expect(bodies[0].context).toMatchObject({ screen: 'alignment' });
    expect(turn[0]).toMatchObject({ actions: [{ name: 'set_tab', status: 'done' }, { name: 'add_identifier', status: 'skipped' }] });
  });

  it(`stops after ${MAX_ROUNDS} rounds of actions`, async () => {
    const log: string[] = [];
    cleanup.push(registerPageAgent(screen('dashboard', log)));
    let calls = 0;
    const turn = await runPageTurn({
      history: [{ role: 'user', content: 'loop' }],
      lang: 'en',
      approve: async () => false,
      onMessages: () => undefined,
      fetchImpl: async () => { calls += 1; return sse(toolCall(0, `c${calls}`, 'set_tab', '{"tab":"impact"}')); },
    });
    expect(calls).toBe(MAX_ROUNDS);
    expect(turn.at(-1)).toMatchObject({ stopped: true });
  });

  it('throws the error of the server', async () => {
    cleanup.push(registerPageAgent(screen('dashboard', [])));
    const failing = runPageTurn({
      history: [{ role: 'user', content: 'x' }],
      lang: 'en',
      approve: async () => false,
      onMessages: () => undefined,
      fetchImpl: async () => new Response(JSON.stringify({ error: 'ILAAS unavailable' }), { status: 502 }),
    });
    await expect(failing).rejects.toBeInstanceOf(PageChatError);
    await expect(failing).rejects.toMatchObject({ status: 502, message: 'ILAAS unavailable' });
  });

  it('does not ask for approval once the answer is stopped', async () => {
    const log: string[] = [];
    cleanup.push(registerPageAgent(screen('tasks', log)));
    const controller = new AbortController();
    controller.abort();
    let asked = false;
    await runPageTurn({
      history: [{ role: 'user', content: 'close it' }],
      lang: 'en',
      signal: controller.signal,
      approve: async () => { asked = true; return true; },
      onMessages: () => undefined,
      fetchImpl: async () => sse(toolCall(0, 'w', 'close_task', '{"task_id":"t-41"}')),
    });
    expect(asked).toBe(false);
    expect(log).toEqual([]);
  });
});
