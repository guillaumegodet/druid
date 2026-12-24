/**
 * @file pageAgent.ts
 * @description Bridge between the screen on display and the « This page » mode of the assistant.
 *
 * A screen hands itself over to the assistant with usePageAgent() (hooks/usePageAgent.ts): it declares a
 * summary of what it shows (sent with each message) and the actions the assistant may call. The assistant
 * never changes anything by itself: it asks for an action, and the screen runs it with the same functions
 * as its buttons, hence the same API routes and the same rights. Six kinds of actions:
 * - `read`: navigation, tab, filter, period, opening a record — run at once, can be undone;
 * - `prefill`: fills in a form without saving it — run at once, can be undone, the user saves;
 * - `export`: downloads the file a button of the screen would — run at once, the file never goes to the model;
 * - `prepare`: opens a confirmation dialog of the screen, filled in — nothing happens until the user confirms in it
 *   (how irreversible actions are reached: deleting a record, merging two records…);
 * - `write`: writes to the database — run only once the user clicks « Apply » in the chat;
 * - `job`: starts a long job on the server (search, sync, build) — run only after approval, like a write.
 * Before the approval of a `write` or a `job`, the action may describe what it would do (`preview`): fields before and
 * after, list of the items of a batch, estimated cost. The card of the chat shows it.
 *
 * The parameters of an action are a zod schema: its JSON Schema is sent to the model, and the arguments
 * the model returns are checked against it before the action runs.
 *
 * Three slots: the screen (one at a time, the last mounted wins), its sections (tab, panel or dialog shown inside it,
 * each declaring its own actions while mounted, hooks/usePageAgent.ts usePageSection) and the global actions (opening
 * a view or a record, available on every screen). A request carries at most MAX_ACTIONS actions: the open dialogs
 * first, then the sections, the screen and the global actions; the actions left out are named in the context, so
 * that the assistant knows it must open their tab first.
 */
import { z } from 'zod';

export type PageActionKind = 'read' | 'prefill' | 'export' | 'prepare' | 'write' | 'job';

/** Kinds that wait for the user's « Apply » in the chat. */
const APPROVAL_KINDS: ReadonlySet<PageActionKind> = new Set(['write', 'job']);

/** Most items of a batch for one approval (D17): beyond, the assistant must narrow the batch. */
const MAX_BATCH_ITEMS = 50;

/** What a `write` or a `job` would do, shown on the card before the approval; never sent to the model. */
export interface ActionPreview {
  /** Fields of a record, before and after (a form being saved). */
  changes?: { field: string; before: string; after: string }[];
  /** Items of a batch (« Jeanne Martin (LS2N) »), at most MAX_BATCH_ITEMS. */
  items?: string[];
  /** Estimated cost or duration of a job, as a sentence. */
  cost?: string;
  /** Anything else the user should know before approving, as a sentence. */
  note?: string;
}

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
  /** For a `write` or a `job`: what it would do, shown on the card before the approval. Throws like `check`. */
  preview?: (args: z.infer<S>) => ActionPreview | Promise<ActionPreview>;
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

/**
 * A part of the connected screen (tab, panel, dialog) with actions of its own, offered while it is mounted. A dialog
 * comes before the other sections when the actions are too many for one request.
 */
export interface PageSection {
  /** Stable identifier (`identifiers_tab`), the key of its summary in the context. */
  id: string;
  /** `dialog` for a dialog open over the screen. */
  layer?: 'dialog' | 'section';
  /** Minimal summary of the section, same rules as PageAgent.getContext. */
  getContext?: () => Record<string, unknown>;
  actions: PageAction[];
}

/** A change made on the screen by the assistant, shown on the banner with « Undo » when possible. */
export interface PageChange {
  id: number;
  /** Call of the assistant that made it. */
  callId: string;
  text: string;
  undo?: () => void;
}

export interface PageAgentState {
  /** Screen connected to the assistant, if any. */
  agent: PageAgent | null;
  /** Parts of the screen with actions of their own, in the order they were mounted. */
  sections: PageSection[];
  /** Actions available on every screen (navigation). */
  globalActions: PageAction[];
  /** Last change made by the assistant, until undone or dismissed. */
  change: PageChange | null;
  /** Screens on display that will connect once their data is there (usePageAgent, `loading`). */
  loadingScreens: number;
  /** The chat panel is docked on the right (« This page » mode open): the layout makes room for it. */
  docked: boolean;
}

// ── Store (read by useSyncExternalStore in hooks/usePageAgent.ts) ────────────

let state: PageAgentState = { agent: null, sections: [], globalActions: [], change: null, loadingScreens: 0, docked: false };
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

/**
 * The registered copy of an action: every field is read from the latest render, so that its label, its parameters
 * (an enum may follow the state of the screen) and its function always see the current state, without registering
 * again at each render.
 */
