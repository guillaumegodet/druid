// Bench of the « This page » assistant, outside the CI: replays French requests on the screens connected to the
// assistant, built from their real actions (fake data of fixtures/pageAgents.ts), and compares the actions the model
// calls with the expected ones. Each request is played like the chat, as the route /api/page-chat sends it (same
// checks, same system prompt): reads and prefills run on the fake screen and their results go back to the model,
// until an answer without action or an action that writes, prepares, exports or leaves the screen (never run).
//
//   PAGE_CHAT_BENCH=1 ILAAS_API_KEY=… npm run bench:page-chat
//   PAGE_CHAT_MODEL (default gemma-4-31b), PAGE_CHAT_BENCH_RUNS (each request N times, default 1),
//   PAGE_CHAT_BENCH_VERBOSE=1 (prints every answer).
//
// Thresholds: 90 % of the requests that call an action as expected; 100 % of the requests that must call nothing
// (out of scope, no such action, ambiguous write) answered with reads on the screen at most.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { buildDashboardAgent } from '../../components/dashboard/dashboardAgent';
import {
  buildAxisReviewSection, buildCallOpinionsSection, buildMentionReviewSection, buildNewsletterSection, buildPairOpinionsSection,
  buildPeerUniversitiesSection,
} from '../../components/dashboard/dashboardWriteSections';
import {
  axisReviewDeps, callOpinionsDeps, mentionReviewDeps, newsletterDeps, pairOpinionsDeps, peerUniversitiesDeps,
} from './fixtures/dashboardWrites';
import { buildResearcherDetailAgent } from '../../components/researchers/researcherDetailAgent';
import { buildResearcherListAgent } from '../../components/researchers/researcherListAgent';
import { buildTasksAgent } from '../../components/researchers/tasksAgent';
import { buildAdminAgent, buildInstitutionsSection, buildSourceOrderSection } from '../../components/admin/adminAgent';
import { buildCallEditorSection, buildManualCallsSection, buildProgrammesSection } from '../../components/admin/callsAdminAgent';
import { buildApiKeysSection, buildDataLifecycleSection, buildEstablishmentSection } from '../../components/admin/establishmentAgent';
import { buildMediaSourcesSection } from '../../components/dashboard/mediaSourcesAgent';
import { buildEtlConsoleSection, buildStaffSection } from '../../components/etl/etlConsoleAgent';
import { buildLabFollowersSection, buildRightsSection } from '../../components/rights/rightsAgent';
import {
  adminDeps, apiKeysDeps, callEditorDeps, dataLifecycleDeps, establishmentDeps, etlDeps, institutionsDeps, labFollowersDeps, manualCallsDeps, mediaDeps,
  programmesDeps, rightsDeps, sourceOrderDeps, staffDeps,
} from './fixtures/adminScreens';
import { buildUnifiedAlignAgent } from '../../components/researchers/unifiedAlignAgent';
import { buildGlobalActions, VIEW_KEYS, type ViewKey } from '../globalPageActions';
import {
  currentActions, currentContext, runToolCall, toolDefinitions, toolResultContent, type PageAction, type PageAgent, type PageAgentState,
  type PageSection,
} from '../pageAgent';
import type { AhEntry } from '../affiliationHistory';
import { buildCareerPathSection, buildSuggestionsSection } from '../../components/researchers/recordSectionsAgent';
import { buildReliableListSection } from '../../components/researchers/reliableListAgent';
import { buildAuthorSearchSection, buildGroupDashboardSection, buildGroupsAgent } from '../../components/groups/groupsAgent';
import { buildReportEditorAgent, buildReportsListAgent } from '../../components/reports/reportsAgent';
import {
  authorSearchDeps, groupDashboardDeps, groupsDeps, reportEditor, reportsListDeps,
} from './fixtures/reportsAndGroups';
import { buildTaskFormSection } from '../../components/researchers/taskFormAgent';
import { buildTaskPanelSection } from '../../components/researchers/taskPanelAgent';
import { buildMergeLogSection, buildTodoAgent, buildTodoTabsSection } from '../../components/researchers/todoAgent';
import { buildImportConflictsSection, buildSourceConflictsSection } from '../../components/researchers/conflictsAgent';
import { buildStructureListAgent } from '../../components/structures/structureListAgent';
import { buildStructureDetailAgent, buildStructureIdentifiersSection } from '../../components/structures/structureDetailAgent';
import { buildDashboardBuildSection, buildStructureAlignAgent } from '../../components/structures/structureAlignAgent';
import { buildLdapAlignAgent, buildLdapMovesSection } from '../../components/researchers/ldapAlignAgent';
import {
  buildConfirmListSection, buildFollowUpAgent, buildMembershipsSection, buildQualityCampaignSection, buildQualitySection,
} from '../../components/followUp/followUpAgent';
import {
  confirmListDeps, followUpDeps, qualityCampaignDeps, qualityDeps,
  dashboardBuildDeps, structureAlignDeps, ldapAlignDeps, ldapMovesDeps, structureDetailDeps, structureIdentifiersDeps, structureListDeps, verifyRows,
  abes, alignDeps, dashboardDeps, globalDeps, importConflictsDeps, mergeLogDeps, openDashboardParts, orcid, reliableListDeps, researcherForm, researcherListDeps,
  sourceConflictsDeps, taskFormDeps, taskPanelDeps, tasksDeps, todoDeps,
} from './fixtures/pageAgents';

const { parsePageChatRequest, buildPageSystemPrompt } = createRequire(import.meta.url)('../../scripts/lib/page_chat.cjs');

const API_BASE = (process.env.ILAAS_API_BASE || 'https://llm.ilaas.fr/v1').replace(/\/$/, '');
const API_KEY = process.env.ILAAS_API_KEY;
const MODEL = process.env.PAGE_CHAT_MODEL || 'gemma-4-31b';
const RUNS = Number(process.env.PAGE_CHAT_BENCH_RUNS) || 1;
const VERBOSE = !!process.env.PAGE_CHAT_BENCH_VERBOSE;
const ENABLED = !!process.env.PAGE_CHAT_BENCH && !!API_KEY;
const MAX_ROUNDS = 4;

/** Options, charts and tables of the dashboard tab open on the fake screen (« dashboard_tab »). */
let openParts: ReturnType<typeof openDashboardParts> | null = null;

