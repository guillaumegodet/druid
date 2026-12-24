// Fake dependencies of the Administration tabs connected to the assistant, shared by their tests (adminAgents.test.ts)
// and by the bench (pageChatBench.test.ts). A form or a list takes effect at once, like the screen after a render.
import type { AdminAgentDeps, InstitutionDraft, InstitutionsSectionDeps, SourceOrderSectionDeps } from '../../../components/admin/adminAgent';
import type { CallEditorSectionDeps, ManualCallsSectionDeps, ProgrammesSectionDeps } from '../../../components/admin/callsAdminAgent';
import { emptyCallForm, type CallForm } from '../../../components/admin/callForm';
import type { ApiKeysSectionDeps, DataLifecycleSectionDeps, EstablishmentSectionDeps } from '../../../components/admin/establishmentAgent';
import type { MediaSourcesSectionDeps } from '../../../components/dashboard/mediaSourcesAgent';
import type { EtlConsoleSectionDeps, StaffSectionDeps } from '../../../components/etl/etlConsoleAgent';
import { EMPTY_FORM, type EtlForm } from '../../../components/etl/etlForm';
import type { LabFollowersSectionDeps, RightsSectionDeps } from '../../../components/rights/rightsAgent';
import type { Researcher } from '../../../types';
import type { AdminTab } from '../../auth';
import type { FunderView, ManualCallView, ManualProgrammeView } from '../../calls/manual';
import type { ProgrammeAdminView } from '../../calls/pg';
import type { LabFollowerRow } from '../../labFollowers';

/** Writes and dialogs asked for, in order. */
export type Calls = unknown[][];

const TAB_LABELS: [AdminTab, string][] = [
  ['console', 'Console ETL'], ['rights', 'Droits d\'accès'], ['media', 'Sources médias'], ['institutions', 'Établissements'],
  ['calls', 'Appels à projets'], ['sources', 'Sources des fiches'],
];

export function adminDeps(tab: AdminTab = 'console', over: Partial<AdminAgentDeps> = {}) {
  const calls: Calls = [];
  const state = { tab };
  const deps = (): AdminAgentDeps => ({
    tab: state.tab,
    tabs: TAB_LABELS.map(([key, label]) => ({ key, label })),
    setTab: (key) => { state.tab = key; },
    ready: async (key) => { calls.push(['ready', key]); },
    sovisu: {
      running: false, last: { structures: '2026-12-20T05:00:00Z', people: '2026-12-20T05:00:00Z' }, records: 5800,
      run: async () => { calls.push(['sovisu']); return { structures: 210, people: 4100, skipped: 1700 }; },
    },
    ...over,
  });
  return { calls, state, deps };
}

export function institutionsDeps(over: Partial<InstitutionsSectionDeps> = {}) {
  const calls: Calls = [];
  const empty: InstitutionDraft = { name: '', label: '', uai: '', ror: '', idref: '' };
  const state = { query: '', editing: null as number | null, draft: empty };
  const deps = (): InstitutionsSectionDeps => ({
    items: [
      { id: 1, name: 'NANTES U', label: 'Nantes Université', uai: '0442953W', ror: '03gnr7b55', idref: '241425531' },
      { id: 2, name: 'CNRS', label: 'CNRS', uai: '', ror: '02feahw73', idref: '' },
      { id: 3, name: 'CHU NANTES', label: 'Centre hospitalier universitaire de Nantes', uai: '', ror: '', idref: '' },
    ],
    recordsOf: (name) => (name === 'CNRS' ? 420 : 3),
    query: state.query,
    setQuery: (text) => { state.query = text; },
    editing: state.editing,
    draft: state.draft,
    fill: (id, draft) => { state.editing = id; state.draft = draft; },
    save: async () => { calls.push(['save', state.editing, state.draft]); },
    ...over,
  });
  return { calls, state, deps };
}

