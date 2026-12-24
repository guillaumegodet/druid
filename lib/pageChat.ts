/**
 * @file pageChat.ts
 * @description Conversation of the « This page » mode of the assistant: the tool loop on the browser side.
 *
 * The server (/api/page-chat) only relays the model: it receives the history, the context of the screen and
 * the actions it offers, and streams back text and tool calls (OpenAI format, `delta.tool_calls`). It runs
 * nothing and keeps no state. The browser runs the calls (lib/pageAgent.ts), adds their results to the
 * history and asks again, until the model answers with text only, or MAX_ROUNDS rounds.
 *
 * The conversation is kept in the shape shown in the chat: user messages, and assistant messages with the
 * actions they called. toModelMessages() turns it into the OpenAI history (assistant `tool_calls`, then one
 * `tool` message per call).
 */
import {
  currentActions, currentContext, getPageAgentState, runToolCall, toolDefinitions, toolResultContent,
  waitForScreenChange,
  type ActionRecord, type PageAction, type ToolCall,
} from './pageAgent';

export type PageChatMessage =
  | { role: 'user'; content: string }
  | {
      role: 'assistant';
      content: string;
      actions?: ActionRecord[];
      /** The loop stopped after MAX_ROUNDS rounds without a final answer. */
      stopped?: boolean;
    };

/** Rounds (model call, then actions) for one message of the user. */
export const MAX_ROUNDS = 5;
/** Messages of the conversation sent back to the model (the server caps them too). */
const HISTORY_MESSAGES = 12;

type ModelMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[] }
  | { role: 'tool'; tool_call_id: string; content: string };

/** OpenAI history of the conversation: the last messages, starting with a message of the user. */
export function toModelMessages(messages: PageChatMessage[]): ModelMessage[] {
  let recent = messages.slice(-HISTORY_MESSAGES);
  const firstUser = recent.findIndex((m) => m.role === 'user');
  recent = firstUser === -1 ? [] : recent.slice(firstUser);
  const out: ModelMessage[] = [];
  for (const m of recent) {
    if (m.role === 'user') {
      out.push({ role: 'user', content: m.content });
      continue;
    }
    const actions = m.actions ?? [];
    if (actions.length === 0) {
      if (m.content.trim()) out.push({ role: 'assistant', content: m.content });
      continue;
    }
    out.push({
      role: 'assistant',
      content: m.content.trim() ? m.content : null,
      tool_calls: actions.map((a) => ({ id: a.id, type: 'function', function: { name: a.name, arguments: a.rawArgs || '{}' } })),
    });
    for (const a of actions) out.push({ role: 'tool', tool_call_id: a.id, content: toolResultContent(a) });
  }
  return out;
}

const OPEN_STATUSES = new Set(['awaiting', 'running']);

/** After a reload, an approval left open can no longer be answered: it is closed, the action was not run. */
export function closeInterruptedApprovals(messages: PageChatMessage[]): PageChatMessage[] {
  return messages.map((m) =>
    m.role === 'assistant' && m.actions?.some((a) => OPEN_STATUSES.has(a.status))
      ? { ...m, actions: m.actions.map((a) => (OPEN_STATUSES.has(a.status) ? { ...a, status: 'interrupted' as const } : a)) }
      : m);
}

// ── Reading the stream ───────────────────────────────────────────────────────

interface StreamState {
  content: string;
  /** Tool calls being received, by their index in the answer. */
  calls: Map<number, { id: string; name: string; arguments: string }>;
}

export const newStreamState = (): StreamState => ({ content: '', calls: new Map() });

interface ToolCallDelta {
  index?: number;
  id?: string;
  function?: { name?: string; arguments?: string };
}

/** Adds one `data:` payload of the stream. Names and arguments arrive in pieces, grouped by `index`. */
export function applyStreamPayload(s: StreamState, payload: string) {
  if (!payload || payload === '[DONE]') return;
  let event: { choices?: { delta?: { content?: string | null; tool_calls?: ToolCallDelta[] } }[] };
  try {
    event = JSON.parse(payload);
  } catch {
    return; // incomplete chunk: the server sends whole lines, so this is noise
  }
  const delta = event?.choices?.[0]?.delta;
  if (!delta) return;
  if (delta.content) s.content += delta.content;
  for (const tc of delta.tool_calls ?? []) {
    const index = tc.index ?? 0;
    const call = s.calls.get(index) ?? { id: '', name: '', arguments: '' };
    if (tc.id) call.id = tc.id;
    if (tc.function?.name) call.name += tc.function.name;
    if (tc.function?.arguments) call.arguments += tc.function.arguments;
    s.calls.set(index, call);
  }
}

