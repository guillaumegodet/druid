// Fake dependencies of « My reports » and « Functional groups », shared by their tests and by the bench of the assistant.
// An edit takes effect and is saved at once.
import { vi } from 'vitest';
import type { AuthorSearchSectionDeps, GroupDashboardSectionDeps, GroupsAgentDeps } from '../../../components/groups/groupsAgent';
import type { ReportEditorAgentDeps, ReportEditorLive, ReportsListAgentDeps, ReportSharing } from '../../../components/reports/reportsAgent';
import type { ReportChoices } from '../../../components/reports/reportComposer';
import type { FilterOptions } from '../../../components/dashboard/publicationFilters';
import type { ReportBlock, ReportDefinition } from '../../../components/dashboard/report/definition';
import type { ReportGeneration, ReportSummary } from '../../../components/dashboard/report/reportsApi';
import type { Researcher } from '../../../types';

const choices: ReportChoices = {
  charts: [
    { id: 'publications-par-annee', label: 'Publications par année', tab: 'overview', missing: [] },
    { id: 'acces-ouvert', label: 'Accès ouvert', tab: 'overview', missing: [] },
    { id: 'top-revues', label: 'Principales revues', tab: 'journals', missing: [] },
    { id: 'top-pays', label: 'Principaux pays partenaires', tab: 'collaborations', missing: [] },
    { id: 'carte-monde', label: 'Carte du monde des collaborations', tab: 'collaborations', missing: [] },
    { id: 'equipes-repartition', label: 'Répartition par équipe', tab: 'teams', missing: ['teams'] },
  ],
  keyFigures: [{ id: 'overview', label: 'Chiffres clés — vue d\'ensemble' }, { id: 'impact', label: 'Chiffres clés — impact' }],
  tables: [{ id: 'publications', label: 'Liste des publications' }],
};

const blockLabel = (b: ReportBlock): string => {
  switch (b.kind) {
    case 'section': return b.title;
    case 'text': return b.markdown.split('\n')[0].slice(0, 80);
    case 'chart': return b.title ?? choices.charts.find((c) => c.id === b.chartId)?.label ?? b.chartId;
    case 'kpis': return choices.keyFigures.find((c) => c.id === b.setId)?.label ?? b.setId;
    case 'table': return 'Liste des publications';
    case 'ai': return b.task === 'domains' ? 'Analyse IA par grand thème' : 'Synthèse IA';
  }
};

export const definition = (patch: Partial<ReportDefinition> = {}): ReportDefinition => ({
  schemaVersion: 1,
  name: 'Bilan du LS2N',
  description: '',
  context: { slug: 'ls2n', perimetre: 'affiliation', period: { kind: 'fixed', start: 2020, end: 2025 }, filters: {} },
  blocks: [
    { id: 'b1', kind: 'section', title: 'Vue d\'ensemble' },
    { id: 'b2', kind: 'kpis', setId: 'overview' },
    { id: 'b3', kind: 'chart', chartId: 'top-revues' },
    { id: 'b4', kind: 'text', markdown: 'Le laboratoire publie surtout en informatique.' },
    { id: 'b5', kind: 'ai', task: 'domains', text: 'Ancien texte', reviewedBy: 'Anne', reviewedAt: '2026-12-01' },
  ],
  lang: 'fr',
  ...patch,
});

const summary = (id: number, name: string, patch: Partial<ReportSummary> = {}): ReportSummary => ({
  id, name, description: '', templateId: null, owner: 'anne', visibility: 'private', createdAt: '2026-11-01T10:00:00Z', updatedAt: '2026-12-10T10:00:00Z', role: 'owner', ...patch,
});

export function reportsListDeps(patch: Partial<ReportsListAgentDeps> = {}): ReportsListAgentDeps {
  return {
    lists: {
      mine: [summary(1, 'Bilan du LS2N'), summary(2, 'Collaborations avec le Canada')],
      shared: [summary(3, 'Bilan de l\'IMN', { role: 'viewer', owner: 'paul' })],
      instance: [],
      templates: [],
    },
    browserOnly: false,
    tab: 'mine',
    setTab: vi.fn(),
    open: vi.fn(),
    templates: [
      { id: 'partner', label: 'Collaboration avec un établissement' }, { id: 'country', label: 'Collaboration avec un pays' },
      { id: 'structure', label: 'Rapport de structure' }, { id: 'journals', label: 'Revues et éditeurs' }, { id: 'blank', label: 'Rapport vide' },
    ],
    build: vi.fn(async (args) => definition({ name: args.name ?? 'Nouveau rapport' })),
    blockLabel,
    create: vi.fn(async () => {}),
    duplicate: vi.fn(async () => {}),
    confirmDelete: vi.fn(),
    ...patch,
  };
}

const generation = (id: number, patch: Partial<ReportGeneration> = {}): ReportGeneration => ({
  id, generatedAt: `2026-12-0${id}T09:30:00Z`, generatedBy: 'anne', definitionSnapshot: {}, publicationCount: 1200, dataDate: null, aiTexts: null,
  hasPdf: true, sharedFrozen: false, ...patch,
});

