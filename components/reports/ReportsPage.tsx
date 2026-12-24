// « Mes rapports » (docs/domaines/rapports.md): the reports of the user, those shared
// with them and those visible to the whole instance; creation, duplication, deletion; the
// editor opens in place (URL ?page=REPORTS&id=<n>).

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, FilePlus2, FileText, RefreshCw, Trash2, Users, Globe2 } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import { apiErrorText } from '../../lib/apiErrors';
import { useCompactHeader } from '../../hooks/useCompactHeader';
import {
  reportsBackend,
  type ReportLists,
  type ReportSummary,
} from '../dashboard/report/reportsApi';
import { ReportEditor } from './ReportEditor';
import { NewReportDialog } from './NewReportDialog';
import { hasCapability } from '../../lib/auth';
import { usePageAgent } from '../../hooks/usePageAgent';
import { buildAskedReport, templateChoices } from './newReport';
import { blockLabel } from './reportChoices';
import { useStructureSlugs } from './ReportControls';
import { buildReportsListAgent, type ReportsTab } from './reportsAgent';
import type { ShareCandidate } from './ShareDialog';
import { fmtDate } from '../../lib/format';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';
import { Button } from '../ui/button';
import { Card } from '../ui/card';

const formatDate = (iso: string | null | undefined) => fmtDate(iso, { day: 'numeric', month: 'short', year: 'numeric' }, '—');

