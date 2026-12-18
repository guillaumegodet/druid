/**
 * @file pageAgent.ts
 * @description Bridge between the screen on display and the « This page » mode of the assistant.
 *
 * A screen hands itself over to the assistant with usePageAgent() (hooks/usePageAgent.ts): it declares a
 * summary of what it shows (sent with each message) and the actions the assistant may call. The assistant
 * never changes anything by itself: it asks for an action, and the screen runs it with the same functions
 * as its buttons, hence the same API routes and the same rights. Three kinds of actions:
 * - `read`: navigation, tab, filter, period, opening a record — run at once, can be undone;
 * - `prefill`: fills in a form without saving it — run at once, can be undone, the user saves;
 * - `write`: writes to the database — run only once the user clicks « Apply » in the chat.
 *
 * The parameters of an action are a zod schema: its JSON Schema is sent to the model, and the arguments
 * the model returns are checked against it before the action runs.
 *
 * Two slots: the screen (one at a time, the last mounted wins) and the global actions (opening a view or a
 * record, available on every screen). The « This page » mode is offered only while a screen is connected.
 */
import { z } from 'zod';

export type PageActionKind = 'read' | 'prefill' | 'write';

/** What an action returns. Everything is optional: an action that only navigates may return nothing. */
export interface PageActionResult {
  /** Sent back to the model as the result of the call: small and JSON-serialisable. */
  output?: unknown;
  /** Short sentence shown on the change banner (« Impact tab opened »), in the interface language. */
  change?: string;
  /** Puts the screen back as it was (navigation, filters, prefill): offered as « Undo » on the banner. */
  undo?: () => void;
}

export interface PageAction<S extends z.ZodType = z.ZodType> {
  /** Name given to the model: lower case, digits and underscores (`set_dashboard_tab`). */
  name: string;
  /** Readable name shown on the action card, in the interface language. */
  label: string;
  /** What the action does, for the model (English). */
  description: string;
  kind: PageActionKind;
  /** Parameters: a z.object(). */
  params: S;
  /** The action opens another screen: the calls that follow it in the same answer are not run (they were chosen
   * for the screen being left), and the next request waits for the new screen to connect. */
  navigates?: boolean;
  /** Throws when the call cannot succeed on the screen as it is (a write the user would approve in vain): run before
   * the approval is asked, its message goes back to the model. */
  check?: (args: z.infer<S>) => void;
  run: (args: z.infer<S>) => PageActionResult | void | Promise<PageActionResult | void>;
}

/** Declares an action with typed arguments, then forgets the type so that actions can share an array. */
export const pageAction = <S extends z.ZodType>(action: PageAction<S>): PageAction =>
  action as unknown as PageAction;

export interface PageAgent {
  /** Stable identifier of the screen (`dashboard`, `researcher`), sent to the model with the context. */
  id: string;
  /** Name of the screen, shown in the header of the chat, in the interface language. */
  title: string;
  /** Minimal summary of the screen: view, tab, filters, identifiers and labels of the visible items — never
   * birth dates, FTE or personal contact details. */
  getContext: () => Record<string, unknown>;
  actions: PageAction[];
  /** Starter requests shown in an empty conversation, in the interface language. */
  suggestions?: string[];
}

/** A change made on the screen by the assistant, shown on the banner with « Undo » when possible. */
export interface PageChange {
  id: number;
  text: string;
  undo?: () => void;
}

export interface PageAgentState {
  /** Screen connected to the assistant, if any. */
  agent: PageAgent | null;
  /** Actions available on every screen (navigation). */
  globalActions: PageAction[];
  /** Last change made by the assistant, until undone or dismissed. */
  change: PageChange | null;
  /** The chat panel is docked on the right (« This page » mode open): the layout makes room for it. */
  docked: boolean;
}

// ── Store (read by useSyncExternalStore in hooks/usePageAgent.ts) ────────────

let state: PageAgentState = { agent: null, globalActions: [], change: null, docked: false };
const listeners = new Set<() => void>();
let changeCount = 0;

