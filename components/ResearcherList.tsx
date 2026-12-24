import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { KeyFiguresStrip } from './researchers/KeyFiguresStrip';
import { Researcher, type Structure } from '../types';
import { teamReferenceOf } from '../lib/offReference';
import { GristService } from '../lib/gristService';
import { AbesExportModal } from './researchers/AbesExportModal';
import { useResearcherFilters } from '../hooks/useResearcherFilters';
import { FilterPanel } from './researchers/FilterPanel';
import { ListHeader, listMenuRights } from './researchers/ListHeader';
import { useCompactHeader } from '../hooks/useCompactHeader';
import { ResearcherTable } from './researchers/ResearcherTable';
import { GroupModal } from './researchers/GroupModal';
import { apiErrorText } from '../lib/apiErrors';
import { canWrite, getUserInfo, hasCapability } from '../lib/auth';
import { DirectoryApi } from '../lib/directoryApi';
import { manualResearchDutyProvenance } from '../lib/researchDutyFilter';
import { fetchAffiliationSignals, isProbableDeparture, withCurrentKeys, type AhSignalsByKey } from '../lib/affiliationHistory';
import { showNotice } from '../lib/confirm';
import { Card } from './ui/card';
import { usePageAgent } from '../hooks/usePageAgent';
import { buildResearcherListAgent, type ListPerson, type ListRow, type ResearcherListLive } from './researchers/researcherListAgent';
import { exportResearcherList } from './researchers/listExport';
import { researcherLabel } from '../lib/globalPageActions';
import type { AuditOrigin } from '../lib/auditOrigin';
import { primaryTeams } from '../lib/teamFilter';

/**
 * Props of the ResearcherList component
 */
interface ResearcherListProps {
  /** Full list of researchers */
  researchers: Researcher[];
  /** List update function (used for groups or merges) */
  setResearchers: React.Dispatch<React.SetStateAction<Researcher[]>>;
  /** Callback when a researcher is selected to view the detail */
  onSelectResearcher: (researcher: Researcher) => void;
  /** Creation of a new record */
  onNewResearcher?: () => void;
  /** Data loading state */
  loading?: boolean;
  /** Callback forcing a manual sync */
  onManualSync?: () => void;
  /** Callback actually running the LDAP sync (regenerates the cache) */
  onOpenDuplicates?: () => void;
  duplicatesCount?: number;
  /** Callback exporting to people.csv (SoVisu+) */
  /** Callback running the IdRef alignment (search = missing, verify = check existing) */
  /** Opens the import workshop for a reliable list (confirmations and membership ends, decision 0017) */
  onImportReliableList?: () => void;
  /** Opens Tableau de bord › People › Directory on the lab of the filter (null = default structure). */
  onOpenStaffDashboard?: (labAcronym: string | null) => void;
  onImportSite?: () => void;
  /** Import of a spreadsheet of researchers (SaaS lot 5 a). */
  onImportFile?: () => void;
  /** Opens the ORCID or HAL alignment page (search = missing, verify = check existing). */
  /** Opens the merge assistant on two records (Grist row numbers) */
  onMergeResearchers?: (rowIds: [number, number]) => void;
  /** Structures of the directory: the teams declared by lab mark the off-reference team labels of the filter. */
  structures?: Structure[];
}

/**
 * @component ResearcherList
 * @description Displays the interactive table of research staff.
 * Includes text search, advanced multi-criteria filters,
 * multi-column sorting and bulk actions (group, merge).
 *
 * Split into sub-components on 2026-09-18 (lot 3 of the multi-instance
 * architecture plan, ResearcherList refactor sub-lot — ported from
 * docker/druid-demo/components/ResearcherList.tsx, adapted to the Nantes-specific
 * features: `PÔLE` filter instead of `LOCALISATION`, full Synchroniser menu (LDAP, IdRef
 * Qualinka, ORCID/HAL/OpenAlex, SoVisu+, validation import) under institution rights, ABES
 * export, assisted merge, avatars with photo — merged from the former demo fork on 2026-09-18).
 */
