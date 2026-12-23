/**
 * @file listExport.ts
 * @description Export of the list of the research staff as shown (filters and sort applied): CSV, XLSX or PDF. Used by
 * the « Export » menu of ListHeader and by the assistant (researcherListAgent.ts), so that both give the same file.
 */
import { t } from '@lingui/core/macro';
import type { Researcher } from '../../types';
import { ExportService } from '../../lib/exportService';

export type ListExportFormat = 'csv' | 'xlsx' | 'pdf';

const FILE_NAME = 'chercheurs_druid';

/** Rows of the CSV and XLSX files: the columns of the « Export » menu. */
function exportRows(researchers: Researcher[]) {
  return researchers.map((r) => ({
    [t`Name`]: r.displayName,
    [t`Email`]: r.email,
    [t`Status`]: r.status,
    [t`Lab`]: r.affiliations[0]?.structureName || '',
    // D9 of the no-research-duty plan: the column says who is support staff; to leave them out,
    // filter the list first (« Research duty » filter), the export follows the list.
    [t`No research duty`]: r.employment.noResearchDuty ? t`yes` : t`no`,
  }));
}

/** Downloads the list in the given format. */
export function exportResearcherList(researchers: Researcher[], format: ListExportFormat): void {
  if (format === 'pdf') ExportService.exportResearchersPDF(researchers);
  else if (format === 'xlsx') ExportService.exportToExcel(exportRows(researchers), FILE_NAME);
  else ExportService.exportToCSV(exportRows(researchers), FILE_NAME);
}
