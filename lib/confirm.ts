/**
 * @file confirm.ts
 * @description Questions and notices asked from an event handler, drawn by the confirmation window of
 * the interface instead of the browser's confirm() / alert() / prompt() (which block the page, ignore the theme and
 * cannot mark an action as destructive):
 *
 *   if (!(await askConfirm({ title: t`Delete the group?`, confirmLabel: t`Delete`, destructive: true }))) return;
 *   await showNotice({ title: t`List applied.` });
 *   const note = await askText({ title: t`Refuse the candidate?`, label: t`Why? (optional)` });  // null: cancelled
 *
 * The window itself is <ConfirmHost/> (components/ConfirmHost.tsx), mounted once next to <App/>; this
 * module only queues the requests, so it can be called from any handler without a hook or a provider.
 * With no host mounted (a unit test rendering one component), a question is answered « no ».
 */

export interface ConfirmOptions {
  /** The question: the accessible name of the window */
  title: string;
  description?: string;
  /** Label of the action button (default « Confirm ») */
  confirmLabel?: string;
  /** Label of the button that answers no (default « Cancel ») */
  cancelLabel?: string;
  /** Deletion, merge, loss of input: the action button turns red */
  destructive?: boolean;
}

export interface NoticeOptions {
  title: string;
  /** Details, such as the server's error message; line breaks are kept */
  description?: string;
}

export interface TextOptions extends ConfirmOptions {
  /** Label of the field */
  label: string;
  /** Value the field starts with */
  initial?: string;
  placeholder?: string;
  /** Several lines (a note) rather than one (a list of acronyms) */
  multiline?: boolean;
  /** The action button stays disabled while the field is empty */
  required?: boolean;
}

export type DialogRequest =
  | { kind: 'confirm'; options: ConfirmOptions; resolve: (ok: boolean) => void }
  | { kind: 'notice'; options: NoticeOptions; resolve: () => void }
  | { kind: 'text'; options: TextOptions; resolve: (value: string | null) => void };

type Host = (request: DialogRequest) => void;
let host: Host | null = null;

/** Used by ConfirmHost only: receives the requests while it is mounted. */
export function registerDialogHost(next: Host): () => void {
  host = next;
  return () => { if (host === next) host = null; };
}

/** Asks a yes/no question; resolves to true when the user confirms, false on cancel or Escape. */
export function askConfirm(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    if (!host) { resolve(false); return; }
    host({ kind: 'confirm', options, resolve });
  });
}

/** Shows a message with a single « OK » button; resolves once it is closed. */
export function showNotice(options: NoticeOptions): Promise<void> {
  return new Promise((resolve) => {
    if (!host) { resolve(); return; }
    host({ kind: 'notice', options, resolve });
  });
}

/** Asks for a text (a note, a list); resolves to what was typed, trimmed, or null on cancel or Escape. */
export function askText(options: TextOptions): Promise<string | null> {
  return new Promise((resolve) => {
    if (!host) { resolve(null); return; }
    host({ kind: 'text', options, resolve });
  });
}