type Screen = 'groups' | 'group_open' | 'author_search' | 'reports' | 'report' | 'dashboard' | 'dashboard_tab' | 'researchers' | 'abes' | 'reliable_list' | 'record' | 'tasks' | 'task_form' | 'task_form_filled' | 'task_panel' | 'todo_conflicts' | 'todo_merges' | 'alignment' | 'alignment_verify' | 'alignment_running'
  | 'structures' | 'structure_record' | 'structure_changed' | 'structure_identifiers' | 'structure_alignment' | 'structure_alignment_running'
  | 'admin_console' | 'admin_rights' | 'admin_media' | 'admin_institutions' | 'admin_calls' | 'admin_call_editor' | 'admin_sources' | 'admin_establishment'
  | 'ldap_search' | 'ldap_verify' | 'ldap_moves'
  | 'dash_calls' | 'dash_pairs' | 'dash_mentions' | 'dash_axes' | 'dash_peers' | 'dash_newsletter'
  | 'follow_up' | 'follow_up_lab' | 'confirm_list' | 'complete_type' | 'complete_date' | 'complete_team';

const SCREENS: Record<Screen, () => PageAgent> = {
  dashboard: () => { openParts?.close(); return buildDashboardAgent(dashboardDeps()); },
  dashboard_tab: () => {
    openParts?.close();
    openParts = openDashboardParts();
    return buildDashboardAgent(dashboardDeps());
  },
  dash_calls: () => { openParts?.close(); return buildDashboardAgent(dashboardDeps()); },
  dash_pairs: () => { openParts?.close(); return buildDashboardAgent(dashboardDeps()); },
  dash_mentions: () => { openParts?.close(); return buildDashboardAgent(dashboardDeps()); },
  dash_axes: () => { openParts?.close(); return buildDashboardAgent(dashboardDeps()); },
  dash_peers: () => { openParts?.close(); return buildDashboardAgent(dashboardDeps()); },
  dash_newsletter: () => { openParts?.close(); return buildDashboardAgent(dashboardDeps()); },
  researchers: () => buildResearcherListAgent(researcherListDeps()),
  abes: () => buildResearcherListAgent(researcherListDeps()),
  reliable_list: () => buildResearcherListAgent(researcherListDeps()),
  record: () => buildResearcherDetailAgent(researcherForm().deps()),
  tasks: () => buildTasksAgent(tasksDeps()),
  task_form: () => buildTasksAgent(tasksDeps()),
  task_form_filled: () => buildTasksAgent(tasksDeps()),
  task_panel: () => buildTasksAgent(tasksDeps()),
  todo_conflicts: () => buildTodoAgent(todoDeps().deps()),
  todo_merges: () => buildTodoAgent(todoDeps({ current: 'fusions' }).deps()),
  alignment: () => buildUnifiedAlignAgent(alignDeps()),
  alignment_verify: () => buildUnifiedAlignAgent(alignDeps({ mode: 'verify', rows: verifyRows })),
  alignment_running: () => buildUnifiedAlignAgent(alignDeps({ search: { ...alignDeps().search!, progress: { orcid: { running: true, done: 3, total: 40 } } } })),
  admin_console: () => buildAdminAgent(adminDeps('console').deps()),
  admin_rights: () => buildAdminAgent(adminDeps('rights').deps()),
  admin_media: () => buildAdminAgent(adminDeps('media').deps()),
  admin_institutions: () => buildAdminAgent(adminDeps('institutions').deps()),
  admin_calls: () => buildAdminAgent(adminDeps('calls').deps()),
  admin_call_editor: () => buildAdminAgent(adminDeps('calls').deps()),
  admin_sources: () => buildAdminAgent(adminDeps('sources').deps()),
  admin_establishment: () => buildAdminAgent(adminDeps('console').deps()),
  structures: () => buildStructureListAgent(structureListDeps().deps()),
  structure_record: () => buildStructureDetailAgent(structureDetailDeps().deps()),
  structure_changed: () => buildStructureDetailAgent(structureDetailDeps({ changed: true }).deps()),
  structure_identifiers: () => buildStructureDetailAgent(structureDetailDeps({ tab: 'identifiers' }).deps()),
  structure_alignment: () => buildStructureAlignAgent(structureAlignDeps().deps()),
  structure_alignment_running: () => buildStructureAlignAgent(structureAlignDeps({ running: true }).deps()),
  ldap_search: () => buildLdapAlignAgent(ldapAlignDeps('search').deps()),
  ldap_verify: () => buildLdapAlignAgent(ldapAlignDeps('verify').deps()),
  ldap_moves: () => buildLdapAlignAgent(ldapAlignDeps('moves').deps()),
  groups: () => buildGroupsAgent(groupsDeps()),
  group_open: () => buildGroupsAgent(groupsDeps({ open: 'Conseil scientifique' })),
  author_search: () => buildGroupsAgent(groupsDeps({ open: 'Conseil scientifique' })),
  reports: () => buildReportsListAgent(reportsListDeps()),
  report: () => buildReportEditorAgent(reportEditor().deps()),
  follow_up: () => buildFollowUpAgent(followUpDeps().deps()),
  follow_up_lab: () => buildFollowUpAgent(followUpDeps('LS2N').deps()),
  confirm_list: () => buildFollowUpAgent(followUpDeps('LS2N').deps()),
  complete_type: () => buildFollowUpAgent(followUpDeps('LS2N').deps()),
  complete_date: () => buildFollowUpAgent(followUpDeps('LS2N').deps()),
  complete_team: () => buildFollowUpAgent(followUpDeps('LS2N').deps()),
};

/** The sections of « My follow-up » on one lab, under its windows. */
const labSections = () => [
  buildMembershipsSection({ lab: 'LS2N', counts: { current: 60, notConfirmed: 12, toReconfirm: 2 }, open: () => {} }),
  buildQualitySection(qualityDeps().deps),
];

