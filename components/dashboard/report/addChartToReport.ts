// A chart added to a report without the « Ajouter à un rapport » window (assistant, docs/domaines/rapports.md): same
// blocks and same default scope as the window.
import { appendBlock, chartBlockFor, defaultAdditionMode, newReportFromChart, type ChartCapture } from './addToReport';
import { reportsBackend } from './reportsApi';

/** Adds the chart to the report, or to a new one (`id` null); throws on failure (report changed meanwhile, full…). */
export async function addChartToReport(capture: ChartCapture, report: { id: number | null; name: string }, lang: 'fr' | 'en'): Promise<void> {
  const backend = reportsBackend();
  if (report.id === null) {
    await backend.create(newReportFromChart(capture, report.name, lang));
    return;
  }
  const target = await backend.get(report.id);
  if (!target.definition) throw new Error(target.definitionError ?? 'invalid report');
  const definition = appendBlock(target.definition, chartBlockFor(target.definition, capture, defaultAdditionMode(target.definition, capture)));
  await backend.update(target.id, { definition, expectedUpdatedAt: target.updatedAt });
}
