import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Copy, ExternalLink, Mail } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Researcher } from '../../types';
import type { Task } from '../../lib/tasks';
import { buildTaskEmail, mailtoUrl } from '../../lib/taskEmailTemplates';
import { copyToClipboard } from '../../lib/clipboard';
import { getUserInfo } from '../../lib/auth';

/** Draft generated from the type + the Directory record, editable before copy / mailto:. Druid
 * sends nothing: once copied or opened in the mail client, « Mark as sent » records the
 * `email_prepare` event and puts the task on hold (same caution as the newsletter: the mailto:
 * click alone proves nothing, the user confirms). */
export const TaskEmailPanel: React.FC<{
  task: Task;
  researcher?: Researcher;
  busy: boolean;
  onSent: (subject: string) => void;
  /** The email is the main action of the task: Enter opens it (TaskPanel shortcuts). */
  primary?: boolean;
}> = ({ task, researcher, busy, onSent, primary = false }) => {
  const { t } = useLingui();
  const draft = useMemo(() => buildTaskEmail(task.type, {
    civility: researcher?.civility,
    firstName: researcher?.firstName || '',
    lastName: researcher?.lastName || task.nom,
    labo: task.labo || researcher?.affiliations[0]?.structureName,
    orcid: researcher?.identifiers.orcid,
    halId: researcher?.identifiers.halId,
    scopusId: researcher?.identifiers.scopusId,
    description: task.description,
    senderName: getUserInfo().name,
  }), [task.id, task.type, task.description, task.nom, task.labo, researcher]); // eslint-disable-line react-hooks/exhaustive-deps
  const [subject, setSubject] = useState(draft?.subject ?? '');
  const [body, setBody] = useState(draft?.body ?? '');
  const [open, setOpen] = useState(false);
  const [prepared, setPrepared] = useState<'copied' | 'opened' | null>(null);
  const to = researcher?.email || '';
  if (!draft) return null;
  const email = { subject, body };
  const copy = async () => {
    const ok = await copyToClipboard(`${t`Subject:`} ${subject}\n\n${body}`);
    if (ok) setPrepared('copied');
  };
  return (
    <div className="rounded-2xl border border-ink/10 dark:border-white/10 bg-white/60 dark:bg-white/5">
      <button type="button" onClick={() => setOpen(!open)} data-task-primary={primary && !open ? '' : undefined} className="w-full flex items-center gap-2 px-3 py-2 text-left font-semibold text-ink dark:text-[#f5f2ea]">
        <Mail className="w-4 h-4" /> <Trans>Email to the researcher</Trans>
        {to ? <span className="text-[12px] font-normal text-muted dark:text-[#8f897c]">— {to}</span> : <span className="text-[11px] font-bold text-[#9a6a12] dark:text-[#f0c266]"><Trans>no email in the Directory</Trans></span>}
        <span className="flex-1" />
        {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
      </button>
      {open && (
        <div className="px-3 pb-3 space-y-2">
          <input type="text" value={subject} onChange={(e) => setSubject(e.target.value)} className="input-soft !h-8 !py-1 text-[12px]" aria-label={t`Subject`} />
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={10} className="input-soft text-[12px] font-mono leading-snug" />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={copy} className="btn-pill h-8 text-[12px]" disabled={busy}>
              {prepared === 'copied' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} <Trans>Copy the email</Trans>
            </button>
            {to && (
              <a href={mailtoUrl(to, email)} onClick={() => setPrepared('opened')} className="btn-pill h-8 text-[12px]">
                <ExternalLink className="w-3.5 h-3.5" /> <Trans>Open in the mail client</Trans>
              </a>
            )}
            {prepared && (
              <button type="button" onClick={() => { onSent(subject); setPrepared(null); }} className="btn-pill-dark h-8 text-[12px]" disabled={busy}>
                <Trans>Mark as sent (task on hold)</Trans>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
