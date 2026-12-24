// Fake dependencies of the screens connected to the assistant, shared by their tests and by the bench of the
// « This page » assistant (pageChatBench.test.ts). Each list, form or filter takes effect at once, like the screen
// after its next render.
import { vi } from 'vitest';
import type { DashboardAgentDeps } from '../../../components/dashboard/dashboardAgent';
import type { FilterOptions } from '../../../components/dashboard/publicationFilters';
import {
  choiceOption, multiOption, registerDashboardControls, tableControl, textOption, toggleOption, type ChartFormat,
} from '../../../components/dashboard/dashboardControls';
import { buildResearcherDetailAgent, type ResearcherDetailAgentDeps } from '../../../components/researchers/researcherDetailAgent';
import type { ListPerson, ResearcherListAgentDeps, ResearcherListLive } from '../../../components/researchers/researcherListAgent';
import { buildAbesExportSection, type AbesExportSectionDeps, type AbesOptions } from '../../../components/researchers/abesExportAgent';
import type { ReliableListSectionDeps } from '../../../components/researchers/reliableListAgent';
import type { TaskFormSectionDeps, TaskFormValues } from '../../../components/researchers/taskFormAgent';
import type { TaskAgentFilters, TasksAgentDeps } from '../../../components/researchers/tasksAgent';
import type { AlignAgentFilters, UnifiedAlignAgentDeps } from '../../../components/researchers/unifiedAlignAgent';
import type { MergeLogSectionDeps, TodoAgentDeps } from '../../../components/researchers/todoAgent';
import type { ImportConflictFilters, ImportConflictsSectionDeps, SourceConflictsSectionDeps } from '../../../components/researchers/conflictsAgent';
import type { TaskPanelSectionDeps } from '../../../components/researchers/taskPanelAgent';
import type { ConfirmListSectionDeps, FollowUpAgentDeps, QualityCampaignSectionDeps, QualitySectionDeps } from '../../../components/followUp/followUpAgent';
import { cardsOf } from '../../followUpView';
import type { FollowUpLabSummary } from '../../followUpSummary';
import type { MissingItem, ProposalSummary, UnconfirmedItem, UnknownField } from '../../followUpQuality';
import type { StructureFilters, StructureListAgentDeps, StructureView } from '../../../components/structures/structureListAgent';
import type { StructureDetailAgentDeps, StructureIdentifiersSectionDeps, StructureTab } from '../../../components/structures/structureDetailAgent';
import type { StructureIdentifier } from '../../structures/identifiers';
import type { DashboardBuildSectionDeps, StructureAlignAgentDeps, StructureAlignFilters } from '../../../components/structures/structureAlignAgent';
import type { LdapAlignAgentDeps, LdapAlignMode, LdapMovesFilters, LdapMovesSectionDeps } from '../../../components/researchers/ldapAlignAgent';
import type { LdapCandidatesDiff, LdapDiff } from '../../directory/ldap';
import type { LdapArrival, LdapDeparture } from '../../ldapMoves';
import { HR_ID_COLUMN } from '../../hrId';
import { isActionable, type StructureAlignCell, type StructureAlignRow, type StructureCandidateView } from '../../structures/alignView';
import type { MergeLogEntry } from '../../gristService';
import type { ConflictDecision, ConflictFamily, ImportConflict } from '../../importConflicts';
import type { FieldConflict, FieldImport, IdentifierConflict } from '../../fieldConflicts';
import type { TodoTab } from '../../navTabs';
import { EMPTY_FILTER_STATE, type ResearcherFilterState } from '../../../hooks/useResearcherFilters';
import type { AlignCandidate, IdrefCandidate, PersonAlignRow } from '../../directory/alignments';
import type { GlobalActionDeps } from '../../globalPageActions';
import type { AlignEstimate } from '../../unifiedAlignRuns';
import { runToolCall } from '../../pageAgent';
import { NO_TASK_LAB, type Task } from '../../tasks';
import type { ReliableListDiff } from '../../reliableList';
import { Presence, StructureLevel, StructureMission, StructureStatus, type Affiliation, type MembershipListEntry, type Researcher, type Structure } from '../../../types';

export const person = (firstName: string, lastName: string, lab?: string) =>
  ({ id: `${firstName}-${lastName}`, firstName, lastName, displayName: `${lastName.toUpperCase()} ${firstName}`,
    affiliations: lab ? [{ structureName: lab, team: '', startDate: '2020-01-01', isPrimary: true }] : [] }) as unknown as Researcher;
const structure = (acronym: string, officialName: string) => ({ id: acronym, acronym, officialName }) as unknown as Structure;

export function globalDeps(patch: Partial<GlobalActionDeps> = {}): GlobalActionDeps {
  return {
    views: ['people', 'dashboard'],
    openView: vi.fn(),
    researchers: [person('Jeanne', 'Martin', 'LS2N'), person('Paul', 'Martin', 'IMN'), person('Élise', 'Lefèvre-Dupont', 'LEMNA')],
    openResearcher: vi.fn(),
    structures: [structure('LS2N', 'Laboratoire des sciences du numérique de Nantes'), structure('LS2N-DUKe', 'Équipe DUKe')],
    openStructure: vi.fn(),
    helpUrl: (view) => `https://help.example/${view}`,
    ...patch,
  };
}

/** Values of the filters of a small corpus. */
const corpusFilterOptions: FilterOptions = {
  years: [2025, 2024, 2023], pubTypes: ['Article de revue', 'Communication', 'Chapitre d\u2019ouvrage'], oaStatuses: ['diamond', 'gold'],
  languages: ['en', 'fr'], journals: ['Nature Communications', 'Physical Review B', 'Physical Review Letters'], quartiles: ['Q1', 'Q2'],
  journalAccesses: [], teams: ['DUKe', 'TALN'], sousStructures: ['LS2N', 'IMN'], memberTypes: [], collabTypes: ['Internationales'],
  countries: [{ cc: 'CA', label: 'Canada' }, { cc: 'DE', label: 'Allemagne' }], domains: ['Physical Sciences'],
  subfields: ['Artificial Intelligence', 'Materials Chemistry'], themes: [], sourceCombos: [], hasCharter: false, sdgs: [3, 13],
};

/** Parts of the open tab, as useDashboardControls registers them; an option takes effect at once. */
export function openDashboardParts() {
  const state = { view: 'typology', large: false, labs: [] as string[], search: '' };
  const exportChart = vi.fn(async (format: ChartFormat) => (format === 'csv' ? 8 : undefined));
  const exportTable = vi.fn();
  const close = registerDashboardControls(() => [
    choiceOption('collaborations_view', 'Vue des collaborations', state.view, [
      { key: 'typology', label: 'Typologie' }, { key: 'national', label: 'Nationales' }, { key: 'country', label: 'Par pays' },
    ], (v) => { state.view = v; }),
    state.view === 'country' && toggleOption('country_exclude_large', 'Exclure les grandes collaborations', state.large, (v) => { state.large = v; }),
    multiOption('network_labs', 'Labos ajoutés au réseau', state.labs, [{ key: 'ls2n', label: 'LS2N' }, { key: 'imn', label: 'IMN' }], (v) => { state.labs = v; }),
    textOption('journal_search', 'Rechercher une revue', state.search, (v) => { state.search = v; }),
    { kind: 'chart', id: 'collab-typologie', title: 'Répartition des collaborations', exportAs: exportChart, shareUrl: 'https://druid.example/embed?chart=collab-typologie', reportState: {} },
    { kind: 'chart', id: 'collab-evolution', title: 'Évolution annuelle', exportAs: exportChart, shareUrl: null, reportState: null },
    tableControl('journals', 'Toutes les revues', 120, exportTable),
    tableControl('most_cited', 'Publications les plus citées', 0, exportTable),
  ]);
  return { state, exportChart, exportTable, close };
}

