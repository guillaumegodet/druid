import React from 'react';
import { Check, CircleAlert, Database, Download, Eye, LoaderCircle, MousePointerClick, PenLine, Timer, Undo2, X } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import { isUndone, type ActionPreview, type ActionRecord } from '../../lib/pageAgent';
import { paramLines } from '../../lib/pageActionParams';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';

const KIND_ICON = { read: Eye, prefill: PenLine, export: Download, prepare: MousePointerClick, write: Database, job: Timer } as const;

interface PageActionCardProps {
  record: ActionRecord;
  /** Answer to an approval request; absent once the request can no longer be answered. */
  onAnswer?: (approved: boolean) => void;
}

/** What a write or a job would do: fields before and after, items of a batch, cost. */
const PreviewBlock: React.FC<{ preview: ActionPreview }> = ({ preview }) => (
  <div className="mt-1.5 space-y-1">
    {preview.changes && preview.changes.length > 0 && (
      <table className="w-full text-xs">
        <thead className="sr-only">
          <tr><th><Trans>Field</Trans></th><th><Trans>Before</Trans></th><th><Trans>After</Trans></th></tr>
        </thead>
        <tbody>
          {preview.changes.map((c) => (
            <tr key={c.field} className="align-top">
              <td className="pr-2 text-muted-foreground">{c.field}</td>
              <td className="pr-2 break-words line-through text-muted-foreground">{c.before || '—'}</td>
              <td className="break-words text-foreground">{c.after || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    )}
    {preview.items && preview.items.length > 0 && (
      <ul className="max-h-40 overflow-y-auto list-disc pl-4 text-foreground">
        {preview.items.map((item, i) => <li key={i} className="break-words">{item}</li>)}
      </ul>
    )}
    {preview.cost && <p className="text-foreground">{preview.cost}</p>}
    {preview.note && <p className="text-muted-foreground">{preview.note}</p>}
  </div>
);

/**
 * An action called by the assistant, in the thread: readable name, parameters, status and result. A `write` or a
 * `job` waiting for approval shows what it would do, then « Apply / Do not apply »: nothing is written before the
 * click. A `prepare` action only opens a dialog of the screen: the card says to confirm there.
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
      : record.error?.startsWith('too_many_items')
        ? t`Too many items for one approval (50 at most): ask for a narrower selection.`
        // Refused by the screen, or a display action that failed: the message is written for the model, whose answer
        // explains it. A write that failed after the approval keeps the message of the server.
        : record.refused || !['write', 'job'].includes(record.kind)
          ? t`The screen could not do this: the assistant explains why below.`
          : record.error;
  const kindLabel = {
    read: t`display`,
    prefill: t`fills in the form`,
    export: t`downloads a file`,
    prepare: t`opens a dialog to confirm`,
    write: t`writes to the database`,
    job: t`starts a long job`,
  }[record.kind];
  const undone = record.status === 'done' && isUndone(record);
  const prepared = record.status === 'done' && record.kind === 'prepare';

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
        {undone && <Badge variant="neutral" size="sm"><Undo2 /><Trans>Undone</Trans></Badge>}
        {record.status === 'done' && !prepared && !undone && <Badge variant="success" size="sm"><Check /><Trans>Done</Trans></Badge>}
        {prepared && !undone && <Badge variant="warning" size="sm"><Trans>To confirm on the screen</Trans></Badge>}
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
              <dd className="min-w-0 break-words text-foreground">
                {paramLines(value).map((line, i) => <div key={i}>{line}</div>)}
              </dd>
            </React.Fragment>
          ))}
        </dl>
      )}
      {record.preview && (record.status === 'awaiting' || record.status === 'done') && <PreviewBlock preview={record.preview} />}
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
