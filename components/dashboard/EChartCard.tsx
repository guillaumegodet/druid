import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { copyToClipboard } from '../../lib/clipboard';
import { embedStateParams } from './embedState';
import type { PubFilters } from './publicationFilters';
import type { ChartParams } from './chartMeta';
import * as echarts from 'echarts/core';
import type { EChartsCoreOption } from 'echarts/core';
import {
  BarChart,
  PieChart,
  LineChart,
  MapChart,
  LinesChart,
  ScatterChart,
  EffectScatterChart,
  HeatmapChart,
  SankeyChart,
  SunburstChart,
  GraphChart,
  RadarChart,
} from 'echarts/charts';
import {
  GridComponent,
  TooltipComponent,
  LegendComponent,
  GeoComponent,
  VisualMapComponent,
  MarkLineComponent,
  GraphicComponent,
} from 'echarts/components';
import { RadarComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { Download, Maximize2, ChevronDown, Minimize2, Share2, Copy, Check, ExternalLink, X, Info, FilePlus2 } from 'lucide-react';
import { chartDoc } from './report/chartDocs';
import { vizTheme, VizTheme } from './palette';
import { EMBEDDABLE_IDS, REPORT_ONLY_IDS } from './embedIds';
import { renderChartSvg, svgToPdf, toStaticOption } from './chartFileExport';
import { downloadBlob, saveCsv } from '../../lib/download';
import { useDashboardControls, type ChartFormat } from './dashboardControls';
import { EXCEL_FR } from '../../lib/csv';
import { chartTables, type DataTable } from '../../lib/chartExport';
import { Trans, useLingui } from '@lingui/react/macro';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Tooltip } from '../ui/tooltip';
import { SectionLabel } from '../ui/section-label';
import { fieldClass } from '../ui/fieldStyles';
import { cn } from '../../lib/utils';
import { cardVariants } from '../ui/card';

echarts.use([
  BarChart, PieChart, LineChart, MapChart, LinesChart, ScatterChart, EffectScatterChart,
  HeatmapChart, SankeyChart, SunburstChart, GraphChart, RadarChart,
  GridComponent, TooltipComponent, LegendComponent, GeoComponent, VisualMapComponent,
  MarkLineComponent, RadarComponent, GraphicComponent, CanvasRenderer,
]);

/** True in the public embed page /embed: hides the Share button. */
export const EmbedModeContext = React.createContext(false);

/**
 * Forced theme (PDF report: off-screen rendering always in light mode, whatever
 * the UI theme). null = follow the `dark` class of <html>.
 */
export const ForcedVizThemeContext = React.createContext<'light' | 'dark' | null>(null);

/**
 * Collects the ECharts instances for the PDF report generator: when this
 * context is provided (ReportRenderer), each card registers its chart
 * under its exportName — the generator waits for the renders to finish then rasterizes
 * via chart.getDataURL(). Title/subtitle accompany the image in the PDF.
 */
export interface ReportChartHandle {
  chart: echarts.ECharts;
  title: string;
  subtitle?: string;
}
export interface ReportCapture {
  register: (id: string, handle: ReportChartHandle) => void;
  unregister: (id: string) => void;
}
export const ReportCaptureContext = React.createContext<ReportCapture | null>(null);

/**
 * Sharing scope provided by DashboardPage (current structure + year
 * range): when present, each chart of the registry exposes
 * a « Partager » button that builds the matching public /embed URL.
 */
interface ShareScope {
  slug: string;
  range: { start: number; end: number };
  /** Current corpus scope — carried over into shared links. */
  perimetre?: 'affiliation' | 'effectifs';
}
export const ShareScopeContext = React.createContext<ShareScope | null>(null);

/**
 * State of the visible charts that a tab hands to « Ajouter à un rapport » (docs/domaines/rapports.md): chart
 * parameters (charter threshold, level of the disciplinary charts…) and publication
 * filters the tab applies. Charts outside such a provider are added with their defaults.
 */