export function dashboardDeps(patch: Partial<DashboardAgentDeps> = {}): DashboardAgentDeps {
  const d: DashboardAgentDeps = {
    slug: 'univ-nantes',
    slugs: ['univ-nantes', 'ls2n', 'imn', 'groupe-pcm'],
    groupSlugs: ['groupe-pcm'],
    structures: [{ acronym: 'LS2N', officialName: 'Laboratoire des sciences du numérique de Nantes' }, { acronym: 'IMN', officialName: 'Institut des matériaux de Nantes Jean Rouxel' }],
    institution: { slug: 'univ-nantes', label: 'Nantes Université' },
    structureLabel: 'Nantes Université',
    loading: false,
    tab: 'overview',
    visibleTabs: [{ key: 'overview', label: 'Overview' }, { key: 'impact', label: 'Impact and citations' }, { key: 'list', label: 'Publication list' }],
    goTo: vi.fn(),
    range: { start: 2015, end: 2025 },
    bounds: { min: 2010, max: 2025 },
    setRange: vi.fn(),
    scope: 'affiliation',
    canScopeHeadcount: true,
    setScope: vi.fn(),
    setSlug: vi.fn(),
    listFilters: {},
    setListFilters: vi.fn(),
    windowFilters: null,
    setWindowFilters: vi.fn(),
    filterOptions: () => corpusFilterOptions,
    countPublications: () => 42,
    live: () => ({ loadedSlug: 'univ-nantes', loading: false }),
    reports: { editable: async () => [{ id: 1, name: 'Rapport HCÉRES' }, { id: 2, name: 'Bilan 2025' }], add: vi.fn(async () => {}), openForm: vi.fn() },
    pageUrl: () => 'https://druid.example/?page=DASHBOARD&struct=univ-nantes',
    ...patch,
  };
  return d;
}

/** A list whose filters take effect at once, like the screen after its next render. */
/** A record of the list as the screen gives it to the agent. */
const listed = (first: string, last: string, lab: string, rowId: number, extra: Partial<ListPerson> = {}): ListPerson => ({
  id: `${first}-${last}`.toLowerCase(), label: `${first} ${last} (${lab})`, names: [`${first} ${last}`, `${last} ${first}`],
  rowId, groups: [], noResearchDuty: false, ...extra,
});

export function researcherListDeps(patch: Partial<ResearcherListAgentDeps> = {}) {
  const people = [
    listed('Jeanne', 'Martin', 'LS2N', 41, { groups: ['HCERES'] }),
    listed('Paul', 'Dupont', 'LS2N', 42),
    listed('Marie', 'Dupont', 'IMN', 43),
    listed('Luc', 'Leroy', 'IMN', 44, { noResearchDuty: true }),
  ];
  const state: ResearcherListLive = { filters: { ...EMPTY_FILTER_STATE, labs: ['IMN'] }, count: 120, rows: [], listed: people, selected: [] };
  const writes = { groups: [] as { group: string; ids: string[] }[], duty: [] as { ids: string[]; value: boolean }[], merged: [] as number[][], exported: [] as string[], opened: [] as string[] };
  const d = {
    state,
    writes,
    filters: state.filters,
    applyFilters: vi.fn((f: ResearcherFilterState) => { state.filters = f; state.count = 7; state.rows = [{ name: 'MARTIN Jeanne', lab: 'LS2N', presence: 'PRESENT' }]; }),
    sort: null,
    setSort: vi.fn(),
    count: 120,
    page: 1,
    totalPages: 3,
    rows: [],
    labs: ['LS2N', 'IMN', 'LMJL'],
    employers: ['Nantes Université', 'CNRS', 'Inserm'],
    grades: ['PR', 'MCF', 'DR', 'CR'],
    teamsOf: (labs: string[]) => (labs.includes('LS2N') ? ['DUKe', 'TASC'] : ['PMN', 'ST2E']),
    hasPresence: true,
    hasCareerPath: false,
    hasLdap: true,
    contractTypes: ['TITULAIRE', 'CONTRACTUEL', 'DOCTORANT'],
    clusters: ['S&T', 'Santé'],
    setPage: vi.fn(),
    setSelected: (ids: string[]) => { state.selected = people.filter((p) => ids.includes(p.id)); },
    groups: ['HCERES', 'Comité ODD'],
    addToGroup: async (group: string, ids: string[]) => { writes.groups.push({ group, ids }); },
    setResearchDuty: async (ids: string[], value: boolean) => { writes.duty.push({ ids, value }); },
    openMerge: (rowIds: [number, number]) => { writes.merged.push(rowIds); },
    exportList: (format: string) => { writes.exported.push(format); },
    openAbesExport: () => { writes.opened.push('abes'); },
    imports: { reliable_list: () => { writes.opened.push('reliable_list'); }, file: () => { writes.opened.push('file'); } },
    newResearcher: () => { writes.opened.push('new'); },
    live: () => state,
    ...patch,
  } satisfies ResearcherListAgentDeps & Record<string, unknown>;
  return d;
}

/** A record form whose setters apply at once, like the screen after its next render. */
export function researcherForm(
  patch: Partial<Researcher> = {},
  options: { saves?: boolean; canDelete?: boolean; dutyToVerify?: boolean } = {},
) {
  const affiliations = [
    { structureName: 'LS2N', team: 'DUKe', startDate: '2015', isPrimary: true, membershipType: 'stat_mmb', gristRowId: 41 },
    { structureName: 'IMN', team: '', startDate: '2020', isPrimary: false, gristRowId: 42 },
  ] as Affiliation[];
  const loaded = {
    id: 'martin-j', displayName: 'MARTIN Jeanne', firstName: 'Jeanne', lastName: 'Martin', email: 'jeanne.martin@example.org',
    birthDate: '1980-01-02', presence: 'PRESENT', civility: 'F', gristRowId: 41,
    identifiers: { idref: '12345678X' },
    employment: { employer: 'Nantes Université', grade: 'MCF', startDate: '2015-09', fte: 0.8, ldapFields: ['grade'] },
    affiliations,
    ...patch,
  } as unknown as Researcher;
  const state = {
    researcher: loaded, affiliations, saved: 0, exported: 0, deleteNote: null as string | null,
    written: [] as MembershipListEntry[], dropped: [] as string[], dutyConfirmed: 0, reported: 0,
  };
  const deps = (): ResearcherDetailAgentDeps => ({
    researcher: state.researcher,
    affiliations: state.affiliations,
    loaded,
    isNew: false,
    setRecord: (u) => { state.researcher = u(state.researcher); },
    setAffiliations: (u) => { state.affiliations = u(state.affiliations); },
    employerOptions: ['Nantes Université', 'CNRS', 'Centrale Nantes'],
    labOptions: ['LS2N', 'IMN', 'LMJL'],
    teamsFor: (lab) => (lab === 'LS2N' ? ['DUKe', 'TASC', 'SIMS'] : []),
    showFte: true,
    save: async () => { state.saved += 1; return options.saves ?? true; },
    exportPdf: () => { state.exported += 1; },
    openDelete: options.canDelete === false ? undefined : (note) => { state.deleteNote = note; },
    confirmMemberships: async (entries) => { state.written.push(...entries); },
    confirmedBy: 'gestionnaire',
    dropCorrection: async (field) => { state.dropped.push(field); return { value: field === 'corps_grade' ? 'PR' : '1979', provenance: { source: 'ldap', refinedBy: null, conflicts: 0 } }; },
    confirmResearchDuty: options.dutyToVerify ? async () => { state.dutyConfirmed += 1; } : undefined,
    reportTask: () => { state.reported += 1; },
  });
  const run = (name: string, args: unknown, approve = false) =>
    runToolCall({ id: 'c', name, arguments: JSON.stringify(args) }, { actions: buildResearcherDetailAgent(deps()).actions, approve: async () => approve });
  return { state, deps, run };
}

