// History of a report (docs/domaines/rapports.md): every PDF generation — when, by
// whom, on which period and how many publications — with the archived PDF when the instance keeps
// them. The owner may share a generation with every reader as a frozen PDF (decision R1); an
// editor may restore the content of a generation (its definition, period fixed as generated).

import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, RotateCcw, X } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import { apiErrorText } from '../../lib/apiErrors';
import { numberLocale } from '../../lib/i18n';
import { parseReportDefinition, type ReportDefinition } from '../dashboard/report/definition';
import type { GenerationHistory, ReportGeneration, ReportsBackend } from '../dashboard/report/reportsApi';
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog';
import { Button, buttonVariants } from '../ui/button';
import { Tooltip } from '../ui/tooltip';
import { cn } from '../../lib/utils';

const periodOf = (g: ReportGeneration): string => {
  const p = (g.definitionSnapshot as { context?: { period?: { start?: number; end?: number } } } | null)?.context?.period;
  if (!p?.start) return '—';
  return p.start === p.end ? String(p.start) : `${p.start}–${p.end}`;
};

export const HistoryDialog: React.FC<{
  reportId: number;
  backend: ReportsBackend;
  canEdit: boolean;
  canManage: boolean;
  /** Version whose restoration waits for the confirmation as soon as the window opens. */
  initialRestore?: number | null;
  onRestore: (definition: ReportDefinition) => void;
  onClose: () => void;
}> = ({ reportId, backend, canEdit, canManage, initialRestore = null, onRestore, onClose }) => {
  const { t } = useLingui();
  const [history, setHistory] = useState<GenerationHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState<number | null>(initialRestore);

  useEffect(() => {
    backend.listGenerations(reportId).then(setHistory).catch((e) => setError(apiErrorText(e)));
  }, [backend, reportId]);

  const toggleShared = async (g: ReportGeneration) => {
    try {
      const updated = await backend.setGenerationShared(reportId, g.id, !g.sharedFrozen);
      setHistory((h) => h && { ...h, generations: h.generations.map((x) => (x.id === g.id ? { ...x, ...updated } : x)) });
    } catch (e) {
      setError(apiErrorText(e));
    }
  };
  const restore = (g: ReportGeneration) => {
    const r = parseReportDefinition(g.definitionSnapshot);
    if (r.ok === true) {
      onRestore(r.value);
      onClose();
    } else {
      setError(t`This version can no longer be restored: its content does not match the current format.`);
    }
  };
  const when = (iso: string) =>
    new Date(iso).toLocaleString(numberLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-auto p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <DialogTitle className="text-xl"><Trans>History of the report</Trans></DialogTitle>
          <Tooltip label={t`Close`}><Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={t`Close`}>
            <X className="size-4" />
          </Button></Tooltip>
        </div>
        {!history && !error && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <RefreshCw className="w-4 h-4 animate-spin" /> <Trans>Loading…</Trans>
          </p>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        {history && !history.archive && (
          <p className="text-xs text-muted-foreground">
            <Trans>PDFs are not archived on this instance: the history keeps the date, author and scope of each generation.</Trans>
          </p>
        )}
        {history && history.archive && (
          <p className="text-xs text-muted-foreground">
            <Trans>The last 20 PDFs of the report are kept, for two years at most.</Trans>
          </p>
        )}
        {history && history.generations.length === 0 && (
          <p className="text-sm text-foreground-secondary">
            {canEdit || canManage
              ? <Trans>No PDF generated yet.</Trans>
              : <Trans>No version of this report has been shared as PDF yet.</Trans>}
          </p>
        )}
        {history && history.generations.length > 0 && (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-foreground-secondary">
                <th className="py-1 pr-3 font-semibold"><Trans>Generated</Trans></th>
                <th className="py-1 pr-3 font-semibold"><Trans>By</Trans></th>
                <th className="py-1 pr-3 font-semibold"><Trans>Period</Trans></th>
                <th className="py-1 pr-3 font-semibold text-right"><Trans>Publications</Trans></th>
                <th className="py-1 font-semibold" />
              </tr>
            </thead>
            <tbody>
              {history.generations.map((g) => (
                <tr key={g.id} className="border-t border-ink/5 dark:border-white/10 align-middle">
                  <td className="py-1.5 pr-3 whitespace-nowrap">{when(g.generatedAt)}</td>
                  <td className="py-1.5 pr-3">{g.generatedBy}</td>
                  <td className="py-1.5 pr-3">{periodOf(g)}</td>
                  <td className="py-1.5 pr-3 text-right">{g.publicationCount?.toLocaleString(numberLocale()) ?? '—'}</td>
                  <td className="py-1.5">
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      {g.hasPdf && (
                        <a href={backend.pdfUrl(reportId, g.id)} className={cn(buttonVariants({ size: 'xs' }), 'h-7 px-2.5 text-[11px]')} download>
                          <Download className="w-3.5 h-3.5" /> PDF
                        </a>
                      )}
                      {canManage && g.hasPdf && (
                        <label className="inline-flex items-center gap-1 text-[11px] cursor-pointer" title={t`Readers of the report can download this frozen PDF`}>
                          <input type="checkbox" checked={g.sharedFrozen} onChange={() => void toggleShared(g)} />
                          <Trans>shared with readers</Trans>
                        </label>
                      )}
                      {canEdit && g.definitionSnapshot != null && (confirmRestore === g.id ? (
                        <>
                          <Button variant="destructive" size="xs" className="h-7 px-2.5 text-[11px]" onClick={() => restore(g)}>
                            <Trans>Replace the current content</Trans>
                          </Button>
                          <Button size="xs" className="h-7 px-2.5 text-[11px]" onClick={() => setConfirmRestore(null)}>
                            <Trans>Cancel</Trans>
                          </Button>
                        </>
                      ) : (
                        <Button size="xs" className="h-7 px-2.5 text-[11px]" onClick={() => setConfirmRestore(g.id)}
                          title={t`Restore the blocks, texts and scope of this version (period fixed as generated)`}>
                          <RotateCcw className="w-3.5 h-3.5" /> <Trans>Restore</Trans>
                        </Button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </DialogContent>
    </Dialog>
  );
};
