import React, { useMemo, useState } from 'react';
import { ClipboardList, X } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Researcher } from '../../types';
import {
  TASK_TYPES, TASK_TYPE_IDS, CANAL_LABELS, PRIORITY_LABELS, isTaskType,
  type TaskCanal, type TaskCreateInput, type TaskPriority, type TaskType,
} from '../../lib/tasks';
import { apiErrorText } from '../../lib/apiErrors';
import { AssigneeSelect } from './AssigneeSelect';
import { Input } from '../ui/input';
import { NativeSelect } from '../ui/native-select';
import { Textarea } from '../ui/textarea';
import { Spinner } from '../ui/spinner';
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { hasCapability } from '../../lib/auth';
import type { AuditOrigin } from '../../lib/auditOrigin';
import { usePageSection } from '../../hooks/usePageAgent';
import { buildTaskFormSection } from './taskFormAgent';

interface Props {
  researchers: Researcher[];
  /** Prefilled researcher (« Report a correction » from the record). */
  initialResearcher?: Researcher | null;
  onClose: () => void;
  /** `origin`: the page assistant created it (audit log). */
  onSubmit: (input: TaskCreateInput, origin?: AuditOrigin) => Promise<unknown>;
}

const MAX_SUGGESTIONS = 8;

/** Modal « New task » (docs/domaines/taches-doublons.md): the type prefills the base and
 * the channel; the researcher is picked from the loaded Directory (Grist row id + uid + lab
 * copied on the task, never a formula on the name as the legacy table did). */