export const task = (id: number, patch: Partial<Task> = {}): Task => ({
  id, cle: `k${id}`, type: 'parcours_depart_confirme', base: 'annuaire', canal: 'interne', titre: `Departure to confirm — Martin Jeanne`,
  description: 'ORCID and publications say she left.', chercheur: 10 + id, uid_dyna: `jmartin${id}`, nom: 'Martin Jeanne', labo: 'LS2N',
  lien: '', statut: 'a_faire', assignee: '', priorite: 'normale', origine: 'regle', cree_par: 'job', cree_le: '2026-12-01T08:00:00Z',
  pris_par: '', pris_le: '', attente_motif: '', fait_par: '', fait_le: '', resolution: '', verifie_le: '', ...patch,
});

/** A task list whose filters take effect at once, like the screen after its next render. */
export function tasksDeps(patch: Partial<TasksAgentDeps> = {}): TasksAgentDeps {
  const rows = [
    task(1),
    task(2, { type: 'orcid_absent', titre: 'ORCID missing', statut: 'en_attente', attente_motif: 'asked' }),
    task(3, { type: 'annuaire_arrivee_a_completer', titre: 'New arrival to complete — Durand Ana', nom: 'Durand Ana', chercheur: 30 }),
    task(4, { type: 'annuaire_doctorant_docteur', titre: 'New doctor — Leroy Luc', nom: 'Leroy Luc', renvoye_le: '2026-12-20T10:00:00Z', renvoye_par: 'corr-ls2n' }),
  ];
  const state = {
    filters: { status: 'todo', lab: '', family: '', type: '', query: '', base: '', canal: '', mine: false } as TaskAgentFilters, rows,
  };
  return {
    light: false,
    filters: state.filters,
    applyFilters: vi.fn((f: TaskAgentFilters) => { state.filters = f; state.rows = rows.slice(0, 1); }),
    labs: ['LS2N', 'IMN', NO_TASK_LAB],
    families: ['departures', 'contact', 'new_arrivals', 'new_doctors'],
    types: ['parcours_depart_confirme', 'rh_depart'],
    rows,
    openTask: undefined,
    openTaskById: vi.fn(),
    openRecord: vi.fn(),
    transition: vi.fn(async () => {}),
    confirmDeparture: vi.fn(async () => {}),
    departureBlocker: () => '',
    comment: vi.fn(async () => {}),
    assign: vi.fn(async () => {}),
    me: 'gestionnaire',
    handOver: vi.fn(async () => {}),
    arrivalOf: () => ({
      gaps: ['membership_type', 'arrival_date', 'team'], teams: ['DUKe', 'TASC'],
      draft: { membershipType: 'stat_mmb', arrivalDate: '2026-09', team: '', unknown: [] },
    }),
    completeArrival: vi.fn(async () => {}),
    detection: { running: false, last: '', start: vi.fn() },
    batchDepartures: { count: 3, open: vi.fn() },
    mergeSeries: { count: 2, open: vi.fn() },
    newTask: vi.fn(),
    live: () => state,
    ...patch,
  };
}

/** The « New task » form, empty, whose setters apply at once. */
/** The « New task » form, empty or `filled` (a researcher and a title: ready to be created). */
export function taskFormDeps({ filled = false } = {}) {
  const researchers = [person('Jeanne', 'Martin', 'LS2N'), person('Paul', 'Dupont', 'LS2N'), person('Marie', 'Dupont', 'IMN')];
  const state = {
    values: {
      type: 'idref_ajouter_orcid', canal: 'correspondant_idref', priority: 'normale', researcher: filled ? researchers[0] : null,
      title: filled ? 'Ajouter l\'ORCID dans IdRef' : '', description: '', link: '', assignee: '',
    } as TaskFormValues,
    created: 0,
  };
  const deps = (): TaskFormSectionDeps => ({
    values: state.values,
    set: (v) => { state.values = v; },
    researchers,
    create: async () => { state.created += 1; },
  });
  return { state, deps };
}

export const orcid: AlignCandidate = {
  id: '0000-0002-1825-0097', url: '', fullName: 'Josiah Carberry', score: 'fort', matchedIds: ['idref'], evidence: ['IdRef in the profile'], ids: {},
};
const openalex = (id: string): AlignCandidate => ({ id, url: '', fullName: 'J. Carberry', score: 'moyen', details: ['Brown University'], ids: {} });
const idref = (ppn: string): IdrefCandidate => ({ ppn, fullName: 'Carberry, Josiah', job: 'Psychoceramics', affiliations: [{ ppn: '1', dates: '1990-', label: 'Brown University' }] });

export const rows: PersonAlignRow[] = [
  {
    id: 'G-12', uid: 'jcarberry', displayName: 'CARBERRY Josiah', labo: 'LS2N', group: 'personnel',
    sources: {
      orcid: { status: 'strong', fill: [{ candidate: orcid, proposals: [{ field: 'ORCID', label: 'ORCID', after: orcid.id }] }] },
      openalex: { status: 'ambiguous', existing: ['A5000000001'], ambiguous: { candidates: [openalex('A5000000002'), openalex('A5000000003')] } },
      idref: { status: 'ambiguous', ambiguous: { candidates: [idref('000000019'), idref('000000027')] } },
    },
  },
  { id: 'G-13', uid: 'mcurie', displayName: 'CURIE Marie', labo: 'IMN', group: 'personnel', sources: { hal: { status: 'conflict', conflicts: [{ reason: 'name', detail: 'Skłodowska' }] } } },
];

export function alignDeps(patch: Partial<UnifiedAlignAgentDeps> = {}): UnifiedAlignAgentDeps {
  const state = { filters: { lab: '', group: 'personnel', source: '', family: '', kind: '' } as AlignAgentFilters, rows: patch.rows ?? rows };
  return {
    filters: state.filters,
    applyFilters: vi.fn((f: AlignAgentFilters) => { state.filters = f; state.rows = rows.slice(0, 1); }),
    labs: ['LS2N', 'IMN'],
    sources: ['idref', 'orcid', 'hal', 'openalex', 'scopus'],
    rows: state.rows,
    counts: { strong: 1, ambiguous: 2, arbitrate: 0, conflicts: 1 },
    openCell: vi.fn(),
    openKey: null,
    apply: vi.fn(async () => 1),
    reject: vi.fn(async () => true),
    live: () => state,
    mode: 'search',
    setMode: vi.fn(),
    openStructures: vi.fn(),
    arbitrate: vi.fn(async () => 1),
    redirect: vi.fn(async () => 1),
    search: { estimate: vi.fn(async () => ALIGN_ESTIMATE), launch: vi.fn(), stop: vi.fn(async () => {}), progress: null, restricted: false },
    unsaved: false,
    ...patch,
  };
}

