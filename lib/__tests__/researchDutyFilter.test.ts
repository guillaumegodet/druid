import { describe, expect, it } from 'vitest';
import { isResearchDutyUnverified, matchesResearchDutyFilter } from '../researchDutyFilter';
import type { FieldProvenance } from '../../types';

const record = (noResearchDuty: boolean | undefined, source?: string | null) => ({
  employment: { employer: '', institutionId: '', contractType: '', grade: '', noResearchDuty } as any,
  fieldProvenance: source === undefined ? {} : { noResearchDuty: { source, refinedBy: null, conflicts: 0 } as FieldProvenance },
});

describe('isResearchDutyUnverified', () => {
  it('counts a record without any source, or with the former HR label only, as to verify', () => {
    expect(isResearchDutyUnverified(record(undefined))).toBe(true);
    expect(isResearchDutyUnverified(record(false, null))).toBe(true);
    expect(isResearchDutyUnverified(record(true, 'legacy'))).toBe(true);
  });
  it('counts the grade, an import or a person as checked', () => {
    expect(isResearchDutyUnverified(record(false, 'grade_rule'))).toBe(false);
    expect(isResearchDutyUnverified(record(true, 'lab_file'))).toBe(false);
    expect(isResearchDutyUnverified(record(false, 'manual'))).toBe(false);
  });
});

describe('matchesResearchDutyFilter', () => {
  it('lets everything through without a selection', () => {
    expect(matchesResearchDutyFilter(record(true, 'manual'), [])).toBe(true);
  });
  it('matches the box, unchecked including no value', () => {
    expect(matchesResearchDutyFilter(record(true, 'grade_rule'), ['checked'])).toBe(true);
    expect(matchesResearchDutyFilter(record(false, 'grade_rule'), ['checked'])).toBe(false);
    expect(matchesResearchDutyFilter(record(undefined), ['unchecked'])).toBe(true);
    expect(matchesResearchDutyFilter(record(true, 'manual'), ['unchecked'])).toBe(false);
  });
  it('combines the values with « or »', () => {
    expect(matchesResearchDutyFilter(record(false, 'legacy'), ['checked', 'unverified'])).toBe(true);
    expect(matchesResearchDutyFilter(record(false, 'manual'), ['checked', 'unverified'])).toBe(false);
  });
});
