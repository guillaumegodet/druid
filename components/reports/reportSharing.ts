// Sharing of a report, saved by the « Share » window and by the assistant.

import { isSuperAdmin } from '../../lib/auth';
import { CHART_META } from '../dashboard/chartMeta';
import type { ReportDefinition } from '../dashboard/report/definition';
import type { ReportsBackend, ShareRole, StoredReport } from '../dashboard/report/reportsApi';

/** A chart of the report names people (rankings, co-authorship network). */
export const isNominative = (definition: ReportDefinition): boolean =>
  definition.blocks.some((b) => b.kind === 'chart' && !!CHART_META[b.chartId]?.nominative);

export async function saveSharing(
  backend: ReportsBackend, reportId: number,
  sharing: { shares: { grantee: string; role: ShareRole }[]; everyone: boolean; template: boolean },
): Promise<StoredReport> {
  await backend.setShares(reportId, sharing.shares);
  return backend.update(reportId, {
    visibility: sharing.everyone ? 'instance' : 'private',
    ...(isSuperAdmin() ? { publishedTemplate: sharing.template } : {}),
  });
}
