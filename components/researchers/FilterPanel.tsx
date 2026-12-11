import React, { useState } from 'react';
import { Search, Filter, Users, Merge, SlidersHorizontal, X, FlaskConicalOff } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import { MEMBERSHIP_TYPES } from '../../types';
import { gradeReferenceLabel } from '../../lib/offReference';
import { MultiSelectFilter } from './MultiSelectFilter';
import { LDAP_ACCOUNT_LABELS, MEMBERSHIP_LABELS, PRESENCE_LABELS } from '../../lib/researcherLabels';
import { EMPLOYER_EXTERNAL, EMPLOYER_HOME, EMPLOYER_NONE, LDAP_ACCOUNT_VALUES, PRESENCE_VALUES, isInternalShortcut } from '../../lib/presenceFilter';
import { MEMBERSHIP_NONE } from '../../lib/membershipFilter';
import { TEAM_NONE } from '../../lib/teamFilter';
import { RESEARCH_DUTY_CHECKED, RESEARCH_DUTY_UNCHECKED, RESEARCH_DUTY_UNVERIFIED } from '../../lib/researchDutyFilter';
import type { IdFilters } from '../../hooks/useResearcherFilters';
import { canWrite, hasCapability } from '../../lib/auth';

interface FilterPanelProps {
  searchTerm: string;
  onSearchChange: (val: string) => void;
  /** Presence axis (lib/presence.ts) — replaced the « status » filter. */
  filterPresence: string[];
  onPresenceChange: (vals: string[]) => void;
  /** Institution LDAP account (instances with HAS_LDAP). */
  filterLdap: string[];
  onLdapChange: (vals: string[]) => void;
  /** « Internal staff » shortcut: present + home employer (D6). */
  onInternalShortcut: (on: boolean) => void;
  filterValidation: string[];
  onValidationChange: (vals: string[]) => void;
  filterEmployers: string[];
  onEmployerChange: (vals: string[]) => void;
  filterLabs: string[];
  onLabChange: (vals: string[]) => void;
  /** Teams of the primary affiliation (lib/teamFilter.ts); hidden when the list names no team. */
  filterTeams: string[];
  onTeamChange: (vals: string[]) => void;
  /** Membership type of the primary affiliation (lib/membershipFilter.ts). */
  filterMemberships: string[];
  onMembershipChange: (vals: string[]) => void;
  filterGrades: string[];
  onGradeChange: (vals: string[]) => void;
  filterContractTypes: string[];
  onContractTypeChange: (vals: string[]) => void;
  filterPoles: string[];
  onPoleChange: (vals: string[]) => void;
  /** « Sans obligation de recherche » (lib/researchDutyFilter.ts): checked, unchecked, to verify. */
  filterResearchDuty: string[];
  onResearchDutyChange: (vals: string[]) => void;
  /** « Career path » filter (docs/domaines/binomes-reseau.md); counts null = hidden. */
  filterParcours?: string[];
  onParcoursChange?: (vals: string[]) => void;
  parcoursCount?: Record<string, number> | null;
  filterDateStart: string;
  filterDateEnd: string;
  onDateStartChange: (val: string) => void;
  onDateEndChange: (val: string) => void;
  idFilters: IdFilters;
  onIdFiltersChange: (filters: IdFilters) => void;
  /** Resets every filter (not the search). */
  onClearFilters: () => void;
  employers: string[];
  labs: string[];
  teams: string[];
  /** Team labels naming no team declared under their lab (lib/offReference.ts): in italics, after the others. */
  offReferenceTeams?: ReadonlySet<string>;
  grades: string[];
  contractTypes: string[];
  poles: string[];
  selectedCount: number;
  onOpenGroupModal: () => void;
  /** Assisted merge (docs/domaines/taches-doublons.md): exactly two Grist records
   * selected — null if the selection does not lend itself to it (button disabled). */
  mergeRowIds: [number, number] | null;
  onMergeResearchers?: (rowIds: [number, number]) => void;
  /** Ticks (true) or unticks (false) « Sans obligation de recherche » on the selection; absent = no such action. */
  onSetNoResearchDuty?: (value: boolean) => void;
}