export function reportSharing(patch: Partial<ReportSharing> = {}): ReportSharing {
  return {
    candidates: [{ id: 'martin-j', label: 'MARTIN Jeanne' }, { id: 'dupont-p', label: 'DUPONT Paul' }, { id: 'anne', label: 'LEROY Anne' }],
    current: [{ grantee: 'dupont-p', role: 'viewer' }, { grantee: 'inconnu@example.org', role: 'viewer' }],
    everyone: false,
    nominative: false,
    excluded: ['anne'],
    template: null,
    save: vi.fn(async () => {}),
    ...patch,
  };
}

/** The open report: `deps()` follows its edits. */
export function reportEditor(patch: Partial<ReportEditorAgentDeps> = {}, initial = definition()) {
  const live: ReportEditorLive = { draft: initial, saveState: 'saved', saveError: null };
  const fixed: Omit<ReportEditorAgentDeps, 'draft'> = {
    live: () => ({ ...live }),
    canEdit: true,
    edit: vi.fn((fn) => { live.draft = fn(live.draft); }),
    undoRefused: vi.fn(),
    blockLabel,
    blockParams: (b) => (b.kind === 'chart' && b.chartId === 'top-revues' ? [{ key: 'n', min: 5, max: 50, default: 20 }] : []),
    choices: () => choices,
    slugs: ['univ-nantes', 'ls2n', 'imn', 'groupe-pcm'],
    filterOptions: () => ({
      years: [], pubTypes: ['article', 'book-chapter'], oaStatuses: [], languages: [], journals: ['Nature'], quartiles: [], journalAccesses: [], teams: ['DUKe', 'TALN'],
      sousStructures: [], memberTypes: [], collabTypes: [], countries: [{ cc: 'CA', label: 'Canada' }, { cc: 'DE', label: 'Allemagne' }], domains: ['Computer Science'], subfields: [],
      themes: [], sourceCombos: [], hasCharter: false, sdgs: [],
    }) as unknown as FilterOptions,
    filterLabels: (f) => Object.entries(f).map(([k, v]) => `${k}: ${v}`),
    publications: 1200,
    generateAi: vi.fn(),
    aiReady: ['b5'],
    aiRunning: null,
    pdf: { busy: false, ready: true, message: null, start: vi.fn() },
    sharing: reportSharing(),
    versions: {
      list: vi.fn(async () => ({ generations: [generation(2), generation(1, { hasPdf: false })], archive: true })),
      confirmRestore: vi.fn(), share: vi.fn(async () => {}), download: vi.fn(),
    },
    duplicate: vi.fn(async () => {}),
    back: vi.fn(),
    ...patch,
  };
  return { live, deps: (): ReportEditorAgentDeps => ({ ...fixed, draft: live.draft }) };
}

const member = (firstName: string, lastName: string, lab: string, groups: string[], identifiers: Record<string, string> = { orcid: '0000-0002-1825-0097' }) => ({
  id: `${firstName}-${lastName}-${lab}`, gristRowId: 1, firstName, lastName, displayName: `${lastName.toUpperCase()} ${firstName}`, groups, identifiers,
  email: `${firstName}@example.org`.toLowerCase(), affiliations: [{ structureName: lab, isPrimary: true }],
}) as unknown as Researcher;

export const groupPeople = [
  member('Jeanne', 'Martin', 'LS2N', ['Conseil scientifique']),
  member('Paul', 'Dupont', 'IMN', ['Conseil scientifique'], {}),
  member('Luc', 'Petit', 'LS2N', []),
  member('Luc', 'Petit', 'IMN', []),
  member('Emma', 'Fabre', 'LEMNA', ['PCM']),
];

export function groupsDeps(patch: Partial<GroupsAgentDeps> = {}): GroupsAgentDeps {
  return {
    groups: ['Conseil scientifique', 'PCM', 'Projet Vigne'],
    drafts: ['Projet Vigne'],
    researchers: groupPeople,
    search: '',
    setSearch: vi.fn(),
    open: null,
    setOpen: vi.fn(),
    addDraft: vi.fn(),
    saveGroups: vi.fn(async () => {}),
    confirmDelete: vi.fn(),
    identify: vi.fn(),
    ...patch,
  };
}

export function groupDashboardDeps(patch: Partial<GroupDashboardSectionDeps> = {}): GroupDashboardSectionDeps {
  return {
    group: 'Conseil scientifique', members: groupPeople.slice(0, 2), hasDashboard: true, running: false, lastBuild: '2026-12-01T10:00:00Z', message: null,
    years: { from: 2020, to: 2026 }, maxYear: 2027, build: vi.fn(async () => {}), openDashboard: vi.fn(), confirmDelete: vi.fn(), ...patch,
  };
}

export function authorSearchDeps(patch: Partial<AuthorSearchSectionDeps> = {}): AuthorSearchSectionDeps {
  return {
    person: groupPeople[1],
    candidates: [
      { id: 'A5001', display_name: 'Paul Dupont', alternatives: ['P. Dupont'], works_count: 84, last_known_institutions: ['Nantes Université'] },
      { id: 'A5002', display_name: 'Paul Dupont', alternatives: [], works_count: 3, last_known_institutions: ['Université de Lille'] },
    ],
    loading: false, search: vi.fn(async () => []), choose: vi.fn(async () => {}), ...patch,
  };
}