const SOURCE_NAMES: Record<string, string> = { ldap: 'LDAP', hr: 'Export RH', import: 'Import de site' };
export function sourceOrderDeps() {
  const calls: Calls = [];
  const drafts: Record<string, string[]> = { grade: ['ldap', 'hr'], birth_date: ['hr', 'ldap'] };
  const deps = (): SourceOrderSectionDeps => ({
    fields: [
      { code: 'grade', label: 'Grade', draft: drafts.grade, saved: ['ldap', 'hr'], unranked: ['import'] },
      { code: 'birth_date', label: 'Date de naissance', draft: drafts.birth_date, saved: ['hr', 'ldap'], unranked: [] },
    ],
    sourceName: (code) => SOURCE_NAMES[code],
    prepare: async (field, order) => {
      drafts[field] = order;
      calls.push(['prepare', field, order]);
      return { persons: 3000, changed: 12, examples: [{ name: 'Jeanne Martin', before: '1980-03-03', after: '1981-03-03' }] };
    },
    show: (field, order) => { drafts[field] = order; },
    applyProfile: (profile) => { calls.push(['profile', profile]); },
    exportJson: () => { calls.push(['export']); },
  });
  return { calls, drafts, deps };
}

const LS2N: EtlForm = {
  ...EMPTY_FORM, name: 'Laboratoire des sciences du numérique de Nantes', acronym: 'LS2N', openalex_id: 'I4210117005', year_from: 2020, year_to: 2026,
  etpr: 180.5, mailto: 'contact@example.org', hal_collection: 'LS2N', directory_labo_acronyme: 'LS2N', druid_tabs_hidden: ['apc'],
};
export function etlDeps(over: Partial<EtlConsoleSectionDeps> = {}) {
  const calls: Calls = [];
  const state = { selected: 'ls2n' as string | null, form: LS2N, dirty: false };
  const deps = (): EtlConsoleSectionDeps => ({
    structures: [
      { slug: 'ls2n', acronym: 'LS2N', name: LS2N.name }, { slug: 'imn', acronym: 'IMN', name: 'Institut des matériaux' },
      { slug: 'lemna', acronym: 'LEMNA', name: 'Laboratoire d\'économie et de management' },
    ],
    selected: state.selected,
    form: state.form,
    saved: state.selected === 'ls2n' ? LS2N : EMPTY_FORM,
    dirty: state.dirty,
    busy: false, running: false, otherJob: null,
    meta: { druidTabs: [{ key: 'apc', label: 'APC' }, { key: 'patents', label: 'Brevets' }, { key: 'network', label: 'Réseau' }], teamLabels: ['équipe', 'axe', 'thème'] },
    state: 'done', warnings: 0, dashboardAt: '2026-12-18T04:00:00Z',
    select: async (slug) => { calls.push(['select', slug]); state.selected = slug; state.form = slug === 'ls2n' ? LS2N : { ...EMPTY_FORM, acronym: slug?.toUpperCase() ?? '' }; },
    apply: (patch) => { state.form = { ...state.form, ...patch }; state.dirty = true; },
    save: async () => { calls.push(['save', state.form.acronym]); return 'ls2n'; },
    generate: async (bso) => { calls.push(['generate', state.form.acronym, bso]); },
    openDashboard: () => { calls.push(['dashboard']); },
    ...over,
  });
  return { calls, state, deps };
}
export function staffDeps(over: Partial<StaffSectionDeps> = {}): StaffSectionDeps {
  return { lab: 'LS2N', disabled: false, count: 312, updatedAt: '2026-12-18T04:00:00Z', sync: async () => ({ count: 315, stats: { total_labo: 340 } }), ...over };
}

export function rightsDeps(): RightsSectionDeps {
  return {
    tab: 'followUp', tabs: [{ key: 'users', label: 'Utilisateurs' }, { key: 'groups', label: 'Groupes Keycloak' }, { key: 'roles', label: 'Rôles' }, { key: 'followUp', label: 'Suivi des labos' }],
    setTab: () => {}, users: 42,
  };
}

const person = (id: string, uid: string | undefined, firstName: string, lastName: string, lab: string) =>
  ({ id, uid, firstName, lastName, groups: [], affiliations: [{ structureName: lab, isPrimary: true }] }) as unknown as Researcher;
