import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardDataset, DashboardPublication } from '../../components/dashboard/types';
import type { ReportsBackend } from '../../components/dashboard/report/reportsApi';
import { parseReportDefinition } from '../../components/dashboard/report/definition';
import { loadDashboardDataset } from '../../components/dashboard/useDashboardData';
import { buildAskedReport, templateChoices } from '../../components/reports/newReport';

vi.mock('../../components/dashboard/useDashboardData', () => ({ loadDashboardDataset: vi.fn() }));

const pub = (over: Partial<DashboardPublication>) => ({
  year: 2023, title: 'T', doi: null, journal: null, pubType: 'article', teams: [], sousStructures: [], authorIds: [1], countries: [],
  partnerInstitutions: [], nationalPartners: [], isInternational: false, domains: [], subfields: [], topics: [], collabTypes: [],
  nantesPartners: [], hasPhd: false, journalAccess: null, charte: null, chosenAxe: null, authorCount: 3, ...over,
}) as unknown as DashboardPublication;
const LAB = {
  lab: 'LAB', name: 'Test lab', slug: 'lab', teamLabel: 'Team', strategicAxes: [], authors: [], members: [], effectifsAuthorIds: [], countryNames: {},
  publications: [pub({ countries: ['CA'], isInternational: true }), pub({ countries: ['DE'], isInternational: true })],
} as unknown as DashboardDataset;
const env = { backend: {} as ReportsBackend, slugs: ['lab', 'other'], tabsHidden: {}, templates: templateChoices([]) };

describe('report asked to the assistant', () => {
  beforeEach(() => { vi.mocked(loadDashboardDataset).mockResolvedValue(LAB); });

  it('is composed of the blocks described, valid as it is stored', async () => {
    const def = await buildAskedReport({
      structure: 'LAB', name: 'Bilan', from: 2020, to: 2025,
      blocks: [{ type: 'text', content: 'Introduction' }, { type: 'key_figures', content: 'overview' }, { type: 'chart', content: 'acces-ouvert' }, { type: 'table', content: 'publications' }],
    }, env);
    expect(parseReportDefinition(def).ok).toBe(true);
    expect(def.context).toMatchObject({ slug: 'lab', period: { kind: 'fixed', start: 2020, end: 2025 } });
    expect(def.blocks.map((b) => b.kind)).toEqual(['text', 'kpis', 'chart', 'table']);
  });

  it('refuses a chart the structure cannot show', async () => {
    await expect(buildAskedReport({ structure: 'lab', blocks: [{ type: 'chart', content: 'equipes-repartition' }] }, env)).rejects.toThrow(/lacks teams/);
  });

  it('fills the parameters of a template by name, and asks for the missing ones', async () => {
    const def = await buildAskedReport({ structure: 'lab', template: 'country', country: 'Canada' }, env);
    expect(def.context.filters.country).toBe('CA');
    expect(def.name).toContain('Canada');
    await expect(buildAskedReport({ structure: 'lab', template: 'country' }, env)).rejects.toThrow(/country is missing/);
    await expect(buildAskedReport({ structure: 'lab', template: 'structure', country: 'Canada' }, env)).rejects.toThrow(/takes no country/);
    await expect(buildAskedReport({ template: 'structure' }, env)).rejects.toThrow(/structure is missing/);
  });
});