/** Calls received, in order; a call without an id gets one, so that its result can answer it. */
export function streamToolCalls(s: StreamState, round: number): ToolCall[] {
  return [...s.calls.entries()]
    .sort(([a], [b]) => a - b)
    .filter(([, c]) => c.name)
    .map(([index, c]) => ({ id: c.id || `call_${round}_${index}`, name: c.name, arguments: c.arguments }));
}

export class PageChatError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

async function readStream(res: Response, onText: (content: string) => void, s: StreamState) {
  if (!res.body) throw new PageChatError('empty answer', res.status);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith('data:')) continue;
      const before = s.content;
      applyStreamPayload(s, line.slice(5).trim());
      if (s.content !== before) onText(s.content);
    }
  }
  const last = buffer.trim();
  if (last.startsWith('data:')) applyStreamPayload(s, last.slice(5).trim());
}

// ── One message of the user ──────────────────────────────────────────────────

export interface PageTurnOptions {
  /** Conversation so far, ending with the new message of the user. */
  history: PageChatMessage[];
  lang: string;
  signal?: AbortSignal;
  /** Asked before a `write` action (card « Apply / Do not apply »). */
  approve: (record: ActionRecord) => Promise<boolean>;
  /** Receives the assistant messages of this turn each time they change (text streamed, action run). */
  onMessages: (turn: PageChatMessage[]) => void;
  endpoint?: string;
  fetchImpl?: typeof fetch;
}

/**
 * Sends a message of the user and runs the tool loop. Each round sends the context and the actions of the
 * screen on display at that time: after an action that opens another screen, the next round sees the new one.
 * Returns the assistant messages of the turn. Throws PageChatError on an HTTP error; on abort, returns what
 * was received.
 */
export async function runPageTurn(options: PageTurnOptions): Promise<PageChatMessage[]> {
  const { history, lang, signal, approve, onMessages } = options;
  const endpoint = options.endpoint ?? '/api/page-chat';
  const doFetch = options.fetchImpl ?? fetch;
  const turn: Extract<PageChatMessage, { role: 'assistant' }>[] = [];
  const emit = () => onMessages(turn.map((m) => ({ ...m, actions: m.actions?.map((a) => ({ ...a })) })));

  for (let round = 0; round < MAX_ROUNDS; round++) {
    // A screen still loading its data (just opened, or reloading) has no actions yet: wait for them.
    if (!getPageAgentState().agent && getPageAgentState().loadingScreens > 0) await waitForScreenChange(null, { signal });
    if (signal?.aborted) return turn;
    const snapshot = getPageAgentState();
    const actions: PageAction[] = currentActions(snapshot);
    const res = await doFetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: toModelMessages([...history, ...turn]),
        context: currentContext(snapshot),
        tools: toolDefinitions(actions),
        lang,
      }),
      signal,
    });
    if (!res.ok) {
      const detail = (await res.json().catch(() => null))?.error;
      throw new PageChatError(detail || `HTTP ${res.status}`, res.status);
    }
    const message: Extract<PageChatMessage, { role: 'assistant' }> = { role: 'assistant', content: '' };
    turn.push(message);
    emit();
    const s = newStreamState();
    try {
      await readStream(res, (content) => { message.content = content; emit(); }, s);
    } catch (err) {
      if ((err as Error).name === 'AbortError') return turn;
      throw err;
    }
    message.content = s.content;
    const calls = streamToolCalls(s, history.length * MAX_ROUNDS + round);
    if (calls.length === 0) {
      emit();
      return turn;
    }
    message.actions = [];
    // An action that opens another screen ends the batch: the calls after it were chosen for the screen being
    // left. They are answered « not run », and the next request carries the actions of the new screen.
    let navigated = false;
    for (const call of calls) {
      if (signal?.aborted) return turn;
      // Same for an action not offered yet when an earlier call may have brought it (the tab it belongs to).
      const early = !actions.some((a) => a.name === call.name) && message.actions.some((a) => a.status === 'done');
      if (navigated || early) {
        message.actions.push({
          id: call.id, name: call.name, label: call.name, kind: 'read', rawArgs: call.arguments, status: 'skipped',
        });
        continue;
      }
      const index = message.actions.length;
      message.actions.push({ id: call.id, name: call.name, label: call.name, kind: 'read', rawArgs: call.arguments, status: 'running' });
      emit();
      const record = await runToolCall(call, {
        actions,
        approve: (r) => (signal?.aborted ? Promise.resolve(false) : approve(r)),
        onUpdate: (r) => { message.actions![index] = r; emit(); },
      });
      message.actions[index] = record;
      emit();
      navigated = record.status === 'done' && !!actions.find((a) => a.name === call.name)?.navigates;
    }
    if (navigated) {
      emit();
      await waitForScreenChange(snapshot.agent, { signal });
    }
  }
  turn[turn.length - 1].stopped = true;
  emit();
  return turn;
}