/** Estimate of « Search everywhere… » for the filtered scope: Scopus beyond its weekly budget at full size. */
const ALIGN_ESTIMATE: AlignEstimate = {
  mode: 'search',
  sources: {
    idref: { eligible: 40, pending: 12, unit: { requests: 3 } },
    orcid: { eligible: 40, pending: 0, unit: { requests: 2 } },
    hal: { eligible: 40, pending: 5, unit: { requests: 1 } },
    scopus: { eligible: 900, pending: 700, unit: { search: 1, author: 0.5 } },
  },
  scopus: { keys: 1, reserve1: 0.3, pools: { search: { available: 400, remaining: 1000, key: 1, reset: null, asOf: null } }, affordable: 400 },
};

/** Check mode: a name mismatch (Martin / Martins) and a replaced IdRef record. */
export const verifyRows: PersonAlignRow[] = [
  {
    id: 'G-21', uid: 'jmartin', displayName: 'MARTIN Jeanne', labo: 'LS2N', group: 'personnel',
    sources: {
      idref: {
        status: 'arbitrate', existing: ['000000035'],
        arbitrate: {
          id: 'G-21', uid: 'jmartin', displayName: 'MARTIN Jeanne', ppn: '000000035', suspect: false, grist: { orcid: '', idhal: '' },
          notice: { ppn: '000000035', fullName: 'Martins, Jeanne', orcid: '0000-0002-1825-0097' },
          proposals: [{ field: 'ORCID', label: 'ORCID', after: '0000-0002-1825-0097' }],
        },
      },
    },
  },
  {
    id: 'G-22', uid: 'pdupont', displayName: 'DUPONT Paul', labo: 'IMN', group: 'personnel',
    sources: {
      idref: {
        status: 'redirect', existing: ['000000043'],
        redirection: { id: 'G-22', uid: 'pdupont', displayName: 'DUPONT Paul', labo: 'IMN', ppn: '000000043', newPpn: '00000005X', nameMismatch: false, confirmedOld: false },
      },
    },
  },
];

/** The ABES export window, loaded: two rows to send. */
export const ABES_OPTIONS: AbesOptions = {
  confirmed_only: true, exclude_phd_students: true, exclude_no_research_duty: true, propose_notes: true,
  no_record_sheet: false, include_already_sent: false,
};
export const ABES_STATS = { in_scope: 40, with_idref: 30, rows_to_send: 2, conflicts: 1, record_not_reread: 0, already_sent: 5, structures_to_create: 0 };

export function abes(patch: Partial<AbesExportSectionDeps> = {}) {
  const state = { options: ABES_OPTIONS, downloads: [] as string[], preset: 0, marked: 0 };
  const deps: AbesExportSectionDeps = {
    options: ABES_OPTIONS,
    setOptions: (o) => { state.options = o; },
    applyPreset: () => { state.preset += 1; },
    stats: ABES_STATS,
    download: (format) => { state.downloads.push(format); },
    rowsToSend: () => ['Jeanne Martin', 'Paul Dupont'],
    markSent: async () => { state.marked += 1; return { marked: 2, tasksClosed: 1 }; },
    marked: null,
    ...patch,
  };
  return { state, section: buildAbesExportSection(deps) };
}

/** A matching of a reliable list of the LS2N: one confirmation, one end, one line to look at, one not found. */
export const reliableListDiff = {
  source: 'LS2N 2026-12', date: '2026-12-01', lab: 'LS2N',
  facts: [
    { researcherId: 'a', displayName: 'MARTIN Jeanne', matchedBy: 'email', listPresence: Presence.PRESENT, action: 'confirm' },
    { researcherId: 'b', displayName: 'DUPONT Paul', matchedBy: 'name', listPresence: Presence.PARTI, action: 'end' },
    { researcherId: 'c', displayName: 'LEROY Luc', matchedBy: 'uid', listPresence: Presence.PRESENT, action: 'none', issue: 'membership_ended' },
  ],
  ambiguous: [],
  unmatched: [{ raw: 'DURAND Ana,ana@example.org', name: 'DURAND Ana', email: 'ana@example.org' }],
} as unknown as ReliableListDiff;

/** The reliable list window, empty, whose matching gives reliableListDiff. */
export function reliableListDeps(): ReliableListSectionDeps {
  return {
    input: { raw: '', source: '', date: '2026-12-23', lab: '', defaultPresence: Presence.PRESENT },
    labs: ['LS2N', 'IMN'],
    lines: 0,
    diff: null,
    fill: (_input, analyse) => (analyse ? reliableListDiff : null),
  };
}

/** « To process » on the conflicts tab: the four tabs, with their counters. */
export function todoDeps(patch: Partial<TodoAgentDeps> = {}) {
  const state = { tab: (patch.current ?? 'conflits') as TodoTab };
  const deps = (): TodoAgentDeps => ({
    tabs: [
      { key: 'taches', label: 'Tâches', count: 12 }, { key: 'conflits', label: 'Conflits', count: 4 },
      { key: 'valeurs', label: 'Valeurs hors référentiel', count: 9 }, { key: 'fusions', label: 'Journal des fusions' },
    ],
    current: state.tab,
    open: (tab) => { state.tab = tab; },
    offReference: {
      records: 9, grades: [{ value: 'MCF HC', count: 5 }], teams: [{ lab: 'LS2N', label: 'Equipe X', count: 3 }],
      labsWithoutTeams: [{ lab: 'IMN', labels: 1, count: 1 }],
    },
    ...patch,
  });
  return { state, deps };
}

const mergeEntry = (id: number, Nom: string, patch: Partial<MergeLogEntry> = {}): MergeLogEntry => ({
  id, uid_dyna: Nom.toLowerCase().replace(/\W/g, ''), Nom, kept_rowid: 10 + id, dropped_rowid: 20 + id, auteur: 'admin',
  date: '2026-12-20T10:00:00Z', note: '', restaure: false, restored_rowid: null, ...patch,
});

/** The merge log: a merge, a deletion, a merge already restored. */
export function mergeLogDeps() {
  const restored: number[] = [];
  const entries = [
    mergeEntry(1, 'MARTIN Jeanne'), mergeEntry(2, 'DUPONT Paul', { deleted: true, kept_rowid: null }),
    mergeEntry(3, 'LEROY Luc', { restaure: true, restored_rowid: 33 }),
  ];
  return { restored, deps: (): MergeLogSectionDeps => ({ entries, restore: (e) => { restored.push(e.id); } }) };
}

const importConflict = (id: number, person: string, field: string, current: string, imported: string, family: ConflictFamily = 'RH'): ImportConflict => ({
  id, record: 100 + id, uid: `u${id}`, person, lab: 'LS2N', family, field, current, imported, remark: '', changedSinceImport: false,
});

/** The conflicts of the « Centrale » import: grades, a date of birth, an ORCID. The filters apply at once. */
export function importConflictsDeps() {
  const items = [
    importConflict(1, 'MARTIN Jeanne', 'Corps_grade', 'MCF', 'PR'),
    importConflict(2, 'DUPONT Paul', 'Corps_grade', 'MCF', 'MCF HC'),
    importConflict(3, 'MARTIN Jeanne', 'DATE_DE_NAISSANCE_JJ_MM_AAAA', '01/02/1980', '02/01/1980'),
    importConflict(4, 'LEROY Luc', 'ORCID', '', '0000-0002-1825-0097', 'Identifiant'),
  ];
  const state = { filters: { family: '', field: '', query: '' } as ImportConflictFilters, items, written: [] as ConflictDecision[][] };
  const rowsOf = (f: ImportConflictFilters) => state.items.filter((c) => (!f.family || c.family === f.family) && (!f.field || c.field === f.field)
    && (!f.query || `${c.person} ${c.lab}`.toLowerCase().includes(f.query.toLowerCase())));
  const deps = (): ImportConflictsSectionDeps => ({
    tables: [{ id: 'Arbitrage_Centrale', source: 'Centrale', open: state.items.length }],
    table: 'Arbitrage_Centrale',
    setTable: () => {},
    setFilters: (f) => { state.filters = f; },
    live: () => ({ filters: state.filters, items: state.items, rows: rowsOf(state.filters) }),
    resolve: async (decisions) => {
      state.written.push(decisions);
      const done = new Set(decisions.map((d) => d.id));
      state.items = state.items.filter((c) => !done.has(c.id));
    },
  });
  return { state, deps };
}

