import React, { useEffect } from 'react';
import { Sparkles, Undo2, X } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import { dismissChange, undoChange } from '../../lib/pageAgent';
import { usePageAgentState } from '../../hooks/usePageAgent';
import { Button } from '../ui/button';
import { Tooltip } from '../ui/tooltip';

/** Time the banner stays on screen. */
const BANNER_MS = 15000;

/**
 * Banner « The assistant changed… » shown at the bottom of the screen after an action of the assistant, with
 * « Undo » when the action can be undone (navigation, filters, prefill). A write to the database has no undo
 * here: it was approved in the chat beforehand.
 */
export const PageChangeBanner: React.FC = () => {
  const { t } = useLingui();
  const { change, docked } = usePageAgentState();

  useEffect(() => {
    if (!change) return undefined;
    const timer = window.setTimeout(dismissChange, BANNER_MS);
    return () => window.clearTimeout(timer);
  }, [change]);

  if (!change) return null;
  return (
    <div
      role="status"
      className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-2.5rem)] flex items-center gap-2 pl-4 pr-2 py-1.5 rounded-full bg-white/90 dark:bg-white/10 backdrop-blur-xl border border-white/80 dark:border-white/15 shadow-soft text-sm font-semibold text-foreground ${
        docked ? 'xl:ml-[-200px]' : ''
      }`}
    >
      <Sparkles size={14} className="shrink-0 text-accent-strong" aria-hidden />
      <span className="min-w-0 truncate"><Trans>Assistant: {change.text}</Trans></span>
      {change.undo && (
        <Button size="xs" variant="ghost" onClick={undoChange}>
          <Undo2 /><Trans>Undo</Trans>
        </Button>
      )}
      <Tooltip label={t`Close`}>
        <Button size="icon-sm" variant="ghost" onClick={dismissChange} aria-label={t`Close`}>
          <X />
        </Button>
      </Tooltip>
    </div>
  );
};