type Option = { value: string; label: string; hint?: string; offReference?: boolean };

/** Toggle chip of the « More filters » panel (one per option, no nested dropdown). */
const ToggleChip: React.FC<{ active: boolean; onClick: () => void; children: React.ReactNode }> = ({ active, onClick, children }) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={active}
    className={`inline-flex items-center h-7 px-3 rounded-full font-disp font-semibold text-[12px] transition-colors ${
      active
        ? 'bg-accent border border-accent-strong text-ink'
        : 'bg-white/60 dark:bg-white/5 border border-white/70 dark:border-white/10 text-muted dark:text-[#c9c3b5] hover:bg-white/90 dark:hover:bg-white/10'
    }`}
  >
    {children}
  </button>
);

/** Section of the « More filters » panel: caption + toggle chips. `wide` = long list (e.g. employment
 * types, about 25 values) laid out on the full width below the short groups, so that it does not
 * stretch their row and leave holes under them. */
const ChipGroup: React.FC<{ label: string; options: Option[]; selected: string[]; onChange: (vals: string[]) => void; wide?: boolean }> = ({ label, options, selected, onChange, wide = false }) => (
  <div className={wide ? 'basis-full' : 'max-w-full'}>
    <div className="text-[10.5px] font-bold uppercase tracking-[.07em] text-muted-light dark:text-[#8f897c] mb-1.5">{label}</div>
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <ToggleChip
          key={o.value}
          active={selected.includes(o.value)}
          onClick={() => onChange(selected.includes(o.value) ? selected.filter((v) => v !== o.value) : [...selected, o.value])}
        >
          {o.label}
        </ToggleChip>
      ))}
    </div>
  </div>
);

const dateInput =
  'h-8 px-3 rounded-full bg-white/75 dark:bg-white/10 border border-white/80 dark:border-white/15 text-[12.5px] font-semibold text-ink dark:text-[#f5f2ea] outline-none focus:border-accent-strong transition-colors dark:[color-scheme:dark]';

const ID_KEYS: (keyof IdFilters)[] = ['orcid', 'hal', 'idref', 'scopus'];
const ID_LABELS: Record<keyof IdFilters, string> = { orcid: 'ORCID', hal: 'HAL', idref: 'IdRef', scopus: 'Scopus' };

/** Search bar + filters of the researcher list — extracted from ResearcherList.tsx
 * (lot 3 of the multi-instance architecture plan, refactor sub-lot ResearcherList).
 * One row of the most used filters; the others sit in a collapsible « More filters » panel,
 * whose active values stay visible as removable chips when it is closed. */