/** Source conflicts: a grade corrected by hand that the LDAP contradicts, a date of birth, an IdRef set aside, an import. */
export function sourceConflictsDeps() {
  const calls: unknown[][] = [];
  const base = { recordId: 1, uid: 'jmartin', labs: ['LS2N'], correctedBy: 'admin', correctedAt: '2026-11-02T10:00:00Z' };
  const items: FieldConflict[] = [
    { ...base, personId: 'p1', name: 'MARTIN Jeanne', field: 'corps_grade', value: 'MCF',
      conflicts: [{ source: 'ldap', value: 'PR', observedAt: '2026-12-01T00:00:00Z', kind: 'changed_since_manual' }] },
    { ...base, personId: 'p2', recordId: 2, uid: 'pdupont', name: 'DUPONT Paul', field: 'birth_date', value: '1980-02-01',
      conflicts: [{ source: 'hr_file', value: '1980-01-02', observedAt: '2026-12-01T00:00:00Z', kind: 'changed_since_manual' }] },
  ];
  const identifiers: IdentifierConflict[] = [{
    personId: 'p3', recordId: 3, uid: 'abernard', name: 'BERNARD Anne', labs: ['IMN'], scheme: 'idref', value: '000000019',
    kind: 'brought_again', rejectedBy: 'admin', rejectedAt: '2026-10-01T00:00:00Z', sources: [{ source: 'openalex', at: '2026-12-01T00:00:00Z' }],
  }];
  const imports: FieldImport[] = [
    { id: '7', source: 'hr_file', label: 'DRPI 2026-12', createdAt: '2026-12-08T09:00:00Z', createdBy: 'admin', values: 120, persons: 80, undoneAt: null, undoneBy: null },
  ];
  const deps = (): SourceConflictsSectionDeps => ({
    items, identifiers, imports,
    resolve: async (c, action, value) => { calls.push(['resolve', c.personId, action, value]); },
    settleIdentifier: async (c, action) => { calls.push(['identifier', c.personId, action]); },
    confirmUndo: (imp) => { calls.push(['undo', imp.id]); },
  });
  return { calls, deps };
}

/** The panel of a « memberships to qualify » task: two rows of the same person, LS2N (confirmed) and IMN. */
export function taskPanelDeps(patch: Partial<TaskPanelSectionDeps> = {}) {
  const calls: unknown[][] = [];
  const deps = (): TaskPanelSectionDeps => ({
    taskId: 5,
    qualifyRows: [
      { gristRowId: 11, name: 'MARTIN Jeanne', labo: 'IMN', confirmedOn: '' },
      { gristRowId: 12, name: 'MARTIN Jeanne', labo: 'LS2N', confirmedOn: '2026-10-01' },
    ],
    qualify: async (args) => { calls.push(['qualify', args]); },
    mergePairs: [],
    openMerge: (rowIds) => { calls.push(['merge', rowIds]); },
    uidSwitch: null,
    ...patch,
  });
  return { calls, deps };
}

/** Structures of the directory: an institution, a faculty, two labs and a team (fictitious codes). */
export function structureRecords(): Structure[] {
  const make = (id: number, acronym: string, officialName: string, level: StructureLevel, extra: Partial<Structure> = {}) => ({
    id: `S-${id}`, localId: String(id), acronym, officialName, level, type: '', status: StructureStatus.ACTIVE, supervisors: [],
    primaryMission: StructureMission.RECHERCHE, identifiers: {}, inclusions: [], participations: [], historyLinks: [], ...extra,
  }) as unknown as Structure;
  return [
    make(1000, 'NU', 'Nantes Université', StructureLevel.ETABLISSEMENT, { identifiers: { uai: '0441234A' } } as Partial<Structure>),
    make(1001, 'CNRS', 'Centre national de la recherche scientifique', StructureLevel.ETABLISSEMENT),
    make(1010, 'FST', 'Faculté des sciences et des techniques', StructureLevel.INTERMEDIAIRE),
    make(1100, 'LS2N', 'Laboratoire des sciences du numérique de Nantes', StructureLevel.ENTITE, {
      type: 'UMR', rnsrId: '201722446A', supervisors: ['Nantes Université', 'CNRS'], cluster: 'Sciences',
      inclusions: [{ refType: 'local', ref: '1010', supervision: '', startDate: '2017-01-01', endDate: '' }],
      participations: [{ refType: 'local', ref: '1000', supervision: 'main_supervision', startDate: '', endDate: '' }],
    }),
    make(1101, 'IMN', 'Institut des matériaux de Nantes Jean Rouxel', StructureLevel.ENTITE, {
      type: 'UMR', supervisors: ['Nantes Université', 'CNRS'], cluster: 'Sciences', status: StructureStatus.EN_FERMETURE,
    }),
    make(1200, 'DUKe', 'Data User Knowledge', StructureLevel.EQUIPE, { parentStructure: 'LS2N' }),
  ];
}

/** The list of the structures, filtered and sorted in memory as StructureList does. */
export function structureListDeps(patch: Partial<StructureListAgentDeps> = {}) {
  const calls: unknown[][] = [];
  const structures = structureRecords();
  const state = { filters: { search: '', level: 'ALL', status: 'ALL', supervisor: 'ALL', cluster: 'ALL' } as StructureFilters, view: 'list' as StructureView, page: 1 };
  const rows = () => structures.filter((x) => {
    const f = state.filters;
    const q = f.search.toLowerCase();
    return (!q || x.acronym.toLowerCase().includes(q) || x.officialName.toLowerCase().includes(q))
      && (f.level === 'ALL' || String(x.level) === f.level) && (f.status === 'ALL' || x.status === f.status)
      && (f.supervisor === 'ALL' || x.supervisors.includes(f.supervisor)) && (f.cluster === 'ALL' || x.cluster === f.cluster);
  });
  const deps = (): StructureListAgentDeps => ({
    view: state.view,
    setView: (view) => { state.view = view; calls.push(['view', view]); },
    filters: state.filters,
    applyFilters: (filters) => { state.filters = filters; calls.push(['filters', filters]); },
    live: () => ({ filters: state.filters, count: rows().length, rows: rows() }),
    supervisors: ['CNRS', 'Nantes Université'],
    clusters: ['Sciences', 'Santé'],
    sort: null,
    setSort: (sort) => { calls.push(['sort', sort]); },
    page: state.page,
    pages: 1,
    pageSize: 50,
    setPage: (page) => { state.page = page; calls.push(['page', page]); },
    exportList: (format) => { calls.push(['export', format]); },
    create: () => { calls.push(['create']); },
    ldapImport: () => { calls.push(['ldap']); },
    ...patch,
  });
  return { calls, deps, state };
}

