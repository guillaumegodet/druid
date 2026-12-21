// Sharing of a report (docs/domaines/rapports.md): named grantees (read only or
// edit), visibility to every user of the instance, and — super admins — publication as an
// instance template. Readers see the report computed with their own access to the data
// (decision R1): a block on a structure they cannot open shows as unavailable.

import React, { useMemo, useState } from 'react';
import { Check, Copy, RefreshCw, Trash2, UserPlus, X } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import { apiErrorText } from '../../lib/apiErrors';
import { getUserInfo, isSuperAdmin } from '../../lib/auth';
import { copyToClipboard } from '../../lib/clipboard';
import { CHART_META } from '../dashboard/chartMeta';
import type { ReportDefinition } from '../dashboard/report/definition';
import type { ReportsBackend, ShareRole, StoredReport } from '../dashboard/report/reportsApi';
import { selectCls } from './ReportControls';
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog';
import { Tooltip } from '../ui/tooltip';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { NativeSelect } from '../ui/native-select';
import { SectionLabel } from '../ui/section-label';

/** A person the report can be shared with (suggestion list). */
export interface ShareCandidate {
  id: string;
  label: string;
}

export const ShareDialog: React.FC<{
  report: StoredReport;
  definition: ReportDefinition;
  backend: ReportsBackend;
  candidates: ShareCandidate[];
  onClose: () => void;
  onSaved: (r: StoredReport) => void;
}> = ({ report, definition, backend, candidates, onClose, onSaved }) => {
  const { t } = useLingui();
  const [shares, setShares] = useState<{ grantee: string; role: ShareRole }[]>(
    () => (report.shares ?? []).map((s) => ({ grantee: s.grantee, role: s.role === 'editor' ? 'editor' : 'viewer' })),
  );
  const [instanceWide, setInstanceWide] = useState(report.visibility === 'instance');
  const [template, setTemplate] = useState(!!report.publishedTemplate);
  const [grantee, setGrantee] = useState('');
  const [role, setRole] = useState<ShareRole>('viewer');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const me = getUserInfo().preferred_username.toLowerCase();
  const labelOf = useMemo(() => new Map(candidates.map((c) => [c.id.toLowerCase(), c.label])), [candidates]);
  const nominative = useMemo(
    () => definition.blocks.some((b) => b.kind === 'chart' && CHART_META[b.chartId]?.nominative),
    [definition],
  );
  const link = `${window.location.origin}/?page=REPORTS&id=${report.id}`;

  const add = () => {
    const id = grantee.trim().toLowerCase();
    if (!id || id === me || id === report.owner.toLowerCase()) return;
    setShares((cur) => [...cur.filter((s) => s.grantee !== id), { grantee: id, role }]);
    setGrantee('');
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await backend.setShares(report.id, shares);
      const update: { visibility: 'private' | 'instance'; publishedTemplate?: boolean } = {
        visibility: instanceWide ? 'instance' : 'private',
      };
      if (isSuperAdmin()) update.publishedTemplate = template;
      onSaved(await backend.update(report.id, update));
      onClose();
    } catch (e) {
      setError(apiErrorText(e));
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-auto p-5 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <DialogTitle className="text-xl"><Trans>Share the report</Trans></DialogTitle>
            <p className="text-sm text-foreground-secondary">{report.name}</p>
          </div>
          <Tooltip label={t`Close`}><Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={t`Close`}>
            <X className="size-4" />
          </Button></Tooltip>
        </div>

        <p className="text-xs text-foreground-secondary">
          <Trans>Each reader sees the report computed with their own access to the data: a chart on a structure they cannot open shows as unavailable.</Trans>
        </p>
        {nominative && (
          <p className="text-xs text-warning">
            <Trans>This report names people (researcher rankings, co-authorship network…): share it with care.</Trans>
          </p>
        )}

        <section className="flex flex-col gap-2">
          <SectionLabel as="h3"><Trans>People</Trans></SectionLabel>
          {shares.length === 0 && (
            <p className="text-sm text-muted-foreground"><Trans>Not shared with anyone yet.</Trans></p>
          )}
          <ul className="flex flex-col gap-1">
            {shares.map((s) => (
              <li key={s.grantee} className="flex items-center gap-2 text-sm">
                <span className="flex-1 truncate">
                  {labelOf.get(s.grantee) ?? s.grantee}
                  {labelOf.has(s.grantee) && <span className="text-xs text-muted-foreground"> · {s.grantee}</span>}
                </span>
                <NativeSelect
                  className={selectCls}
                  value={s.role}
                  onChange={(e) => setShares((cur) => cur.map((x) => (x.grantee === s.grantee ? { ...x, role: e.target.value as ShareRole } : x)))}
                >
                  <option value="viewer">{t`Can view`}</option>
                  <option value="editor">{t`Can edit`}</option>
                </NativeSelect>
                <Tooltip label={t`Remove`}><button
                  type="button"
                  onClick={() => setShares((cur) => cur.filter((x) => x.grantee !== s.grantee))}
                  aria-label={t`Remove`}
                  className="p-1.5 rounded-sm hover:bg-ink/10 dark:hover:bg-white/10"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button></Tooltip>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="flex-1 min-w-[200px]"
              list="report-share-candidates"
              value={grantee}
              onChange={(e) => setGrantee(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') add(); }}
              placeholder={me.includes('@') ? t`E-mail address` : t`Login (uid)`}
              aria-label={t`Person to add`} />
            <datalist id="report-share-candidates">
              {candidates.slice(0, 2000).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </datalist>
            <NativeSelect className={selectCls} value={role} onChange={(e) => setRole(e.target.value as ShareRole)}>
              <option value="viewer">{t`Can view`}</option>
              <option value="editor">{t`Can edit`}</option>
            </NativeSelect>
            <Button onClick={add} disabled={!grantee.trim()} className="h-9 px-3">
              <UserPlus className="w-4 h-4" /> <Trans>Add</Trans>
            </Button>
          </div>
        </section>

        <section className="flex flex-col gap-2 text-sm">
          <label className="flex items-start gap-2 cursor-pointer">
            <input type="checkbox" className="mt-1" checked={instanceWide} onChange={(e) => setInstanceWide(e.target.checked)} />
            <span>
              <Trans>Visible to every user of this instance</Trans>
              <span className="block text-xs text-muted-foreground"><Trans>Read only; anyone can duplicate it to make their own version.</Trans></span>
            </span>
          </label>
          {isSuperAdmin() && (
            <label className="flex items-start gap-2 cursor-pointer">
              <input type="checkbox" className="mt-1" checked={template} onChange={(e) => setTemplate(e.target.checked)} />
              <span>
                <Trans>Publish as a template of the instance</Trans>
                <span className="block text-xs text-muted-foreground"><Trans>Offered to everyone in « New report », on the structure and period they choose.</Trans></span>
              </span>
            </label>
          )}
        </section>

        <div className="flex items-center gap-2 text-xs">
          <code className="flex-1 truncate px-2 py-1.5 rounded-sm bg-ink/5 dark:bg-white/10">{link}</code>
          <Button size="sm" onClick={() => void copyToClipboard(link).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1600); })}>
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? t`Copied!` : t`Copy link`}
          </Button>
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose} className="h-9 px-4"><Trans>Cancel</Trans></Button>
          <Button variant="primary" onClick={() => void save()} disabled={saving} className="h-9 px-4">
            {saving && <RefreshCw className="w-4 h-4 animate-spin" />}
            <Trans>Save</Trans>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