export function labFollowersDeps() {
  const calls: Calls = [];
  const follower = (username: string, personName: string | null, structureId: number, lab: string, role: LabFollowerRow['role']): LabFollowerRow =>
    ({ username, personName, structureId, lab, labName: null, role, addedBy: 'admin-x', addedAt: '2026-12-01T00:00:00Z' });
  const followers = [
    follower('martin-j', 'Jeanne Martin', 1, 'LS2N', 'management'), follower('martin-j', 'Jeanne Martin', 1, 'LS2N', 'identifiers'),
    follower('leroy-l', 'Luc Leroy', 2, 'IMN', 'management'), follower('ext-42', null, 2, 'IMN', 'identifiers'),
  ];
  const lab = (structureId: number, acronym: string) => ({
    structureId, lab: acronym, name: null, members: 50,
    followers: {
      management: followers.filter((f) => f.structureId === structureId && f.role === 'management').map((f) => f.username),
      identifiers: followers.filter((f) => f.structureId === structureId && f.role === 'identifiers').map((f) => f.username),
    },
  });
  const state = { view: 'labs' as 'labs' | 'people', only: false };
  const deps = (): LabFollowersSectionDeps => ({
    followers, labs: [lab(1, 'LS2N'), lab(2, 'IMN'), lab(3, 'CREN')], withoutFollower: ['CREN'],
    researchers: [
      person('1', 'durand-a', 'Ana', 'Durand', 'CREN'), person('2', undefined, 'Paul', 'Dupont', 'IMN'),
      person('3', 'bernard-c', 'Claire', 'Bernard', 'LS2N'), person('4', 'bernard-a', 'Anne', 'Bernard', 'IMN'),
    ],
    roles: [{ key: 'management', label: 'Gestion' }, { key: 'identifiers', label: 'Identifiants' }],
    view: state.view, onlyUnfollowed: state.only,
    show: (view, only) => { state.view = view; state.only = only; },
    add: async (naming) => { calls.push(['add', naming]); },
    confirmRemove: (f) => { calls.push(['confirmRemove', f.username, f.lab, f.role]); },
  });
  return { calls, state, deps };
}

export function mediaDeps() {
  const calls: Calls = [];
  const state = {
    feed: { name: '', url: '', media_type: 'presse', structure: '', institution: false, require_match: true },
    mention: { url: '', title: '', media_name: '', media_type: 'presse', published_at: '', excerpt: '', structures: '', institution: false },
  };
  const deps = (): MediaSourcesSectionDeps => ({
    sources: [
      { id: 's1', name: 'Ouest-France Nantes', type: 'Presse', scope: 'Générique', builtIn: true, health: 'ok' },
      { id: 's2', name: 'Blog du CAPHI', type: 'Blog', scope: 'CAPHI', builtIn: false, health: 'down' },
    ],
    types: ['presse', 'video', 'radio', 'blog'],
    feed: state.feed, setFeed: (f) => { state.feed = f; }, addFeed: async () => { calls.push(['addFeed', state.feed]); },
    mention: state.mention, setMention: (m) => { state.mention = m; }, publishMention: async () => { calls.push(['publish', state.mention]); },
    confirmDelete: (id) => { calls.push(['confirmDelete', id]); },
  });
  return { calls, state, deps };
}

export function programmesDeps() {
  const calls: Calls = [];
  const programme = (programmeId: string, name: string, funderName: string, active: boolean) =>
    ({ programmeId, name, funderId: funderName.toLowerCase(), funderName, active, calls: 12, openCalls: 4, matches: 30, source: 'anr' }) as unknown as ProgrammeAdminView;
  const deps: ProgrammesSectionDeps = {
    programmes: [programme('anr-aapg', 'Appel à projets générique', 'ANR', true), programme('anr-jcjc', 'JCJC', 'ANR', false), programme('erc-stg', 'Starting Grants', 'ERC', true)],
    setActive: async (p, active) => { calls.push(['active', p.programmeId, active]); },
  };
  return { calls, deps };
}

