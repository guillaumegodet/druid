import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, CircleStop } from 'lucide-react';
import { useLingui } from '@lingui/react/macro';
import { apiErrorText } from '../../lib/apiErrors';
import type { StructureAlignOverview, StructureAlignRow } from '../../lib/structures/alignView';
import { Button } from '../ui/button';
import { fmtDateTime } from '../../lib/format';
import { Spinner } from '../ui/spinner';
import { hasCapability } from '../../lib/auth';
import { usePageSection } from '../../hooks/usePageAgent';
import { buildDashboardBuildSection } from './structureAlignAgent';

/**
 * First build of the dashboards of a tenant (docs/domaines/saas.md): the provisioning no
 * longer chains the ETL after the first alignment pass (its candidates are not confirmed yet, the ETL would harvest
 * nothing), the establishment starts it here once its labs carry a confirmed OpenAlex id or HAL collection. The
 * nightly refreshes of the runner take over after a first successful build. Job = `etl.build` through /api/jobs.
 */

interface JobView {
  id: string;
  type: string;
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  progress?: { step?: string; pct?: number; total?: number; done?: number; lab?: string; detail?: string; built?: number; failed?: number } | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  createdAt?: string;
  cancelRequested?: boolean;
  error?: string | null;
}

/** A lab the ETL can harvest: a confirmed OpenAlex institution or HAL collection (the RNSR alone only reaches a BSO
 *  dump, rarely published for a lab). */
const isLabReadyForEtl = (row: StructureAlignRow): boolean =>
  !!(row.cells.openalex?.existing.length || row.cells.hal_collection?.existing.length);

const live = (j: JobView | null) => !!j && (j.status === 'queued' || j.status === 'running');