/** The record of the LS2N (or a new structure), its form kept in memory. */
export function structureDetailDeps(opts: { isNew?: boolean; identifiersInForm?: boolean; tab?: StructureTab; changed?: boolean } = {}) {
  const calls: unknown[][] = [];
  const all = structureRecords();
  const loaded = opts.isNew
    ? ({ ...all[3], id: 'NEW-STRUCTURE', localId: '', acronym: '', officialName: '', type: '', rnsrId: '', level: StructureLevel.EQUIPE, inclusions: [], participations: [], identifiers: {} } as Structure)
    : all[3];
  const state = { structure: { ...loaded, ...(opts.changed ? { campus: 'Lombarderie' } : {}) } as Structure, tab: opts.tab ?? 'general' as StructureTab };
  const deps = (): StructureDetailAgentDeps => ({
    structure: state.structure,
    loaded,
    isNew: !!opts.isNew,
    allStructures: all,
    tab: state.tab,
    tabs: [
      { key: 'general', label: 'Identification' }, { key: 'identifiers', label: 'Identifiants et liens' },
      { key: 'classification', label: 'Missions et thématiques' }, { key: 'governance', label: 'Appartenances' },
      { key: 'lifecycle', label: 'Cycle de vie et filiation' },
    ],
    setTab: (tab) => { state.tab = tab; calls.push(['tab', tab]); },
    update: (field, value) => { state.structure = { ...state.structure, [field]: value }; },
    identifiersInForm: opts.identifiersInForm ?? !!opts.isNew,
    save: async () => { calls.push(['save']); return true; },
    openDashboard: opts.isNew ? undefined : () => { calls.push(['dashboard']); },
  });
  return { calls, deps, state };
}

/** The identifier list of the LS2N: an RNSR, two HAL structures (one primary), a ROR to check. */
export function structureIdentifiersDeps(patch: Partial<StructureIdentifiersSectionDeps> = {}) {
  const calls: unknown[][] = [];
  const item = (type: StructureIdentifier['type'], value: string, extra: Partial<StructureIdentifier> = {}) =>
    ({ type, value, url: '', status: 'confirmed', isPrimary: false, source: 'manual', checkedAt: null, checkResult: null, ...extra }) as unknown as StructureIdentifier;
  const deps = (): StructureIdentifiersSectionDeps => ({
    items: [
      item('rnsr', '201722446A'),
      item('hal_struct', '1088564', { isPrimary: true, source: 'hal' }),
      item('hal_struct', '491189'),
      item('ror', '04abcde12', { checkResult: { ok: false, exists: false } as never }),
    ],
    types: ['rnsr', 'ror', 'hal_struct', 'hal_collection', 'openalex', 'idref', 'wikidata', 'scopus_affil'],
    add: async (type, value, primary) => { calls.push(['add', type, value, primary]); },
    setPrimary: async (type, value) => { calls.push(['primary', type, value]); },
    prepareRemove: (type, value) => { calls.push(['remove', type, value]); },
    ...patch,
  });
  return { calls, deps };
}

const alignedId = (type: StructureIdentifier['type'], value: string, extra: Partial<StructureIdentifier> = {}) =>
  ({ type, value, url: '', status: 'confirmed', isPrimary: true, source: 'alignment', note: null, decidedBy: null, checkedAt: null, checkResult: null, ...extra }) as StructureIdentifier;
const structureCandidate = (candidateId: string, strength: StructureCandidateView['strength'], label: string, extra: Partial<StructureCandidateView['evidence']> = {}): StructureCandidateView => ({
  candidateId, strength, score: strength === 'strong' ? 0.92 : strength === 'conflict' ? 0.8 : 0.55, mode: 'search', seenAt: '2026-12-20',
  evidence: { label, acronym: null, city: 'Nantes', kind: null, unitLabel: null, tutelles: ['Nantes Université', 'CNRS'], worksCount: 1200, closed: false, url: '', paths: [], nameScore: 0.9, reasons: ['acronym', 'city'], ...extra },
});
const alignCell = (status: StructureAlignCell['status'], existing: StructureIdentifier[] = [], candidates: StructureCandidateView[] = []): StructureAlignCell =>
  ({ status, existing, candidates, searchedAt: '2026-12-20' });

/** The « Structures » tab of the alignment: LS2N (a strong ROR, two strong OpenAlex institutions, a HAL collection to
 *  review), IMN (its RNSR contradicted, two ROR records), CREN (nothing to do: hidden without a search). */
const structureAlignRows: StructureAlignRow[] = [
  { id: 'S-1', structureId: 1, acronym: 'LS2N', name: 'Laboratoire des Sciences du Numérique de Nantes', level: 'lab', parentAcronym: null, cluster: 'Sciences', cells: {
    rnsr: alignCell('present', [alignedId('rnsr', '201722446A')]),
    ror: alignCell('strong', [], [structureCandidate('04abcde12', 'strong', 'Laboratoire des Sciences du Numérique de Nantes', { acronym: 'LS2N', unitLabel: 'UMR 6004' })]),
    hal_collection: alignCell('arbitrate', [], [structureCandidate('LS2N-IMT', 'medium', 'LS2N – IMT Atlantique', { reasons: ['acronym', 'team_collection'] })]),
    openalex: alignCell('strong', [], [structureCandidate('I4210117005', 'strong', 'Laboratoire des Sciences du Numérique de Nantes'), structureCandidate('I4210088776', 'strong', 'LS2N (Centrale Nantes)')]),
    wikidata: alignCell('none'),
  } },
  { id: 'S-2', structureId: 2, acronym: 'IMN', name: 'Institut des Matériaux de Nantes Jean Rouxel', level: 'lab', parentAcronym: null, cluster: 'Sciences', cells: {
    rnsr: alignCell('conflict', [alignedId('rnsr', '199812345X', { checkResult: { ok: false, closed: true } })], [structureCandidate('200012345Y', 'conflict', 'Institut des Matériaux de Nantes Jean Rouxel', { conflictWith: '199812345X', unitLabel: 'UMR 6502' })]),
    ror: alignCell('ambiguous', [], [structureCandidate('05abcde34', 'strong', 'Institut des Matériaux Jean Rouxel'), structureCandidate('06abcde56', 'strong', 'Institut des Matériaux de Nantes')]),
    hal_collection: alignCell('present', [alignedId('hal_collection', 'IMN')]),
    openalex: alignCell('present', [alignedId('openalex', 'I4210092408'), alignedId('openalex', 'I4210092409', { isPrimary: false })]),
    wikidata: alignCell('absent'),
  } },
  { id: 'S-3', structureId: 3, acronym: 'CREN', name: 'Centre de Recherche en Éducation de Nantes', level: 'lab', parentAcronym: null, cluster: 'SHS', cells: {
    rnsr: alignCell('present', [alignedId('rnsr', '200815500K')]),
    ror: alignCell('absent'),
    hal_collection: alignCell('present', [alignedId('hal_collection', 'CREN')]),
    openalex: alignCell('absent'),
    wikidata: alignCell('absent'),
  } },
];

const shownStructureRows = (f: StructureAlignFilters) => structureAlignRows.filter((r) => {
  const q = f.query.trim().toLowerCase();
  if (q) return `${r.acronym} ${r.name}`.toLowerCase().includes(q);
  return (f.type ? [f.type] : Object.keys(r.cells) as StructureIdentifier['type'][]).some((ty) => (f.kind ? r.cells[ty]?.status === f.kind : isActionable(r.cells[ty])));
});

