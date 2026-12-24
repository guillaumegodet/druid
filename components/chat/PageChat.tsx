import React, { useEffect, useRef, useState } from 'react';
import { Send, Square, Volume2, VolumeX } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import { isUndone, type ActionRecord } from '../../lib/pageAgent';
import { closeInterruptedApprovals, PageChatError, runPageTurn, type PageChatMessage } from '../../lib/pageChat';
import { usePageAgentState } from '../../hooks/usePageAgent';
import { useSpeechInput } from '../../hooks/useSpeechInput';
import { useSpeechOutput } from '../../hooks/useSpeechOutput';
import { spokenText } from '../../lib/voice/speechOutput';
import { renderMarkdown } from './markdown';
import { PageActionCard } from './PageActionCard';
import { MicButton, MicStatus } from './MicButton';
import { Tooltip } from '../ui/tooltip';

const STORAGE_KEY = 'druid-chat-messages-page';

function loadMessages(): PageChatMessage[] {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (m): m is PageChatMessage => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string',
    );
    return closeInterruptedApprovals(valid);
  } catch {
    return [];
  }
}

interface PageChatProps {
  /** Incremented by the widget to start a new conversation. */
  resetKey: number;
}

/**
 * Thread and input of the « This page » mode: the assistant acts on the screen on display (lib/pageChat.ts).
 * Its actions are shown as cards in the thread; an action that writes waits for « Apply ». The conversation
 * is kept in sessionStorage like the other modes; an approval left open by a reload is closed.
 */