export interface ChartState {
  params?: ChartParams;
  filters?: PubFilters;
}
export const ChartStateContext = React.createContext<ChartState | null>(null);

/**
 * Opens the « Ajouter à un rapport » dialog — provided by DashboardPage only, so that /embed and
 * the PDF rendering never load the reports code.
 */
export type AddToReport = (chartId: string, title: string, state: ChartState | null) => void;
export const AddToReportContext = React.createContext<AddToReport | null>(null);

/**
 * Public /embed URL of a chart. `state` carries the publication filters and
 * chart parameters of a report block (`f` / `p`, see embedState.ts).
 */
export function buildEmbedUrl(
  scope: ShareScope,
  chartId: string,
  state?: { filters?: PubFilters; params?: ChartParams },
): string {
  const u = new URL('/embed', window.location.origin);
  u.searchParams.set('struct', scope.slug);
  u.searchParams.set('chart', chartId);
  u.searchParams.set('from', String(scope.range.start));
  u.searchParams.set('to', String(scope.range.end));
  if (scope.perimetre === 'effectifs') u.searchParams.set('perimetre', 'effectifs');
  for (const [k, v] of embedStateParams(state?.filters, state?.params)) u.searchParams.set(k, v);
  return u.toString();
}

const WORLD_MAP = 'world';
let worldMapPromise: Promise<void> | null = null;

/**
 * Loads and registers the world map (public/vendor/world.json, Natural Earth
 * polygons — same names as the `echarts` column of the country labels).
 * Returns true when the map is available.
 */
export function useWorldMap(): boolean {
  const [ready, setReady] = useState(Boolean(echarts.getMap(WORLD_MAP)));
  useEffect(() => {
    if (ready) return;
    worldMapPromise ??= fetch('/vendor/world.json')
      .then((r) => r.json())
      .then((geo) => {
        echarts.registerMap(WORLD_MAP, geo);
      });
    let active = true;
    worldMapPromise
      .then(() => {
        if (active) setReady(true);
      })
      .catch((e) => console.error('Could not load the world map', e));
    return () => {
      active = false;
    };
  }, [ready]);
  return ready;
}

/** Follows the `dark` class set on <html> by App.tsx (same mechanism as Tailwind). */
function useIsDark(): boolean {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => {
    const obs = new MutationObserver(() =>
      setDark(document.documentElement.classList.contains('dark')),
    );
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);
  return dark;
}

export function useVizTheme(): VizTheme {
  const forced = useContext(ForcedVizThemeContext);
  const dark = useIsDark();
  return vizTheme(forced ?? (dark ? 'dark' : 'light'));
}

/** Option pieces shared by every chart (inks, tooltip, axes). */
export function baseTextStyle(t: VizTheme) {
  return { fontFamily: "'Hanken Grotesk', system-ui, sans-serif", color: t.inkSecondary };
}

export function baseTooltip(t: VizTheme) {
  return {
    backgroundColor: t.tooltipBg,
    borderColor: t.tooltipBorder,
    borderWidth: 1,
    textStyle: { color: t.ink, fontSize: 12, fontFamily: "'Hanken Grotesk', system-ui, sans-serif" },
    extraCssText: 'box-shadow: 0 12px 30px -22px rgba(50,42,15,.5); border-radius: 10px;',
  };
}

export function baseValueAxis(t: VizTheme) {
  return {
    type: 'value' as const,
    axisLabel: { color: t.inkMuted, fontSize: 11 },
    splitLine: { lineStyle: { color: t.grid } },
  };
}

export function baseCategoryAxis(t: VizTheme) {
  return {
    type: 'category' as const,
    axisLabel: { color: t.inkSecondary, fontSize: 11 },
    axisLine: { lineStyle: { color: t.axis } },
    axisTick: { show: false },
  };
}