/** The tab with every right; `running` while a search runs. */
export function structureAlignDeps(opts: { running?: boolean } = {}, patch: Partial<StructureAlignAgentDeps> = {}) {
  const calls: unknown[][] = [];
  const state = { filters: { query: '', kind: '', type: '' } as StructureAlignFilters, openKey: null as string | null };
  const deps = (): StructureAlignAgentDeps => ({
    types: ['rnsr', 'ror', 'hal_collection', 'openalex', 'wikidata'],
    rows: shownStructureRows(state.filters),
    allRows: structureAlignRows,
    filters: state.filters,
    applyFilters: (f) => { state.filters = f; },
    live: () => ({ filters: state.filters, rows: shownStructureRows(state.filters) }),
    openCell: (key) => { state.openKey = key; },
    openKey: state.openKey,
    accept: async (items) => { calls.push(['accept', items]); return items.length; },
    reject: async (row, type, candidateId, note) => { calls.push(['reject', row.acronym, type, candidateId, note]); },
    add: async (row, type, value) => { calls.push(['add', row.acronym, type, value]); },
    setPrimary: async (row, type, value) => { calls.push(['primary', row.acronym, type, value]); },
    prepareRemove: (row, type, value) => { calls.push(['remove', row.acronym, type, value]); },
    run: async (params) => { calls.push(['run', params]); },
    stop: () => { calls.push(['stop']); },
    progress: opts.running ? { running: true, done: 4, total: 30 } : null,
    openPeople: () => { calls.push(['people']); },
    ...patch,
  });
  return { calls, state, deps };
}

/** The dashboard build bar of a tenant: 2 labs of 3 ready, never built. */
export function dashboardBuildDeps(patch: Partial<DashboardBuildSectionDeps> = {}) {
  const calls: string[] = [];
  const deps: DashboardBuildSectionDeps = { ready: 2, total: 3, status: null, start: async () => { calls.push('start'); }, stop: async () => { calls.push('stop'); }, ...patch };
  return { calls, deps };
}

const ldapCandidates: LdapCandidatesDiff = {
  generatedAt: '2026-12-20T03:00:00Z',
  proposals: [
    { gristRowId: 101, nom: 'Martin', prenom: 'Jeanne', email: 'jeanne.martin@example.org', labo: 'LS2N', matchedBy: 'email',
      ldap: { uid: 'martin-j', displayName: 'Jeanne Martin', etat: 'N', categorie: 'TITULAIRE', empCorps: '300', birthDate: '1980-01-01' } },
    { gristRowId: 102, nom: 'Durand', prenom: 'Paul', email: '', labo: 'LS2N', matchedBy: 'name',
      ldap: { uid: 'durand-p', displayName: 'Paul Durand', etat: 'N', categorie: 'CONTRACTUEL' } },
    { gristRowId: 103, nom: 'Leroy', prenom: 'Anne', email: 'anne.leroy@example.org', labo: 'IMN', matchedBy: 'email',
      ldap: { uid: 'leroy-a', displayName: 'Anne Leroy', etat: 'N', categorie: 'TITULAIRE' }, duplicateOf: { gristRowId: 203, name: 'LEROY Anne', labo: 'IMN' } },
    { gristRowId: 104, nom: 'Petit', prenom: 'Luc', email: 'luc.petit@example.org', labo: 'CREN', matchedBy: 'email',
      ldap: { uid: 'petit-l', displayName: 'Luc Petit', etat: 'N', categorie: 'TITULAIRE' }, duplicateOf: { gristRowId: 204, name: 'PETIT Luc', labo: 'LS2N' } },
    { gristRowId: 106, nom: 'Simon', prenom: 'Hugo', email: 'hugo.simon@example.org', labo: 'IMN', matchedBy: 'email',
      ldap: { uid: 'simon-h', displayName: 'Hugo Simon', etat: 'N', categorie: 'DOCTORANT' } },
  ],
  ambiguous: [
    { gristRowId: 105, nom: 'Bernard', prenom: 'Claire', email: '', labo: 'LS2N', candidates: [
      { uid: 'bernard-c', displayName: 'Claire Bernard', etat: 'N', categorie: 'TITULAIRE', empCorps: '300' },
      { uid: 'bernard-c2', displayName: 'Claire Bernard', etat: 'D', categorie: 'DOCTORANT' },
    ] },
  ],
  alreadyLinked: 0,
  uidTaken: {},
};

const ldapUpdates = {
  generatedAt: '2026-12-20T03:00:00Z',
  stats: { ldapTotal: 93000, gristTotal: 3000, aMettreAJour: 3, doublonsUid: 0, orphelins: 1, ldapWithoutRecord: 2 },
  aMettreAJour: [
    { id: 'G-201', uid: 'moreau-s', displayName: 'MOREAU Sophie', changes: [
      { field: 'Corps_grade', label: 'Grade', before: 'MCF', after: 'PR' },
      { field: 'DATE_DE_NAISSANCE_JJ_MM_AAAA', label: 'Date naissance', before: '', after: '12/03/1975' },
    ] },
    { id: 'G-202', uid: 'girard-t', displayName: 'GIRARD Thomas', changes: [{ field: 'statut_dyna', label: 'Statut (dynaEtat)', before: 'NORMAL', after: 'DEPART' }] },
    { id: 'G-203', uid: 'roux-m', displayName: 'ROUX Marc', changes: [{ field: HR_ID_COLUMN, label: 'N° agent', before: '12345', after: '67890' }], hrIdConflict: true },
  ],
  doublonsUid: [],
  orphelins: [{ id: 'G-210', uid: 'faure-x', displayName: 'FAURE Xavier' }],
  ldapWithoutRecord: ['nguyen-l', 'garcia-r'],
} as unknown as LdapDiff;

/** The LDAP alignment page with every right, on a tab. */
export function ldapAlignDeps(mode: LdapAlignMode = 'search', patch: Partial<LdapAlignAgentDeps> = {}) {
  const calls: unknown[][] = [];
  const state = { mode };
  const deps = (): LdapAlignAgentDeps => ({
    mode: state.mode,
    setMode: (m) => { state.mode = m; },
    candidates: ldapCandidates,
    candidatesRunning: false,
    updates: ldapUpdates,
    syncRunning: false,
    link: async (entries) => { calls.push(['link', entries.map((e) => [e.gristRowId, e.ldap.uid])]); return { updated: entries.length, skipped: 0 }; },
    merge: (rowIds) => { calls.push(['merge', rowIds]); },
    update: async (ids) => { calls.push(['update', ids]); return ids.length; },
    runCandidates: () => { calls.push(['candidates']); },
    runSync: () => { calls.push(['sync']); },
    ...patch,
  });
  return { calls, state, deps };
}

const ldapArrival = (uid: string, lastName: string, firstName: string, categorie: string, labs: string[], createdAt: string, upcoming = false): LdapArrival => ({
  uid, lastName, firstName, email: `${uid}@example.org`, etat: upcoming ? 'A' : 'N', categorie, empCorps: '', dateFin: '', affectationCodes: [],
  affectationPrincipale: '', affectationPrincipaleLabel: labs[0] ?? '', createdAt, account: null, labs, upcoming,
});
const ldapArrivals: LdapArrival[] = [
  ldapArrival('nguyen-l', 'Nguyen', 'Linh', 'CONTRACTUEL', ['LS2N'], '2026-12-01'),
  ldapArrival('fabre-e', 'Fabre', 'Emma', 'TITULAIRE', ['IMN'], '2026-11-20', true),
  ldapArrival('garcia-r', 'Garcia', 'Rosa', 'BIATSS', [], '2026-12-03'),
];
const ldapDepartures: LdapDeparture[] = [{
  person: { ...ldapArrival('girard-t', 'Girard', 'Thomas', 'TITULAIRE', [], '2010-09-01'), account: { state: 'S', subState: '', start: '2026-11-30', end: '' } },
  researcher: { ...person('Thomas', 'Girard', 'LS2N'), uid: 'girard-t' } as Researcher,
  since: '2026-11-30',
}];