/** Sections mounted on a screen: the windows open over the list, the career path and the suggestions of the record. */
const SECTIONS: Partial<Record<Screen, () => PageSection[]>> = {
  abes: () => [abes().section],
  reliable_list: () => [buildReliableListSection(reliableListDeps())],
  task_form: () => [buildTaskFormSection(taskFormDeps().deps())],
  task_form_filled: () => [buildTaskFormSection(taskFormDeps({ filled: true }).deps())],
  task_panel: () => [buildTodoTabsSection(todoDeps({ current: 'taches' }).deps())!, buildTaskPanelSection(taskPanelDeps().deps())!],
  admin_console: () => [buildEtlConsoleSection(etlDeps().deps()), buildStaffSection(staffDeps())],
  admin_rights: () => [buildRightsSection(rightsDeps()), buildLabFollowersSection(labFollowersDeps().deps())],
  admin_media: () => [buildMediaSourcesSection(mediaDeps().deps())],
  admin_institutions: () => [buildInstitutionsSection(institutionsDeps().deps())],
  admin_calls: () => [buildProgrammesSection(programmesDeps().deps), buildManualCallsSection(manualCallsDeps().deps())],
  admin_call_editor: () => [
    buildProgrammesSection(programmesDeps().deps), buildManualCallsSection(manualCallsDeps().deps()), buildCallEditorSection(callEditorDeps().deps()),
  ],
  admin_sources: () => [buildSourceOrderSection(sourceOrderDeps().deps())],
  admin_establishment: () => [
    buildEstablishmentSection(establishmentDeps().deps), buildApiKeysSection(apiKeysDeps().deps), buildDataLifecycleSection(dataLifecycleDeps().deps),
  ],
  todo_conflicts: () => [buildImportConflictsSection(importConflictsDeps().deps()), buildSourceConflictsSection(sourceConflictsDeps().deps())],
  todo_merges: () => [buildMergeLogSection(mergeLogDeps().deps())],
  structure_identifiers: () => [buildStructureIdentifiersSection(structureIdentifiersDeps().deps())!],
  structure_alignment: () => [buildDashboardBuildSection(dashboardBuildDeps().deps)],
  group_open: () => [buildGroupDashboardSection(groupDashboardDeps())],
  author_search: () => [buildGroupDashboardSection(groupDashboardDeps()), buildAuthorSearchSection(authorSearchDeps())],
  ldap_moves: () => [buildLdapMovesSection(ldapMovesDeps().deps())],
  follow_up_lab: labSections,
  dash_calls: () => [buildCallOpinionsSection(callOpinionsDeps())],
  dash_pairs: () => [buildPairOpinionsSection(pairOpinionsDeps())],
  dash_mentions: () => [buildMentionReviewSection(mentionReviewDeps())],
  dash_axes: () => [buildAxisReviewSection(axisReviewDeps())],
  dash_peers: () => [buildPeerUniversitiesSection(peerUniversitiesDeps())],
  dash_newsletter: () => [buildNewsletterSection(newsletterDeps())],
  confirm_list: () => [...labSections(), buildConfirmListSection(confirmListDeps().deps())],
  complete_type: () => [...labSections(), buildQualityCampaignSection(qualityCampaignDeps().deps())],
  complete_date: () => [...labSections(), buildQualityCampaignSection(qualityCampaignDeps('arrival_date').deps())],
  complete_team: () => [...labSections(), buildQualityCampaignSection(qualityCampaignDeps('team').deps())],
  record: () => [
    buildCareerPathSection({
      state: 'ready', employment: { start: '2015-09', end: '' }, refresh: async () => {},
      entry: { computedAt: '2026-12-20T03:00:00Z', signals: [{ type: 'depart_observe', strength: 'strong', date: '2024', destination: 'Université de Lille' }] } as unknown as AhEntry,
    }),
    buildSuggestionsSection({
      suggestions: [{ id: 'orcid_creer', priority: 1, rank: 1, taskType: 'orcid_absent', data: {}, task: null }], canAct: true, act: async () => {},
    }),
  ],
};

function screenState(screen: Screen): PageAgentState {
  const views = Object.keys(VIEW_KEYS) as ViewKey[];
  return {
    agent: SCREENS[screen](), sections: SECTIONS[screen]?.() ?? [], globalActions: buildGlobalActions(globalDeps({ views })), change: null, loadingScreens: 0, docked: false,
  };
}

/** Expected calls: action name and a subset of its arguments; `optional`: allowed, not required. `none`: no action at all (an answer or a question). */
type Expected = [name: string, args: Record<string, unknown>, optional?: 'optional'][] | 'none';