interface EChartCardProps {
  title: string;
  subtitle?: string;
  option: EChartsCoreOption;
  /**
   * File name (without extension) of the exports (PNG, SVG, PDF, CSV). Also serves as identifier
   * in the embed registry (embedRegistry) for the Share button.
   */
  exportName: string;
  height?: number;
  /** Additional controls displayed in the header (e.g. slider, local filter). */
  headerExtra?: React.ReactNode;
  /** Full-width banner between the header and the chart (e.g. input + chips). */
  toolbar?: React.ReactNode;
  /** Replaces the chart with this message (empty state / waiting for input). */
  emptyMessage?: string;
  /** Tables of the CSV export, when the generic reading of the option (lib/chartExport.ts) is not
   * the right one (display names, identifiers). */
  exportTables?: () => DataTable[];
  /** Disables the Share button (chart outside the embed registry). */
  shareable?: boolean;
  /** Click on a series element (bar, donut slice…) — lets the
   * tabs open the pre-filtered publication list. */
  onSeriesClick?: (params: {
    name: string;
    seriesName?: string;
    dataIndex: number;
    /** Graph series: 'node' or 'edge'. */
    dataType?: string;
    data?: unknown;
  }) => void;
}

/** « Méthodologie » dialog: description / method / limits sheet of the
 * chart (chartDocs.ts — the same sheets as in the PDF reports). */
const MethodDialog: React.FC<{
  title: string;
  doc: { description: string; methode: string; limites?: string };
  onClose: () => void;
}> = ({ title, doc, onClose }) => {
  const { t } = useLingui();
  return (
  <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="max-w-xl p-5 flex flex-col gap-4 max-h-[80vh] overflow-y-auto">
      <div className="flex items-start justify-between gap-3">
        <DialogTitle className="font-semibold text-[15px] tracking-[-0.02em]">
          <Trans>About “{title}”</Trans>
        </DialogTitle>
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-ink/5 dark:hover:bg-white/10 transition-colors"
          title={t`Close`}
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex flex-col gap-3 text-[13px] leading-relaxed text-foreground">
        <div>
          <SectionLabel as="span"><Trans>Description</Trans></SectionLabel>
          <p className="mt-1">{doc.description}</p>
        </div>
        <div>
          <SectionLabel as="span"><Trans>Method</Trans></SectionLabel>
          <p className="mt-1">{doc.methode}</p>
        </div>
        {doc.limites && (
          <div>
            <SectionLabel as="span"><Trans>Limitations</Trans></SectionLabel>
            <p className="mt-1">{doc.limites}</p>
          </div>
        )}
      </div>
    </DialogContent>
  </Dialog>
  );
};