/** The « Arrivals and departures » tab, every right; the LDAP search answers at once. */
export function ldapMovesDeps(patch: Partial<LdapMovesSectionDeps> = {}) {
  const calls: unknown[][] = [];
  const state = { filters: { since: '2026-11-01', view: 'arrivals', hidden: [], labOnly: false } as LdapMovesFilters };
  const shown = () => ldapArrivals.filter((a) => !state.filters.hidden.includes(a.categorie) && (!state.filters.labOnly || a.labs.length));
  const deps = (): LdapMovesSectionDeps => ({
    filters: state.filters,
    applyFilters: (f) => { state.filters = f; },
    categories: [...new Set(ldapArrivals.map((a) => a.categorie))],
    loading: false,
    arrivals: shown(),
    departures: ldapDepartures,
    live: () => ({ filters: state.filters, loadedSince: state.filters.since, error: '', arrivals: shown(), departures: ldapDepartures }),
    markDeparted: async (d) => { calls.push(['departed', d.person.uid]); },
    attachLabsOf: (a) => a.labs,
    teamsOf: (lab) => (lab === 'LS2N' ? ['DUKe', 'TALN'] : []),
    attach: async (a, lab, completion) => { calls.push(['attach', a.uid, lab, completion]); },
    create: (uid) => { calls.push(['create', uid]); },
    ...patch,
  });
  return { calls, state, deps };
}

const followLab = (lab: string, name: string, roles: FollowUpLabSummary['roles'], actions: FollowUpLabSummary['actions'], notConfirmed: number): FollowUpLabSummary => ({
  lab, name, roles, actions, memberships: { current: 60, notConfirmed, toReconfirm: 2, recentNotConfirmed: 1 },
  settled: { tasks: 3, tasksAuto: 1, alignment: 2, confirmations: 0 },
}) as FollowUpLabSummary;
const followLabs = [
  followLab('LS2N', 'Laboratoire des sciences du numérique de Nantes', ['management', 'identifiers'], { departures: 4, new_arrivals: 2, proposed: 5 }, 12),
  followLab('IMN', 'Institut des matériaux de Nantes', ['management'], { departures: 1, records: 3 }, 4),
];

/** « My follow-up » of a correspondent of two labs; the arrivals from LDAP are not counted. */
export function followUpDeps(lab: string | null = null, patch: Partial<FollowUpAgentDeps> = {}) {
  const calls: unknown[][] = [];
  const state = { lab };
  const deps = (): FollowUpAgentDeps => ({
    labs: followLabs,
    lab: state.lab,
    setLab: (l) => { state.lab = l; },
    cardsOf: (l) => cardsOf({ arrivalsAt: null, alignmentAt: '2026-12-20T03:00:00Z' }, l ? followLabs.filter((x) => x.lab === l) : followLabs).flatMap((b) => b.cards),
    openerOf: (family) => (l) => { calls.push(['open', family, l]); },
    settled: 12,
    reload: async () => { calls.push(['reload']); },
    live: () => ({ lab: state.lab }),
    ...patch,
  });
  return { calls, state, deps };
}

/** The quality indicators of LS2N, every field to complete. */
export function qualityDeps(patch: Partial<QualitySectionDeps> = {}) {
  const calls: UnknownField[] = [];
  const rows: QualitySectionDeps['rows'] = [
    { indicator: 'membership_type', filled: 40, total: 60, missing: 20, proposed: 3 },
    { indicator: 'arrival_date', filled: 50, total: 60, missing: 10, proposed: 1 },
    { indicator: 'team', filled: 60, total: 60, missing: 0, proposed: 0 },
  ];
  const deps: QualitySectionDeps = {
    lab: 'LS2N', rows, completable: ['membership_type', 'arrival_date', 'team'], open: (f) => { calls.push(f); }, live: () => ({ rows, error: '' }), ...patch,
  };
  return { calls, deps };
}

const unconfirmed = (membershipId: number, name: string, confirmedOn: string | null = null): UnconfirmedItem => ({
  membershipId, personId: `G-${membershipId}`, name, startDate: '2020-09', membershipType: 'stat_mmb', team: 'DUKe', employmentType: 'TITULAIRE', confirmedOn, confirmedSource: '',
});

/** « Confirm my list » of LS2N: three people never confirmed (pages of two), one to confirm again. */
export function confirmListDeps(patch: Partial<ConfirmListSectionDeps> = {}) {
  const calls: unknown[][] = [];
  const state = { view: 'never' as ConfirmListSectionDeps['view'], page: 0 };
  const items = [unconfirmed(11, 'MARTIN Jeanne'), unconfirmed(12, 'DUPONT Paul'), unconfirmed(13, 'DUPONT Marie'), unconfirmed(14, 'LEROY Luc', '2025-01-10')];
  const deps = (): ConfirmListSectionDeps => ({
    lab: 'LS2N', items, view: state.view, page: state.page, pageSize: 2, busy: false,
    show: (view, page) => { Object.assign(state, { view, page }); },
    confirm: async (list) => { calls.push(['confirm', list.map((x) => x.membershipId)]); return list.length; },
    depart: async (x, date) => { calls.push(['depart', x.membershipId, date]); },
    live: () => ({ items, error: '' }),
    ...patch,
  });
  return { calls, state, deps };
}

const missingValue = (membershipId: number, name: string, proposal: string | null, employmentType = 'TITULAIRE'): MissingItem => ({
  membershipId, personId: `G-${membershipId}`, name, startDate: '', membershipType: '', team: '', employmentType, proposal,
});

/** « Complete » an indicator of LS2N; `proposals` replaces the groups of the membership type. */
export function qualityCampaignDeps(field: UnknownField = 'membership_type', patch: Partial<QualityCampaignSectionDeps> = {}) {
  const calls: unknown[][] = [];
  const state = { page: 0 };
  const group = (g: ProposalSummary['group'], value: string, people: [number, string][]): ProposalSummary => ({
    group: g, value, count: people.length, items: people.map(([membershipId, name]) => ({ membershipId, personId: `G-${membershipId}`, name, value })),
  });
  const missing = [
    missingValue(21, 'NGUYEN Linh', field === 'membership_type' ? 'stat_mmb' : null), missingValue(22, 'GARCIA Rosa', field === 'membership_type' ? 'stat_mmb' : null),
    missingValue(23, 'FABRE Emma', null, 'CONTRACTUEL'),
  ];
  const deps = (): QualityCampaignSectionDeps => ({
    lab: 'LS2N', field, teams: ['DUKe', 'TALN'],
    proposals: field === 'membership_type' ? [group('tenured', 'stat_mmb', [[21, 'NGUYEN Linh'], [22, 'GARCIA Rosa']])] : [],
    groupLabel: (g) => `group ${g}`,
    missing, page: state.page, pageSize: 8, busy: false,
    setPage: (page) => { state.page = page; },
    confirmGroup: async (g, ids) => { calls.push(['group', g.group, ids]); return { updated: ids.length, skipped: 0 }; },
    complete: async (entries) => { calls.push(['complete', entries.map((e) => [e.item.membershipId, e.completion])]); return { saved: entries.length, failed: [] }; },
    live: () => ({ missing, error: '' }),
    ...patch,
  });
  return { calls, state, deps };
}