function setState(patch: Partial<PageAgentState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export const subscribePageAgent = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const getPageAgentState = (): PageAgentState => state;

/** Connects a screen; returns the function that disconnects it (only if it is still the connected one). */
export function registerPageAgent(agent: PageAgent): () => void {
  setState({ agent });
  return () => { if (state.agent === agent) setState({ agent: null }); };
}

/**
 * Resolves once a screen other than `previous` is connected, after an action that navigates: at once if it is
 * already there, `settleMs` after the page is left without a screen connected (screen without actions of its own,
 * or still loading), at the latest after `timeoutMs` (same screen shown with other data).
 */
export function waitForScreenChange(
  previous: PageAgent | null,
  { timeoutMs = 2000, settleMs = 1000, signal }: { timeoutMs?: number; settleMs?: number; signal?: AbortSignal } = {},
): Promise<void> {
  if (state.agent && state.agent !== previous) return Promise.resolve();
  return new Promise((resolve) => {
    let settle: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      clearTimeout(timer);
      clearTimeout(settle);
      unsubscribe();
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    const check = () => {
      if (state.agent && state.agent !== previous) finish();
      else if (!state.agent && settle === undefined) settle = setTimeout(finish, settleMs);
    };
    const unsubscribe = subscribePageAgent(check);
    const timer = setTimeout(finish, timeoutMs);
    signal?.addEventListener('abort', finish);
    check();
  });
}

/** Declares the actions available on every screen; returns the function that removes them. */
export function registerGlobalActions(actions: PageAction[]): () => void {
  setState({ globalActions: actions });
  return () => { if (state.globalActions === actions) setState({ globalActions: [] }); };
}

export function setChatDocked(docked: boolean) {
  if (state.docked !== docked) setState({ docked });
}

function reportChange(text: string, undo?: () => void) {
  changeCount += 1;
  setState({ change: { id: changeCount, text, undo } });
}

export function dismissChange() {
  if (state.change) setState({ change: null });
}

/** Runs the undo of the last change, then removes the banner. */
export function undoChange() {
  const undo = state.change?.undo;
  setState({ change: null });
  undo?.();
}

/** Actions offered right now: those of the screen, then the global ones (the screen wins on a shared name). */
export function currentActions(s: PageAgentState = state): PageAction[] {
  const own = s.agent?.actions ?? [];
  const names = new Set(own.map((a) => a.name));
  return [...own, ...s.globalActions.filter((a) => !names.has(a.name))];
}

/** Context sent with a message: the screen identifier and its summary. */
export function currentContext(s: PageAgentState = state): Record<string, unknown> {
  if (!s.agent) return { screen: null };
  let summary: Record<string, unknown> = {};
  try {
    summary = s.agent.getContext();
  } catch {
    // A screen that cannot summarise itself still lets the assistant act; its id is enough to start.
  }
  return { screen: s.agent.id, title: s.agent.title, ...summary };
}

// ── Tool definitions (OpenAI format, sent to /api/page-chat) ─────────────────

export interface ToolDefinition {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

const ACTION_NAME_RE = /^[a-z][a-z0-9_]{0,63}$/;

const KIND_NOTE: Record<PageActionKind, string> = {
  read: '',
  prefill: ' Fills in the form only: nothing is saved until the user clicks Save.',
  write: ' Writes to the database: the user is asked to approve first; it may be refused.',
};

export function toolDefinitions(actions: PageAction[]): ToolDefinition[] {
  return actions.filter((a) => ACTION_NAME_RE.test(a.name)).map((a) => {
    const { $schema: _ignored, ...parameters } = z.toJSONSchema(a.params, { io: 'input' }) as Record<string, unknown>;
    return { type: 'function', function: { name: a.name, description: a.description + KIND_NOTE[a.kind], parameters } };
  });
}

// ── Running a tool call ──────────────────────────────────────────────────────

export interface ToolCall {
  id: string;
  name: string;
  /** Arguments as the model wrote them: a JSON string. */
  arguments: string;
}

/**
 * running: received, being checked or run; done: run; denied: refused by the user in the chat; error: unknown
 * action, invalid arguments or failure; awaiting: waiting for the user's approval; interrupted: the approval was
 * left open (page reloaded, answer stopped) and the action was not run; skipped: not run because an earlier call
 * of the same answer opened another screen (not shown in the thread, the model calls it again if needed).
 */
export type ActionStatus = 'running' | 'done' | 'denied' | 'error' | 'awaiting' | 'interrupted' | 'skipped';

/** One call of an action, as shown on its card and sent back to the model. */
export interface ActionRecord {
  id: string;
  name: string;
  label: string;
  kind: PageActionKind;
  /** Arguments as written by the model (kept to send the call back in the history). */
  rawArgs: string;
  /** Parsed arguments, when they are valid JSON. */
  args?: Record<string, unknown>;
  status: ActionStatus;
  output?: unknown;
  error?: string;
}

/** Content of the `tool` message that answers a call. */
export function toolResultContent(record: ActionRecord): string {
  switch (record.status) {
    case 'done': return JSON.stringify({ ok: true, ...(record.output === undefined ? {} : { result: record.output }) });
    case 'denied': return JSON.stringify({ ok: false, error: 'refused_by_user' });
    case 'skipped': return JSON.stringify({
      ok: false,
      error: 'not_run_screen_changed',
      hint: 'An earlier call opened another screen. Use the actions of the new screen, listed with this request.',
    });
    case 'running':
    case 'interrupted':
    case 'awaiting': return JSON.stringify({ ok: false, error: 'not_run_approval_interrupted' });
    default: return JSON.stringify({ ok: false, error: record.error ?? 'error' });
  }
}

function describeIssues(error: z.ZodError): string {
  return error.issues
    .map((i) => `${i.path.length ? i.path.join('.') : 'arguments'}: ${i.message}`)
    .join('; ');
}

export interface RunToolCallOptions {
  /** Asked before a `write` action; resolves to true when the user clicks « Apply ». */
  approve: (record: ActionRecord) => Promise<boolean>;
  /** Called each time the record changes (awaiting, then its result). */
  onUpdate?: (record: ActionRecord) => void;
  /** Actions to look the call up in (default: those offered right now). */
  actions?: PageAction[];
}

/** Checks the arguments of a call, asks for approval when it writes, runs it and reports the change. */
export async function runToolCall(call: ToolCall, options: RunToolCallOptions): Promise<ActionRecord> {
  const actions = options.actions ?? currentActions();
  const action = actions.find((a) => a.name === call.name);
  const record: ActionRecord = {
    id: call.id,
    name: call.name,
    label: action?.label ?? call.name,
    kind: action?.kind ?? 'read',
    rawArgs: call.arguments,
    status: 'error',
  };
  const update = (patch: Partial<ActionRecord>) => {
    Object.assign(record, patch);
    options.onUpdate?.({ ...record });
  };

  if (!action) {
    update({ error: `unknown_action: ${call.name} is not available on this screen` });
    return { ...record };
  }
  let parsed: unknown;
  try {
    parsed = call.arguments.trim() ? JSON.parse(call.arguments) : {};
  } catch {
    update({ error: 'invalid_arguments: not valid JSON' });
    return { ...record };
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) record.args = parsed as Record<string, unknown>;
  const checked = action.params.safeParse(parsed);
  if (!checked.success) {
    update({ error: `invalid_arguments: ${describeIssues(checked.error)}` });
    return { ...record };
  }

  if (action.check) {
    try {
      action.check(checked.data);
    } catch (err) {
      update({ error: (err as Error)?.message || String(err) });
      return { ...record };
    }
  }

  if (action.kind === 'write') {
    update({ status: 'awaiting' });
    const ok = await options.approve({ ...record }).catch(() => false);
    if (!ok) {
      update({ status: 'denied' });
      return { ...record };
    }
  }

  try {
    const result = (await action.run(checked.data)) || {};
    if (result.change) reportChange(result.change, result.undo);
    update({ status: 'done', output: result.output, error: undefined });
  } catch (err) {
    update({ status: 'error', error: (err as Error)?.message || String(err) });
  }
  return { ...record };
}

// ── Highlight of what changed ────────────────────────────────────────────────

const HIGHLIGHT_MS = 2600;

/**
 * Outlines an element for a moment (data-agent-highlight, styled in index.css), so that the user sees
 * what the assistant changed. Accepts an element or a CSS selector; does nothing outside a browser.
 * @public for the screens connected to the assistant
 */
export function flashHighlight(target: Element | string | null | undefined) {
  if (typeof document === 'undefined' || !target) return;
  const el = typeof target === 'string' ? document.querySelector(target) : target;
  if (!el) return;
  el.setAttribute('data-agent-highlight', '');
  if ('scrollIntoView' in el) (el as HTMLElement).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  window.setTimeout(() => el.removeAttribute('data-agent-highlight'), HIGHLIGHT_MS);
}