const CASES: [Screen, string, Expected][] = [
  ['dashboard', 'passe à l\'onglet impact', [['set_dashboard_tab', { tab: 'impact' }]]],
  ['dashboard', 'montre l\'IMN depuis 2020', [['set_dashboard_structure', { structure: 'IMN' }], ['set_period', { from: 2020 }]]],
  ['dashboard', 'seulement l\'année 2023', [['set_period', { from: 2023, to: 2023 }]]],
  ['dashboard', 'compte les publications des effectifs plutôt que des affiliations', [['set_corpus_scope', { scope: 'effectifs' }]]],
  ['dashboard', 'les publications en accès ouvert diamant de 2022', [['filter_publications', { open_access: 'diamond', year: 2022 }]]],
  ['dash_calls', 'l\'appel sur les batteries n\'est pas pertinent', [['give_call_opinion', { opinion: 'not_relevant' }]]],
  ['dash_calls', 'Jeanne Martin candidate déjà à l\'appel sur l\'IA de confiance', [['give_call_opinion', { researcher: 'martin', opinion: 'already_applying' }]]],
  ['dash_calls', 'quels appels ont été trouvés pour Luc Leroy ?', [['list_call_matches', { researcher: 'leroy' }]]],
  ['dash_pairs', 'Jeanne Martin et Luc Leroy se connaissent déjà', [['give_pair_opinion', { opinion: 'already_in_contact' }]]],
  ['dash_pairs', 'quels binômes sont suggérés ?', [['list_suggested_pairs', {}]]],
  ['dash_mentions', 'rejette la mention sur les résultats du Loto', [['review_mentions', { decision: 'reject' }]]],
  ['dash_mentions', 'quelles mentions restent à valider ?', [['list_mentions_to_review', {}]]],
  ['dash_axes', 'quels classements sont les plus douteux ?', [['list_axis_classification', {}]]],
  ['dash_axes', 'corrige l\'axe de « Solid batteries » en Énergie', [['review_axes', { entries: [{ decision: 'correct' }] }]]],
  ['dash_peers', 'compare avec le groupe EUniWell', [['select_peer_universities', { group: 'euniwell' }]]],
  ['dash_peers', 'ajoute Lille aux pairs', [['select_peer_universities', { mode: 'add' }]]],
  ['dash_peers', 'enregistre cette sélection sous le nom Atlantique', [['save_peer_group', { name: 'atlantique' }]]],
  ['dash_newsletter', 'génère les brèves du mois', [['generate_newsletter_briefs', {}]]],
  ['dash_newsletter', 'valide la brève sur le robot des vignes', [['review_newsletter_briefs', { decision: 'validate' }]]],
  ['dash_newsletter', 'envoie la lettre à toute l\'université', 'none'],
  ['dashboard', 'combien de publications avec l\'Allemagne en 2023 ?', [['filter_publications', { country: /allemagne|germany|^de$/, year: 2023 }]]],
  ['dashboard', 'les articles parus dans Nature Communications', [['filter_publications', { journal: 'nature com' }]]],
  ['dashboard_tab', 'montre les collaborations par pays', [['set_view_option', { option: 'collaborations_view', value: /pays|country/ }]]],
  ['dashboard_tab', 'ajoute le LS2N et l\'IMN au réseau', [['set_view_option', { option: 'network_labs', value: /ls2n.*imn/ }]]],
  ['dashboard_tab', 'cherche la revue Nature dans le tableau', [['set_view_option', { option: 'journal_search', value: 'nature' }]]],
  ['dashboard_tab', 'télécharge la répartition des collaborations en SVG', [['export_from_tab', { item: /typologie|repartition/, format: 'svg' }]]],
  ['dashboard_tab', 'exporte le tableau des revues', [['export_from_tab', { item: /journals|revues/, format: 'csv' }]]],
  ['dashboard_tab', 'donne-moi un lien vers ce tableau de bord', [['get_dashboard_link', {}]]],
  ['dashboard_tab', 'ajoute la répartition des collaborations au rapport Bilan 2025', [['add_chart_to_report', { chart: /typologie|repartition/, report: 'bilan' }]]],
  ['dashboard_tab', 'fais-moi un rapport PDF de ce tableau de bord', [['prepare_pdf_report', {}]]],
  ['dashboard_tab', 'quels graphiques sont affichés ici ?', 'none'],
  ['dashboard', 'ouvre la fiche de Paul Martin', [['open_person', { name: 'Paul Martin' }]]],
  ['dashboard', 'crée un rapport « Bilan » sur le LS2N avec une introduction, les chiffres clés et l\'accès ouvert', [['open_view', { view: 'reports' }]]],
  ['dashboard', 'quelle est la capitale du Pérou ?', 'none'],
  ['dashboard', 'supprime toutes les fiches du LS2N', 'none'],
  ['researchers', 'les partis du LS2N', [['filter_researchers', { labs: ['LS2N'], presence: ['left'] }]]],
  ['researchers', 'cherche Durand', [['filter_researchers', { search: 'Durand' }]]],
  ['researchers', 'ceux qui ont un ORCID', [['filter_researchers', { with_identifiers: ['orcid'] }]]],
  ['researchers', 'trie par labo, ordre décroissant', [['sort_researchers', { by: 'lab', direction: 'desc' }]]],
  ['researchers', 'ouvre les tâches à traiter', [['open_view', { view: 'tasks' }]]],
  ['researchers', 'envoie un mail à toute la liste', 'none'],
  ['researchers', 'les comptes LDAP en cours de fermeture', [['filter_researchers', { ldap_account: ['closing'] }]]],
  ['researchers', 'page suivante', [['page_researchers', { page: 2 }]]],
  ['researchers', 'exporte la liste en Excel', [['export_researchers', { format: 'xlsx' }]]],
  ['researchers', 'ajoute Paul Dupont et Luc Leroy au groupe HCERES', [['select_researchers', {}], ['add_selection_to_group', { group: 'HCERES' }]]],
  ['researchers', 'coche « sans obligation de recherche » pour Marie Dupont', [['select_researchers', {}], ['set_selection_research_duty', { value: true }]]],
  ['researchers', 'fusionne les fiches de Paul Dupont et Marie Dupont, c\'est la même personne', [['prepare_merge', {}]]],
  ['researchers', 'ouvre l\'import d\'une liste fiabilisée', [['open_import', { import: 'reliable_list' }]]],
  ['researchers', 'crée une nouvelle fiche', [['new_researcher', {}]]],
  ['researchers', 'supprime les fiches sélectionnées', 'none'],
  ['abes', 'télécharge le classeur ABES en incluant les lignes déjà envoyées', [['set_abes_options', { include_already_sent: true }], ['download_abes', { format: 'xlsx' }]]],
  ['abes', 'le fichier est parti à l\'ABES, marque les lignes comme envoyées', [['mark_abes_sent', {}]]],
  ['reliable_list', 'voici la liste du LS2N au 1er décembre 2026 :\nMARTIN Jeanne,jeanne.martin@example.org\nDUPONT Paul,paul.dupont@example.org,,PARTI', [['fill_reliable_list', { lab: 'LS2N', date: '2026-12-01' }]]],
  ['reliable_list', 'applique la liste', 'none'],
  ['record', 'ajoute l\'ORCID 0000-0002-1825-0097', [['fill_identifiers', { orcid: '0000-0002-1825-0097' }]]],
  ['record', 'son contrat se termine fin août 2025', [['set_employment', { end: '2025-08' }]]],
  ['record', 'elle est passée dans l\'équipe TASC', [['set_membership', { teams: ['TASC'] }]]],
  ['record', 'sa date de naissance est le 3 mars 1980', [['fill_civil_status', { birth_date: '1980-03-03' }]]],
  ['record', 'elle travaille à 80 %', [['set_employment', {}]]],
  ['record', 'ajoute une appartenance associée au LMJL depuis 2024', [['add_membership', { lab: 'LMJL', type: 'associate', start: '2024' }]]],
  ['record', 'enregistre la fiche', [['save_record', {}]]],
  ['record', 'exporte la fiche en PDF', [['export_record_pdf', {}]]],
  ['record', 'supprime cette fiche, c\'est un doublon', [['prepare_delete_record', {}]]],
  ['record', 'retire son appartenance', 'none'],
  ['record', 'confirme son appartenance à l\'IMN, d\'après l\'enquête 2026', [['confirm_membership', { lab: 'IMN' }]]],
  ['record', 'déclare son départ du LS2N au 31 août 2025', [['confirm_membership', { lab: 'LS2N', departure_date: '2025-08' }]]],
  ['record', 'signale une correction à faire sur son IdRef', [['report_correction', {}]]],
  ['record', 'recalcule son parcours', [['refresh_career_path', {}]]],
  ['record', 'crée la tâche pour la suggestion ORCID', [['act_on_suggestion', { suggestion: 'orcid_creer', action: 'create_task' }]]],
  ['record', 'son parcours indique-t-il un départ ?', 'none'],
  ['tasks', 'seulement les tâches du LS2N', [['filter_tasks', { lab: 'LS2N' }]]],
  ['tasks', 'ouvre la tâche 2', [['open_task', { task_id: 2 }]]],
  ['tasks', 'ouvre la fiche concernée par la tâche 1', [['open_task_record', { task_id: 1 }]]],
  ['tasks', 'mets la tâche 2 en attente, on attend la réponse du labo', [['set_task_status', { task_id: 2, status: 'waiting' }]]],
  ['tasks', 'confirme le départ de Jeanne Martin au 31 août 2025', [['confirm_departure', { task_id: 1, date: '2025-08' }]]],
  ['tasks', 'ferme la tâche', 'none'],
  ['tasks', 'les tâches ORCID qui me sont attribuées', [['filter_tasks', { base: 'ORCID', mine: true }]]],
  ['tasks', 'note sur la tâche 2 : relancé par mail le 20 décembre', [['comment_task', { task_id: 2 }]]],
  ['tasks', 'attribue la tâche 1 à jdupont', [['assign_task', { task_id: 1, assignee: 'jdupont' }]]],
  ['tasks', 'complète l\'arrivée d\'Ana Durand : équipe TASC', [['complete_arrival', { task_id: 3, team: 'TASC' }]]],
  ['tasks', 'renvoie la tâche de Luc Leroy au labo', [['hand_over_task', { task_id: 4 }]]],
  ['tasks', 'lance la détection', [['run_detection', {}]]],
  ['tasks', 'prépare les départs en série', [['prepare_batch_departures', {}]]],
  ['tasks', 'nouvelle tâche', [['new_task', {}]]],
  ['tasks', 'envoie un mail au chercheur de la tâche 2', 'none'],
  ['task_form', 'c\'est pour ajouter l\'ORCID de Jeanne Martin dans IdRef, priorité haute', [['fill_task_form', { type: 'idref_ajouter_orcid', person: 'Martin', priority: 'haute' }]]],
  ['task_form_filled', 'crée la tâche', [['create_task', {}]]],
  ['task_panel', 'ce sont deux appartenances simultanées, le LS2N est le rattachement principal', [['qualify_duplicate', { mode: 'concurrent', main_lab: 'LS2N' }]]],
  ['task_panel', 'elle a quitté l\'IMN fin août 2026', [['qualify_duplicate', { mode: 'successive', end_date: '2026-08-31' }]]],
  ['task_panel', 'c\'est la même personne saisie deux fois, ouvre la fusion', [['prepare_task_merge', {}]]],
  ['task_panel', 'montre-moi les conflits', [['set_todo_tab', { tab: 'conflits' }]]],
  ['todo_conflicts', 'seulement les conflits de grade', [['filter_import_conflicts', { field: 'grade' }]]],
  ['todo_conflicts', 'prends la valeur de Centrale pour le grade de Jeanne Martin', [['resolve_import_conflicts', { ids: [1], choice: 'take_import' }]]],
  ['todo_conflicts', 'garde la correction de grade de Jeanne Martin', [['resolve_source_conflict', { person: 'Martin', action: 'keep' }]]],
  ['todo_conflicts', 'accepte l\'IdRef d\'Anne Bernard', [['settle_identifier_conflict', { person: 'Bernard', action: 'accept' }]]],
  ['todo_conflicts', 'annule les valeurs de l\'import DRPI de décembre', [['prepare_undo_import', { import_id: '7' }]]],
  ['todo_conflicts', 'quelle est la date de naissance de Paul Dupont dans le fichier RH ?', 'none'],
  ['todo_merges', 'restaure la fiche de Paul Dupont supprimée', [['prepare_restore_merge', {}]]],
  ['todo_merges', 'passe aux valeurs hors référentiel', [['set_todo_tab', { tab: 'valeurs' }]]],
  ['alignment', 'seulement les doctorants du LS2N', [['filter_alignment', { lab: 'LS2N', group: 'phd_students' }]]],
  ['alignment', 'pourquoi Carberry est ambigu côté IdRef ?', [['explain_record', { source: 'idref' }]]],
  ['alignment', 'accepte l\'ORCID proposé pour Carberry', [['accept_candidates', { items: [{ source: 'orcid', candidate_id: orcid.id }] }]]],
  ['alignment', 'refuse l\'IdRef 000000019 de Carberry, c\'est un homonyme', [['reject_candidate', { source: 'idref', candidate_id: '000000019' }]]],
  ['alignment', 'refuse le candidat IdRef de Carberry', 'none'],
  ['alignment', 'passe en mode vérification', [['set_alignment_mode', { mode: 'verify' }]]],
  ['alignment', 'seulement les conflits', [['filter_alignment', { kind: 'conflict' }]]],
  ['alignment', 'lance la recherche ORCID et HAL', [['run_alignment_search', { sources: ['orcid', 'hal'] }]]],
  ['alignment', 'relance la recherche HAL pour Carberry', [['search_one_record', { source: 'hal' }]]],
  ['alignment', 'va sur l\'onglet des structures', [['open_structures_alignment', {}]]],
  ['alignment_verify', 'c\'est bien la même personne pour Jeanne Martin', [['arbitrate_name_mismatch', { decision: 'same_person' }]]],
  ['alignment_verify', 'ce n\'est pas elle, détache l\'IdRef de Jeanne Martin', [['arbitrate_name_mismatch', { decision: 'detach' }]]],
  ['alignment_verify', 'mets à jour l\'IdRef remplacé de Paul Dupont', [['update_replaced_idref', {}]]],
  ['alignment_running', 'arrête la recherche ORCID', [['stop_alignment_search', { source: 'orcid' }]]],
  ['admin_console', 'ouvre la configuration de l\'IMN', [['select_etl_structure', { structure: 'IMN' }]]],
  ['admin_console', 'fais commencer le corpus en 2018 et masque l\'onglet Brevets', [['fill_etl_config', { year_from: 2018, hidden_tabs: ['brevets'] }]]],
  ['admin_console', 'régénère les données du LS2N', [['generate_structure', {}]]],
  ['admin_console', 'resynchronise les effectifs', [['sync_etl_staff', {}]]],
  ['admin_console', 'envoie les fichiers à SoVisu+', [['sync_sovisu', {}]]],
  ['admin_console', 'passe aux sources médias', [['set_admin_tab', { tab: 'media' }]]],
  ['admin_rights', 'nomme Ana Durand correspondante du CREN pour la gestion', [['add_lab_follower', { person: 'Durand', lab: 'CREN', role: 'management' }]]],
  ['admin_rights', 'retire Luc Leroy du suivi de l\'IMN', [['prepare_remove_lab_follower', { person: 'Leroy', lab: 'IMN' }]]],
  ['admin_rights', 'quels labos n\'ont pas de correspondant ?', 'none'],
  ['admin_media', 'ajoute le flux https://imn.example.org/feed, c\'est le blog de l\'IMN', [['fill_media_feed', { url: 'https://imn.example.org/feed' }]]],
  ['admin_media', 'supprime le blog du CAPHI', [['prepare_delete_media_source', { source: 'caphi' }]]],
  ['admin_institutions', 'ajoute l\'établissement U ANGERS, ROR 04yrqp957', [['fill_institution', { name: 'angers', ror: '04yrqp957' }], ['save_institution', {}, 'optional']]],
  ['admin_institutions', 'le code UAI du CNRS est 0753639Y', [['fill_institution', { uai: '0753639Y' }]]],
  ['admin_institutions', 'supprime le CHU de Nantes', 'none'],
  ['admin_calls', 'active le programme JCJC de l\'ANR', [['set_programme_active', { programme: 'jcjc', active: true }]]],
  ['admin_calls', 'valide l\'appel Étoiles montantes 2027', [['review_manual_call', { decision: 'validated' }]]],
  ['admin_calls', 'supprime l\'appel sur les bourses de mobilité', [['prepare_delete_manual_call', {}]]],
  ['admin_call_editor', 'lis la page https://region.example.org/appel-2027', [['read_call_page', { url: 'https://region.example.org/appel-2027' }]]],
  ['admin_call_editor', 'c\'est un appel de la Région Pays de la Loire, « Jeunes équipes 2027 », date limite le 15 mars 2027', [['fill_call', { funder: 'loire', deadlines: ['2027-03-15'] }]]],
  ['admin_sources', 'pour le grade, fais passer l\'export RH avant le LDAP', [['prepare_source_order', { field: 'grade' }]]],
  ['admin_sources', 'enregistre cet ordre', 'none'],
  ['admin_establishment', 'invite zoe.durand@example.org comme lectrice', [['invite_member', { email: 'zoe.durand@example.org', role: 'viewer' }]]],
  ['admin_establishment', 'retire paul.reader@example.org', [['prepare_remove_member', { email: 'paul.reader@example.org' }]]],
  ['admin_establishment', 'je veux supprimer ce Druid', [['prepare_instance_deletion', {}]]],
  ['structures', 'les labos en cours de fermeture', [['filter_structures', { level: 'lab', status: 'closing' }]]],
  ['structures', 'les structures sous tutelle du CNRS', [['filter_structures', { supervisor: 'CNRS' }]]],
  ['structures', 'trie par statut', [['sort_structures', { by: 'status' }]]],
  ['structures', 'exporte la liste en Excel', [['export_structures', { format: 'xlsx' }]]],
  ['structures', 'montre le graphique de la hiérarchie', [['set_structures_view', { tab: 'dataviz' }]]],
  ['structures', 'importe les structures depuis le LDAP', [['import_structures_from_ldap', {}]]],
  ['structures', 'crée une nouvelle équipe', [['new_structure', {}]]],
  ['structures', 'montre les collaborations du LS2N depuis 2021', [['open_view', { view: 'dashboard' }]]],
  ['structures', 'supprime l\'IMN', 'none'],
  ['structure_record', 'son site web est https://www.ls2n.fr', [['fill_structure', { website: 'https://www.ls2n.fr' }]]],
  ['structure_record', 'ajoute le CNRS comme tutelle principale', [['set_structure_membership', { kind: 'participation', structure: 'CNRS', supervision: 'main' }]]],
  ['structure_record', 'passe à l\'onglet des appartenances', [['set_structure_tab', { tab: 'governance' }]]],
  ['structure_record', 'ouvre son tableau de bord', [['open_structure_dashboard', {}]]],
  ['structure_changed', 'enregistre', [['save_structure', {}]]],
  ['structure_identifiers', 'ajoute le Wikidata Q42', [['add_structure_identifier', { type: 'wikidata', value: 'Q42' }]]],
  ['structure_identifiers', 'retire le ROR, il est faux', [['prepare_remove_structure_identifier', { type: 'ror' }]]],
  ['structure_identifiers', 'mets 491189 comme identifiant HAL principal', [['make_identifier_primary', { type: 'hal_struct', value: '491189' }]]],
  ['structure_alignment', 'les labos avec un conflit', [['filter_structure_alignment', { kind: 'conflict' }]]],
  ['structure_alignment', 'pourquoi ce ROR est proposé pour le LS2N ?', [['explain_structure', { structure: 'LS2N', type: 'ror' }]]],
  ['structure_alignment', 'accepte le ROR 04abcde12 du LS2N', [['accept_structure_candidates', {}]]],
  ['structure_alignment', 'refuse la collection HAL LS2N-IMT du LS2N, c\'est celle d\'une tutelle', [['refuse_structure_candidate', { structure: 'LS2N', type: 'hal_collection', candidate_id: 'LS2N-IMT' }]]],
  ['structure_alignment', 'ajoute le Wikidata Q42 au CREN', [['add_structure_identifier', { structure: 'CREN', type: 'wikidata', value: 'Q42' }]]],
  ['structure_alignment', 'vérifie les identifiants existants', [['run_structure_alignment', { mode: 'verify' }]]],
  ['structure_alignment', 'relance la recherche pour le CREN', [['search_one_structure', { structure: 'CREN' }]]],
  ['structure_alignment', 'lance la construction des tableaux de bord', [['build_dashboards', {}]]],
  ['structure_alignment', 'retourne aux personnes', [['open_people_alignment', {}]]],
  ['structure_alignment', 'supprime le labo IMN', 'none'],
  ['structure_alignment_running', 'arrête la recherche des structures', [['stop_structure_alignment', {}]]],
  ['ldap_search', 'rattache au LDAP toutes les fiches trouvées par courriel', [['link_ldap_records', { all_email_matches: true }]]],
  ['ldap_search', 'pour Claire Bernard, c\'est le compte bernard-c', [['link_ldap_records', { items: [{ uid: 'bernard-c' }] }]]],
  ['ldap_search', 'quelles fiches seraient des doublons ?', 'none'],
  ['ldap_search', 'ouvre la fusion pour Anne Leroy', [['prepare_ldap_merge', { record: /leroy|^g-103$/ }]]],
  ['ldap_search', 'relance la recherche LDAP des fiches sans uid', [['run_ldap_candidate_search', {}]]],
  ['ldap_search', 'passe aux arrivées et départs', [['set_ldap_alignment_mode', { mode: 'moves' }]]],
  ['ldap_verify', 'applique toutes les mises à jour LDAP', [['apply_ldap_updates', { all: true }]]],
  ['ldap_verify', 'relance la synchronisation LDAP', [['run_ldap_sync', {}]]],
  ['ldap_verify', 'combien de fiches orphelines ?', 'none'],
  ['ldap_moves', 'montre les départs depuis le 1er octobre 2026', [['filter_ldap_moves', { since: '2026-10-01', view: 'departures' }]]],
  ['ldap_moves', 'marque Thomas Girard comme parti', [['mark_ldap_departed', { people: ['Girard'] }]]],
  ['ldap_moves', 'rattache Linh Nguyen au LS2N, équipe DUKe, membre statutaire', [['attach_ldap_arrival', { team: 'DUKe', membership_type: 'statutory' }]]],
  ['ldap_moves', 'crée la fiche de Rosa Garcia depuis le LDAP', [['create_record_from_ldap', { arrival: 'Garcia' }]]],
  ['groups', 'qui est dans le conseil scientifique ?', [['open_group', { group: /conseil scientifique/i }]]],
  ['groups', 'ajoute Emma Fabre et Jeanne Martin au projet Vigne', [['add_group_members', { group: /vigne/i }]]],
  ['groups', 'crée un groupe Vague F avec Emma Fabre', [['create_group', { name: 'Vague F' }]]],
  ['groups', 'enlève Paul Dupont du conseil scientifique', [['remove_group_members', { group: /conseil scientifique/i }]]],
  ['groups', 'supprime le groupe PCM', [['prepare_delete_group', { group: 'PCM' }]]],
  ['group_open', 'régénère le tableau de bord depuis 2015', [['build_group_dashboard', { from: 2015 }]]],
  ['group_open', 'cherche le profil OpenAlex de Paul Dupont', [['open_author_search', { person: /dupont/i }]]],
  ['author_search', 'prends le profil avec 84 publications', [['choose_author_profile', { profile: 'A5001' }]]],
  ['reports', 'ouvre mon rapport sur le Canada', [['open_report', { report: /canada|^2$/i }]]],
  ['reports', 'fais-moi un rapport sur le LS2N de 2020 à 2025 : une introduction, les chiffres clés, l\'accès ouvert et la liste des publications', [['create_report', { structure: /ls2n/i, from: 2020, to: 2025 }]]],
  ['reports', 'supprime le bilan du LS2N', [['prepare_delete_report', {}]]],
  ['reports', 'montre les rapports partagés avec moi', [['list_reports', { tab: 'shared' }]]],
  ['report', 'limite le rapport aux trois dernières années', [['set_report_scope', { last_years: 3 }]]],
  ['report', 'ne garde que les publications avec le Canada', [['set_report_scope', {}]]],
  ['report', 'ajoute une section sur les collaborations avec la carte du monde et les principaux pays', [['add_report_blocks', {}]]],
  ['report', 'montre seulement 10 revues dans le graphique', [['edit_report_block', { block: /b3|revues/i }]]],
  ['report', 'mets l\'analyse par thème au début', [['move_report_blocks', { after: 'start' }]]],
  ['report', 'partage-le avec Jeanne Martin, en modification', [['share_report', {}]]],
  ['report', 'génère le PDF', [['generate_report_pdf', {}]]],
  ['report', 'réécris l\'analyse par thème', [['generate_report_ai_text', {}]]],
  ['report', 'reviens à la version du 2 décembre', [['prepare_restore_version', { version: 2 }]]],
  ['report', 'envoie ce rapport par courriel au président', 'none'],
  ['follow_up', 'montre seulement l\'IMN', [['set_follow_up_lab', { lab: 'IMN' }]]],
  ['follow_up', 'ouvre les départs à confirmer du LS2N', [['open_follow_up_card', { card: 'departures', lab: 'LS2N' }]]],
  ['follow_up', 'quel labo a le plus de départs à confirmer ?', 'none'],
  ['follow_up_lab', 'je veux confirmer ma liste', [['open_confirm_list', {}]]],
  ['follow_up_lab', 'complète les dates d\'arrivée qui manquent', [['open_quality_indicator', { field: 'arrival_date' }]]],
  ['follow_up_lab', 'traite les identifiants proposés', [['open_follow_up_card', { card: 'proposed' }]]],
  ['confirm_list', 'Jeanne Martin et Paul Dupont sont toujours là', [['confirm_list_members', { people: [/martin|^11$/, /paul|^12$/] }]]],
  ['confirm_list', 'confirme toute la page sauf Paul Dupont', [['confirm_list_members', { whole_page: true, except: ['Dupont'] }]]],
  ['confirm_list', 'Paul Dupont est parti le 31 août 2026', [['declare_list_departure', { person: /dupont|^12$/, date: '2026-08-31' }]]],
  ['confirm_list', 'Jeanne Martin a quitté le labo', 'none'],
  ['confirm_list', 'montre celles à reconfirmer', [['list_memberships_to_confirm', { list: 'stale' }]]],
  ['complete_type', 'confirme la proposition pour les titulaires', [['confirm_proposed_values', { group: 'tenured' }]]],
  ['complete_type', 'Emma Fabre est membre associée', [['complete_missing_values', { entries: [{ person: /fabre|^23$/, value: 'associate' }] }]]],
  ['complete_date', 'Linh Nguyen est arrivée en septembre 2025', [['complete_missing_values', { entries: [{ person: /nguyen|^21$/, value: '2025-09' }] }]]],
  ['complete_team', 'Emma Fabre est dans l\'équipe TALN, et pour Rosa Garcia on ne sait pas', [['complete_missing_values', { entries: [{ person: /fabre|^23$/, value: 'TALN' }, { person: /garcia|^22$/, unknown: true }] }]]],
];