export const DashboardBuildBar: React.FC<{ overview: StructureAlignOverview; onToast: (text: string) => void }> = ({ overview, onToast }) => {
  const { t } = useLingui();
  const [job, setJob] = useState<JobView | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const pollRef = useRef<number | null>(null);

  const ready = useMemo(() => overview.rows.filter(isLabReadyForEtl).length, [overview]);
  const total = overview.rows.length;

  const refresh = async () => {
    if (pollRef.current) window.clearTimeout(pollRef.current);
    try {
      const r = await fetch('/api/jobs?limit=30');
      if (!r.ok) return;
      const d = await r.json() as { jobs?: JobView[] };
      const last = (d.jobs || []).find((j) => j.type === 'etl.build') || null;
      setJob(last);
      if (live(last)) pollRef.current = window.setTimeout(refresh, 4000);
    } catch { /* the bar stays as it was; the next action reloads it */ } finally { setLoaded(true); }
  };
  useEffect(() => { refresh(); return () => { if (pollRef.current) window.clearTimeout(pollRef.current); }; }, []);

  /** Queues the build; throws the refusal of the server (the button shows it as a toast, the assistant gets it back). */
  const queue = async () => {
    setBusy(true);
    try {
      const r = await fetch('/api/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'etl.build', params: {} }) });
      if (!r.ok && r.status !== 409) {
        const d = await r.json().catch(() => ({}));
        throw new Error(apiErrorText(new Error(d.error || `HTTP ${r.status}`)) || `HTTP ${r.status}`);
      }
      if (r.ok) onToast(t`Dashboard build queued.`);
      await refresh();
    } finally { setBusy(false); }
  };
  const start = async () => { try { await queue(); } catch (e) { onToast(e instanceof Error ? e.message : String(e)); } };
  const stop = async () => {
    if (!job) return;
    await fetch(`/api/jobs/${job.id}/cancel`, { method: 'POST' }).catch(() => {});
    await refresh();
  };

  const p = job?.progress || {};
  const running = live(job);
  usePageSection(hasCapability('HAS_PAGE_CHAT') && loaded ? buildDashboardBuildSection({
    ready, total, status: job?.status ?? null, start: queue, stop: job && !job.cancelRequested ? stop : undefined,
  }) : null);
  // Elapsed time of a live build, refreshed with the polling (every 4 s).
  const minutes = job?.startedAt ? Math.max(0, Math.floor((Date.now() - new Date(job.startedAt).getTime()) / 60_000)) : 0;
  let state: string;
  if (!loaded || running) state = '';
  else if (!job) state = t`Not built yet.`;
  else if (job.status === 'done') state = t`Built on ${fmtDateTime(job.finishedAt)}: ${p.built ?? 0} dashboard(s), ${p.failed ?? 0} lab(s) failed.`;
  else if (job.status === 'cancelled') state = t`Last build stopped on ${fmtDateTime(job.finishedAt)}.`;
  else state = t`Last build failed on ${fmtDateTime(job.finishedAt)}: ${job.error || ''}`;
  const pct = Math.max(job?.status === 'running' ? 3 : 0, Math.min(100, Number(p.pct ?? 0)));

  return (
    <div className="mx-4 md:mx-7 mb-4 px-4 py-3 rounded-card bg-white/60 dark:bg-white/5 border border-border text-[13px]">
    <div className="flex flex-wrap items-center gap-3">
      <BarChart3 className="w-4 h-4 shrink-0 text-muted-foreground" />
      <div className="flex-1 min-w-[220px]">
        <div className="font-semibold text-foreground">
          {t`Dashboards: ${ready} of ${total} lab(s) ready`}
        </div>
        <div className="text-[12px] text-muted-foreground">
          {ready === 0
            ? t`Accept at least one OpenAlex identifier or HAL collection (strong candidates below) before building the dashboards: the bibliometric ETL harvests the confirmed values only.`
            : t`A lab is ready when its OpenAlex identifier or HAL collection is confirmed; the others are left out until then.`}
          {state && <> · <span className={job?.status === 'failed' ? 'text-destructive font-semibold' : 'font-semibold'}>{state}</span></>}
        </div>
      </div>
      {running && (
        <Button size="xs" onClick={stop} disabled={!!job?.cancelRequested} className="px-2 py-0.5 text-[11px]">
          <CircleStop className="size-3" /> {t`Stop`}
        </Button>
      )}
      <Button onClick={start} disabled={busy || running || ready === 0} variant="primary"
        title={t`Harvests the publications of the ready labs (OpenAlex, HAL, BSO) and builds their dashboards; several minutes per lab`}>
        {running || busy ? <Spinner /> : <BarChart3 className="w-4 h-4" />}
        {job?.status === 'done' ? t`Rebuild the dashboards` : t`Build the dashboards`}
      </Button>
    </div>
      {running && job && (
        <div className="mt-3 pt-3 border-t border-border" role="status" aria-live="polite">
          <div className="flex flex-wrap items-baseline justify-between gap-2 font-semibold text-foreground">
            <span className="inline-flex items-center gap-2">
              <Spinner className="size-3.5" />
              {job.status === 'queued'
                ? t`Queued: the computing server picks it up within a few seconds.`
                : p.total
                  ? t`Building lab ${Math.min((p.done ?? 0) + 1, p.total)} of ${p.total}${p.lab ? ` — ${p.lab}` : ''}`
                  : t`Preparing the labs…`}
            </span>
            {job.status === 'running' && (
              <span className="text-[12px] text-muted-foreground">
                {t`${p.built ?? 0} built · ${p.failed ?? 0} failed · ${minutes} min`}
              </span>
            )}
          </div>
          <div className="mt-2 h-2 rounded-full bg-ink/10 dark:bg-white/10 overflow-hidden">
            <div className={`h-full rounded-full bg-accent-strong transition-all duration-700 ${job.status === 'queued' ? 'w-1/12 animate-pulse' : ''}`} style={job.status === 'queued' ? undefined : { width: `${pct}%` }} />
          </div>
          {p.detail && <div className="mt-1.5 text-[11.5px] font-mono text-muted-foreground truncate" title={p.detail}>{p.detail}</div>}
          <div className="mt-1 text-[11.5px] text-muted-foreground">{t`Several minutes per lab; you can leave this page, the build goes on.`}</div>
        </div>
      )}
    </div>
  );
};
