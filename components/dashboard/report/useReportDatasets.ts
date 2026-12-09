// Datasets of every structure a report reads (reportSlugs), through the dashboard cache. A structure without data — or
// not readable by the viewer — maps to null; its blocks say so instead of failing the whole report. (The Grist
// corrections of the strategic axes applied here were removed with them, docs/decisions/0001-postgresql-seul-stockage.md.)

import { useEffect, useMemo, useState } from 'react';
import type { DashboardDataset } from '../types';
import { loadDashboardDataset } from '../useDashboardData';
import type { DatasetsBySlug } from './resolveReport';

const loaded = new Map<string, DashboardDataset | null>();

async function loadForReport(slug: string): Promise<DashboardDataset | null> {
  if (loaded.has(slug)) return loaded.get(slug) ?? null;
  const out = await loadDashboardDataset(slug);
  if (out) loaded.set(slug, out);
  return out;
}

export function useReportDatasets(slugs: string[]): DatasetsBySlug {
  const key = slugs.join('|');
  const [datasets, setDatasets] = useState<DatasetsBySlug>({});
  useEffect(() => {
    let cancelled = false;
    for (const slug of key ? key.split('|') : []) {
      loadForReport(slug)
        .then((d) => { if (!cancelled) setDatasets((cur) => ({ ...cur, [slug]: d })); })
        .catch(() => { if (!cancelled) setDatasets((cur) => ({ ...cur, [slug]: null })); });
    }
    return () => { cancelled = true; };
  }, [key]);
  // Only the requested slugs (a structure removed from the report no longer counts).
  return useMemo(() => {
    const out: DatasetsBySlug = {};
    for (const slug of key ? key.split('|') : []) out[slug] = datasets[slug];
    return out;
  }, [datasets, key]);
}
