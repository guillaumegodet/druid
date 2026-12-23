import { useState, useMemo, useEffect } from 'react';
import { affiliationHistoryKey, matchesParcoursFilter, parcoursCounts, type AhSignalsByKey } from '../lib/affiliationHistory';
import { Researcher } from '../types';
import { confirmationFilterValue, confirmationState } from '../lib/confirmation';
import { POLE_LAB_MAPPING, getPoleFromLab } from '../lib/mappings';
import { useUrlState } from './useUrlState';
import { fuzzyDateLowerBound, fuzzyDateUpperBound } from '../lib/dates';
import { matchesMembershipFilter } from '../lib/membershipFilter';
import { matchesTeamFilter, primaryTeams } from '../lib/teamFilter';
import { matchesResearchDutyFilter } from '../lib/researchDutyFilter';
import { offReferenceTeamLabels, type TeamReference } from '../lib/offReference';
import {
  INTERNAL_SHORTCUT, filtersFromLegacyStatus, matchesEmployerFilter, matchesLdapAccountFilter, matchesPresenceFilter, presenceRank,
} from '../lib/presenceFilter';

export type SortKey = 'displayName' | 'status' | 'employer' | 'structureName' | 'team';

export interface SortConfig {
  key: SortKey;
  direction: 'asc' | 'desc';
}

export interface IdFilters {
  orcid: boolean;
  hal: boolean;
  idref: boolean;
  scopus: boolean;
}

export const PAGE_SIZE = 50;

/** Every filter of the list at once: read and set by the assistant (components/researchers/researcherListAgent.ts),
 * which replaces the filters in a single step and can put them back (« Undo »). */
export interface ResearcherFilterState {
  search: string;
  presence: string[];
  ldap: string[];
  validation: string[];
  employers: string[];
  labs: string[];
  teams: string[];
  memberships: string[];
  grades: string[];
  contractTypes: string[];
  poles: string[];
  researchDuty: string[];
  parcours: string[];
  dateStart: string;
  dateEnd: string;
  idFilters: IdFilters;
}

export const EMPTY_FILTER_STATE: ResearcherFilterState = {
  search: '', presence: [], ldap: [], validation: [], employers: [], labs: [], teams: [], memberships: [], grades: [],
  contractTypes: [], poles: [], researchDuty: [], parcours: [], dateStart: '', dateEnd: '',
  idFilters: { orcid: false, hal: false, idref: false, scopus: false },
};

/**
 * Centralizes all the filtering, sorting and pagination logic of the researcher list.
 * Keeps the filters in sync with the URL parameters. Ported from
 * docker/druid-demo/hooks/useResearcherFilters.ts (lot 3 of the multi-instance
 * architecture plan, ResearcherList refactor sub-lot) — adapted on two points where Nantes
 * deliberately diverges:
 *  - « PÔLE » filter (POLE_LAB_MAPPING, Nantes Université scientific grouping) instead of
 *    the demo's « LOCALISATION » filter (Researcher.extra.location, a field that does not
 *    exist on the Nantes side);
 *  - `matchesLab`/`labs` on the PRIMARY affiliation only, as the filter label announces
 *    (« AFFIL. PRINCIPALE ») — the demo matches on any affiliation, a regression fixed on
 *    the Nantes side during a later code review.
 */
/** `parcoursSignals`: signals of the career-path job per record key (null = not available on this
 * instance, the « Career path » filter is hidden). `teamReference`: teams declared by lab (lib/offReference.ts), null
 * while the structures are not loaded (no team label is then marked off-reference). */