export const FilterPanel: React.FC<FilterPanelProps> = ({
  searchTerm, onSearchChange,
  filterPresence, onPresenceChange,
  filterLdap, onLdapChange,
  onInternalShortcut,
  filterValidation, onValidationChange,
  filterEmployers, onEmployerChange,
  filterLabs, onLabChange,
  filterTeams, onTeamChange,
  filterMemberships, onMembershipChange,
  filterGrades, onGradeChange,
  filterContractTypes, onContractTypeChange,
  filterPoles, onPoleChange,
  filterResearchDuty, onResearchDutyChange,
  filterParcours = [], onParcoursChange, parcoursCount = null,
  filterDateStart, filterDateEnd, onDateStartChange, onDateEndChange,
  idFilters, onIdFiltersChange,
  onClearFilters,
  employers, labs, teams, offReferenceTeams, grades, contractTypes, poles,
  selectedCount, onOpenGroupModal,
  mergeRowIds, onMergeResearchers, onSetNoResearchDuty,
}) => {
  const { t } = useLingui();
  const [moreOpen, setMoreOpen] = useState(false);
  const [dutyMenuOpen, setDutyMenuOpen] = useState(false);
  const { depart: nDepart = 0, depart_confirme: nConfirmed = 0, statut_incoherent: nIncoherent = 0, identifiant_suspect: nSuspect = 0 } = parcoursCount || {};
  const hasStatusValidation = hasCapability('HAS_STATUS_VALIDATION');
  const showParcours = !!parcoursCount && !!onParcoursChange;

  const toOptions = (values: string[]): Option[] => values.map((v) => ({ value: v, label: v }));
  // Values outside the reference (lot 6 of the value consolidation): in italics, « (off-reference) », after the others.
  const offLabel = (v: string) => t`${v} (off-reference)`;
  const inReferenceFirst = (a: Option, b: Option) => Number(!!a.offReference) - Number(!!b.offReference);
  const teamOptions: Option[] = [
    ...teams.map((v): Option => (offReferenceTeams?.has(v)
      ? { value: v, label: offLabel(v), offReference: true, hint: t`No team of this name is declared under the lab` }
      : { value: v, label: v })).sort(inReferenceFirst),
    { value: TEAM_NONE, label: t`Not specified` },
  ];
  const gradeOptions: Option[] = grades.map((v): Option => {
    const label = gradeReferenceLabel(v);
    return label ? { value: v, label: v, hint: label } : { value: v, label: offLabel(v), offReference: true, hint: t`Not a code of the grade typology` };
  }).sort(inReferenceFirst);
  const membershipOptions: Option[] = [
    ...MEMBERSHIP_TYPES.map((m) => ({ value: m, label: t(MEMBERSHIP_LABELS[m]) })),
    { value: MEMBERSHIP_NONE, label: t`Not specified` },
  ];
  // Confirmation of the memberships by a reliable list (lib/confirmation.ts).
  const validationOptions: Option[] = [
    { value: 'confirmed', label: t`Confirmed` },
    { value: 'to_reconfirm', label: t`To confirm again` },
    { value: 'not_confirmed', label: t`Not confirmed` },
  ];
  const presenceOptions: Option[] = PRESENCE_VALUES.map((p) => ({ value: p, label: t(PRESENCE_LABELS[p]) }));
  const ldapOptions: Option[] = LDAP_ACCOUNT_VALUES.map((a) => ({ value: a, label: t(LDAP_ACCOUNT_LABELS[a]) }));
  // Employer kinds first (lib/presenceFilter.ts), then the names.
  const employerOptions: Option[] = [
    { value: EMPLOYER_HOME, label: t`Home institution` },
    { value: EMPLOYER_EXTERNAL, label: t`Other employers` },
    { value: EMPLOYER_NONE, label: t`Not specified` },
    ...employers.filter((e) => !/^non renseign/i.test(e)).sort((a, b) => a.localeCompare(b)).map((e) => ({ value: e, label: e })),
  ];
  const showLdap = hasCapability('HAS_LDAP');
  const internalOn = isInternalShortcut(filterPresence, filterEmployers);
  const parcoursOptions: Option[] = [
    { value: 'depart', label: t`Probable departure (${nDepart})` },
    { value: 'depart_confirme', label: t`Confirmed departure (${nConfirmed})` },
    { value: 'statut_incoherent', label: t`Inconsistent status (${nIncoherent})` },
    { value: 'identifiant_suspect', label: t`Identifiers to check (${nSuspect})` },
  ];
  const researchDutyOptions: Option[] = [
    { value: RESEARCH_DUTY_CHECKED, label: t`No research duty` },
    { value: RESEARCH_DUTY_UNCHECKED, label: t`Research staff` },
    { value: RESEARCH_DUTY_UNVERIFIED, label: t({ message: 'To verify', context: 'research duty' }) },
  ];
  const idOptions: Option[] = ID_KEYS.map((k) => ({ value: k, label: ID_LABELS[k] }));
  const selectedIds = ID_KEYS.filter((k) => idFilters[k]);
  const setSelectedIds = (vals: string[]) =>
    onIdFiltersChange(Object.fromEntries(ID_KEYS.map((k) => [k, vals.includes(k)])) as unknown as IdFilters);

  // Filters of the « More filters » panel, in display order: one removable chip each when active.
  const labelsOf = (options: Option[], selected: string[]) =>
    selected.map((v) => options.find((o) => o.value === v)?.label ?? v).join(', ');
  const hiddenActive: { key: string; label: string; value: string; clear: () => void }[] = [
    ...(showLdap && filterLdap.length ? [{ key: 'ldap', label: t`LDAP account`, value: labelsOf(ldapOptions, filterLdap), clear: () => onLdapChange([]) }] : []),
    ...(hasStatusValidation && filterValidation.length ? [{ key: 'validation', label: t`Confirmation`, value: labelsOf(validationOptions, filterValidation), clear: () => onValidationChange([]) }] : []),
    ...(showParcours && filterParcours.length ? [{ key: 'parcours', label: t`Career path`, value: labelsOf(parcoursOptions, filterParcours), clear: () => onParcoursChange!([]) }] : []),
    ...(filterContractTypes.length ? [{ key: 'contract', label: t`Employment type`, value: filterContractTypes.join(', '), clear: () => onContractTypeChange([]) }] : []),
    ...(filterResearchDuty.length ? [{ key: 'duty', label: t`Research duty`, value: labelsOf(researchDutyOptions, filterResearchDuty), clear: () => onResearchDutyChange([]) }] : []),
    ...(filterPoles.length ? [{ key: 'pole', label: t`Cluster`, value: filterPoles.join(', '), clear: () => onPoleChange([]) }] : []),
    ...(selectedIds.length ? [{ key: 'ids', label: t`Identifiers`, value: labelsOf(idOptions, selectedIds), clear: () => setSelectedIds([]) }] : []),
    ...(filterDateStart || filterDateEnd ? [{ key: 'period', label: t`Period`, value: `${filterDateStart || '…'} → ${filterDateEnd || '…'}`, clear: () => { onDateStartChange(''); onDateEndChange(''); } }] : []),
  ];
  const anyActive = hiddenActive.length > 0 || filterLabs.length > 0 || filterTeams.length > 0 || filterMemberships.length > 0 ||
    filterEmployers.length > 0 || filterGrades.length > 0 || (hasStatusValidation && filterPresence.length > 0);

  return (
  <div className="space-y-2.5 mb-4">
    {/* Pill search bar + bulk actions */}
    <div className="flex flex-col lg:flex-row lg:items-center gap-3">
      <div className="relative flex-1">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-light dark:text-[#8f897c]" />
        <input
          type="text"
          className="w-full h-10 rounded-full bg-white/85 dark:bg-white/10 border border-white/90 dark:border-white/15 pl-11 pr-5 text-[14px] text-ink dark:text-[#f5f2ea] placeholder:text-muted-lighter dark:placeholder:text-[#8f897c] outline-none focus:border-accent-strong focus:ring-2 focus:ring-accent/40 shadow-pixel-sm transition-colors"
          placeholder={t`Search for a researcher, a lab, an identifier…`}
          value={searchTerm}
          onChange={e => onSearchChange(e.target.value)}
        />
      </div>
      {/* Bulk actions write to Grist (groups, merge): none on a read-only instance. */}
      {selectedCount > 0 && canWrite() && (
        <div className="flex items-center gap-2.5">
          <button onClick={onOpenGroupModal} className="btn-pill h-10">
            <Users className="w-3.5 h-3.5" /> <Trans>Group</Trans>
          </button>
          <button
            disabled={!mergeRowIds}
            onClick={() => mergeRowIds && onMergeResearchers?.(mergeRowIds)}
            title={mergeRowIds ? t`Merge the two selected records` : t`Select exactly two records to merge`}
            className={`btn-pill h-10 ${mergeRowIds ? '' : 'opacity-50 cursor-not-allowed'}`}
          >
            <Merge className="w-3.5 h-3.5" /> <Trans context="noun">Merge</Trans>
          </button>
          {onSetNoResearchDuty && (
            <div className="relative">
              <button type="button" onClick={() => setDutyMenuOpen((v) => !v)} aria-expanded={dutyMenuOpen} className="btn-pill h-10"
                title={t`Tick or untick « No research duty » on the selected records`}>
                <FlaskConicalOff className="w-3.5 h-3.5" /> <Trans>No research duty</Trans>
              </button>
              {dutyMenuOpen && (
                <div role="menu" className="absolute right-0 top-full mt-1 z-20 w-72 rounded-xl border border-ink/10 dark:border-white/15 bg-white dark:bg-[#24221f] shadow-lg p-1.5 text-[13px]">
                  {[true, false].map((value) => (
                    <button key={String(value)} type="button" role="menuitem"
                      onClick={() => { setDutyMenuOpen(false); onSetNoResearchDuty(value); }}
                      className="w-full text-left px-3 py-2 rounded-lg hover:bg-accent/15 text-ink dark:text-[#f5f2ea]">
                      {value ? t`Tick for the ${selectedCount} selected records` : t`Untick for the ${selectedCount} selected records (research staff)`}
                    </button>
                  ))}
                  <p className="px-3 pt-1 pb-1.5 text-[11.5px] text-muted dark:text-[#8f897c]">
                    <Trans>Recorded as checked by you: the imports no longer change it.</Trans>
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>

    {/* Main filters on one row + « More filters » toggle */}
    <div className="flex flex-wrap items-center gap-1.5">
      <Filter className="w-4 h-4 mr-0.5 text-muted-light dark:text-[#8f897c]" />
      <MultiSelectFilter
        label={t`Lab`}
        title={t`Lab of the primary affiliation`}
        options={toOptions(labs)}
        selected={filterLabs}
        onChange={onLabChange}
      />
      {(teams.length > 0 || filterTeams.length > 0) && (
        <MultiSelectFilter
          label={t`Team`}
          title={t`Team of the primary affiliation (follows the Lab filter)`}
          options={teamOptions}
          selected={filterTeams}
          onChange={onTeamChange}
        />
      )}
      <MultiSelectFilter
        label={t`Membership`}
        title={t`Membership type in the lab of the primary affiliation`}
        options={membershipOptions}
        selected={filterMemberships}
        onChange={onMembershipChange}
      />
      {/* Presence (configurable per instance, HAS_STATUS_VALIDATION) and employer: two separate axes;
          the « Internal staff » shortcut combines them (present + home employer). */}
      {hasStatusValidation && (
        <ToggleChip active={internalOn} onClick={() => onInternalShortcut(!internalOn)}>
          <span title={t`Present and employed by the institution`}><Trans>Internal staff</Trans></span>
        </ToggleChip>
      )}
      {hasStatusValidation && (
        <MultiSelectFilter
          label={t`Presence`}
          title={t`Presence in the unit: present, leaving (end announced), left`}
          options={presenceOptions}
          selected={filterPresence}
          onChange={onPresenceChange}
        />
      )}
      <MultiSelectFilter
        label={t`Employer`}
        options={employerOptions}
        selected={filterEmployers}
        onChange={onEmployerChange}
      />
      <MultiSelectFilter
        label={t`Grade`}
        options={gradeOptions}
        selected={filterGrades}
        onChange={onGradeChange}
      />

      <button
        type="button"
        onClick={() => setMoreOpen((v) => !v)}
        aria-expanded={moreOpen}
        className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full font-disp font-semibold text-[12.5px] transition-colors border ${
          moreOpen
            ? 'bg-ink text-white border-ink dark:bg-[#f5f2ea] dark:text-ink dark:border-[#f5f2ea]'
            : 'bg-transparent border-ink/15 dark:border-white/20 text-ink dark:text-[#f5f2ea] hover:bg-white/60 dark:hover:bg-white/10'
        }`}
      >
        <SlidersHorizontal className="w-3.5 h-3.5" />
        {moreOpen ? <Trans>Fewer filters</Trans> : <Trans>More filters</Trans>}
        {hiddenActive.length > 0 && (
          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-accent text-ink text-[11px] font-bold inline-flex items-center justify-center">{hiddenActive.length}</span>
        )}
      </button>

      {/* Active values of the closed panel, removable one by one. */}
      {!moreOpen && hiddenActive.map((f) => (
        <span key={f.key} className="inline-flex items-center gap-1 h-7 pl-3 pr-1 rounded-full bg-accent/25 border border-accent-strong/40 text-[12px] font-semibold text-ink dark:text-[#f5f2ea]" title={`${f.label} · ${f.value}`}>
          <span className="text-ink/60 dark:text-[#c9c3b5]">{f.label}</span>
          <span className="truncate max-w-[180px]">· {f.value}</span>
          <button type="button" onClick={f.clear} aria-label={t`Remove the filter ${f.label}`} className="w-5 h-5 rounded-full inline-flex items-center justify-center hover:bg-ink/10 dark:hover:bg-white/10">
            <X className="w-3 h-3" />
          </button>
        </span>
      ))}

      {anyActive && (
        <button type="button" onClick={onClearFilters} className="h-8 px-2 text-[12.5px] font-semibold text-muted dark:text-[#8f897c] hover:text-ink dark:hover:text-[#f5f2ea] underline-offset-2 hover:underline">
          <Trans>Clear all</Trans>
        </button>
      )}
    </div>

    {/* « More filters » panel: secondary filters as toggle chips */}
    {moreOpen && (
      <div className="rounded-2xl bg-white/55 dark:bg-white/5 border border-white/70 dark:border-white/10 p-4 flex flex-wrap gap-x-8 gap-y-4">
        {showLdap && (
          <ChipGroup label={t`LDAP account`} options={ldapOptions} selected={filterLdap} onChange={onLdapChange} />
        )}
        {hasStatusValidation && (
          <ChipGroup label={t`Confirmation`} options={validationOptions} selected={filterValidation} onChange={onValidationChange} />
        )}
        {showParcours && (
          <ChipGroup label={t`Career path`} options={parcoursOptions} selected={filterParcours} onChange={onParcoursChange!} />
        )}
        <ChipGroup label={t`Research duty`} options={researchDutyOptions} selected={filterResearchDuty} onChange={onResearchDutyChange} />
        <ChipGroup label={t`Cluster`} options={toOptions(poles)} selected={filterPoles} onChange={onPoleChange} />
        <ChipGroup label={t`Identifiers present`} options={idOptions} selected={selectedIds} onChange={setSelectedIds} />
        <div>
          <div className="text-[10.5px] font-bold uppercase tracking-[.07em] text-muted-light dark:text-[#8f897c] mb-1.5"><Trans>Employment period</Trans></div>
          <div className="flex flex-wrap items-center gap-1.5">
            <input type="date" aria-label={t`Start of the period`} value={filterDateStart} onChange={e => onDateStartChange(e.target.value)} className={dateInput} />
            <span className="text-muted-faint dark:text-[#8f897c]">→</span>
            <input type="date" aria-label={t`End of the period`} value={filterDateEnd} onChange={e => onDateEndChange(e.target.value)} className={dateInput} />
          </div>
        </div>
        <ChipGroup label={t`Employment type`} options={toOptions(contractTypes)} selected={filterContractTypes} onChange={onContractTypeChange} wide />
      </div>
    )}
  </div>
  );
};
