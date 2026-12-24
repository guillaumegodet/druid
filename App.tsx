
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Trans, useLingui } from '@lingui/react/macro';
import { apiErrorText } from './lib/apiErrors';
import { Sidebar } from './components/Sidebar';
import { ResearcherList } from './components/ResearcherList';
import { ResearcherDetail } from './components/ResearcherDetail';
import { StructureList } from './components/StructureList';
import { StructureDetail } from './components/StructureDetail';
import { GroupList } from './components/GroupList';
// Loaded on demand: this section bundles ECharts (~1 MB), useless to the rest of the app.
const DashboardPage = React.lazy(() =>
  import('./components/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
// Administration section (ETL console, rights, media sources) — admins only.
const ReportsPage = React.lazy(() =>
  import('./components/reports/ReportsPage').then((m) => ({ default: m.ReportsPage }))
);
const AdminPage = React.lazy(() =>
  import('./components/admin/AdminPage').then((m) => ({ default: m.AdminPage }))
);
import type { AdminTab } from './lib/auth';
import { LockedFeature, TrialBanner } from './components/saas/PlanOffer';
import { ImpersonationBanner } from './components/saas/ImpersonationBanner';
import { ViewState, Researcher, Structure, StructureLevel, type MembershipListEntry } from './types';
import { GristService, NEW_STRUCTURE_ID, LdapDiff, StructuresLdapDiff, IdrefCandidate, AlignMode, AlignCandidate, DECISION_MIXED, ReviewDecision, AlignGroup, UnifiedAlignDiff, UnifiedAlignSource, UNIFIED_ALIGN_SOURCES, unifiedCandidateId } from './lib/gristService';
import type { AuditOrigin } from './lib/auditOrigin';
import { runUnifiedAlign, stopUnifiedRun, UnifiedRunProgress } from './lib/unifiedAlignRuns';
import { useDruidData } from './hooks/useDruidData';
import { isSuperAdmin, hasFullAccess, canUseEstablishmentTools, canSeeAdmin, canSeeFollowUp, followsEveryLab, followsRole, isLabViewer, hasCapability, canWrite, isLockedByPlan } from './lib/auth';
import { useUrlState } from './hooks/useUrlState';
import { MainLayout } from './components/layout/MainLayout';
import { ChatWidget } from './components/ChatWidget';
import { TodoPage } from './components/researchers/TodoPage';
import { todoTabOf, type TodoTab } from './lib/navTabs';
import { offReferenceSummary, teamReferenceOf } from './lib/offReference';
import { useImportConflicts } from './hooks/useImportConflicts';
import { useFieldConflicts } from './hooks/useFieldConflicts';
import { TaskForm } from './components/researchers/TaskForm';
import { useTasks } from './hooks/useTasks';
import { useFollowUp } from './hooks/useFollowUp';
import { FollowUpPage } from './components/followUp/FollowUpPage';
import { ALIGN_KIND_URL_KEY, ALIGN_LAB_URL_KEY, FOLLOW_UP_LAB_URL_KEY, FOLLOW_UP_URL_KEYS, TASK_FAMILY_URL_KEY, TASK_LAB_URL_KEY, badgeCount, familyTotal, openTasksOf, writeUrlKey } from './lib/followUpView';
import { FollowUpBanner } from './components/followUp/FollowUpBanner';
import { LdapMovesPanel } from './components/researchers/LdapMovesPanel';
import { blankResearcher } from './lib/ldapPerson';
import { TasksPage } from './components/researchers/TasksPage';
import type { QualifyHandler } from './components/researchers/TaskPanel';
import { isOpenStatus, taskLabKey } from './lib/tasks';
import type { FollowUpFamily } from './lib/followUpFamilies';
import type { Task } from './lib/tasks';
import { MergeResearchersModal } from './components/researchers/MergeResearchersModal';
import type { AlignLaunchChoice } from './components/researchers/AlignLaunchModal';
import { getUserInfo } from './lib/auth';
import { UnifiedAlignPage, type UnifiedSelection } from './components/researchers/UnifiedAlignPage';
import type { LdapCandProgress } from './components/researchers/LdapCandidatesPage';
import { LdapAlignPage } from './components/researchers/LdapAlignPage';
import type { LdapAlignMode } from './components/researchers/ldapAlignAgent';
import type { LdapDeparture } from './lib/ldapMoves';
import type { LdapRunProgress } from './components/researchers/LdapVerifyPanel';
import { LdapCandidatesDiff, LdapResolved } from './lib/gristService';
import { StructuresLdapReview } from './components/structures/StructuresLdapReview';
import { ReliableListReview } from './components/researchers/ReliableListReview';
import { SiteImportReview } from './components/researchers/SiteImportReview';
import { PeopleFileImport } from './components/researchers/PeopleFileImport';
import { useGlobalPageActions } from './hooks/usePageAgent';
import { buildGlobalActions, type ViewKey } from './lib/globalPageActions';
import { helpUrl, VIEW_HELP } from './lib/helpLinks';
import { toMembershipEntries, type ReliableListDiff } from './lib/reliableList';
import { fetchDashboardStructures } from './lib/dashboardSource';
import { findResearcherByUrlId } from './lib/researcherUrlId';
import { askText, showNotice } from './lib/confirm';
import { cardVariants } from './components/ui/card';

/**
 * @component App
 * @description Main entry point of the Druid application.
 */
function App() {
  const { t, i18n } = useLingui();
  const [currentView, setCurrentView] = useState<ViewState>(ViewState.RESEARCHERS_LIST);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  
  const [darkMode, setDarkMode] = useState(() => {
    if (typeof window !== 'undefined') {
      const savedTheme = localStorage.getItem('theme');
      if (savedTheme) return savedTheme === 'dark';
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  });

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('theme', 'light');
    }
  }, [darkMode]);

  const toggleTheme = () => setDarkMode(!darkMode);

  // Data loading delegated to the dedicated hook
  const { 
    researchers, 
    setResearchers, 
    structures, 
    loading, 
    error, 
    setError, 
    setLoading, 
    refreshData 
  } = useDruidData();

  const [selectedResearcher, setSelectedResearcher] = useState<Researcher | null>(null);
  const [selectedStructure, setSelectedStructure] = useState<Structure | null>(null);
  const [ldapDiff, setLdapDiff] = useState<LdapDiff | null>(null);
  /** Merge assistant: the two Annuaire rows (Grist rowIds) being merged. */
  const [mergeRowIds, setMergeRowIds] = useState<[number, number] | null>(null);
  // « Merge in series » (Tasks tab of the to-do page): pairs still to show after the current one, and the total.
  const [mergeQueue, setMergeQueue] = useState<{ rest: [number, number][]; total: number } | null>(null);
  const openMergePair = (rowIds: [number, number]) => { setMergeQueue(null); setMergeRowIds(rowIds); };
  /** Next pair of the series, or the end of it. */
  const nextMergePair = () => {
    if (!mergeQueue || !mergeQueue.rest.length) { setMergeQueue(null); setMergeRowIds(null); return; }
    const [next, ...rest] = mergeQueue.rest;
    setMergeQueue({ ...mergeQueue, rest });
    setMergeRowIds(next);
  };
  const [mergesRefreshKey, setFusionsRefreshKey] = useState(0);

  /** After a merge/restore: reload the data and, if the LDAP review page is open, its diff. */
  const afterMergeChange = async () => {
    setFusionsRefreshKey((k) => k + 1);
    await refreshData();
    if (ldapDiff) {
      try { setLdapDiff(await GristService.computeLdapDiff()); } catch (e) { console.warn('LDAP diff recompute after merge:', e); }
    }
  };
  // « Memberships to qualify » task (TaskPanel): qualifies the rows, then reloads; `origin` when the assistant does it.
  const qualifyDuplicates: QualifyHandler = async ({ rowIds, principalRowId, mode, endDate }, origin) => {
    const user = getUserInfo();
    await GristService.qualifyDoublon({ rowIds, principalRowId, mode, endDate, author: user.preferred_username || user.name || 'druid' }, origin);
    await afterMergeChange();
  };
  const [structDiff, setStructDiff] = useState<StructuresLdapDiff | null>(null);
  // Unified alignment page (docs/domaines/alignements.md): aggregates IdRef/ORCID/HAL/OpenAlex
  // into one view per person — state separate from the 4 legacy pages (kept, see plan §5).
  const [unifiedDiff, setUnifiedDiff] = useState<UnifiedAlignDiff | null>(null);
  const [unifiedMode, setUnifiedMode] = useState<AlignMode>('search');
  const [unifiedApplying, setUnifiedApplying] = useState(false);
  const unifiedDirtyRef = useRef(false);
  const [unifiedProgress, setUnifiedProgress] = useState<Partial<Record<UnifiedAlignSource, UnifiedRunProgress>> | null>(null);
  const isUnifiedRunning = (p: typeof unifiedProgress) => !!p && UNIFIED_ALIGN_SOURCES.some((s) => p[s]?.running);
  // LDAP affiliation (candidates by email for records without a uid)
  const [ldapCandDiff, setLdapCandDiff] = useState<LdapCandidatesDiff | null>(null);
  const [ldapCandProgress, setLdapCandProgress] = useState<LdapCandProgress | null>(null);
  const [ldapCandApplying, setLdapCandApplying] = useState(false);
  // Two-tab LDAP alignment (docs/domaines/ldap.md): `ldapDiff`
  // (LDAP ↔ Annuaire comparison) feeds the « Vérifier les existants » tab.
  const [ldapMode, setLdapMode] = useState<LdapAlignMode>('search');
  /** Page the researcher form returns to (save or back): the LDAP page when « Create » of its
   * « Arrivées et départs » tab opened the form, the list otherwise. */
  const [detailReturnView, setDetailReturnView] = useState<ViewState>(ViewState.RESEARCHERS_LIST);
  // « Mark as left » clicked row after row: the researchers are reloaded once the admin pauses.
  const departuresRefreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (currentView !== ViewState.RESEARCHER_DETAIL && currentView !== ViewState.LDAP_ALIGN) setDetailReturnView(ViewState.RESEARCHERS_LIST);
  }, [currentView]);
  const handleMarkDeparted = async (d: LdapDeparture, accountLabel: string, origin?: AuditOrigin) => {
    if (!d.researcher.uid) return;
    await GristService.markLdapDeparted(d.researcher.uid, d.since, accountLabel, origin);
    if (departuresRefreshTimer.current) clearTimeout(departuresRefreshTimer.current);
    departuresRefreshTimer.current = setTimeout(() => { refreshData(); }, 5000);
  };
  const [ldapProgress, setLdapProgress] = useState<LdapRunProgress | null>(null);
  const [ldapApplying, setLdapApplying] = useState(false);
  const loadLdapDiff = async () => {
    try { setLdapDiff(await GristService.computeLdapDiff()); }
    catch (err: any) { setError(apiErrorText(err) || t`Error computing the LDAP diff`); }
  };
  // « À traiter » section (docs/domaines/taches-doublons.md): tasks, conflicts and merges tabs, admin-only.
  // The task list is loaded once for admins (the pill counts the open ones); `?tab=` in the URL.
  const tasksEnabled = isSuperAdmin() && hasCapability('HAS_TASKS');
  // The task list itself is also read by the correspondents of « Mon suivi » (the tasks of their labs, /api/tasks).
  const tasksListEnabled = hasCapability('HAS_TASKS') && (isSuperAdmin() || canSeeFollowUp());
  const tasksState = useTasks(tasksListEnabled, isSuperAdmin());
  const conflictsState = useImportConflicts(tasksEnabled);
  const fieldConflictsState = useFieldConflicts(tasksEnabled);
  // Conflicts settled one by one: the researchers are reloaded once the admin pauses.
  const conflictsRefreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const afterConflictResolved = () => {
    conflictsState.reload();
    if (conflictsRefreshTimer.current) clearTimeout(conflictsRefreshTimer.current);
    conflictsRefreshTimer.current = setTimeout(() => { refreshData(); }, 8000);
  };
  const openConflictRecord = (record: number, uid: string) => {
    const r = researchers.find((res) => res.gristRowId === record) || (uid ? researchers.find((res) => res.uid === uid) : undefined);
    if (!r) { setError(t`Researcher not found in the loaded scope`); return; }
    handleResearcherSelect(r);
  };
  /** Opens a record by uid, back to the Administration (follow-up of the removals sent to the CRISalid graph). */
  const openResearcherByUid = (uid: string) => {
    const r = researchers.find((res) => res.uid === uid);
    if (!r) { setError(t`Researcher not found in the loaded scope`); return; }
    handleResearcherSelect(r, ViewState.ADMIN);
  };
  const [todoTab, setTodoTab] = useState<TodoTab>('taches');
  // « Mon suivi »: a correspondent's summary is read at load (the badge of the bar counts its actions); the
  // institution-wide one (every lab, no badge) only once the page is opened.
  const followUpAllowed = canSeeFollowUp();
  const institutionWideFollowUp = followsEveryLab();
  const followUpState = useFollowUp(followUpAllowed && (!institutionWideFollowUp || currentView === ViewState.FOLLOW_UP));
  const followUpBadge = badgeCount(followUpState.summary, institutionWideFollowUp);
  // Card of « Mon suivi » a screen was opened from: the banner « ← Mon suivi · LAB · n left » above it, until the
  // bar is used to go elsewhere.
  const [followUpOrigin, setFollowUpOrigin] = useState<{ family: FollowUpFamily; lab: string | null } | null>(null);
  /** Screen of a card of « Mon suivi », already filtered, for the viewers who can open it. */
  const followUpOpener = (family: FollowUpFamily): ((lab: string | null) => void) | undefined => {
    if (family === 'proposed' || family === 'review') {
      return canUseEstablishmentTools() || followsRole('identifiers')
        ? (lab) => {
          setFollowUpOrigin({ family, lab });
          setViewAndUrl(ViewState.UNIFIED_ALIGN);
          // Read by the alignment page when it mounts (after this handler).
          writeUrlKey(ALIGN_LAB_URL_KEY, lab ?? '');
          writeUrlKey(ALIGN_KIND_URL_KEY, family);
        }
        : undefined;
    }
    if (family === 'arrivals') {
      return hasCapability('HAS_LDAP') && (canUseEstablishmentTools() || followsRole('management'))
        ? (lab) => { setFollowUpOrigin({ family, lab }); setLdapMode('moves'); setViewAndUrl(ViewState.LDAP_ALIGN); }
        : undefined;
    }
    if (!tasksListEnabled) return undefined;
    return (lab) => {
      setFollowUpOrigin({ family, lab });
      if (isSuperAdmin()) openTodo('taches'); else setViewAndUrl(ViewState.TASKS);
      // Read by the task list when it mounts (after this handler).
      writeUrlKey(TASK_LAB_URL_KEY, lab ?? '');
      writeUrlKey(TASK_FAMILY_URL_KEY, family);
    };
  };
  /** What is left of the card the screen was opened from: the open tasks of the family, otherwise the summary. */
  const followUpRemaining = (): number | null => {
    if (!followUpOrigin) return null;
    const { family, lab } = followUpOrigin;
    if (family !== 'arrivals' && family !== 'proposed' && family !== 'review') {
      return tasksState.tasks ? openTasksOf(tasksState.tasks, family, lab, taskLabKey, isOpenStatus).length : null;
    }
    const labs = (followUpState.summary?.labs ?? []).filter((l) => !lab || l.lab === lab);
    return followUpState.summary ? familyTotal(labs, family) : null;
  };
  const followUpBanner = followUpOrigin && (
    <FollowUpBanner family={followUpOrigin.family} lab={followUpOrigin.lab} remaining={followUpRemaining()}
      onBack={() => {
        // Back on the page filtered as it was: the lab of the card the screen was opened from.
        writeUrlKey(FOLLOW_UP_LAB_URL_KEY, followUpOrigin.lab ?? '');
        setFollowUpOrigin(null);
        setViewAndUrl(ViewState.FOLLOW_UP);
        followUpState.reload();
      }} />
  );
  // « Off-reference values » tab of « To process » (lib/offReference.ts): computed once the list and structures load.
  const offReference = useMemo(
    () => (loading ? null : offReferenceSummary(researchers, teamReferenceOf(structures))),
    [loading, researchers, structures],
  );
  const [taskForm, setTaskForm] = useState<{ researcher: Researcher | null } | null>(null);
  const openTodo = (tab?: TodoTab) => {
    setViewAndUrl(ViewState.TASKS);
    if (tab) { setTodoTab(tab); setUrlState({ tab }); }
  };
  /** Opens the Druid record of a task's researcher (Grist row id first, uid_dyna fallback). */
  const openTaskResearcher = (task: Task) => {
    const r = researchers.find((res) => (task.chercheur ? res.gristRowId === task.chercheur : false))
      || (task.uid_dyna ? researchers.find((res) => res.uid === task.uid_dyna) : undefined);
    if (!r) { setError(t`Researcher of the task not found in the loaded scope`); return; }
    handleResearcherSelect(r);
  };
  const [reliableListOpen, setReliableListOpen] = useState(false);
  const [siteImportOpen, setSiteImportOpen] = useState(false);
  const [fileImportOpen, setFileImportOpen] = useState(false);
  // « Tableau de bord » section (druid-biblio): available slugs + preselected structure.
  const [dashboardSlugs, setDashboardSlugs] = useState<string[]>([]);
  const [dashboardStruct, setDashboardStruct] = useState<string | null>(null);
  // Report open in the « Mes rapports » editor (null = the list).
  const [reportId, setReportId] = useState<number | null>(null);

  useEffect(() => {
    fetchDashboardStructures()
      .then((d) => setDashboardSlugs(d.slugs))
      .catch(() => setDashboardSlugs([]));
  }, []);

  /** druid-biblio slug matching a structure acronym (alphanumeric comparison). */
  const dashboardSlugFor = (acronym?: string): string | null => {
    const norm = (s: string) =>
      s.toLowerCase().replace(/\u00b2/g, '2').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
    if (!acronym) return null;
    const target = norm(acronym);
    if (!target) return null;
    return dashboardSlugs.find((slug) => norm(slug) === target) ?? null;
  };

  /** Opens the dashboard section on a given structure. */
  const openDashboardFor = (slug: string) => {
    setDashboardStruct(slug);
    setViewAndUrl(ViewState.DASHBOARD);
  };

  /** Keys written by the dashboard (DashboardPage) and by the People filters (useResearcherFilters):
   *  dropped when jumping from one section to the other so that the target reads a clean URL. */
  const DASHBOARD_URL_KEYS = ['struct', 'tab', 'from', 'to', 'perimetre'];
  const PEOPLE_URL_KEYS = ['search', 'presence', 'ldap', 'status', 'validation', 'employer', 'lab', 'membership', 'grade', 'contractType', 'pole', 'parcours', 'mode'];
  const replaceUrlKeys = (drop: string[], set: Record<string, string>) => {
    const p = new URLSearchParams(window.location.search);
    for (const k of drop) p.delete(k);
    for (const [k, v] of Object.entries(set)) p.set(k, v);
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?${p.toString()}`);
  };

  /** People › « All the headcount analyses »: Tableau de bord › People › Headcount on the lab of
   *  the filter when it has a dashboard, else the default structure (D4 of
   *  docs/domaines/tableau-de-bord.md). */
  const openStaffDashboard = (labAcronym: string | null) => {
    const slug = (labAcronym && dashboardSlugFor(labAcronym))
      || (dashboardSlugs.includes('univ-nantes') ? 'univ-nantes' : dashboardSlugs[0]);
    if (!slug) return;
    replaceUrlKeys(PEOPLE_URL_KEYS, { tab: 'staff' });
    openDashboardFor(slug);
  };

  /** Tableau de bord › Headcount › « Open the list in People »: the list filtered on the lab. */
  const openPeopleForLab = (labAcronym: string | null) => {
    replaceUrlKeys([...DASHBOARD_URL_KEYS, ...PEOPLE_URL_KEYS], labAcronym ? { lab: labAcronym } : {});
    setViewAndUrl(ViewState.RESEARCHERS_LIST);
  };

  // Administration section: requested tab + structure to preselect
  // in the ETL console (from the URL or the dashboard's « Configurer » button).
  const [adminTab, setAdminTab] = useState<AdminTab | null>(null);
  const [adminStruct, setAdminStruct] = useState<string | null>(null);
  const openAdmin = (tab: AdminTab, struct: string | null = null) => {
    setAdminTab(tab);
    setAdminStruct(struct);
    setViewAndUrl(ViewState.ADMIN);
  };

  // Sync with the URL (on load and on the browser's back/forward: `urlVersion` then
  // re-runs the record selection below).
  const [urlVersion, setUrlVersion] = useState(0);
  const { setUrlState } = useUrlState<{ page: string | null; id: string | null; tab: string | null }>(
    { page: ViewState.RESEARCHERS_LIST, id: null, tab: null },
    (newState) => {
      setUrlVersion((v) => v + 1);
      // Legacy « Doublons » page and tab (dropped on 2026-11-28) → « À traiter », first tab available.
      if (String(newState.page) === 'DUPLICATES') { setCurrentView(ViewState.TASKS); setTodoTab('taches'); return; }
      const todoTab = newState.page === ViewState.TASKS ? todoTabOf(newState.tab) : null;
      if (todoTab) setTodoTab(todoTab);
      if (newState.page === ViewState.REPORTS) {
        const n = Number(newState.id);
        setReportId(Number.isInteger(n) && n > 0 ? n : null);
      }
      if (newState.page) setCurrentView(newState.page as ViewState);
    }
  );
  // People a report can be shared with: login ids are the Annuaire uid on Keycloak instances,
  // the e-mail behind Cloudflare Access (then the logged-in id itself is an e-mail).
  const shareCandidates = useMemo(() => {
    const byEmail = getUserInfo().preferred_username.includes('@');
    return researchers
      .map((r) => ({ id: (byEmail ? r.email : r.uid) ?? '', label: r.displayName }))
      .filter((c) => c.id);
  }, [researchers]);
  const openReport = (id: number | null) => {
    setReportId(id);
    setCurrentView(ViewState.REPORTS);
    setUrlState({ page: ViewState.REPORTS, id: id == null ? null : String(id) }, { push: true });
  };

  // Effect selecting the entity when an ID is present in the URL (once the data is loaded)
  useEffect(() => {
    if (loading) return;
    
    const params = new URLSearchParams(window.location.search);
    const id = params.get('id');
    const page = params.get('page');

    // Shared links: ?page=ADMIN&tab=… (+ struct), and the former dashboard tabs
    // (console/streamlit/rights, before the Administration section of 2026-09-10).
    const tab = params.get('tab');
    const legacyAdminTab: AdminTab | null =
      tab === 'console' || tab === 'streamlit' ? 'console' : tab === 'rights' ? 'rights' : null;
    if (page === ViewState.ADMIN && (tab === 'establishment' || tab === 'console' || tab === 'rights' || tab === 'media' || tab === 'institutions' || tab === 'calls')) {
      setAdminTab(tab);
      setAdminStruct(params.get('struct'));
    } else if (page === ViewState.DASHBOARD && legacyAdminTab) {
      openAdmin(legacyAdminTab, params.get('struct'));
    }

    if (id && page === ViewState.RESEARCHER_DETAIL && researchers.length > 0) {
      // public id (uid or the person's UUID), former ext_ uid, g<rowId> of the task links, old G-<rowId> URLs
      const r = findResearcherByUrlId(researchers, id);
      // `researchers` is already filtered by rights (see useDruidData): an id
      // outside the scope (or nonexistent) matches nothing → fall back to the list
      // rather than leaving an empty record displayed.
      if (r) setSelectedResearcher(r); else setViewAndUrl(ViewState.RESEARCHERS_LIST, false);
    } else if (id && page === ViewState.STRUCTURE_DETAIL && structures.length > 0) {
      const s = structures.find(st => st.id === id);
      if (s) setSelectedStructure(s); else setViewAndUrl(ViewState.STRUCTURES_LIST, false);
    }
  }, [loading, researchers, structures, urlVersion]);

  // Unified alignment page: (re)loads the aggregated diff on opening and on mode change —
  // no heavy run here (see rerunUnifiedAlign), same contract as the 4 legacy pages.
  useEffect(() => {
    if (currentView !== ViewState.UNIFIED_ALIGN) return;
    if (isUnifiedRunning(unifiedProgress)) return;
    loadUnifiedDiff(unifiedMode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentView, unifiedMode]);
  useEffect(() => {
    if (currentView !== ViewState.UNIFIED_ALIGN && unifiedDirtyRef.current) {
      unifiedDirtyRef.current = false;
      refreshData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentView]);

  // LDAP alignment page: loads both comparisons on entry (cache reads, no heavy
  // run) — candidates (missing tab) and LDAP ↔ Annuaire diff (existing tab + list
  // « uid LDAP sans fiche » of the missing tab).
  useEffect(() => {
    if (currentView !== ViewState.LDAP_ALIGN) return;
    if (!ldapCandProgress?.running) {
      GristService.computeLdapCandidatesDiff()
        .then(setLdapCandDiff)
        .catch((err) => setError(apiErrorText(err) || t`Error reading LDAP candidates`));
    }
    if (!ldapProgress?.running && !ldapDiff) loadLdapDiff();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentView]);

  // Rights management: Groups restricted to the super admin; the list of
  // Structures + alignment tools (LDAP, IdRef, ORCID, HAL, OpenAlex)
  // restricted to institution-level rights (see lib/auth.canUseEstablishmentTools).
  // The Sidebar already hides their nav entries; this guard covers direct access
  // by URL (?page=GROUPS_LIST…). The record of one's own structure
  // (STRUCTURE_DETAIL) remains accessible with lab-level rights.
  useEffect(() => {
    // « À traiter » (duplicates + tasks): admins only (decision of 2026-09-23), like /api/tasks.
    // The task list and the LDAP arrivals also open to the correspondents of « Mon suivi » (their labs only).
    const superAdminOnly: ViewState[] = [ViewState.GROUPS_LIST];
    // The alignment page also opens to the identifiers correspondents (their labs only, restricted runs).
    const establishmentOnly: ViewState[] = [ViewState.STRUCTURES_LIST];
    if ((superAdminOnly.includes(currentView) && !isSuperAdmin()) ||
        (establishmentOnly.includes(currentView) && !canUseEstablishmentTools()) ||
        (currentView === ViewState.TASKS && !isSuperAdmin() && !tasksListEnabled) ||
        (currentView === ViewState.LDAP_ALIGN && !canUseEstablishmentTools() && !followsRole('management')) ||
        (currentView === ViewState.UNIFIED_ALIGN && !canUseEstablishmentTools() && !followsRole('identifiers')) ||
        (currentView === ViewState.FOLLOW_UP && !canSeeFollowUp()) ||
        (currentView === ViewState.LDAP_ALIGN && !hasCapability('HAS_LDAP'))) {
      setViewAndUrl(ViewState.RESEARCHERS_LIST, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentView]);

  /** Reruns the LDAP search server-side then reloads the diff (polling). */
  const rerunLdapCandidates = async () => {
    try {
      setError('');
      setLdapCandProgress({ running: true, total: 0, done: 0, matched: 0 });
      const trig = await fetch('/api/sync-ldap-candidates-trigger');
      if (!trig.ok && trig.status !== 409) {
        const d = await trig.json().catch(() => ({}));
        throw new Error(d.error || t`LDAP search trigger failed: ${trig.status}`);
      }
      for (;;) {
        await new Promise((r) => setTimeout(r, 2000));
        const pr = await fetch('/api/sync-ldap-candidates-progress', { cache: 'no-store' });
        const p = await pr.json().catch(() => ({ running: false }));
        setLdapCandProgress(p);
        if (p.error) throw new Error(`Recherche LDAP: ${p.error}`);
        if (!p.running) break;
      }
      const diff = await GristService.computeLdapCandidatesDiff();
      setLdapCandDiff(diff);
    } catch (err: any) {
      setLdapCandProgress((prev) => (prev ? { ...prev, running: false } : prev));
      setError(apiErrorText(err) || t`Error during the LDAP search`);
    }
  };

  /** Applies the affiliation of resolved entries (writes uid_dyna + extra fields). With an origin (the assistant), the
   * error is thrown again for the chat and the numbers are returned. */
  const handleApplyLdapCandidates = async (entries: LdapResolved[], origin?: AuditOrigin): Promise<{ updated: number; skipped: number }> => {
    try {
      setLdapCandApplying(true);
      const { updated, skippedDuplicates } = await GristService.applyLdapCandidates(entries, origin);
      setError('');
      await refreshData();
      const diff = await GristService.computeLdapCandidatesDiff();
      setLdapCandDiff(diff);
      const skippedMsg = skippedDuplicates.length
        ? t`\n${skippedDuplicates.length} skipped: uid already carried by another row of the same lab (${skippedDuplicates.map((s) => `${s.uid} → G-${s.existingRowId}`).join(', ')}) — use “Merge”.`
        : '';
      if (!origin) void showNotice({ title: t`LDAP attachment: ${updated} record(s) attached (uid_dyna written to the directory).${skippedMsg}` });
      return { updated, skipped: skippedDuplicates.length };
    } catch (err: any) {
      setError(apiErrorText(err) || t`Error attaching LDAP records`);
      // Batched writes: a partial failure has already written the previous batches to Grist (code
      // review lot 6a, finding 1) — without this resync, the review stayed displayed as if NOTHING had
      // been written, inviting a redundant re-apply of rows already up to date.
      if (err.updated) {
        await refreshData();
        try { setLdapCandDiff(await GristService.computeLdapCandidatesDiff()); } catch { /* stale diff, will retry on next load */ }
        void showNotice({ title: t`LDAP attachment interrupted after ${err.updated} record(s) written — ${apiErrorText(err)}` });
      }
      if (origin) throw new Error(apiErrorText(err));
      return { updated: 0, skipped: 0 };
    } finally {
      setLdapCandApplying(false);
    }
  };

  const handleResearcherSelect = (researcher: Researcher, returnView: ViewState = ViewState.RESEARCHERS_LIST) => {
    setSelectedResearcher(researcher);
    setDetailReturnView(returnView);
    setCurrentView(ViewState.RESEARCHER_DETAIL);
    setUrlState({ page: ViewState.RESEARCHER_DETAIL, id: researcher.id }, { push: true });
  };

  const handleStructureSelect = (structure: Structure) => {
    setSelectedStructure(structure);
    setCurrentView(ViewState.STRUCTURE_DETAIL);
    setUrlState({ page: ViewState.STRUCTURE_DETAIL, id: structure.id }, { push: true });
  };

  /** Navigates to a page. `push` adds a history entry (back button); redirects of the
   *  guards (record not found, missing rights) replace the current one instead. */
  const setViewAndUrl = (view: ViewState, push = true) => {
    setCurrentView(view);
    if (view === ViewState.REPORTS) setReportId(null); // the menu opens the list
    setUrlState({ page: view, id: null }, { push });
  };

  /** New record; with `ldapUid` (« Create » of the LDAP arrivals) the form fills itself from LDAP
   * and returns to the LDAP page. */
  const handleNewResearcher = (ldapUid?: string) => {
    const newResearcher = blankResearcher(ldapUid);
    setSelectedResearcher(newResearcher);
    setDetailReturnView(ldapUid ? ViewState.LDAP_ALIGN : ViewState.RESEARCHERS_LIST);
    setCurrentView(ViewState.RESEARCHER_DETAIL);
  };

  /** Outbound flow to SoVisu+ (Administration): regenerates the two cdb files — structures.csv
   *  first (from Grist), then people.csv, whose main_research_structure points at the structures'
   *  local_id. Stops at the first failure so people.csv never references a structure missing from
   *  structures.csv. */
  /** Writes structures.csv then people.csv for SoVisu+; throws on failure. */
  const exportToSovisu = async (): Promise<{ structures: number; people: number; skipped: number }> => {
    setLoading(true);
    try {
      const sRes = await fetch('/api/sync-structures-csv', { method: 'POST' });
      const sData = await sRes.json();
      if (!sRes.ok) throw new Error(sData.error || t`Server error`);
      const pRes = await fetch('/api/sync-sovisuplus', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ researchers, structures }),
      });
      const pData = await pRes.json();
      if (!pRes.ok) throw new Error(pData.error || t`Server error`);
      return { structures: sData.count, people: pData.count, skipped: pData.skipped ?? 0 };
    } finally {
      setLoading(false);
    }
  };
  const handleSyncToSovisu = async () => {
    setError('');
    try {
      const r = await exportToSovisu();
      void showNotice({ title: t`SoVisu+ files updated: ${r.structures} structures (structures.csv), ${r.people} people (people.csv)${r.skipped ? t`, ${r.skipped} not exported (no uid, or no harvestable identifier)` : ''}.` });
    } catch (err: any) {
      setError(apiErrorText(err) || t`Error synchronizing with SoVisu+`);
    }
  };

  /** « Vérifier les existants » tab: regenerates the LDAP cache server-side (background job,
   *  ~93,000 accounts, see docs/decisions/0013-configuration-par-instance-json.md) then recomputes the diff. */
  const rerunLdapVerify = async () => {
    if (!hasCapability('HAS_SERVER_JOBS')) {
      setError(t`LDAP synchronization: unavailable on this instance (no server job) — the comparison on the existing cache can still be viewed.`);
      return;
    }
    try {
      setError('');
      setLdapProgress({ running: true, total: 0, done: 0 });
      const trig = await fetch('/api/sync-ldap-trigger');
      // 409 = a run is already in progress: simply switch to tracking.
      if (!trig.ok && trig.status !== 409) {
        const d = await trig.json().catch(() => ({}));
        throw new Error(d.error || t`LDAP synchronization trigger failed: ${trig.status}`);
      }
      for (;;) {
        await new Promise((r) => setTimeout(r, 2000));
        const pr = await fetch('/api/sync-ldap-progress', { cache: 'no-store' });
        const p = await pr.json().catch(() => ({ running: false }));
        setLdapProgress(p);
        if (p.error) throw new Error(`Synchronisation LDAP: ${p.error}`);
        if (!p.running) break;
      }
      setLdapProgress(null);
      await loadLdapDiff();
    } catch (err: any) {
      setLdapProgress(null);
      setError(apiErrorText(err) || t`Error during the LDAP synchronization`);
    }
  };

  const handleApplyLdap = async (ids: string[], origin?: AuditOrigin): Promise<number> => {
    if (!ldapDiff) return 0;
    try {
      setLdapApplying(true);
      const { updated } = await GristService.applyLdapUpdates(ldapDiff, ids, origin);
      setError('');
      await refreshData();
      await loadLdapDiff();
      if (!origin) void showNotice({ title: t`LDAP update applied: ${updated} record(s) written to the directory.` });
      return updated;
    } catch (err: any) {
      setError(apiErrorText(err) || t`Error writing the LDAP updates`);
      // Batched writes: a partial failure has already written the previous batches to Grist (code
      // review lot 6a, finding 1) — without this resync, the review stayed displayed as if NOTHING had
      // been written, inviting a redundant re-apply of rows already up to date.
      if (err.updated) {
        await refreshData();
        try { setLdapDiff(await GristService.computeLdapDiff()); } catch { /* stale diff, will retry on next load */ }
        void showNotice({ title: t`LDAP write interrupted after ${err.updated} record(s) written — ${apiErrorText(err)}` });
      }
      if (origin) throw new Error(apiErrorText(err));
      return 0;
    } finally {
      setLdapApplying(false);
    }
  };

  // Import of a reliable list (decision 0017): confirmations and membership ends of the matched memberships.
  const handleApplyReliableList = async (diff: ReliableListDiff, clearEmploymentEnd: ReadonlySet<string>) => {
    try {
      setLoading(true);
      const written = await GristService.confirmMemberships(toMembershipEntries(diff, { clearEmploymentEnd }));
      setError('');
      setReliableListOpen(false);
      await refreshData();
      void showNotice({ title: t`List applied: ${written} membership(s) written to the directory.` });
    } catch (err: any) {
      setError(apiErrorText(err) || t`Error applying the list`);
    } finally {
      setLoading(false);
    }
  };

  /** « Confirm the membership » / « Declare a departure » of the detail view: writes, then reloads the directory (the
   * presence follows from the new dates). Throws to keep the panel open with the error. */
  const handleConfirmMemberships = async (entries: MembershipListEntry[], origin?: AuditOrigin) => {
    await GristService.confirmMemberships(entries, origin);
    await refreshData();
  };

  const handleSaveResearcher = async (updatedResearcher: Researcher, origin?: AuditOrigin): Promise<boolean> => {
    try {
      setLoading(true);
      if (updatedResearcher.id.startsWith('NEW-')) {
        await GristService.createResearcher(updatedResearcher, origin);
      } else {
        await GristService.updateResearcher(updatedResearcher, origin);
      }
      await refreshData(); // Refresh to see the new record
      if (detailReturnView === ViewState.LDAP_ALIGN) setViewAndUrl(ViewState.LDAP_ALIGN, false);
      else setCurrentView(ViewState.RESEARCHERS_LIST);
      setDetailReturnView(ViewState.RESEARCHERS_LIST);
      return true;
    } catch (err: any) {
      setError(apiErrorText(err) || t`Error while saving`);
      return false;
    } finally {
      setLoading(false);
    }
  };

  /** « Delete the record » of the detail view: logged in the merge log first, then back to the list. Throws to keep the
   * confirmation open with the error. */
  const handleDeleteResearcher = async (researcher: Researcher, note: string) => {
    if (!researcher.gristRowId) throw new Error(t`This record has no directory row.`);
    const user = getUserInfo();
    try {
      await GristService.deleteResearcher(researcher.gristRowId, { author: user?.preferred_username || user?.name || 'druid', note: note || undefined });
    } catch (err: any) {
      throw new Error(apiErrorText(err) || t`Error deleting the record`);
    }
    setSelectedResearcher(null);
    setViewAndUrl(detailReturnView === ViewState.RESEARCHER_DETAIL ? ViewState.RESEARCHERS_LIST : detailReturnView);
    setDetailReturnView(ViewState.RESEARCHERS_LIST);
    await refreshData();
  };

  const handleStructuresLdapImport = async () => {
    try {
      setLoading(true);
      setError('');
      // Triggers + polls /api/sync-structures-ldap-progress (lot 2, same pattern as handleSyncLdap).
      try {
        const trig = await fetch('/api/sync-structures-ldap-trigger');
        if (!trig.ok && trig.status !== 409) {
          const d = await trig.json().catch(() => ({}));
          console.warn('Sync structures LDAP:', d.error || trig.status);
        } else {
          for (;;) {
            await new Promise((r) => setTimeout(r, 2000));
            const pr = await fetch('/api/sync-structures-ldap-progress', { cache: 'no-store' });
            const p = await pr.json().catch(() => ({ running: false }));
            if (p.error) { console.warn('Sync structures LDAP:', p.error); break; }
            if (!p.running) break;
          }
        }
      } catch (e) {
        console.warn('LDAP structures sync endpoint unreachable, diff on the existing cache.');
      }
      const diff = await GristService.computeStructuresLdapDiff();
      setStructDiff(diff);
    } catch (err: any) {
      setError(apiErrorText(err) || t`Error computing the LDAP structures diff`);
    } finally {
      setLoading(false);
    }
  };

  const handleApplyStructuresLdap = async (updateIds: string[], createKeys: string[]) => {
    if (!structDiff) return;
    try {
      setLoading(true);
      const { updated, created } = await GristService.applyStructuresLdapUpdates(structDiff, updateIds, createKeys);
      setError('');
      setStructDiff(null);
      await refreshData();
      void showNotice({ title: t`LDAP structures: ${updated} updated, ${created} created in the directory.` });
    } catch (err: any) {
      setError(apiErrorText(err) || t`Error writing the LDAP structures`);
    } finally {
      setLoading(false);
    }
  };

  /** « Nouvelle structure » page (list button, or « Ajouter une équipe… » from a researcher record:
   *  level « Équipe » + lab prefilled). Unsaved changes of the originating record are lost. */
  const handleCreateStructure = (init: Partial<Structure> = {}) => {
    setSelectedStructure(GristService.blankStructure(init));
    setCurrentView(ViewState.STRUCTURE_DETAIL);
    setUrlState({ page: ViewState.STRUCTURE_DETAIL, id: null }, { push: true });
  };

  /** Saves (or creates) a structure; false when it failed (the error is shown). `origin`: the assistant. */
  const handleSaveStructure = async (updatedStructure: Structure, origin?: AuditOrigin): Promise<boolean> => {
    try {
      setLoading(true);
      if (updatedStructure.id === NEW_STRUCTURE_ID) await GristService.createStructure(updatedStructure, structures, origin);
      else await GristService.updateStructure(updatedStructure, origin);
      await refreshData(); // Refresh data
      setCurrentView(ViewState.STRUCTURES_LIST);
      return true;
    } catch (err: any) {
      setError(apiErrorText(err) || t`Error saving the structure`);
      return false;
    } finally {
      setLoading(false);
    }
  };


  /** « Identité mêlée »: same review row as a rejection, with the « Identité mêlée » decision and a note (who owns what). */
  const askMixedNote = (displayName: string, candidateId: string): Promise<string | null> => askText({
    title: t`Flag profile ${candidateId} as “Mixed identity” for ${displayName}?`,
    label: t`Note (optional)`,
    placeholder: t`Who owns what, what should be split…`,
    multiline: true,
    confirmLabel: t`Flag`,
  });
  /** Loads the flat unified diff (re-reads the 4 caches + Annuaire via computeUnifiedAlignDiff,
   *  NO heavy run). Used when opening the page, on mode change, and after each
   *  apply. */
  const loadUnifiedDiff = async (mode: AlignMode) => {
    try {
      setError('');
      setUnifiedDiff(await GristService.computeUnifiedAlignDiff(UNIFIED_ALIGN_SOURCES, mode));
    } catch (err: any) {
      setError(apiErrorText(err) || t`Error loading the unified view`);
    }
  };
  /** « Rechercher partout »: runs runUnifiedAlign (lot 1) on the 4 sources in parallel, tracks
   *  the aggregated progress, reloads the diff at the end. `labo`/`group`: always provided by
   *  UnifiedAlignPage (never a global run, see docs/domaines/alignements.md). */
  const rerunUnifiedAlign = async (mode: AlignMode, labo?: string, group?: AlignGroup, choice?: AlignLaunchChoice) => {
    if (!hasCapability('HAS_SERVER_JOBS')) {
      setError(t`Unified alignment: unavailable on this instance (no server job to launch a run) — the review of already computed candidates can still be viewed.`);
      return;
    }
    try {
      setError('');
      setUnifiedProgress({});
      await runUnifiedAlign(choice?.sources ?? UNIFIED_ALIGN_SOURCES, mode, {
        labo, group, force: choice?.force, limits: choice?.limits, record: choice?.record,
        onProgress: (src, p) => setUnifiedProgress((prev) => ({ ...prev, [src]: p })),
      });
      setUnifiedProgress(null);
      await loadUnifiedDiff(mode);
    } catch (err: any) {
      setUnifiedProgress(null);
      setError(apiErrorText(err) || t`Error during the unified alignment`);
    }
  };
  /** Applies the updates already grouped per record (buildUnifiedUpdates, in UnifiedAlignPage).
   *  Unlike handleApplyAlign/handleApplyIdref (row-by-row in-memory removal), we simply
   *  reload the diff: a unified row can mix several sources, so a surgical removal
   *  would be much more complex for an uncertain gain (lot 5, to revisit if the
   *  reload turns out to be too slow in practice). */
  const handleApplyUnified = async (selection: UnifiedSelection, origin?: AuditOrigin): Promise<number> => {
    try {
      setUnifiedApplying(true);
      const { updated } = await GristService.applyUnifiedSelection({ mode: unifiedMode, ...selection }, origin);
      setError('');
      unifiedDirtyRef.current = true;
      await loadUnifiedDiff(unifiedMode);
      return updated;
    } catch (err: any) {
      setError(apiErrorText(err) || t`Error writing (unified view)`);
      return 0;
    } finally {
      setUnifiedApplying(false);
    }
  };
  /** « Mettre à jour » of a replaced IdRef record (verify mode): written by the server, then the diff is reloaded. */
  const handleApplyIdrefRedirection = async (rowId: string, ppn: string, origin?: AuditOrigin): Promise<number> => {
    try {
      setUnifiedApplying(true);
      const { updated } = await GristService.applyIdrefRedirection(rowId, ppn, origin);
      setError('');
      unifiedDirtyRef.current = true;
      await loadUnifiedDiff(unifiedMode);
      return updated;
    } catch (err: any) {
      setError(apiErrorText(err) || t`Error writing (unified view)`);
      return 0;
    } finally {
      setUnifiedApplying(false);
    }
  };
  /** Rejection / mixed identity from the unified view: same per-source blacklist as the legacy
   *  pages (Alignement_IdRef for IdRef, Alignement_<SOURCE> otherwise), then removal of the candidate
   *  IN MEMORY (no reload: the selections in progress would be lost). */
  const handleRejectUnifiedCandidate = async (
    src: UnifiedAlignSource, row: { id: string; uid: string; displayName: string; labo?: string },
    candidate: AlignCandidate | IdrefCandidate, candidateCount = 1, decision: ReviewDecision = 'Rejeté', note = '', origin?: AuditOrigin,
  ): Promise<boolean> => {
    try {
      setUnifiedApplying(true);
      await GristService.rejectUnifiedCandidate(src, row, candidate, candidateCount, decision, note, origin);
      setError('');
      const candId = unifiedCandidateId(src, candidate);
      setUnifiedDiff((prev) => {
        if (!prev) return prev;
        const rows = prev.rows.map((r) => {
          if (r.id !== row.id || !r.sources[src]) return r;
          const cell = { ...r.sources[src]! };
          cell.fill = cell.fill?.filter((f) => unifiedCandidateId(src, f.candidate) !== candId);
          const cands = cell.ambiguous?.candidates.filter((c) => unifiedCandidateId(src, c) !== candId);
          cell.ambiguous = cands?.length ? { candidates: cands } : undefined;
          cell.status = cell.fill?.length ? 'strong' : cell.ambiguous ? 'ambiguous' : cell.arbitrate ? 'arbitrate' : cell.redirection ? 'redirect' : cell.conflicts?.length ? 'conflict' : cell.existing?.length ? 'present' : 'not_found';
          return { ...r, sources: { ...r.sources, [src]: cell } };
        });
        return { ...prev, rows };
      });
      return true;
    } catch (err: any) {
      setError(apiErrorText(err) || t`Error rejecting the candidate`);
      return false;
    } finally {
      setUnifiedApplying(false);
    }
  };
  const handleMixedUnifiedCandidate = async (src: UnifiedAlignSource, row: { id: string; uid: string; displayName: string; labo?: string }, candidate: AlignCandidate | IdrefCandidate, candidateCount = 1): Promise<boolean> => {
    const note = await askMixedNote(row.displayName || row.uid, unifiedCandidateId(src, candidate));
    if (note === null) return false;
    return handleRejectUnifiedCandidate(src, row, candidate, candidateCount, DECISION_MIXED, note);
  };
  const renderContent = () => {
    // Read-only instance (READ_ONLY, public demo): the edit entry points are not passed down, so
    // the views hide their buttons; lib/readOnly.ts rejects any write that would remain.
    const writable = canWrite();
    switch (currentView) {
      case ViewState.RESEARCHERS_LIST:
        return (
          <ResearcherList 
            researchers={researchers}
            setResearchers={setResearchers}
            onSelectResearcher={handleResearcherSelect}
            onNewResearcher={writable ? () => handleNewResearcher() : undefined}
            loading={loading}
            onManualSync={() => refreshData()}
            onOpenDuplicates={isSuperAdmin() ? () => openTodo() : undefined}
            duplicatesCount={tasksState.openCount + conflictsState.openCount + fieldConflictsState.openCount}
            onMergeResearchers={writable ? (rowIds) => setMergeRowIds(rowIds) : undefined}
            onImportReliableList={writable && hasCapability('HAS_PRESENCE') ? () => setReliableListOpen(true) : undefined}
            onImportSite={writable && canUseEstablishmentTools() ? () => setSiteImportOpen(true) : undefined}
            onImportFile={writable && canUseEstablishmentTools() ? () => setFileImportOpen(true) : undefined}
            onOpenStaffDashboard={dashboardSlugs.length > 0 ? openStaffDashboard : undefined}
            structures={structures}
          />
        );
      case ViewState.RESEARCHER_DETAIL:
        if (!selectedResearcher) return null;
        return (
          <ResearcherDetail
            researcher={selectedResearcher}
            structures={structures}
            onBack={() => { setViewAndUrl(detailReturnView); setDetailReturnView(ViewState.RESEARCHERS_LIST); }}
            autoLdapLookup={detailReturnView === ViewState.LDAP_ALIGN && selectedResearcher.id.startsWith('NEW-') && !!selectedResearcher.uid}
            onSave={writable ? handleSaveResearcher : undefined}
            onConfirmMemberships={writable ? handleConfirmMemberships : undefined}
            onDelete={writable && canUseEstablishmentTools() && hasCapability('HAS_RECORD_DELETE') ? handleDeleteResearcher : undefined}
            isSaving={loading}
            onNavigateToStructure={(id) => {
              const st = structures.find(s => s.id === id);
              if (st) {
                handleStructureSelect(st);
              }
            }}
            onCreateTeam={writable ? (lab) => handleCreateStructure({ level: StructureLevel.EQUIPE, type: 'TEAM', parentStructure: lab }) : undefined}
            onReportTask={tasksEnabled ? (r) => setTaskForm({ researcher: r }) : undefined}
            researchers={researchers}
            onOpenResearcher={(id) => {
              const r = researchers.find((x) => x.id === id);
              if (r) { handleResearcherSelect(r, detailReturnView); window.scrollTo({ top: 0 }); }
            }}
          />
        );
      case ViewState.STRUCTURES_LIST:
        return <StructureList structures={structures} onSelectStructure={handleStructureSelect} loading={loading} onManualSync={() => refreshData()} onLdapImport={hasCapability('HAS_LDAP') ? handleStructuresLdapImport : undefined} onCreate={writable ? () => handleCreateStructure() : undefined} />;
      case ViewState.STRUCTURE_DETAIL:
        if (!selectedStructure) return null;
        return (
          <StructureDetail
            structure={selectedStructure}
            allStructures={structures}
            onBack={() => setViewAndUrl(ViewState.STRUCTURES_LIST)}
            onSave={writable ? handleSaveStructure : undefined}
            isSaving={loading}
            dashboardSlug={dashboardSlugFor(selectedStructure.acronym)}
            onOpenDashboard={openDashboardFor}
            isNew={selectedStructure.id === NEW_STRUCTURE_ID}
          />
        );
      case ViewState.GROUPS_LIST:
        return (
          <GroupList
            researchers={researchers}
            setResearchers={setResearchers}
            onOpenDashboard={openDashboardFor}
          />
        );
      case ViewState.UNIFIED_ALIGN: {
        // A correspondent for the identifiers: the people of its labs, restricted runs, no structure tab
        // (institution-wide).
        const restricted = !canUseEstablishmentTools();
        return (
          <div className="flex flex-col h-full">
          {followUpBanner}
          <div className="flex-1 min-h-0">
          <UnifiedAlignPage
            diff={unifiedDiff}
            mode={unifiedMode}
            onModeChange={(m) => { setUnifiedDiff(null); setUnifiedMode(m); }}
            progress={unifiedProgress}
            applying={unifiedApplying}
            onRerunAll={rerunUnifiedAlign}
            onStop={stopUnifiedRun}
            onApply={writable ? handleApplyUnified : undefined}
            onApplyRedirection={writable ? handleApplyIdrefRedirection : undefined}
            onRejectCandidate={writable ? (src, row, cand, count) => handleRejectUnifiedCandidate(src, row, cand, count) : undefined}
            onAssistantReject={writable ? (src, row, cand, count, mixed, note) =>
              handleRejectUnifiedCandidate(src, row, cand, count, mixed ? DECISION_MIXED : 'Rejeté', note, 'assistant') : undefined}
            onMixedCandidate={writable ? handleMixedUnifiedCandidate : undefined}
            structuresWritable={hasCapability('HAS_STRUCTURE_IDS') && !restricted ? writable : null}
            restricted={restricted}
          />
          </div>
          </div>
        );
      }
      case ViewState.LDAP_ALIGN:
        // A correspondent for the lab management: the arrivals and departures of its labs, nothing else of the page.
        if (!canUseEstablishmentTools()) {
          return (
            <div className="flex flex-col h-full">
              {followUpBanner}
              <div className="flex-1 min-h-0">
                <LdapMovesPanel researchers={researchers} structures={structures} lab={followUpOrigin?.lab ?? null}
                  onAttached={writable ? () => { void refreshData(); } : undefined}
                  onOpenResearcher={(r) => handleResearcherSelect(r, ViewState.LDAP_ALIGN)}
                  onMarkDeparted={writable ? handleMarkDeparted : undefined} />
              </div>
            </div>
          );
        }
        return (
          <div className="flex flex-col h-full">
          {followUpBanner}
          <div className="flex-1 min-h-0">
          <LdapAlignPage
            mode={ldapMode}
            onModeChange={setLdapMode}
            candDiff={ldapCandDiff}
            candProgress={ldapCandProgress}
            candApplying={ldapCandApplying}
            onRerunCandidates={rerunLdapCandidates}
            onApplyCandidates={(entries) => { void handleApplyLdapCandidates(entries); }}
            onMerge={(rowIds) => setMergeRowIds(rowIds)}
            ldapDiff={ldapDiff}
            ldapProgress={ldapProgress}
            ldapApplying={ldapApplying}
            onRerunLdap={rerunLdapVerify}
            onApplyLdap={(ids) => { void handleApplyLdap(ids); }}
            onAssistantLink={writable ? (entries) => handleApplyLdapCandidates(entries, 'assistant') : undefined}
            onAssistantUpdate={writable ? (ids) => handleApplyLdap(ids, 'assistant') : undefined}
            canSync={hasCapability('HAS_SERVER_JOBS')}
            researchers={researchers}
            structures={structures}
            onCreateFromLdap={writable ? (uid) => handleNewResearcher(uid) : undefined}
            onAttachedFromLdap={writable ? () => { void refreshData(); } : undefined}
            onOpenResearcher={(r) => handleResearcherSelect(r, ViewState.LDAP_ALIGN)}
            onMarkDeparted={writable ? handleMarkDeparted : undefined}
            movesLab={followUpOrigin?.family === 'arrivals' ? followUpOrigin.lab : null}
          />
          </div>
          </div>
        );
      case ViewState.FOLLOW_UP:
        // A read-only instance (the public demo) opens « Complete » and « Confirm my list » too, to show them: their writes
        // are refused there (lib/readOnly.ts) with the message of the API.
        return <FollowUpPage state={followUpState} institutionWide={institutionWideFollowUp} openerOf={followUpOpener} structures={structures}
          onDirectoryChanged={() => { void refreshData(); }} />;
      case ViewState.TASKS:
        // A correspondent of « Mon suivi »: the tasks of its labs, in the light list (no tab of the central team).
        if (!isSuperAdmin()) {
          return (
            <div className="flex flex-col h-full">
              {followUpBanner}
              <header className="px-4 md:px-7 pt-6 pb-2">
                <h1 className="font-disp text-3xl md:text-[38px] font-bold tracking-tight text-foreground leading-none"><Trans>Tasks of my labs</Trans></h1>
              </header>
              <TasksPage light state={tasksState} researchers={researchers} me={getUserInfo().preferred_username}
                onNewTask={() => {}} onOpenResearcher={openTaskResearcher} onResearchersChanged={writable ? afterMergeChange : undefined} structures={structures}
                onQualify={writable ? qualifyDuplicates : undefined} />
            </div>
          );
        }
        return (
          <div className="flex flex-col h-full">
          {followUpBanner}
          <div className="flex-1 min-h-0">
          <TodoPage
            tab={todoTab}
            onTabChange={(tab) => { setTodoTab(tab); setUrlState({ tab }); }}
            tasksOpenCount={tasksState.openCount}
            withTasks={tasksEnabled}
            conflictTables={conflictsState.tables}
            onOpenConflictRecord={openConflictRecord}
            onConflictsResolved={afterConflictResolved}
            fieldConflicts={fieldConflictsState}
            offReference={offReference}
            merges={{ onRestored: () => { afterMergeChange(); }, refreshKey: mergesRefreshKey }}
            tasks={{
              state: tasksState,
              researchers,
              structures,
              me: getUserInfo().preferred_username,
              onNewTask: () => setTaskForm({ researcher: null }),
              onOpenResearcher: openTaskResearcher,
              onMerge: openMergePair,
              onUidSwitched: afterMergeChange,
              onMergeSeries: writable ? (pairs) => {
                if (!pairs.length) return;
                setMergeQueue({ rest: pairs.slice(1), total: pairs.length });
                setMergeRowIds(pairs[0]);
              } : undefined,
              onResearchersChanged: writable ? afterMergeChange : undefined,
              onQualify: writable ? qualifyDuplicates : undefined,
            }}
          />
          </div>
          </div>
        );
      case ViewState.DASHBOARD:
        return (
          <React.Suspense
            fallback={
              <div className="h-full flex items-center justify-center text-sm font-semibold text-muted-foreground">
                <Trans>Loading dashboard…</Trans>
              </div>
            }
          >
            <DashboardPage
              struct={dashboardStruct}
              researchers={researchers}
              structures={structures}
              researchersLoading={loading}
              onOpenResearcher={handleResearcherSelect}
              onOpenPeople={openPeopleForLab}
              onOpenAdmin={(slug) => openAdmin('console', slug)}
              onOpenReport={(id) => openReport(id)}
            />
          </React.Suspense>
        );
      case ViewState.REPORTS:
        return (
          <React.Suspense
            fallback={
              <div className="h-full flex items-center justify-center text-sm font-semibold text-muted-foreground">
                <Trans>Loading…</Trans>
              </div>
            }
          >
            {isLockedByPlan('reports') ? <LockedFeature feature="reports" />
              : <ReportsPage reportId={reportId} onOpenReport={openReport} shareCandidates={shareCandidates} />}
          </React.Suspense>
        );
      case ViewState.ADMIN:
        return (
          <React.Suspense
            fallback={
              <div className="h-full flex items-center justify-center text-sm font-semibold text-muted-foreground">
                <Trans>Loading…</Trans>
              </div>
            }
          >
            <AdminPage initialTab={adminTab} struct={adminStruct} onOpenDashboard={openDashboardFor}
              onSyncToSovisu={hasCapability('HAS_SOVISU_EXPORT') ? handleSyncToSovisu : undefined} syncingSovisu={loading}
              exportToSovisu={hasCapability('HAS_SOVISU_EXPORT') ? exportToSovisu : undefined}
              onOpenResearcherUid={openResearcherByUid} researchers={researchers} />
          </React.Suspense>
        );
      default:
        return <div><Trans>View not found</Trans></div>;
    }
  };

  // Actions of the assistant on every screen (lib/globalPageActions.ts): the sections of the menu, the records in
  // the loaded scope. Rebuilt at each render; the hook keeps the registration and reads the latest functions.
  const assistantViews: ViewKey[] = [
    ...(canSeeFollowUp() ? (['follow_up'] as const) : []),
    'people',
    ...(tasksListEnabled ? (['tasks'] as const) : []),
    ...(canUseEstablishmentTools() ? (['structures'] as const) : []),
    ...(canUseEstablishmentTools() || followsRole('identifiers') ? (['alignment'] as const) : []),
    ...(hasCapability('HAS_LDAP') && (canUseEstablishmentTools() || followsRole('management')) ? (['ldap'] as const) : []),
    ...(isSuperAdmin() ? (['groups'] as const) : []),
    'dashboard',
    ...(isLockedByPlan('reports') ? [] : (['reports'] as const)),
    ...(canSeeAdmin() ? (['admin'] as const) : []),
  ];
  useGlobalPageActions(hasCapability('HAS_PAGE_CHAT') ? buildGlobalActions({
    views: assistantViews,
    openView: (view) => setViewAndUrl(view),
    researchers,
    openResearcher: (r) => handleResearcherSelect(r),
    structures: canUseEstablishmentTools() ? structures : [],
    openStructure: handleStructureSelect,
    helpUrl: (view) => helpUrl(VIEW_HELP[view], i18n.locale),
  }) : null);

  return (
    <MainLayout
      isSidebarOpen={isSidebarOpen}
      setIsSidebarOpen={setIsSidebarOpen}
      error={error}
      onErrorDismiss={() => setError('')}
      sidebar={
        <Sidebar 
          currentView={currentView} 
          onChangeView={(view) => { setFollowUpOrigin(null); FOLLOW_UP_URL_KEYS.forEach((key) => writeUrlKey(key, '')); setViewAndUrl(view); }} 
          followUpBadge={followUpBadge}
          isOpen={isSidebarOpen}
          onClose={() => setIsSidebarOpen(false)}
          isDarkMode={darkMode}
          toggleTheme={toggleTheme}
        />
      }
    >
      {!loading && !hasFullAccess() && structures.length === 0 && researchers.length === 0 && (
        <div className={cardVariants({ className: 'p-4 mb-4 text-sm text-foreground' })}>
          {isLabViewer() ? (
            <Trans>
              Your account has a “lab” right, but no directory record carries your identifier with a current laboratory — contact an administrator to have your record updated.
            </Trans>
          ) : (
            <Trans>
              No scope has been assigned to you in Druid yet — contact an administrator to attach you to a structure (Keycloak group <code className="font-mono text-xs">labo_viewer</code>, or <code className="font-mono text-xs">dashboard_viewer</code> under your lab).
            </Trans>
          )}
        </div>
      )}
      <TrialBanner />
      <ImpersonationBanner />
      {renderContent()}
      {mergeRowIds && (
        <MergeResearchersModal
          key={mergeRowIds.join('-')}
          rowIds={mergeRowIds}
          onClose={() => { setMergeRowIds(null); setMergeQueue(null); }}
          series={mergeQueue ? { position: mergeQueue.total - mergeQueue.rest.length, total: mergeQueue.total, onSkip: nextMergePair } : undefined}
          onMerged={({ keptRowId, droppedRowId }) => {
            nextMergePair();
            if (selectedResearcher?.gristRowId === droppedRowId) setViewAndUrl(ViewState.RESEARCHERS_LIST);
            afterMergeChange();
            console.info(`[Fusion] G-${droppedRowId} absorbed into G-${keptRowId}`);
          }}
        />
      )}
      {taskForm && (
        <TaskForm
          researchers={researchers}
          initialResearcher={taskForm.researcher}
          onClose={() => setTaskForm(null)}
          onSubmit={async (input, origin) => { await tasksState.create(input, origin); if (currentView !== ViewState.TASKS) openTodo('taches'); }}
        />
      )}
      {structDiff && (
        <StructuresLdapReview diff={structDiff} applying={loading} onApply={handleApplyStructuresLdap} onClose={() => setStructDiff(null)} />
      )}
      {reliableListOpen && (
        <ReliableListReview
          researchers={researchers}
          applying={loading}
          onApply={handleApplyReliableList}
          onClose={() => setReliableListOpen(false)}
        />
      )}
      {siteImportOpen && (
        <SiteImportReview onClose={() => setSiteImportOpen(false)} onApplied={() => { void refreshData(); }} />
      )}
      {fileImportOpen && (
        <PeopleFileImport onClose={() => setFileImportOpen(false)} onApplied={() => { void refreshData(); }} />
      )}
      {isUnifiedRunning(unifiedProgress) && (
        <div className="fixed bottom-4 right-24 z-50 flex items-center gap-3 px-5 py-3 rounded-full bg-white/80 dark:bg-white/10 backdrop-blur-xl border border-white/80 dark:border-white/15 shadow-soft text-[13px] font-semibold text-foreground">
          <span className="w-3.5 h-3.5 border-2 border-ink dark:border-accent border-t-transparent rounded-full animate-spin" />
          <Trans>Unified alignment: {UNIFIED_ALIGN_SOURCES.filter((s) => unifiedProgress?.[s]?.running).length} source(s) running</Trans>
        </div>
      )}
      <ChatWidget />
    </MainLayout>
  );
}

export default App;
