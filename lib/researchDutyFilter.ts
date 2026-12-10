import type { FieldProvenance, Researcher } from '../types';

/**
 * @file researchDutyFilter.ts
 * @description « Sans obligation de recherche » in the researcher list (person.no_research_duty, lib/researchDuty.ts):
 * the « Research duty » filter and what « to verify » means. An unchecked box does not tell whether anyone looked:
 * the provenance does. A value nobody gave (no source) or one read from the former HR label (`legacy`) is « to verify »;
 * a value from the grade, a lab file, the HR list or a person ticking the box is not.
 */

export const RESEARCH_DUTY_CHECKED = 'checked';
export const RESEARCH_DUTY_UNCHECKED = 'unchecked';
export const RESEARCH_DUTY_UNVERIFIED = 'unverified';
export const RESEARCH_DUTY_VALUES = [RESEARCH_DUTY_CHECKED, RESEARCH_DUTY_UNCHECKED, RESEARCH_DUTY_UNVERIFIED] as const;

/** Sources whose value nobody checked: the former HR label of Grist. */
const UNCHECKED_SOURCES = new Set(['legacy']);

type DutyRecord = Pick<Researcher, 'employment' | 'fieldProvenance'>;

/** True when no source settled the box, or only the former HR label did. */
export const isResearchDutyUnverified = (r: Pick<Researcher, 'fieldProvenance'>): boolean => {
  const source = r.fieldProvenance?.noResearchDuty?.source;
  return !source || UNCHECKED_SOURCES.has(source);
};

/** Provenance of a box a person just ticked or unticked (shown until the next reload of the directory). */
export const manualResearchDutyProvenance = (value: boolean, by: string | null, now = new Date()): FieldProvenance => ({
  source: 'manual', refinedBy: null, conflicts: 0, value: String(value), correctedBy: by, correctedAt: now.toISOString(),
});

/** True when the record matches one of the selected values (empty selection = no filter). */
export const matchesResearchDutyFilter = (r: DutyRecord, selected: string[]): boolean => {
  if (selected.length === 0) return true;
  const checked = r.employment.noResearchDuty === true;
  return selected.some((f) => (f === RESEARCH_DUTY_CHECKED ? checked
    : f === RESEARCH_DUTY_UNCHECKED ? !checked
      : f === RESEARCH_DUTY_UNVERIFIED ? isResearchDutyUnverified(r) : false));
};