export const ReportsPage: React.FC<{
  reportId: number | null;
  onOpenReport: (id: number | null) => void;
  /** People reports can be shared with (suggestions of the sharing dialog). */
  shareCandidates?: ShareCandidate[];
}> = ({ reportId, onOpenReport, shareCandidates }) => {
  const { t } = useLingui();
  const backend = reportsBackend();
  const { compact, onScrollCapture } = useCompactHeader();
  const [lists, setLists] = useState<ReportLists | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<ReportsTab>('mine');
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  const reload = useCallback(() => {
    setError(null);
    backend.list().then(setLists).catch((e) => setError(apiErrorText(e)));
  }, [backend]);
  useEffect(() => {
    if (reportId == null) reload();
  }, [reportId, reload]);

  const rows = useMemo(() => (lists ? lists[tab] : []), [lists, tab]);

  const copyReport = async (r: ReportSummary) => onOpenReport((await backend.duplicate(r.id, t`${r.name} (copy)`)).id);
  const duplicate = async (r: ReportSummary) => {
    setBusy(r.id);
    try {
      await copyReport(r);
    } catch (e) {
      setError(apiErrorText(e));
    } finally {
      setBusy(null);
    }
  };
  const remove = async (id: number) => {
    setBusy(id);
    try {
      await backend.remove(id);
      setConfirmDelete(null);
      reload();
    } catch (e) {
      setError(apiErrorText(e));
    } finally {
      setBusy(null);
    }
  };

  // The list as seen by the assistant (« This page » mode); an open report has its own (ReportEditor).
  const { slugs, tabsHidden } = useStructureSlugs();
  const templates = templateChoices(lists?.templates ?? []);
  usePageAgent(hasCapability('HAS_PAGE_CHAT') && reportId == null ? buildReportsListAgent({
    lists,
    browserOnly: backend.kind === 'browser',
    tab,
    setTab,
    open: onOpenReport,
    templates,
    build: (args) => buildAskedReport(args, { backend, slugs, tabsHidden, templates }),
    blockLabel,
    create: async (definition) => onOpenReport((await backend.create(definition)).id),
    duplicate: copyReport,
    confirmDelete: setConfirmDelete,
  }) : null);

  if (reportId != null) {
    return (
      <ReportEditor
        reportId={reportId}
        backend={backend}
        onBack={() => onOpenReport(null)}
        onOpenReport={onOpenReport}
        shareCandidates={shareCandidates}
      />
    );
  }

  const tabCls = (active: boolean) =>
    `inline-flex items-center gap-2 h-10 px-4 rounded-full font-disp text-[13px] font-semibold transition-colors ${active ? 'bg-accent border border-accent-strong text-ink' : 'bg-white/70 dark:bg-white/10 border border-white/80 dark:border-white/15 text-muted-foreground hover:bg-white dark:hover:bg-white/15'}`;
  const count = (n: number | undefined) =>
    n ? <span className="px-1.5 py-0.5 rounded-full bg-ink/10 dark:bg-white/15 text-[11px] font-bold">{n}</span> : null;

  return (
    <div className="flex flex-col h-full" onScrollCapture={onScrollCapture}>
      <header className="page-header px-4 md:px-7 pt-6 pb-2" data-compact={compact || undefined}>
        <div className="page-header-top flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <FileText className="page-header-icon w-7 h-7 text-[#3b5bdb] dark:text-[#91a7ff]" />
            <div>
              <h1 className="font-disp text-3xl md:text-[38px] font-bold tracking-tight text-foreground leading-none">
                <Trans>My reports</Trans>
              </h1>
              <p className="page-header-sub text-[15px] text-muted-foreground mt-1.5">
                {backend.kind === 'browser'
                  ? <Trans>Reports built from the dashboard charts — kept in this browser on this read-only instance</Trans>
                  : <Trans>Reports built from the dashboard charts, saved, shareable and exportable as PDF</Trans>}
              </p>
            </div>
          </div>
          <Button variant="primary" onClick={() => setCreating(true)} className="px-4">
            <FilePlus2 className="w-4 h-4" /> <Trans>New report</Trans>
          </Button>
        </div>
        {backend.kind === 'server' && (
          <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
            <TabsList className="flex flex-wrap items-center gap-2">
              <TabsTrigger value="mine" className={tabCls(tab === 'mine')}>
                <FileText className="w-4 h-4" /> <Trans>My reports</Trans> {count(lists?.mine.length)}
              </TabsTrigger>
              <TabsTrigger value="shared" className={tabCls(tab === 'shared')}>
                <Users className="w-4 h-4" /> <Trans>Shared with me</Trans> {count(lists?.shared.length)}
              </TabsTrigger>
              <TabsTrigger value="instance" className={tabCls(tab === 'instance')}>
                <Globe2 className="w-4 h-4" /> <Trans>Visible to everyone</Trans> {count(lists?.instance.length)}
              </TabsTrigger>
            </TabsList>
          </Tabs>
        )}
      </header>

      <div className="flex-1 overflow-auto px-4 md:px-7 pb-8">
        {error && (
          <Card className="p-4 mb-3 text-sm text-destructive">{error}</Card>
        )}
        {!lists && !error && (
          <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
            <RefreshCw className="w-4 h-4 animate-spin" /> <Trans>Loading…</Trans>
          </div>
        )}
        {lists && rows.length === 0 && (
          <Card className="p-6 text-sm text-foreground-secondary">
            {tab === 'mine' ? (
              <Trans>No report yet. Create one, then add charts, key figures and text; its PDF is generated in one click.</Trans>
            ) : tab === 'shared' ? (
              <Trans>No report has been shared with you.</Trans>
            ) : (
              <Trans>No report is visible to everyone on this instance.</Trans>
            )}
          </Card>
        )}
        {rows.length > 0 && (
          <ul className="flex flex-col gap-2">
            {rows.map((r) => (
              <li key={r.id}>
                <Card className="p-4 flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => onOpenReport(r.id)} className="flex-1 min-w-[240px] text-left cursor-pointer">
                  <div className="font-disp font-semibold text-[15px] text-foreground">{r.name}</div>
                  {r.description && (
                    <div className="text-sm text-foreground-secondary line-clamp-2">{r.description}</div>
                  )}
                  <div className="text-xs text-muted-foreground mt-1 flex flex-wrap gap-x-3">
                    <span><Trans>Updated {formatDate(r.updatedAt)}</Trans></span>
                    {r.lastGeneratedAt && <span><Trans>Last PDF {formatDate(r.lastGeneratedAt)}</Trans></span>}
                    {tab !== 'mine' && <span><Trans>by {r.owner}</Trans></span>}
                    {tab === 'shared' && <span>{r.role === 'editor' ? t`can edit` : t`read only`}</span>}
                    {tab === 'mine' && r.visibility === 'instance' && <span><Trans>visible to everyone</Trans></span>}
                    {tab === 'mine' && !!r.shareCount && <span><Trans>shared with {r.shareCount}</Trans></span>}
                    {tab === 'mine' && r.publishedTemplate && <span><Trans>instance template</Trans></span>}
                  </div>
                </button>
                <div className="flex items-center gap-1.5">
                  <Button size="sm"
                    onClick={() => void duplicate(r)}
                    disabled={busy === r.id}
                    title={t`Duplicate`}
                  >
                    <Copy className="w-3.5 h-3.5" /> <Trans>Duplicate</Trans>
                  </Button>
                  {r.role === 'owner' && (confirmDelete === r.id ? (
                    <>
                      <Button variant="destructive" size="sm"
                        onClick={() => void remove(r.id)}
                        disabled={busy === r.id}
                      >
                        <Trans>Confirm deletion</Trans>
                      </Button>
                      <Button size="sm" onClick={() => setConfirmDelete(null)}>
                        <Trans>Cancel</Trans>
                      </Button>
                    </>
                  ) : (
                    <Button variant="destructive" size="sm"
                      onClick={() => setConfirmDelete(r.id)}
                      title={t`Delete`}
                      // Labelled, like « Duplicate »: a fixed w-8 left no room for the icon inside the
                      // px-5 padding of the pill (invisible button, 2026-09-28).
                    >
                      <Trash2 className="w-3.5 h-3.5" /> <Trans>Delete</Trans>
                    </Button>
                  ))}
                </div>
              </Card>
              </li>
            ))}
          </ul>
        )}
      </div>

      {creating && (
        <NewReportDialog
          backend={backend}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            onOpenReport(id);
          }}
        />
      )}
    </div>
  );
};