export const TaskForm: React.FC<Props> = ({ researchers, initialResearcher = null, onClose, onSubmit }) => {
  const { t, i18n } = useLingui();
  const [type, setType] = useState<TaskType>('idref_ajouter_orcid');
  const [canal, setCanal] = useState<TaskCanal>(TASK_TYPES.idref_ajouter_orcid.canal);
  const [priorite, setPriorite] = useState<TaskPriority>('normale');
  const [researcher, setResearcher] = useState<Researcher | null>(initialResearcher);
  const [query, setQuery] = useState(initialResearcher?.displayName ?? '');
  const [titre, setTitre] = useState('');
  const [description, setDescription] = useState('');
  const [lien, setLien] = useState('');
  const [assignee, setAssignee] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2 || (researcher && researcher.displayName === query)) return [];
    return researchers
      .filter((r) => r.displayName.toLowerCase().includes(q) || (r.uid && r.uid.toLowerCase().includes(q)))
      .slice(0, MAX_SUGGESTIONS);
  }, [query, researchers, researcher]);

  const changeType = (v: string) => {
    if (!isTaskType(v)) return;
    setType(v);
    setCanal(TASK_TYPES[v].canal);
  };

  /** Creates the task and closes the form; throws on failure. */
  const save = async (origin?: AuditOrigin) => {
    await onSubmit({
      type,
      canal,
      priorite,
      titre: titre.trim() || undefined,
      description: description.trim(),
      lien: lien.trim(),
      assignee: assignee.trim(),
      chercheurRowId: researcher?.gristRowId,
      uid_dyna: researcher?.uid || '',
      nom: researcher ? `${researcher.lastName.toUpperCase()} ${researcher.firstName}`.trim() : '',
      labo: researcher?.affiliations[0]?.structureName || '',
    }, origin);
    onClose();
  };
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await save();
    } catch (e) {
      setError(apiErrorText(e) || t`Error creating the task`);
    } finally {
      setBusy(false);
    }
  };

  // The form as seen by the assistant: it fills it in, and creates the task after approval.
  usePageSection(hasCapability('HAS_PAGE_CHAT') ? buildTaskFormSection({
    values: { type, canal, priority: priorite, researcher, title: titre, description, link: lien, assignee },
    set: (v) => {
      setType(v.type); setCanal(v.canal); setPriorite(v.priority); setResearcher(v.researcher); setQuery(v.researcher?.displayName ?? '');
      setTitre(v.title); setDescription(v.description); setLien(v.link); setAssignee(v.assignee);
    },
    researchers,
    create: async () => {
      setBusy(true);
      try { await save('assistant'); } finally { setBusy(false); }
    },
  }) : null);

  const labelCls = 'block text-xs text-muted-foreground mb-1';
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }} dismissible={false}>
      <DialogContent className="max-w-2xl max-h-[92vh] flex flex-col" data-agent-target="task-form">
        <header className="flex items-center justify-between px-6 py-4 border-b border-ink/5 dark:border-white/5">
          <div className="flex items-center gap-3">
            <ClipboardList className="w-5 h-5 text-ink dark:text-accent" />
            <div>
              <DialogTitle><Trans>New task</Trans></DialogTitle>
              <p className="text-[12px] text-muted-foreground"><Trans>Something to do outside Druid (IdRef, ORCID, HAL, OpenAlex, Scopus, HR)</Trans></p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded-full hover:bg-ink/5 dark:hover:bg-white/10 text-muted-foreground"><X className="w-5 h-5" /></button>
        </header>

        <div className="px-6 py-5 space-y-4 overflow-auto">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className={labelCls}><Trans>Type</Trans></label>
              <NativeSelect value={type} onChange={(e) => changeType(e.target.value)}>
                {TASK_TYPE_IDS.map((id) => <option key={id} value={id}>{i18n._(TASK_TYPES[id].label)}</option>)}
              </NativeSelect>
            </div>
            <div className="md:col-span-2 relative">
              <label className={labelCls}><Trans>Researcher</Trans></label>
              <Input
                type="text"
                value={query}
                onChange={(e) => { setQuery(e.target.value); setResearcher(null); }}
               
                placeholder={t`Name or uid in the Directory…`}
                autoFocus={!initialResearcher}
              />
              {suggestions.length > 0 && (
                <ul className="absolute left-0 right-0 z-10 mt-1 rounded-2xl bg-cream-100 dark:bg-popover border border-white/60 dark:border-white/10 shadow-soft-lg overflow-hidden">
                  {suggestions.map((r) => (
                    <li key={r.id}>
                      <button
                        type="button"
                        onClick={() => { setResearcher(r); setQuery(r.displayName); }}
                        className="w-full text-left px-3.5 py-2 text-[13px] hover:bg-accent/10 text-foreground flex justify-between gap-3"
                      >
                        <span className="font-semibold">{r.displayName}</span>
                        <span className="text-muted-foreground truncate">{r.affiliations[0]?.structureName || ''}{r.uid ? ` · ${r.uid}` : ''}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {!researcher && query.trim() && suggestions.length === 0 && (
                <p className="mt-1 text-[11px] text-muted-foreground"><Trans>No record selected — the task will be created without a researcher link (badge « to complete »).</Trans></p>
              )}
            </div>
            <div>
              <label className={labelCls}><Trans>Channel</Trans></label>
              <NativeSelect value={canal} onChange={(e) => setCanal(e.target.value as TaskCanal)}>
                {(Object.keys(CANAL_LABELS) as TaskCanal[]).map((c) => <option key={c} value={c}>{i18n._(CANAL_LABELS[c])}</option>)}
              </NativeSelect>
            </div>
            <div>
              <label className={labelCls}><Trans>Priority</Trans></label>
              <NativeSelect value={priorite} onChange={(e) => setPriorite(e.target.value as TaskPriority)}>
                {(Object.keys(PRIORITY_LABELS) as TaskPriority[]).map((p) => <option key={p} value={p}>{i18n._(PRIORITY_LABELS[p])}</option>)}
              </NativeSelect>
            </div>
            <div className="md:col-span-2">
              <label className={labelCls}><Trans>Title (optional — generated from the type and the name)</Trans></label>
              <Input type="text" value={titre} onChange={(e) => setTitre(e.target.value)} />
            </div>
            <div className="md:col-span-2">
              <label className={labelCls}><Trans>Description</Trans></label>
              <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} placeholder={t`What has to be done, and any useful detail (second identifier, date…)`} />
            </div>
            <div>
              <label className={labelCls}><Trans>Link (record / profile)</Trans></label>
              <Input type="url" value={lien} onChange={(e) => setLien(e.target.value)} placeholder="https://" />
            </div>
            <div>
              <label className={labelCls}><Trans>Assigned to</Trans></label>
              <AssigneeSelect value={assignee} onChange={setAssignee} />
            </div>
          </div>
          {error && <p className="text-[13px] font-semibold text-destructive">{error}</p>}
        </div>

        <div className="px-6 py-4 border-t border-ink/5 dark:border-white/5 flex justify-end gap-2.5">
          <Button onClick={onClose} disabled={busy}><Trans>Cancel</Trans></Button>
          <Button variant="primary" onClick={submit} disabled={busy}>
            {busy ? <Spinner /> : null} <Trans>Create the task</Trans>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