const FUNDERS = [{ funderId: 'region-pdl', name: 'Région Pays de la Loire', category: 'Région' }, { funderId: 'fondation-x', name: 'Fondation X', category: 'Autre' }] as unknown as FunderView[];
const MANUAL_PROGRAMMES = [
  { programmeId: 'etoiles', name: 'Étoiles montantes', funderId: 'region-pdl', funderName: 'Région Pays de la Loire', active: true },
] as unknown as ManualProgrammeView[];
export function manualCallsDeps() {
  const calls: Calls = [];
  const state = { filter: 'to_validate' as ManualCallsSectionDeps['filter'] };
  const call = (callId: string, title: string, reviewStatus: ManualCallView['reviewStatus'], matches: number) =>
    ({ callId, title, reviewStatus, matches, programmeName: 'Étoiles montantes', deadlines: ['2027-03-15'], addedBy: 'admin-x' }) as unknown as ManualCallView;
  const list = [call('m-1', 'Étoiles montantes 2027', 'to_validate', 0), call('m-2', 'Trajectoire nationale 2027', 'validated', 14), call('m-3', 'Bourses de mobilité', 'rejected', 0)];
  const deps = (): ManualCallsSectionDeps => ({
    calls: list, filter: state.filter, setFilter: (f) => { state.filter = f; },
    openEditor: (c) => { calls.push(['editor', c?.callId ?? null]); },
    review: async (c, status) => { calls.push(['review', c.callId, status]); },
    confirmDelete: (id) => { calls.push(['confirmDelete', id]); },
    openCatalogue: () => { calls.push(['catalogue']); },
  });
  return { calls, state, deps };
}
export function callEditorDeps(form: Partial<CallForm> | null = null, over: Partial<CallEditorSectionDeps> = {}) {
  const calls: Calls = [];
  const state = { form: form && { ...emptyCallForm(), ...form } };
  const deps = (): CallEditorSectionDeps => ({
    form: state.form, initial: emptyCallForm(), setForm: (f) => { state.form = f; },
    funders: FUNDERS, programmes: MANUAL_PROGRAMMES, duplicates: [], busy: false,
    read: async (url) => { calls.push(['read', url]); state.form = { ...emptyCallForm(), title: 'Appel lu', url }; return state.form; },
    save: async (validate) => { calls.push(['save', state.form, validate]); },
    close: () => { calls.push(['close']); },
    ...over,
  });
  return { calls, state, deps };
}

export function establishmentDeps(over: Partial<EstablishmentSectionDeps> = {}) {
  const calls: Calls = [];
  const deps: EstablishmentSectionDeps = {
    owner: true, me: 'claire.owner@example.org', plan: 'Équipe', status: 'active', seats: { used: 3, allowed: 5 },
    members: [
      { id: 'u1', email: 'claire.owner@example.org', role: 'owner', labScope: [], pending: false },
      { id: 'u2', email: 'paul.reader@example.org', role: 'viewer', labScope: [], pending: true },
      { id: 'u3', email: 'lea.lab@example.org', role: 'lab', labScope: ['LS2N'], pending: false },
    ],
    requests: [{ id: 'r1', email: 'marie.new@example.org', createdAt: '2026-12-20T08:00:00Z' }],
    mailDomains: ['univ-exemple.fr'],
    roleLabel: { owner: 'Propriétaire', admin: 'Administrateur', viewer: 'Lecteur', lab: 'Compte labo' },
    invite: async (...args) => { calls.push(['invite', ...args]); return { sent: false }; },
    setRole: async (...args) => { calls.push(['role', ...args]); },
    resend: async (id) => { calls.push(['resend', id]); return { sent: true }; },
    acceptRequest: async (id) => { calls.push(['accept', id]); return { sent: true }; },
    dismissRequest: async (id) => { calls.push(['dismiss', id]); },
    setMailDomains: async (d) => { calls.push(['domains', d]); },
    confirmRemove: (id) => { calls.push(['confirmRemove', id]); },
    ...over,
  };
  return { calls, deps };
}
export function apiKeysDeps() {
  const calls: Calls = [];
  const deps: ApiKeysSectionDeps = {
    canWrite: true, groups: { llm: { configured: true, lastTest: 'ok' }, scopus: { configured: false, lastTest: null } },
    model: { apiBase: 'https://llm.example.org/v1', model: 'small' }, setModel: (m) => { calls.push(['model', m]); },
    test: async (g) => { calls.push(['test', g]); return 'ok'; }, confirmRemove: (g) => { calls.push(['confirmRemove', g]); },
  };
  return { calls, deps };
}
export function dataLifecycleDeps(over: Partial<DataLifecycleSectionDeps> = {}) {
  const calls: Calls = [];
  const deps: DataLifecycleSectionDeps = {
    exports: [], deletionOn: null, startExport: async () => { calls.push(['export']); },
    openDeletion: () => { calls.push(['openDeletion']); }, confirmCancelDeletion: () => { calls.push(['confirmCancel']); }, ...over,
  };
  return { calls, deps };
}
