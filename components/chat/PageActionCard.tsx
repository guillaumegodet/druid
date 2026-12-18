import React from 'react';
import { Check, CircleAlert, Database, Eye, LoaderCircle, PenLine, X } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import type { ActionRecord } from '../../lib/pageAgent';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';

const KIND_ICON = { read: Eye, prefill: PenLine, write: Database } as const;

/** One parameter as a short readable value (lists joined, long values cut). */
function formatValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (Array.isArray(value)) return value.map(formatValue).join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  const text = String(value);
  return text.length > 80 ? `${text.slice(0, 77)}…` : text;
}

interface PageActionCardProps {
  record: ActionRecord;
  /** Answer to an approval request; absent once the request can no longer be answered. */
  onAnswer?: (approved: boolean) => void;
}

/**
 * An action called by the assistant, in the thread: readable name, parameters, status and result. A `write`
 * action waiting for approval shows « Apply / Do not apply »: nothing is written before the click.
 */
export const PageActionCard: React.FC<PageActionCardProps> = ({ record, onAnswer }) => {
  const { t } = useLingui();
  const Icon = KIND_ICON[record.kind];
  const params = Object.entries(record.args ?? {});
  // The model gets the technical error (English); the person gets a sentence. An unknown action has no
  // readable name: its technical name stays in the tooltip.
  const unknown = record.status === 'error' && record.error?.startsWith('unknown_action');
  const errorText = unknown
    ? t`This screen does not offer this action: the assistant tried something it cannot do here.`
    : record.error?.startsWith('invalid_arguments')
      ? t`The assistant gave invalid parameters for this action.`
      : record.error;
  const kindLabel = record.kind === 'write' ? t`writes to the database` : record.kind === 'prefill' ? t`fills in the form` : t`display`;

  return (
    <div
      className="my-1.5 rounded-2xl border border-border bg-white/60 dark:bg-white/5 px-3 py-2 text-xs"
      aria-live={record.status === 'awaiting' ? 'polite' : undefined}
    >
      <div className="flex items-center gap-2">
        <Icon size={13} className="shrink-0 text-muted-foreground" aria-hidden />
        <span className="font-semibold flex-1 min-w-0 truncate" title={record.name}>
          {unknown ? t`Action not available` : record.label}
        </span>
        <span className="sr-only">{kindLabel}</span>
        {record.status === 'running' && <LoaderCircle size={13} className="animate-spin text-muted-foreground" aria-label={t`Running`} />}
        {record.status === 'done' && <Badge variant="success" size="sm"><Check /><Trans>Done</Trans></Badge>}
        {record.status === 'awaiting' && <Badge variant="warning" size="sm"><Trans>Awaiting your approval</Trans></Badge>}
        {record.status === 'denied' && <Badge variant="neutral" size="sm"><Trans>Not applied</Trans></Badge>}
        {record.status === 'interrupted' && <Badge variant="neutral" size="sm"><Trans>Interrupted, not applied</Trans></Badge>}
        {record.status === 'error' && <Badge variant="destructive" size="sm"><CircleAlert /><Trans>Failed</Trans></Badge>}
      </div>
      {params.length > 0 && (
        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-muted-foreground">
          {params.map(([key, value]) => (
            <React.Fragment key={key}>
              <dt className="font-mono text-xs">{key}</dt>
              <dd className="min-w-0 break-words text-foreground">{formatValue(value)}</dd>
            </React.Fragment>
          ))}
        </dl>
      )}
      {record.status === 'error' && errorText && (
        <p className="mt-1 text-destructive break-words" title={record.error}>{errorText}</p>
      )}
      {record.status === 'awaiting' && onAnswer && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Button size="xs" variant="success" onClick={() => onAnswer(true)}>
            <Check /><Trans>Apply</Trans>
          </Button>
          <Button size="xs" variant="ghost" onClick={() => onAnswer(false)}>
            <X /><Trans>Do not apply</Trans>
          </Button>
        </div>
      )}
    </div>
  );
};
