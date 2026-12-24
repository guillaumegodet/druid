// What a block of a report can show on this instance: charts, rows of key figures and tables, with their labels.
// Shared by the chart picker of the editor and by the assistant.

import { i18n } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { hasCapability } from '../../lib/auth';
import {
  CHART_META, missingFeatures, REMOTE_KPI_SETS, REMOTE_PARAMS, REMOTE_TABLES, type ChartParamDef, type DatasetFeature,
} from '../dashboard/chartMeta';
import { KPI_SETS } from '../dashboard/kpiItems';
import type { ReportBlock } from '../dashboard/report/definition';
import { hasReportChart, reportChartLabel } from '../dashboard/report/reportCharts';
import { REPORT_TABLES, tableLabel } from '../dashboard/report/reportTables';
import { AI_TASK_LABELS } from '../dashboard/report/reportAi';
import { chartParamDefs } from '../dashboard/report/resolveReport';
import type { ReportChoices } from './reportComposer';

/** A remote source is offered only where its route exists (the pairs: HAS_NETWORK_API). */
export const remoteAvailable = (source: string | undefined): boolean => !source || hasCapability('HAS_NETWORK_API');

/** Charts of a dashboard tab that a report can show on this instance. */
export const reportChartIds = (tab: string): string[] =>
  Object.keys(CHART_META).filter((id) => CHART_META[id].tab === tab && hasReportChart(id) && remoteAvailable(CHART_META[id].remote));

/** Name of a block in the lists of the editor. */
export function blockLabel(b: ReportBlock): string {
  if (b.kind === 'section') return b.title || i18n._(msg`Untitled section`);
  if (b.kind === 'text') return b.markdown.trim().split('\n')[0].replace(/^#+\s*/, '').slice(0, 80) || i18n._(msg`Empty text`);
  if (b.kind === 'kpis') return KPI_SETS[b.setId] ? i18n._(KPI_SETS[b.setId].label) : b.setId;
  if (b.kind === 'chart') {
    const label = reportChartLabel(b.chartId);
    return b.title?.trim() || (label ? i18n._(label) : b.chartId);
  }
  if (b.kind === 'table') return tableLabel(b.tableId);
  return i18n._(AI_TASK_LABELS[b.task]);
}

/** Settings of a block (number of items, threshold…). */
export function blockParamDefs(block: ReportBlock): ChartParamDef[] {
  if (block.kind === 'chart') return chartParamDefs(block.chartId);
  const source = block.kind === 'kpis' ? REMOTE_KPI_SETS[block.setId] : block.kind === 'table' ? REMOTE_TABLES[block.tableId] : undefined;
  return source ? REMOTE_PARAMS[source] : [];
}

/** Everything a block can show; `features` = what the data of the structure allow (null: unknown, everything is offered). */
export function reportChoices(features: Set<DatasetFeature> | null): ReportChoices {
  return {
    charts: Object.keys(CHART_META)
      .filter((id) => hasReportChart(id) && remoteAvailable(CHART_META[id].remote))
      .map((id) => ({ id, label: i18n._(reportChartLabel(id)!), tab: CHART_META[id].tab, missing: features ? missingFeatures(id, features) : [] })),
    keyFigures: Object.entries(KPI_SETS).filter(([id]) => remoteAvailable(REMOTE_KPI_SETS[id])).map(([id, set]) => ({ id, label: i18n._(set.label) })),
    tables: Object.keys(REPORT_TABLES).filter((id) => remoteAvailable(REMOTE_TABLES[id])).map((id) => ({ id, label: tableLabel(id) })),
  };
}