export function liveAction(a: PageAction, latest: () => PageAction[] | undefined): PageAction {
  const now = () => latest()?.find((x) => x.name === a.name) ?? a;
  return {
    name: a.name,
    kind: a.kind,
    get label() { return now().label; },
    get description() { return now().description; },
    get params() { return now().params; },
    get navigates() { return now().navigates; },
    get check() { return now().check; },
    get preview() { return now().preview; },
    run: (args: never) => now().run(args),
  } as PageAction;
}

/** Connects a screen; returns the function that disconnects it (only if it is still the connected one). */
export function registerPageAgent(agent: PageAgent): () => void {
  setState({ agent });
  return () => { if (state.agent === agent) setState({ agent: null }); };
}

/** Declares a screen on display whose data is still loading; returns the function that ends it. */
export function registerLoadingScreen(): () => void {
  setState({ loadingScreens: state.loadingScreens + 1 });
  return () => setState({ loadingScreens: state.loadingScreens - 1 });
}

/**
 * Resolves once a screen other than `previous` is connected, after an action that navigates: at once if it is
 * already there, `settleMs` after the page is left without a screen connected (screen without actions of its own,
 * or still loading), at the latest after `timeoutMs` (same screen shown with other data). A screen that says it is
 * loading is waited for longer, `loadingTimeoutMs` at most.
 */