export const PageChat: React.FC<PageChatProps> = ({ resetKey }) => {
  const { t, i18n } = useLingui();
  const { agent, change } = usePageAgentState();
  const [messages, setMessages] = useState<PageChatMessage[]>(loadMessages);
  const [input, setInput] = useState('');
  // A dictated phrase is sent as soon as it is over, as if Enter was pressed.
  const speech = useSpeechInput(input, setInput, (text) => { void send(text); });
  const voice = useSpeechOutput();
  const voicePercent = voice.preparing?.ratio == null ? null : Math.round(voice.preparing.ratio * 100);
  const readAloud = (index: number, content: string) =>
    voice.speak(String(index), spokenText(content, { more: t`The details are on screen.` }));
  const [streaming, setStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  /** Approvals waiting for a click, by id of the call. */
  const approvals = useRef(new Map<string, (ok: boolean) => void>());
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);

  const stop = () => {
    abortRef.current?.abort();
    approvals.current.forEach((resolve) => resolve(false));
    approvals.current.clear();
  };

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-40).map((m) => (m.role === 'assistant' && m.actions
        ? { ...m, actions: m.actions.map((a) => (isUndone(a) ? { ...a, undone: true } : a)) } : m))));
    } catch { /* quota full: the conversation stays in memory */ }
  }, [messages, change]);

  useEffect(() => {
    if (stickToBottom.current) scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages]);

  // « Read answers aloud »: the answer of a turn the person started, once it is complete.
  const wasStreaming = useRef(false);
  useEffect(() => {
    const ended = wasStreaming.current && !streaming;
    wasStreaming.current = streaming;
    if (!ended || !voice.autoRead) return;
    const last = messages[messages.length - 1];
    if (last?.role === 'assistant' && last.content.trim()) readAloud(messages.length - 1, last.content);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on the end of a turn
  }, [streaming]);

  const lastReset = useRef(resetKey);
  useEffect(() => {
    if (lastReset.current === resetKey) return;
    lastReset.current = resetKey;
    stop();
    voice.stop();
    setMessages([]);
    inputRef.current?.focus();
  }, [resetKey]);

  useEffect(() => { inputRef.current?.focus(); return stop; }, []);

  const approve = (record: ActionRecord) =>
    new Promise<boolean>((resolve) => { approvals.current.set(record.id, resolve); });

  const answer = (id: string, ok: boolean) => {
    const resolve = approvals.current.get(id);
    approvals.current.delete(id);
    resolve?.(ok);
  };

  const send = async (text: string) => {
    const content = text.trim();
    if (!content || streaming) return;
    speech.cancel();
    voice.stop();
    const history: PageChatMessage[] = [...messages, { role: 'user', content }];
    setMessages(history);
    setInput('');
    setStreaming(true);
    stickToBottom.current = true;
    const controller = new AbortController();
    abortRef.current = controller;
    let received: PageChatMessage[] = [];
    try {
      received = await runPageTurn({
        history,
        lang: i18n.locale,
        signal: controller.signal,
        approve,
        onMessages: (turn) => { received = turn; setMessages([...history, ...turn]); },
      });
      const last = received[received.length - 1];
      if (!last || (last.role === 'assistant' && !last.content.trim() && !last.actions?.length)) {
        setMessages([...history, ...received.slice(0, -1), { role: 'assistant', content: t`(no answer — try again)` }]);
      }
    } catch (err) {
      const status = err instanceof PageChatError ? err.status : undefined;
      const reason = (err as Error).message;
      const detail = status === 401
        ? t`Session expired — reload the page to sign in again.`
        : (err as Error).name === 'AbortError' ? t`(answer interrupted)` : t`Assistant unreachable: ${reason}`;
      setMessages([...history, ...received, { role: 'assistant', content: `⚠️ ${detail}` }]);
    } finally {
      approvals.current.forEach((resolve) => resolve(false));
      approvals.current.clear();
      setStreaming(false);
      abortRef.current = null;
    }
  };

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  };

  const lastIdx = messages.length - 1;
  const screen = agent?.title;

  return (
    <>
      <div ref={scrollRef} onScroll={onScroll} className="flex-1 overflow-y-auto px-4 py-3 text-sm leading-relaxed">
        {messages.length === 0 && (
          <div className="h-full flex flex-col justify-end gap-3">
            <p className="text-muted-foreground">
              {screen ? (
                <Trans>
                  Ask the assistant to act on this screen ({screen}): open a tab, filter, fill in a form. It shows each
                  action it takes; nothing is written to the database without your approval.
                </Trans>
              ) : (
                <Trans>
                  This screen has no actions of its own yet: the assistant can open a section, or the record of a
                  researcher or a structure.
                </Trans>
              )}
            </p>
            {agent?.suggestions && agent.suggestions.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {agent.suggestions.map((s) => (
                  <button
                    key={s}
                    onClick={() => send(s)}
                    className="px-3 py-1.5 rounded-full text-xs font-semibold bg-white/75 dark:bg-white/10 border border-white/80 dark:border-white/15 hover:bg-white dark:hover:bg-white/15 transition-colors text-left"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {messages.map((m, i) =>
          m.role === 'user' ? (
            <div key={i} className="flex justify-end my-2">
              <div className="max-w-[85%] px-3 py-2 rounded-2xl rounded-br-md bg-accent/30 dark:bg-accent/20 whitespace-pre-wrap break-words">
                {m.content}
              </div>
            </div>
          ) : (
            <div key={i} className="my-2 break-words">
              {m.actions?.filter((a) => a.status !== 'skipped').map((a) => (
                <PageActionCard
                  key={a.id}
                  record={a}
                  onAnswer={streaming && approvals.current.has(a.id) ? (ok) => answer(a.id, ok) : undefined}
                />
              ))}
              {m.content.trim() ? (
                <>
                  {renderMarkdown(m.content)}
                  {voice.available && !(streaming && i === lastIdx) && (
                    <button
                      type="button"
                      onClick={() => (voice.speakingKey === String(i) ? voice.stop() : readAloud(i, m.content))}
                      aria-label={voice.speakingKey === String(i) ? t`Stop reading` : t`Read aloud`}
                      className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                    >
                      {voice.speakingKey === String(i) ? <Square size={12} /> : <Volume2 size={12} />}
                      {voice.speakingKey === String(i) ? <Trans>Stop</Trans> : <Trans>Read</Trans>}
                    </button>
                  )}
                </>
              ) : streaming && i === lastIdx && !m.actions?.length ? (
                <span className="inline-flex items-center gap-2 text-muted-foreground">
                  <span className="w-3.5 h-3.5 border-2 border-ink dark:border-accent border-t-transparent rounded-full animate-spin" />
                  <Trans>The assistant is looking at the screen…</Trans>
                </span>
              ) : null}
              {m.stopped && (
                <p className="text-muted-foreground"><Trans>(stopped after several steps — say what to do next)</Trans></p>
              )}
            </div>
          ),
        )}
      </div>

      <form onSubmit={(e) => { e.preventDefault(); send(input); }} className="p-3 border-t border-border">
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send(input);
              } else if (speech.available && e.altKey && e.code === 'KeyM') {
                e.preventDefault();
                voice.stop();
                speech.toggle();
              }
            }}
            placeholder={t`What should I do on this screen?`}
            aria-label={t`Request to the assistant`}
            className="flex-1 resize-none max-h-28 rounded-xl bg-white dark:bg-white/10 border border-ink/10 dark:border-white/15 px-3 py-2 text-sm font-semibold outline-hidden focus:border-accent-strong placeholder:text-muted-faint"
          />
          {speech.available && (
            <MicButton state={speech.state} onToggle={() => { voice.stop(); speech.toggle(); }} disabled={streaming} />
          )}
          {streaming ? (
            <Tooltip label={t`Stop the answer`}><button
              type="button"
              onClick={stop}
              aria-label={t`Stop the answer`}
              className="w-10 h-10 shrink-0 rounded-full bg-ink text-white dark:bg-white/15 dark:text-foreground flex items-center justify-center hover:opacity-85 transition-opacity"
            >
              <Square size={15} />
            </button></Tooltip>
          ) : (
            <Tooltip label={t`Send`}><button
              type="submit"
              disabled={!input.trim()}
              aria-label={t`Send`}
              className="w-10 h-10 shrink-0 rounded-full bg-accent text-ink flex items-center justify-center hover:bg-accent-strong transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Send size={16} />
            </button></Tooltip>
          )}
        </div>
        {speech.available && <MicStatus state={speech.state} />}
        {voice.available && (
          <button
            type="button"
            onClick={() => voice.setAutoRead(!voice.autoRead)}
            aria-pressed={voice.autoRead}
            className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            {voice.autoRead ? <Volume2 size={13} /> : <VolumeX size={13} />}
            {voice.autoRead ? <Trans>Read answers aloud: on</Trans> : <Trans>Read answers aloud: off</Trans>}
          </button>
        )}
        {voice.available && (
          <p aria-live="polite" className={`mt-1 text-xs text-muted-foreground ${voice.preparing ? '' : 'sr-only'}`}>
            {voice.preparing && (voicePercent === null
              ? <Trans>Downloading the voice to this computer (the first time only)…</Trans>
              : <Trans>Downloading the voice: {voicePercent} %</Trans>)}
          </p>
        )}
      </form>
    </>
  );
};