export const ResearcherList: React.FC<ResearcherListProps> = ({
  researchers, setResearchers, onSelectResearcher, onNewResearcher,
  loading = false, onManualSync, onOpenDuplicates, duplicatesCount,
  onImportReliableList, onImportSite, onImportFile, onMergeResearchers, onOpenStaffDashboard, structures,
}) => {
  const { t } = useLingui();
  // Career-path signals (docs/domaines/binomes-reseau.md): server job only; a failure just
  // hides the « Career path » filter.
  const [rawParcoursSignals, setParcoursSignals] = useState<AhSignalsByKey | null>(null);
  const parcoursSignals = useMemo(
    () => (rawParcoursSignals ? withCurrentKeys(rawParcoursSignals, researchers) : null),
    [rawParcoursSignals, researchers],
  );
  useEffect(() => {
    if (!hasCapability('HAS_SERVER_JOBS')) return;
    let alive = true;
    fetchAffiliationSignals().then((s) => { if (alive) setParcoursSignals(s); }).catch(() => { /* filter hidden */ });
    return () => { alive = false; };
  }, []);
  const departureKeys = useMemo(
    () => (parcoursSignals ? new Set(Object.entries(parcoursSignals).filter(([, types]) => isProbableDeparture(types)).map(([k]) => k)) : null),
    [parcoursSignals],
  );
  const teamReference = useMemo(() => (structures && structures.length ? teamReferenceOf(structures) : null), [structures]);
  const filters = useResearcherFilters(researchers, parcoursSignals, teamReference);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);
  // ABES export / IdRef enrichment (help/src/content/docs/guides/identifiants/export-abes.mdx) — on the filtered list.
  const [showAbesExport, setShowAbesExport] = useState(false);

  const isAllSelected =
    filters.sortedResearchers.length > 0 &&
    filters.sortedResearchers.every(r => selectedIds.has(r.id));

  /** Exactly two Grist records selected → mergeable pair, otherwise null. */
  const mergeRowIds: [number, number] | null = (() => {
    if (!onMergeResearchers || selectedIds.size !== 2) return null;
    const ids = researchers.filter((r) => selectedIds.has(r.id)).map((r) => r.gristRowId).filter((n): n is number => typeof n === 'number');
    return ids.length === 2 ? [ids[0], ids[1]] : null;
  })();

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedIds(prev => {
        const next = new Set(prev);
        filters.sortedResearchers.forEach(r => next.delete(r.id));
        return next;
      });
    } else {
      setSelectedIds(prev => {
        const next = new Set(prev);
        filters.sortedResearchers.forEach(r => next.add(r.id));
        return next;
      });
    }
  };

  /** Adds records to a group — writes the `groupes` column, not only the local state: otherwise the addition was lost
   * on the next sync/reload (code review lot 7b, same write as GroupList.tsx::persistGroups). Throws on failure, after
   * putting the list back. */
  const writeGroup = async (groupName: string, ids: Set<string>, origin?: AuditOrigin) => {
    const prev = researchers;
    const toUpdate = prev.filter((r) => ids.has(r.id) && !r.groups.includes(groupName));
    if (!toUpdate.length) return;
    setResearchers((rs) => rs.map((r) => (ids.has(r.id) && !r.groups.includes(groupName) ? { ...r, groups: [...r.groups, groupName] } : r)));
    try {
      await GristService.updateResearcherGroups(
        toUpdate
          .map((r) => ({ gristRowId: r.gristRowId ?? NaN, groups: [...r.groups, groupName] }))
          .filter((u) => u.gristRowId && !Number.isNaN(u.gristRowId)),
        origin,
      );
    } catch (e) {
      setResearchers(prev);
      throw e;
    }
  };

  /** Confirms the bulk addition to a group (« Add to a group » dialog). */
  const handleConfirmGroupAdd = async (groupName: string) => {
    const ids = selectedIds;
    setSelectedIds(new Set());
    setIsGroupModalOpen(false);
    try {
      await writeGroup(groupName, ids);
    } catch (e) {
      void showNotice({ title: t`Error saving groups.`, description: e instanceof Error ? apiErrorText(e) : undefined });
    }
  };

  /** Ticks or unticks « Sans obligation de recherche » on records: one manual value per person. Throws on failure,
   * after putting the list back. */
  const writeResearchDuty = async (ids: Set<string>, value: boolean, origin?: AuditOrigin) => {
    const chosen = researchers.filter((r) => ids.has(r.id));
    const recordIds = chosen.map((r) => r.gristRowId).filter((n): n is number => typeof n === 'number');
    if (!recordIds.length) return;
    const user = getUserInfo();
    const provenance = manualResearchDutyProvenance(value, user.email || user.name || null);
    const prev = researchers;
    setResearchers((rs) => rs.map((r) => (ids.has(r.id)
      ? { ...r, employment: { ...r.employment, noResearchDuty: value }, fieldProvenance: { ...r.fieldProvenance, noResearchDuty: provenance } }
      : r)));
    try {
      await DirectoryApi.setNoResearchDuty(recordIds, value, origin);
    } catch (e) {
      setResearchers(prev);
      throw e;
    }
  };

  const handleSetNoResearchDuty = async (value: boolean) => {
    const ids = selectedIds;
    setSelectedIds(new Set());
    try {
      await writeResearchDuty(ids, value);
    } catch (e) {
      void showNotice({ title: t`Error saving « No research duty ».`, description: e instanceof Error ? apiErrorText(e) : undefined });
    }
  };

  // The list as seen by the assistant (« This page » mode), read again after the next render.
  const rowOf = (r: Researcher): ListRow => ({
    name: r.displayName,
    lab: r.affiliations.find((a) => a.isPrimary)?.structureName || '',
    presence: r.presence ?? '',
  });
  const personOf = (r: Researcher): ListPerson => ({
    id: r.id,
    label: researcherLabel(r),
    names: [`${r.firstName} ${r.lastName}`, `${r.lastName} ${r.firstName}`, r.displayName],
    rowId: r.gristRowId,
    groups: r.groups,
    noResearchDuty: !!r.employment.noResearchDuty,
  });
  const liveRef = useRef({ filters: filters.filterState, sorted: filters.sortedResearchers, selectedIds, researchers });
  liveRef.current = { filters: filters.filterState, sorted: filters.sortedResearchers, selectedIds, researchers };
  const live = (): ResearcherListLive => {
    const c = liveRef.current;
    return {
      filters: c.filters,
      count: c.sorted.length,
      rows: c.sorted.slice(0, 10).map(rowOf),
      listed: c.sorted.map(personOf),
      selected: c.researchers.filter((r) => c.selectedIds.has(r.id)).map(personOf),
    };
  };
  const { canSynchronize, canCreate } = listMenuRights();
  const writable = canWrite();
  usePageAgent(hasCapability('HAS_PAGE_CHAT') && !loading ? buildResearcherListAgent({
    filters: filters.filterState,
    applyFilters: filters.applyFilters,
    sort: filters.sortConfig,
    setSort: filters.setSortConfig,
    count: filters.sortedResearchers.length,
    page: filters.currentPage,
    totalPages: filters.totalPages,
    rows: filters.sortedResearchers.slice(0, 10).map(rowOf),
    labs: filters.labs,
    employers: filters.employers,
    grades: filters.grades,
    teamsOf: (labs) => Array.from(new Set(researchers
      .filter((r) => !labs.length || labs.includes(r.affiliations.find((a) => a.isPrimary)?.structureName || ''))
      .flatMap((r) => primaryTeams(r)))).sort((a, b) => a.localeCompare(b)),
    hasPresence: hasCapability('HAS_PRESENCE'),
    hasCareerPath: !!filters.parcoursCount,
    hasLdap: hasCapability('HAS_LDAP'),
    contractTypes: filters.contractTypes,
    clusters: filters.poles,
    setPage: filters.setCurrentPage,
    setSelected: (ids) => setSelectedIds(new Set(ids)),
    groups: filters.allGroups,
    addToGroup: writable ? async (group, ids) => { await writeGroup(group, new Set(ids), 'assistant'); setSelectedIds(new Set()); } : undefined,
    setResearchDuty: writable ? async (ids, value) => { await writeResearchDuty(new Set(ids), value, 'assistant'); setSelectedIds(new Set()); } : undefined,
    openMerge: onMergeResearchers,
    exportList: (format) => exportResearcherList(liveRef.current.sorted, format),
    openAbesExport: () => setShowAbesExport(true),
    imports: canSynchronize ? { reliable_list: onImportReliableList, file: onImportFile, site: onImportSite } : {},
    newResearcher: canCreate ? onNewResearcher : undefined,
    live,
  }) : null, { loading });

  const { compact, onScrollCapture } = useCompactHeader();
  return (
    <div className="flex flex-col h-full relative" onScrollCapture={onScrollCapture}>
      {showAbesExport && (
        <AbesExportModal
          researchers={filters.sortedResearchers}
          onApplyPreset={() => {
            // update* (not the raw setters): they also sync the URL — otherwise a reload or
            // a shared link after the ABES preset lost these filters (code review lot 7b).
            filters.setInternalShortcut(true);   // present or leaving + home employer
            filters.updateValidation(['confirmed', 'to_reconfirm']);   // confirmed memberships, however old
          }}
          onClose={() => setShowAbesExport(false)}
        />
      )}

      <GroupModal
        isOpen={isGroupModalOpen}
        onClose={() => setIsGroupModalOpen(false)}
        onConfirm={handleConfirmGroupAdd}
        selectedCount={selectedIds.size}
        allGroups={filters.allGroups}
      />

      <ListHeader
        compact={compact}
        count={filters.sortedResearchers.length}
        loading={loading}
        onManualSync={onManualSync}
        onOpenDuplicates={onOpenDuplicates}
        duplicatesCount={duplicatesCount}
        onImportReliableList={onImportReliableList}
        onImportSite={onImportSite}
        onImportFile={onImportFile}
        onNewResearcher={onNewResearcher}
        sortedResearchers={filters.sortedResearchers}
        onOpenAbesExport={() => setShowAbesExport(true)}
      />

      <div className="px-4 md:px-7 py-4 flex-1 overflow-auto" data-page-scroll>
        {/* Key figures of the selection; the charts live in Tableau de bord › People › Directory. */}
        <KeyFiguresStrip
          researchers={filters.sortedResearchers}
          onOpenDashboard={onOpenStaffDashboard ? () => onOpenStaffDashboard(filters.filterLabs.length === 1 ? filters.filterLabs[0] : null) : undefined}
        />

        <div data-agent-target="researcher-filters">
        <FilterPanel
          searchTerm={filters.searchTerm}
          onSearchChange={filters.updateSearch}
          filterPresence={filters.filterPresence}
          onPresenceChange={filters.updatePresence}
          filterLdap={filters.filterLdap}
          onLdapChange={filters.updateLdap}
          onInternalShortcut={filters.setInternalShortcut}
          filterValidation={filters.filterValidation}
          onValidationChange={filters.updateValidation}
          filterEmployers={filters.filterEmployers}
          onEmployerChange={filters.updateEmployers}
          filterLabs={filters.filterLabs}
          onLabChange={filters.updateLabs}
          filterTeams={filters.filterTeams}
          onTeamChange={filters.updateTeams}
          filterMemberships={filters.filterMemberships}
          onMembershipChange={filters.updateMemberships}
          filterGrades={filters.filterGrades}
          onGradeChange={filters.updateGrades}
          filterContractTypes={filters.filterContractTypes}
          onContractTypeChange={filters.updateContractTypes}
          filterPoles={filters.filterPoles}
          onPoleChange={filters.updatePoles}
          filterResearchDuty={filters.filterResearchDuty}
          onResearchDutyChange={filters.updateResearchDuty}
          filterParcours={filters.filterParcours}
          onParcoursChange={filters.updateParcours}
          parcoursCount={filters.parcoursCount}
          filterDateStart={filters.filterDateStart}
          filterDateEnd={filters.filterDateEnd}
          onDateStartChange={filters.setFilterDateStart}
          onDateEndChange={filters.setFilterDateEnd}
          idFilters={filters.idFilters}
          onIdFiltersChange={filters.setIdFilters}
          onClearFilters={filters.clearFilters}
          employers={filters.employers}
          labs={filters.labs}
          teams={filters.teams}
          offReferenceTeams={filters.offReferenceTeams}
          grades={filters.grades}
          contractTypes={filters.contractTypes}
          poles={filters.poles}
          selectedCount={selectedIds.size}
          onOpenGroupModal={() => setIsGroupModalOpen(true)}
          mergeRowIds={mergeRowIds}
          onMergeResearchers={onMergeResearchers}
          onSetNoResearchDuty={canWrite() ? handleSetNoResearchDuty : undefined}
        />
        </div>

        <Card className="overflow-hidden" data-agent-target="researcher-table">
          <ResearcherTable
            researchers={filters.paginatedResearchers}
            selectedIds={selectedIds}
            isAllSelected={isAllSelected}
            onToggleSelect={toggleSelect}
            onToggleSelectAll={toggleSelectAll}
            onSelectResearcher={onSelectResearcher}
            loading={loading}
            sortedCount={filters.sortedResearchers.length}
            sortConfig={filters.sortConfig}
            onSort={filters.handleSort}
            currentPage={filters.currentPage}
            totalPages={filters.totalPages}
            onPageChange={filters.setCurrentPage}
            departureKeys={departureKeys}
          />
        </Card>
      </div>
    </div>
  );
};