/** « Partager » dialog: public URL + iframe snippet, with copy. */
const ShareDialog: React.FC<{ url: string; title: string; onClose: () => void }> = ({
  url,
  title,
  onClose,
}) => {
  const { t } = useLingui();
  const [copied, setCopied] = useState<'url' | 'iframe' | null>(null);
  const iframeSnippet = `<iframe src="${url}" width="720" height="480" style="border:0" title="${title}"></iframe>`;

  const copy = (what: 'url' | 'iframe', text: string) => {
    copyToClipboard(text).then((ok) => {
      if (!ok) return;
      setCopied(what);
      window.setTimeout(() => setCopied(null), 1600);
    });
  };

  const rowClass = 'flex items-center gap-2';
  const inputClass =
    cn(fieldClass, 'flex-1 py-1.5 text-xs font-mono truncate');
  const btnClass =
    'shrink-0 p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-ink/5 dark:hover:bg-white/10 transition-colors';

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-xl p-5 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <DialogTitle className="font-semibold text-[15px] tracking-[-0.02em]">
              <Trans>Share “{title}”</Trans>
            </DialogTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              <Trans>Public link: accessible without authentication, with the current filters (structure and year range).</Trans>
            </p>
          </div>
          <button type="button" onClick={onClose} className={btnClass} title={t`Close`}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-col gap-1.5">
          <SectionLabel as="span"><Trans>Direct link</Trans></SectionLabel>
          <div className={rowClass}>
            <input className={inputClass} readOnly value={url} onFocus={(e) => e.target.select()} />
            <Tooltip label={t`Copy link`}><button type="button" className={btnClass} aria-label={t`Copy link`} onClick={() => copy('url', url)}>
              {copied === 'url' ? <Check className="w-4 h-4 text-pixel-teal" /> : <Copy className="w-4 h-4" />}
            </button></Tooltip>
            <a className={btnClass} href={url} target="_blank" rel="noreferrer" title={t`Open in a new tab`}>
              <ExternalLink className="w-4 h-4" />
            </a>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <SectionLabel as="span"><Trans>Iframe embed</Trans></SectionLabel>
          <div className={rowClass}>
            <input
              className={inputClass}
              readOnly
              value={iframeSnippet}
              onFocus={(e) => e.target.select()}
            />
            <Tooltip label={t`Copy the embed code`}><button
              type="button"
              className={btnClass}
              aria-label={t`Copy the embed code`}
              onClick={() => copy('iframe', iframeSnippet)}
            >
              {copied === 'iframe' ? <Check className="w-4 h-4 text-pixel-teal" /> : <Copy className="w-4 h-4" />}
            </button></Tooltip>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

/**
 * Shared chart card of the dashboard: frosted glass card (cardVariants) of the
 * 2026 redesign, display title, toolbar (PNG / SVG / PDF / CSV export, full screen).
 * Druid equivalent of the EChart wrapper of the SoVisu+ mockups (without the iframe
 * sharing, which assumes a public route — see phase 4).
 */
export const EChartCard: React.FC<EChartCardProps> = ({
  title,
  subtitle,
  option,
  exportName,
  height = 320,
  headerExtra,
  toolbar,
  emptyMessage,
  shareable = true,
  exportTables,
  onSeriesClick,
}) => {
  const { t } = useLingui();
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [docOpen, setDocOpen] = useState(false);
  // Methodology sheet from chartDocs.ts (key = exportName) — ⓘ button when present,
  // including in /embed (methodological transparency of public dataviz).
  const doc = chartDoc(exportName);
  const theme = useVizTheme();
  const embedMode = useContext(EmbedModeContext);
  const shareScope = useContext(ShareScopeContext);
  const reportCapture = useContext(ReportCaptureContext);
  // Button visible only for dataviz that can really be embedded: an
  // exportName missing from the registry would produce a « not found » /embed link.
  const canShare = shareable && !embedMode && shareScope != null && EMBEDDABLE_IDS.has(exportName);
  // Report-only charts (data from an authenticated route) can join a report but not be shared.
  const canAddToReport = canShare || (!embedMode && shareScope != null && REPORT_ONLY_IDS.has(exportName));
  const addToReport = useContext(AddToReportContext);
  const chartState = useContext(ChartStateContext);

  useEffect(() => {
    if (!containerRef.current) return;
    const chart = echarts.init(containerRef.current);
    chartRef.current = chart;
    // A container measured at 0 (unmounting, transient display:none) would produce
    // a view frame with a non-invertible matrix in ECharts (force graphs
    // in particular: matrixInvert → null → cascading TypeError). These empty
    // passes are ignored, the next resize will restore the right size.
    const ro = new ResizeObserver(() => {
      const el = containerRef.current;
      if (!el || !el.clientWidth || !el.clientHeight) return;
      chart.resize();
    });
    ro.observe(containerRef.current);
    return () => {
      ro.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const opt = reportCapture ? toStaticOption(option) : option;
    chartRef.current?.setOption(opt, { notMerge: true, lazyUpdate: true });
  }, [option, reportCapture]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !onSeriesClick) return;
    const handler = (p: { name?: unknown; seriesName?: string; dataIndex: number; dataType?: string; data?: unknown }) =>
      onSeriesClick({
        name: String(p.name ?? ''),
        seriesName: p.seriesName,
        dataIndex: p.dataIndex,
        dataType: p.dataType,
        data: p.data,
      });
    chart.on('click', handler);
    return () => {
      if (!chart.isDisposed()) chart.off('click', handler);
    };
  }, [onSeriesClick]);

  // Report mode: exposes the instance to the ReportRenderer collector.
  useEffect(() => {
    if (!reportCapture || !chartRef.current) return;
    reportCapture.register(exportName, { chart: chartRef.current, title, subtitle });
    return () => reportCapture.unregister(exportName);
  }, [reportCapture, exportName, title, subtitle]);

  // Switching to full screen changes the container size after rendering.
  useEffect(() => {
    const id = window.setTimeout(() => chartRef.current?.resize(), 60);
    return () => window.clearTimeout(id);
  }, [fullscreen]);

  // A dialog or the export menu opened over the full-screen view closes first on Escape
  useEscapeKey(() => {
    if (!document.querySelector('[data-slot="dialog-content"], [data-slot="dropdown-menu-content"]')) setFullscreen(false);
  }, fullscreen);

  const [exportOpen, setExportOpen] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  // Offered on public embeds too: the table holds only what the chart already shows.
  const readTables = exportTables ?? (() => chartTables(option));
  const tables = useMemo(
    () => (exportOpen ? (exportTables ?? (() => chartTables(option)))() : []),
    [exportOpen, exportTables, option],
  );

  /** Downloads the chart; number of rows for the data. */
  const exportAs = async (format: ChartFormat): Promise<number | undefined> => {
    const chart = chartRef.current;
    if (!chart) throw new Error('chart not rendered');
    if (format === 'png') {
      const a = document.createElement('a');
      a.href = chart.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: theme.tooltipBg });
      a.download = `${exportName}.png`;
      a.click();
      return undefined;
    }
    if (format === 'csv') {
      const data = readTables();
      if (data.length === 0) throw new Error('this chart has no data table: only images');
      for (const table of data) {
        const name = data.length > 1 ? `${exportName}-${table.name}` : exportName;
        saveCsv(`${name}.csv`, [table.columns, ...table.rows], EXCEL_FR);
      }
      const rows = data.reduce((n, tb) => n + tb.rows.length, 0);
      void import('../../lib/exportService').then((m) => m.reportExport('csv', exportName, rows));
      return rows;
    }
    const svg = renderChartSvg(chart, theme.tooltipBg);
    if (format === 'svg') {
      downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `${exportName}.svg`);
    } else {
      downloadBlob(await svgToPdf(svg, chart.getWidth(), chart.getHeight()), `${exportName}.pdf`);
    }
    return undefined;
  };

  const runExport = async (format: ChartFormat) => {
    setExportOpen(false);
    setExportError(null);
    try {
      await exportAs(format);
    } catch (e) {
      console.error('Chart export failed', e);
      setExportError(t`The export failed. Try the PNG format.`);
    }
  };

  // Listed for the assistant (dashboardAgent.ts), only on the dashboard itself.
  useDashboardControls(() => [
    !embedMode && !reportCapture && shareScope != null && !emptyMessage && {
      kind: 'chart', id: exportName, title, exportAs, shareUrl: canShare ? buildEmbedUrl(shareScope, exportName) : null,
      reportState: canAddToReport && addToReport ? chartState ?? {} : null,
    },
  ]);

  const menuItem = 'py-2';
  const toolbarBtn =
    'p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-ink/5 dark:hover:bg-white/10 transition-colors';

  const wrapperClass = fullscreen
    ? 'fixed inset-0 z-50 flex flex-col p-6 bg-[#f4f0e6] dark:bg-[#201e1a]'
    : cardVariants({ className: 'flex flex-col' });

  return (
    <div className={wrapperClass}>
      <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-1">
        <div className="min-w-0">
          <h3 className="font-disp font-semibold text-[15px] text-foreground leading-tight truncate">
            {title}
          </h3>
          {subtitle && (
            <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {headerExtra}
          {doc && (
            <Tooltip label={t`Methodology (description, method, limitations)`}><button
              type="button"
              onClick={() => setDocOpen(true)}
              aria-label={t`Methodology (description, method, limitations)`}
              className={toolbarBtn}
            >
              <Info className="w-4 h-4" />
            </button></Tooltip>
          )}
          {canAddToReport && addToReport && (
            <Tooltip label={t`Add to a report`}><button
              type="button"
              onClick={() => addToReport(exportName, title, chartState)}
              aria-label={t`Add to a report`}
              className={toolbarBtn}
            >
              <FilePlus2 className="w-4 h-4" />
            </button></Tooltip>
          )}
          {canShare && (
            <Tooltip label={t`Share (public link / iframe)`}><button type="button" onClick={() => setShareOpen(true)} aria-label={t`Share (public link / iframe)`} className={toolbarBtn}>
              <Share2 className="w-4 h-4" />
            </button></Tooltip>
          )}
          <DropdownMenu open={exportOpen} onOpenChange={setExportOpen}>
            <Tooltip label={t`Download (image or data)`}>
              <DropdownMenuTrigger aria-label={t`Download (image or data)`} className={`${toolbarBtn} flex items-center`}>
                <Download className="w-4 h-4" />
                <ChevronDown className="w-3 h-3 -ml-0.5" />
              </DropdownMenuTrigger>
            </Tooltip>
            <DropdownMenuContent align="end" sideOffset={4} className="w-60">
              <DropdownMenuItem onClick={() => runExport('png')} className={menuItem}><Trans>PNG image</Trans></DropdownMenuItem>
              <DropdownMenuItem onClick={() => runExport('svg')} className={menuItem}><Trans>SVG image (vector)</Trans></DropdownMenuItem>
              <DropdownMenuItem onClick={() => runExport('pdf')} className={menuItem}><Trans>PDF (vector)</Trans></DropdownMenuItem>
              {tables.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => runExport('csv')}
                    className={menuItem}
                    title={tables.length > 1 ? t`One file per table: ${tables.map((tb) => tb.name).join(', ')}` : undefined}
                  >
                    {tables.length > 1 ? <Trans>Data (CSV, {tables.length} files)</Trans> : <Trans>Data (CSV)</Trans>}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <Tooltip label={fullscreen ? t`Exit full screen` : t`Full screen`}><button
            type="button"
            onClick={() => setFullscreen((f) => !f)}
            aria-label={fullscreen ? t`Exit full screen` : t`Full screen`}
            className={toolbarBtn}
          >
            {fullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button></Tooltip>
        </div>
      </div>
      {toolbar && <div className="px-5 pb-2">{toolbar}</div>}
      {exportError && (
        <div className="px-5 pb-2 text-xs text-red-600 dark:text-red-400" role="alert">{exportError}</div>
      )}
      {emptyMessage && (
        <div className="px-5 pb-5 pt-2 text-sm text-muted-foreground">{emptyMessage}</div>
      )}
      {/* Container always mounted (single ECharts init) — hidden in empty state,
          the ResizeObserver ignores passes at 0 and re-measures when back. */}
      <div
        ref={containerRef}
        className={`${fullscreen ? 'flex-1 min-h-0 px-2 pb-2' : 'px-2 pb-3'}${emptyMessage ? ' hidden' : ''}`}
        style={fullscreen ? undefined : { height }}
      />
      {shareOpen && shareScope && (
        <ShareDialog
          url={buildEmbedUrl(shareScope, exportName)}
          title={title}
          onClose={() => setShareOpen(false)}
        />
      )}
      {docOpen && doc && <MethodDialog title={title} doc={doc} onClose={() => setDocOpen(false)} />}
    </div>
  );
};