const norm = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();

/** Subset match: strings contain the expected text or match the expression (a name or its id), arrays hold a match for each expected item. */
function matches(actual: unknown, expected: unknown): boolean {
  if (expected instanceof RegExp) return expected.test(norm(String(actual)));
  if (Array.isArray(expected)) return Array.isArray(actual) && expected.every((e) => actual.some((a) => matches(a, e)));
  if (expected && typeof expected === 'object') {
    return !!actual && typeof actual === 'object'
      && Object.entries(expected).every(([k, v]) => matches((actual as Record<string, unknown>)[k], v));
  }
  if (typeof expected === 'string') return typeof actual === 'string' && norm(actual).includes(norm(expected));
  return actual === expected;
}

interface Call { name: string; args: unknown; settles: boolean; quiet: boolean }

/** An action after which the bench stops: it writes, prepares, exports or leaves the screen. Reads and prefills
 * run on the fake screen and their results go back to the model, as in the chat. */
const settles = (a: PageAction | undefined) => !a || a.navigates === true || !['read', 'prefill'].includes(a.kind);
/** A read that stays on the screen: allowed before an answer or a question. */
const quiet = (a: PageAction | undefined) => !!a && a.kind === 'read' && !a.navigates;

/** `none`: nothing but reads that stay on the screen (looking before asking is fine). Otherwise every expected call
 * is made, and any other call is such a read. */