export function waitForScreenChange(
  previous: PageAgent | null,
  { timeoutMs = 2000, settleMs = 1000, loadingTimeoutMs = 10_000, signal }:
    { timeoutMs?: number; settleMs?: number; loadingTimeoutMs?: number; signal?: AbortSignal } = {},
): Promise<void> {
  if (state.agent && state.agent !== previous) return Promise.resolve();
  return new Promise((resolve) => {
    let settle: ReturnType<typeof setTimeout> | undefined;
    let overdue = false;
    const finish = () => {
      clearTimeout(timer);
      clearTimeout(deadline);
      clearTimeout(settle);
      unsubscribe();
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    const check = () => {
      if (state.agent && state.agent !== previous) finish();
      else if (state.loadingScreens > 0) {
        clearTimeout(settle);
        settle = undefined;
      } else if (overdue) finish();
      else if (!state.agent && settle === undefined) settle = setTimeout(finish, settleMs);
    };
    const unsubscribe = subscribePageAgent(check);
    const timer = setTimeout(() => { overdue = true; check(); }, timeoutMs);
    const deadline = setTimeout(finish, loadingTimeoutMs);
    signal?.addEventListener('abort', finish);
    check();
  });
}

/** Adds a part of the screen with actions of its own; returns the function that removes it. */
export function registerPageSection(section: PageSection): () => void {
  setState({ sections: [...state.sections.filter((s) => s.id !== section.id), section] });
  return () => {
    if (state.sections.includes(section)) setState({ sections: state.sections.filter((s) => s !== section) });
  };
}

/** Declares the actions available on every screen; returns the function that removes them. */
export function registerGlobalActions(actions: PageAction[]): () => void {
  setState({ globalActions: actions });
  return () => { if (state.globalActions === actions) setState({ globalActions: [] }); };
}

export function setChatDocked(docked: boolean) {
  if (state.docked !== docked) setState({ docked });
}

function reportChange(callId: string, text: string, undo?: () => void) {
  changeCount += 1;
  setState({ change: { id: changeCount, callId, text, undo } });
}

/** Calls whose change the user undid from the banner. */
const undoneCalls = new Set<string>();
/** The user undid what this call did: neither the chat nor the model may take it as still in place. */
export const isUndone = (record: ActionRecord): boolean => !!record.undone || undoneCalls.has(record.id);

export function dismissChange() {
  if (state.change) setState({ change: null });
}

/** Runs the undo of the last change, then removes the banner. */
export function undoChange() {
  const { change } = state;
  if (change?.undo) undoneCalls.add(change.callId);
  setState({ change: null });
  change?.undo?.();
}

/** Most actions in one request: the route refuses more (scripts/lib/page_chat.cjs), the model errs more beyond. */
export const MAX_ACTIONS = 20;
/** Context sent with a request, in bytes of JSON: the route refuses more than 8 KB. */
const MAX_CONTEXT_BYTES = 7 * 1024;

/** Sections from the most to the least urgent: dialogs, then the others, the last mounted first. */
const sectionsByPriority = (s: PageAgentState): PageSection[] => {
  const recentFirst = [...s.sections].reverse();
  return [...recentFirst.filter((x) => x.layer === 'dialog'), ...recentFirst.filter((x) => x.layer !== 'dialog')];
};

/** Every action of the screen as it is, by priority, without duplicates (the first one wins on a shared name). */
function rankedActions(s: PageAgentState): PageAction[] {
  const seen = new Set<string>();
  const out: PageAction[] = [];
  const all = [...sectionsByPriority(s).flatMap((x) => x.actions), ...(s.agent?.actions ?? []), ...s.globalActions];
  for (const a of all) {
    if (seen.has(a.name)) continue;
    seen.add(a.name);
    out.push(a);
  }
  return out;
}

/** Actions offered right now: dialogs, sections, the screen, then the global ones, MAX_ACTIONS at most. */
export function currentActions(s: PageAgentState = state): PageAction[] {
  return rankedActions(s).slice(0, MAX_ACTIONS);
}

/** Names of the actions of the screen left out of the request by MAX_ACTIONS. */
export function hiddenActionNames(s: PageAgentState = state): string[] {
  return rankedActions(s).slice(MAX_ACTIONS).map((a) => a.name);
}

const jsonBytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/** Summary of a screen or a section; one that cannot summarise itself still lets the assistant act. */
function summaryOf(getContext: (() => Record<string, unknown>) | undefined): Record<string, unknown> {
  try {
    return getContext?.() ?? {};
  } catch {
    return {};
  }
}

/**
 * Context sent with a message: the screen identifier and its summary, the summaries of its sections (`sections`, the
 * least urgent dropped first beyond the size the route accepts) and the names of the actions left out.
 */
export function currentContext(s: PageAgentState = state): Record<string, unknown> {
  const base: Record<string, unknown> = s.agent
    ? { screen: s.agent.id, title: s.agent.title, ...summaryOf(s.agent.getContext) }
    : { screen: null };
  const hidden = hiddenActionNames(s);
  if (hidden.length) {
    base.hidden_actions = hidden;
    base.hidden_actions_note = 'These actions exist but are not offered now: open their tab or section first.';
  }
  const sections: Record<string, unknown> = {};
  for (const section of sectionsByPriority(s)) {
    const summary = summaryOf(section.getContext);
    if (!Object.keys(summary).length) continue;
    if (jsonBytes({ ...base, sections: { ...sections, [section.id]: summary } }) > MAX_CONTEXT_BYTES) {
      base.sections_truncated = true;
      break;
    }
    sections[section.id] = summary;
  }
  return Object.keys(sections).length ? { ...base, sections } : base;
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
  export: ' Downloads a file on the user\'s computer; its content is not sent back to you.',
  prepare: ' Opens the confirmation dialog of the screen, filled in: nothing is done until the user confirms in that dialog.',
  write: ' Writes to the database: the user is asked to approve first; it may be refused.',
  job: ' Starts a long job on the server: the user is asked to approve first, with its estimated cost; it may be refused.',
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
  /** The screen refused the call before anything was tried (`check`, `preview`, arguments): `error` is for the model. */
  refused?: boolean;
  /** Undone by the user since (kept with the conversation; see isUndone). */
  undone?: boolean;
  /** What a `write` or a `job` would do, shown on the card before the approval. */
  preview?: ActionPreview;
}

/** Content of the `tool` message that answers a call. */
export function toolResultContent(record: ActionRecord): string {
  switch (record.status) {
    case 'done': return JSON.stringify({
      ok: true,
      ...(record.output === undefined ? {} : { result: record.output }),
      ...(isUndone(record) ? { undone_by_user: true, note: 'the user undid this afterwards: the screen is back as it was before' } : {}),
      ...(record.kind === 'prepare' ? { note: 'prepared_not_done: the dialog is open; nothing happens until the user confirms in it' } : {}),
    });
    case 'denied': return JSON.stringify({ ok: false, error: 'refused_by_user' });
    case 'skipped': return JSON.stringify({
      ok: false,
      error: 'not_run_screen_changed',
      hint: 'An earlier call changed the screen. Use the actions offered now, listed with this request.',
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
  /** Asked before a `write` or a `job`; resolves to true when the user clicks « Apply ». */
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
      update({ refused: true, error: (err as Error)?.message || String(err) });
      return { ...record };
    }
  }

  if (APPROVAL_KINDS.has(action.kind)) {
    if (action.preview) {
      try {
        const preview = await action.preview(checked.data);
        if ((preview.items?.length ?? 0) > MAX_BATCH_ITEMS) {
          update({ error: `too_many_items: ${preview.items!.length} items, at most ${MAX_BATCH_ITEMS} per approval; narrow the batch` });
          return { ...record };
        }
        record.preview = preview;
      } catch (err) {
        update({ refused: true, error: (err as Error)?.message || String(err) });
        return { ...record };
      }
    }
    update({ status: 'awaiting' });
    const ok = await options.approve({ ...record }).catch(() => false);
    if (!ok) {
      update({ status: 'denied' });
      return { ...record };
    }
  }

  try {
    const result = (await action.run(checked.data)) || {};
    if (result.change) reportChange(call.id, result.change, result.undo);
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