export function useResearcherFilters(researchers: Researcher[], parcoursSignals: AhSignalsByKey | null = null, teamReference: TeamReference | null = null) {
  // Pole enrichment (derived from the primary lab when missing in Grist) — done here rather
  // than in the calling component so the PÔLE filter and its sort work on the same data.
  const enrichedResearchers = useMemo(() => researchers.map(r => {
    const primaryLab = r.affiliations.find(a => a.isPrimary)?.structureName || r.affiliations[0]?.structureName || '';
    const calculatedPole = getPoleFromLab(primaryLab);
    return { ...r, nuFields: { ...r.nuFields, pole: r.nuFields?.pole || calculatedPole } };
  }), [researchers]);

  const [searchTerm, setSearchTerm] = useState('');
  // Presence / employer / LDAP account axes (lib/presence.ts) — they replaced the « status » filter.
  const [filterPresence, setFilterPresence] = useState<string[]>([]);
  const [filterLdap, setFilterLdap] = useState<string[]>([]);
  const [filterValidation, setFilterValidation] = useState<string[]>([]);
  const [filterEmployers, setFilterEmployers] = useState<string[]>([]);
  const [filterLabs, setFilterLabs] = useState<string[]>([]);
  const [filterMemberships, setFilterMemberships] = useState<string[]>([]);
  const [filterTeams, setFilterTeams] = useState<string[]>([]);
  const [filterGrades, setFilterGrades] = useState<string[]>([]);
  const [filterContractTypes, setFilterContractTypes] = useState<string[]>([]);
  const [filterPoles, setFilterPoles] = useState<string[]>([]);
  const [filterParcours, setFilterParcours] = useState<string[]>([]);
  // « Sans obligation de recherche » (lib/researchDutyFilter.ts): checked / unchecked / to verify.
  const [filterResearchDuty, setFilterResearchDuty] = useState<string[]>([]);
  const [filterDateStart, setFilterDateStart] = useState('');
  const [filterDateEnd, setFilterDateEnd] = useState('');
  const [idFilters, setIdFilters] = useState<IdFilters>({ orcid: false, hal: false, idref: false, scopus: false });
  const [sortConfig, setSortConfig] = useState<SortConfig | null>(null);
  const [currentPage, setCurrentPage] = useState(1);

  const splitFilter = (v: string) => (v ? v.split(',').filter(Boolean) : []);

  const { setUrlState } = useUrlState(
    { search: '', presence: '', ldap: '', status: '', validation: '', employer: '', lab: '', team: '', membership: '', grade: '', contractType: '', pole: '', parcours: '', duty: '' },
    (newState) => {
      if (newState.search !== undefined) setSearchTerm(newState.search || '');
      if (newState.presence !== undefined) setFilterPresence(splitFilter(newState.presence || ''));
      if (newState.ldap !== undefined) setFilterLdap(splitFilter(newState.ldap || ''));
      if (newState.validation !== undefined) setFilterValidation(splitFilter(newState.validation || '').map((v) => confirmationFilterValue(v) ?? v));
      if (newState.employer !== undefined) setFilterEmployers(splitFilter(newState.employer || ''));
      if (newState.lab !== undefined) setFilterLabs(splitFilter(newState.lab || ''));
      if (newState.team !== undefined) setFilterTeams(splitFilter(newState.team || ''));
      if (newState.membership !== undefined) setFilterMemberships(splitFilter(newState.membership || ''));
      if (newState.grade !== undefined) setFilterGrades(splitFilter(newState.grade || ''));
      if (newState.contractType !== undefined) setFilterContractTypes(splitFilter(newState.contractType || ''));
      if (newState.pole !== undefined) setFilterPoles(splitFilter(newState.pole || ''));
      if (newState.parcours !== undefined) setFilterParcours(splitFilter(newState.parcours || ''));
      if (newState.duty !== undefined) setFilterResearchDuty(splitFilter(newState.duty || ''));
      // Links bookmarked before the three axes (?status=INTERNE…): translated, unless the new parameters are set.
      if (newState.status) {
        const legacy = filtersFromLegacyStatus(splitFilter(newState.status));
        if (!newState.presence) setFilterPresence(legacy.presence);
        if (!newState.employer && legacy.employer.length) setFilterEmployers(legacy.employer);
      }
    }
  );

  const employers = useMemo(
    () => Array.from(new Set(enrichedResearchers.map(r => r.employment.employer).filter(Boolean))),
    [enrichedResearchers]
  );
  // PRIMARY affiliation only (see the filter label « LABO (AFFIL. PRINCIPALE) »): also listing
  // the secondary labs here would offer a filter that matchesLab cannot honor the same way
  // (review lot 7b).
  const labs = useMemo(
    () => Array.from(new Set(enrichedResearchers.map(r => r.affiliations.find(a => a.isPrimary)?.structureName).filter(Boolean))) as string[],
    [enrichedResearchers]
  );
  // Teams of the primary affiliation (lib/teamFilter.ts), restricted to the selected labs when the « Lab »
  // filter is set — a team label such as « E1 » exists in several labs, so the filter follows the lab.
  const teamScope = useMemo(
    () => enrichedResearchers.filter(r => filterLabs.length === 0 || filterLabs.includes(r.affiliations.find(a => a.isPrimary)?.structureName || '')),
    [enrichedResearchers, filterLabs]
  );
  const teams = useMemo(
    () => Array.from(new Set(teamScope.flatMap(r => primaryTeams(r)))).sort((a, b) => a.localeCompare(b)),
    [teamScope]
  );
  // Labels naming no team declared under their lab, among the records the « Team » filter offers (lot 6).
  const offReferenceTeams = useMemo(
    () => (teamReference && teamReference.size > 0 ? offReferenceTeamLabels(teamScope, teamReference) : new Set<string>()),
    [teamScope, teamReference]
  );
  const grades = useMemo(
    () => Array.from(new Set(enrichedResearchers.map(r => r.employment.grade).filter(Boolean))).sort() as string[],
    [enrichedResearchers]
  );
  const contractTypes = useMemo(
    () => Array.from(new Set(enrichedResearchers.map(r => r.employment.contractType).filter(Boolean))).sort() as string[],
    [enrichedResearchers]
  );
  const poles = useMemo(() => Object.keys(POLE_LAB_MAPPING), []);
  const allGroups = useMemo(
    () => Array.from(new Set(enrichedResearchers.flatMap(r => r.groups))).sort(),
    [enrichedResearchers]
  );

  const now = useMemo(() => new Date(), []);

  // Confirmation of the memberships (lib/confirmation.ts); the URL key stays `validation`, and the values of the former
  // validation filter (validated, stale, not_validated) still work in a link or a saved report.
  const matchesValidationFilter = (r: Researcher): boolean => {
    if (filterValidation.length === 0) return true;
    const state = confirmationState(r, now);
    return filterValidation.some((f) => confirmationFilterValue(f) === state);
  };

  const filteredResearchers = useMemo(() => enrichedResearchers.filter(r => {
    const primaryLab = r.affiliations.find(a => a.isPrimary)?.structureName || '';
    const matchesSearch =
      r.displayName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      primaryLab.toLowerCase().includes(searchTerm.toLowerCase()) ||
      r.email.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesPresence = matchesPresenceFilter(r, filterPresence) && matchesLdapAccountFilter(r, filterLdap);
    const matchesValidation = matchesValidationFilter(r);
    const matchesEmployer = matchesEmployerFilter(r, filterEmployers);
    const matchesLab = filterLabs.length === 0 || filterLabs.includes(primaryLab);
    const matchesMembership = matchesMembershipFilter(r, filterMemberships);
    const matchesTeam = matchesTeamFilter(r, filterTeams);
    const matchesGrade = filterGrades.length === 0 || filterGrades.includes(r.employment.grade || '');
    const matchesContractType = filterContractTypes.length === 0 || filterContractTypes.includes(r.employment.contractType || '');
    const matchesPole = filterPoles.length === 0 || filterPoles.includes(r.nuFields?.pole || '');
    const matchesResearchDuty = matchesResearchDutyFilter(r, filterResearchDuty);
    // Fuzzy dates (lib/dates.ts): compare on the period bounds so `2026` overlaps the whole year.
    const researcherArrival = fuzzyDateLowerBound(r.employment.startDate) || r.employment.startDate;
    const researcherDeparture = fuzzyDateUpperBound(r.employment.endDate) || r.employment.endDate;
    const matchesPeriod =
      (!filterDateStart || !researcherDeparture || researcherDeparture >= filterDateStart) &&
      (!filterDateEnd || !researcherArrival || researcherArrival <= filterDateEnd);
    const matchesIds =
      (!idFilters.orcid || !!r.identifiers.orcid) &&
      (!idFilters.hal || !!r.identifiers.halId) &&
      (!idFilters.idref || !!r.identifiers.idref) &&
      (!idFilters.scopus || !!r.identifiers.scopusId);
    const key = affiliationHistoryKey(r);
    const matchesParcours = !parcoursSignals || matchesParcoursFilter(key ? parcoursSignals[key] : undefined, filterParcours);
    return matchesSearch && matchesPresence && matchesValidation && matchesEmployer && matchesLab && matchesTeam && matchesMembership && matchesGrade &&
      matchesContractType && matchesPole && matchesResearchDuty && matchesPeriod && matchesIds && matchesParcours;
  }), [enrichedResearchers, searchTerm, filterPresence, filterLdap, filterValidation, filterEmployers, filterLabs, filterTeams, filterMemberships, filterGrades, filterContractTypes, filterPoles, filterResearchDuty, filterDateStart, filterDateEnd, idFilters, now, parcoursSignals, filterParcours]);

  // Counter of the « Career path » filter options, over every record of the list (not the filtered ones).
  const parcoursCount = useMemo(
    () => (parcoursSignals ? parcoursCounts(parcoursSignals, enrichedResearchers.map((r) => affiliationHistoryKey(r))) : null),
    [parcoursSignals, enrichedResearchers],
  );

  const sortedResearchers = useMemo(() => {
    if (!sortConfig) return filteredResearchers;
    return [...filteredResearchers].sort((a, b) => {
      let aVal = '';
      let bVal = '';
      switch (sortConfig.key) {
        case 'displayName': aVal = a.displayName; bVal = b.displayName; break;
        case 'status': {
          const diff = presenceRank(a.presence) - presenceRank(b.presence);
          return sortConfig.direction === 'asc' ? diff : -diff;
        }
        case 'employer': aVal = a.employment.employer; bVal = b.employment.employer; break;
        case 'structureName':
          aVal = a.affiliations.find(aff => aff.isPrimary)?.structureName || '';
          bVal = b.affiliations.find(aff => aff.isPrimary)?.structureName || '';
          break;
        case 'team':
          aVal = a.affiliations.find(aff => aff.isPrimary)?.team || '';
          bVal = b.affiliations.find(aff => aff.isPrimary)?.team || '';
          break;
        default: return 0;
      }
      return sortConfig.direction === 'asc' ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
    });
  }, [filteredResearchers, sortConfig]);

  const paginatedResearchers = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return sortedResearchers.slice(start, start + PAGE_SIZE);
  }, [sortedResearchers, currentPage]);

  const totalPages = Math.ceil(sortedResearchers.length / PAGE_SIZE);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterPresence, filterLdap, filterValidation, filterEmployers, filterLabs, filterTeams, filterMemberships, filterGrades, filterContractTypes, filterPoles, filterResearchDuty, filterDateStart, filterDateEnd, filterParcours]);

  const handleSort = (key: SortKey) => {
    setSortConfig(prev => ({
      key,
      direction: prev?.key === key && prev.direction === 'asc' ? 'desc' : 'asc',
    }));
  };

  const updateSearch = (val: string) => { setSearchTerm(val); setUrlState({ search: val }); };
  const updatePresence = (vals: string[]) => { setFilterPresence(vals); setUrlState({ presence: vals.join(','), status: '' }); };
  const updateLdap = (vals: string[]) => { setFilterLdap(vals); setUrlState({ ldap: vals.join(',') }); };
  const updateValidation = (vals: string[]) => { setFilterValidation(vals); setUrlState({ validation: vals.join(',') }); };
  const updateEmployers = (vals: string[]) => { setFilterEmployers(vals); setUrlState({ employer: vals.join(','), status: '' }); };
  /** « Internal staff » shortcut (D6): present + home employer, or cleared. */
  const setInternalShortcut = (on: boolean) => {
    const presence = on ? [...INTERNAL_SHORTCUT.presence] : [];
    const employer = on ? [...INTERNAL_SHORTCUT.employer] : [];
    setFilterPresence(presence); setFilterEmployers(employer);
    setUrlState({ presence: presence.join(','), employer: employer.join(','), status: '' });
  };
  const updateLabs = (vals: string[]) => { setFilterLabs(vals); setUrlState({ lab: vals.join(',') }); };
  const updateTeams = (vals: string[]) => { setFilterTeams(vals); setUrlState({ team: vals.join(',') }); };
  const updateMemberships = (vals: string[]) => { setFilterMemberships(vals); setUrlState({ membership: vals.join(',') }); };
  const updateGrades = (vals: string[]) => { setFilterGrades(vals); setUrlState({ grade: vals.join(',') }); };
  const updateContractTypes = (vals: string[]) => { setFilterContractTypes(vals); setUrlState({ contractType: vals.join(',') }); };
  const updatePoles = (vals: string[]) => { setFilterPoles(vals); setUrlState({ pole: vals.join(',') }); };
  const updateParcours = (vals: string[]) => { setFilterParcours(vals); setUrlState({ parcours: vals.join(',') }); };
  const updateResearchDuty = (vals: string[]) => { setFilterResearchDuty(vals); setUrlState({ duty: vals.join(',') }); };
  const filterState: ResearcherFilterState = {
    search: searchTerm, presence: filterPresence, ldap: filterLdap, validation: filterValidation, employers: filterEmployers,
    labs: filterLabs, teams: filterTeams, memberships: filterMemberships, grades: filterGrades, contractTypes: filterContractTypes,
    poles: filterPoles, researchDuty: filterResearchDuty, parcours: filterParcours, dateStart: filterDateStart,
    dateEnd: filterDateEnd, idFilters,
  };
  /** Sets every filter, the search included, in a single URL update. */
  const applyFilters = (s: ResearcherFilterState) => {
    setSearchTerm(s.search); setFilterPresence(s.presence); setFilterLdap(s.ldap); setFilterValidation(s.validation);
    setFilterEmployers(s.employers); setFilterLabs(s.labs); setFilterTeams(s.teams); setFilterMemberships(s.memberships);
    setFilterGrades(s.grades); setFilterContractTypes(s.contractTypes); setFilterPoles(s.poles);
    setFilterResearchDuty(s.researchDuty); setFilterParcours(s.parcours); setFilterDateStart(s.dateStart);
    setFilterDateEnd(s.dateEnd); setIdFilters(s.idFilters);
    setUrlState({
      search: s.search, presence: s.presence.join(','), ldap: s.ldap.join(','), status: '', validation: s.validation.join(','),
      employer: s.employers.join(','), lab: s.labs.join(','), team: s.teams.join(','), membership: s.memberships.join(','),
      grade: s.grades.join(','), contractType: s.contractTypes.join(','), pole: s.poles.join(','), parcours: s.parcours.join(','),
      duty: s.researchDuty.join(','),
    });
  };

  /** « Clear all » of the filter bar: every filter except the search, in a single URL update. */
  const clearFilters = () => {
    setFilterPresence([]); setFilterLdap([]); setFilterValidation([]); setFilterEmployers([]); setFilterLabs([]); setFilterTeams([]);
    setFilterMemberships([]); setFilterGrades([]); setFilterContractTypes([]); setFilterPoles([]);
    setFilterParcours([]); setFilterResearchDuty([]); setFilterDateStart(''); setFilterDateEnd('');
    setIdFilters({ orcid: false, hal: false, idref: false, scopus: false });
    setUrlState({ presence: '', ldap: '', status: '', validation: '', employer: '', lab: '', team: '', membership: '', grade: '', contractType: '', pole: '', parcours: '', duty: '' });
  };

  return {
    searchTerm, updateSearch,
    filterPresence, updatePresence,
    filterLdap, updateLdap,
    setInternalShortcut,
    filterValidation, updateValidation,
    filterEmployers, updateEmployers,
    filterLabs, updateLabs,
    filterTeams, updateTeams,
    filterMemberships, updateMemberships,
    filterGrades, updateGrades,
    filterContractTypes, updateContractTypes,
    filterPoles, updatePoles,
    filterResearchDuty, updateResearchDuty,
    filterParcours, updateParcours, parcoursCount,
    filterDateStart, setFilterDateStart,
    filterDateEnd, setFilterDateEnd,
    idFilters, setIdFilters,
    clearFilters,
    filterState, applyFilters,
    employers, labs, teams, offReferenceTeams, grades, contractTypes, poles, allGroups,
    sortedResearchers, paginatedResearchers, totalPages,
    sortConfig, handleSort, setSortConfig,
    currentPage, setCurrentPage,
  };
}