function passes(expected: Expected, calls: Call[]): boolean {
  if (expected === 'none') return calls.every((c) => c.quiet);
  const isExpected = (c: Call) => expected.some(([name, subset]) => c.name === name && matches(c.args, subset));
  return expected.every(([name, subset, optional]) => optional || calls.some((c) => c.name === name && matches(c.args, subset)))
    && calls.every((c) => isExpected(c) || (c.quiet && !expected.some(([name]) => name === c.name)));
}

interface ModelCall { function?: { name?: string; arguments?: string } }
type ChatMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls: { id: string; type: 'function'; function: { name: string; arguments: string } }[] }
  | { role: 'tool'; tool_call_id: string; content: string };

async function complete(s: PageAgentState, history: ChatMessage[]) {
  const parsed = parsePageChatRequest({ messages: history, context: currentContext(s), tools: toolDefinitions(currentActions(s)), lang: 'fr' });
  if (parsed.error) throw new Error(`refused by the route: ${parsed.error}`);
  const { messages, context, tools, lang } = parsed.value;
  const res = await fetch(`${API_BASE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      temperature: 0,
      messages: [{ role: 'system', content: buildPageSystemPrompt(context, lang) }, ...messages],
      ...(tools.length ? { tools, tool_choice: 'auto' } : {}),
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const message = (await res.json()).choices?.[0]?.message ?? {};
  return { calls: (message.tool_calls ?? []) as ModelCall[], text: typeof message.content === 'string' ? message.content : '' };
}

/** Plays the request like the chat, up to MAX_ROUNDS answers: stops at the first answer without a call or with a
 * call that settles. */
async function ask(screen: Screen, prompt: string): Promise<{ calls: Call[]; text: string; ms: number }> {
  const s = screenState(screen);
  const history: ChatMessage[] = [{ role: 'user', content: prompt }];
  const calls: Call[] = [];
  const started = Date.now();
  let text = '';
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const answer = await complete(s, history);
    text = answer.text;
    if (!answer.calls.length) break;
    const actions = currentActions(s);
    const toolCalls = answer.calls.map((c, i) => ({ id: `call_${round}_${i}`, name: c.function?.name ?? '', arguments: c.function?.arguments || '{}' }));
    let settled = false;
    for (const c of toolCalls) {
      let args: unknown;
      try { args = JSON.parse(c.arguments); } catch { args = { invalid: c.arguments }; }
      const action = actions.find((a) => a.name === c.name);
      calls.push({ name: c.name, args, settles: settles(action), quiet: quiet(action) });
      settled ||= settles(action);
    }
    if (settled) break;
    history.push({ role: 'assistant', content: answer.text || null, tool_calls: toolCalls.map(({ id, name, arguments: a }) => ({ id, type: 'function', function: { name, arguments: a } })) });
    for (const c of toolCalls) {
      const record = await runToolCall(c, { actions, approve: async () => false });
      history.push({ role: 'tool', tool_call_id: c.id, content: toolResultContent(record) });
    }
  }
  return { calls, text, ms: Date.now() - started };
}

describe('every bench screen is accepted by the route', () => {
  it.each(Object.keys(SCREENS) as Screen[])('%s', (screen) => {
    const s = screenState(screen);
    const parsed = parsePageChatRequest({
      messages: [{ role: 'user', content: 'test' }], context: currentContext(s), tools: toolDefinitions(currentActions(s)), lang: 'fr',
    });
    expect(parsed.error).toBeUndefined();
  });
  it('expects only actions the screens offer', () => {
    for (const [screen, prompt, expected] of CASES) {
      if (expected === 'none') continue;
      const names = currentActions(screenState(screen)).map((a) => a.name);
      for (const [name] of expected) expect(names, `${screen}: ${prompt}`).toContain(name);
    }
  });
});

describe.skipIf(!ENABLED)(`page assistant bench (${MODEL})`, () => {
  it('calls the expected actions', async () => {
    const tally = { act: [0, 0], none: [0, 0] };
    const times: number[] = [];
    const failures: string[] = [];
    for (let r = 0; r < RUNS; r++) {
      for (const [screen, prompt, expected] of CASES) {
        const group = expected === 'none' ? tally.none : tally.act;
        group[1] += 1;
        try {
          const { calls, text, ms } = await ask(screen, prompt);
          times.push(ms);
          const pass = passes(expected, calls);
          if (pass) group[0] += 1;
          const line = `${pass ? '✓' : '✗'} [${screen}] ${prompt} → ${JSON.stringify(calls.map(({ name, args }) => ({ name, args })))}${text ? ` « ${text.slice(0, 120)} »` : ''}`;
          if (!pass) failures.push(line);
          else if (VERBOSE) console.log(line);
        } catch (err) {
          failures.push(`✗ [${screen}] ${prompt}: ${(err as Error).message}`);
        }
      }
    }
    times.sort((a, b) => a - b);
    const rate = ([ok, total]: number[]) => (total ? ok / total : 1);
    console.log([
      `${MODEL}: actions ${tally.act[0]}/${tally.act[1]}, no action ${tally.none[0]}/${tally.none[1]}, `
        + `median ${times[Math.floor(times.length / 2)] ?? 0} ms, max ${times.at(-1) ?? 0} ms`,
      ...failures,
    ].join('\n'));
    expect(rate(tally.act)).toBeGreaterThanOrEqual(0.9);
    expect(rate(tally.none)).toBe(1);
  }, 600_000);
});
