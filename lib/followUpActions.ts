/**
 * « Mon suivi » — the value each task asks for before it is closed (docs/domaines/taches-doublons.md): a departure is
 * confirmed with its date, a new doctor leaves (with a date) or stays (status to change on the record), an ended record
 * still active locally is either gone for good or to correct. Pure helpers of components/researchers/TaskFollowUpActions.tsx;
 * the texts are there.
 */
import { MEMBERSHIP_TYPES, StructureLevel, type Affiliation, type MembershipType, type Researcher, type Structure } from '../types';
import { familyOfTaskType } from './followUpFamilies';
import { isArrivalDateSufficient, membershipIdOf, proposedArrivalDate, proposedMembershipType, type UnknownField } from './followUpQuality';
import type { MembershipCompletion } from './directory/ports';
import { normalizeFuzzyDate } from './dates';
import { normalizeAcronym } from './normalize';

/** What closing a task needs: a departure date, the outcome of a new doctor, a check of an ended record, or the values
 * a new arrival misses. */
export type TaskAction = 'departure' | 'doctor' | 'still_here' | 'arrival';

/** Action of a task type; null when the generic workflow is enough. */
export const taskActionOf = (type: string): TaskAction | null => {
  const family = familyOfTaskType(type);
  if (family === 'departures' || family === 'undated_departures') return 'departure';
  if (family === 'new_doctors') return 'doctor';
  if (family === 'still_here') return 'still_here';
  if (family === 'new_arrivals') return 'arrival';
  return null;
};

/** Canonical fuzzy date of a typed value (AAAA, AAAA-MM, AAAA-MM-JJ, JJ/MM/AAAA…), '' when empty or invalid. */
export const typedDate = (value: string): string => normalizeFuzzyDate(value) || '';

/** Defence date of a « new doctor » task, read from its description (scripts/sync_tasks.cjs doctorant_these:
 * « Thèse soutenue le 12/03/2025 »); '' when absent. */
export const defenceDateOf = (description: string): string => {
  const m = /soutenue le (\d{1,2}\/\d{1,2}\/\d{4})/i.exec(description || '');
  return m ? typedDate(m[1]) : '';
};

/**
 * Membership rows a departure from the task's lab ends: the open ones (no end entered) of that lab; every open one when
 * the task names no lab. Same row ids as the « Report the departures in batch » window.
 */
export const membershipsToEnd = (r: Researcher, lab: string): number[] => {
  const wanted = normalizeAcronym((lab || '').trim());
  return (r.affiliations || [])
    .map((a, i) => ({ a, id: a.gristRowId ?? (i === 0 ? r.gristRowId : undefined) }))
    .filter(({ a, id }) => !!id && !a.endDate && (!wanted || normalizeAcronym((a.structureName || '').trim()) === wanted))
    .map(({ id }) => id as number);
};

// --- Arrivals ---------------------------------------------------------------------------------------------------------
// A new arrival (task « new arrival to complete », or an LDAP account attached to its lab) asks for its membership type,
// its arrival date (the month since 2020) and its team when the lab has teams; each may be answered « unknown ».

/** Teams of a lab (structures of level « Équipe » under it), by acronym. */
export const teamsOfLab = (structures: Structure[], lab: string): string[] => {
  const key = normalizeAcronym((lab || '').trim());
  if (!key) return [];
  return [...new Set(structures
    .filter((s) => s.level === StructureLevel.EQUIPE && normalizeAcronym(String(s.parentStructure || '').trim()) === key)
    .map((s) => s.acronym || s.officialName).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
};

/** Membership of a record by its id (directory row): a task « new arrival to complete » names it. */
export const membershipOf = (r: Researcher, membershipId: number): Affiliation | undefined =>
  (r.affiliations || []).find((a) => membershipIdOf(r, a) === membershipId);

/** What a membership misses, in form order. */
export const arrivalGapsOf = (a: Pick<Affiliation, 'membershipType' | 'startDate' | 'team'>, labHasTeams: boolean): UnknownField[] => {
  const gaps: UnknownField[] = [];
  if (!a.membershipType) gaps.push('membership_type');
  if (!isArrivalDateSufficient(a.startDate || '')) gaps.push('arrival_date');
  if (labHasTeams && !(a.team || '').trim()) gaps.push('team');
  return gaps;
};

/** Values typed in an arrival form; `unknown` = the fields answered « unknown ». */
export interface ArrivalDraft {
  membershipType: MembershipType | '';
  arrivalDate: string;
  team: string;
  unknown: UnknownField[];
}

/** First values of the form: what the membership holds, otherwise Druid's proposals (type by employment type, date
 * by employment start — lib/followUpQuality.ts). */
export const arrivalDraftOf = (r: Researcher, a: Affiliation, today: string): ArrivalDraft => ({
  membershipType: a.membershipType || (proposedMembershipType(r, a)?.value as MembershipType | undefined) || '',
  arrivalDate: isArrivalDateSufficient(a.startDate || '') ? a.startDate : proposedArrivalDate(r, a, today)?.value || a.startDate || '',
  team: a.team || '',
  unknown: [],
});

/** Membership type Druid proposes for an LDAP category (same rule as the records), '' when none. */
export const membershipTypeOfCategory = (categorie: string): MembershipType | '' =>
  (proposedMembershipType({ employment: { employer: '', contractType: categorie } } as Researcher, {} as Affiliation)?.value as MembershipType | undefined) || '';

/** Whether one field of the form is answered: « unknown », or a valid value. */
export const isAnswered = (draft: ArrivalDraft, field: UnknownField, teams: string[]): boolean => {
  if (draft.unknown.includes(field)) return true;
  if (field === 'membership_type') return MEMBERSHIP_TYPES.includes(draft.membershipType as MembershipType);
  if (field === 'arrival_date') return isArrivalDateSufficient(typedDate(draft.arrivalDate));
  return teams.includes(draft.team);
};

/** What the form sends for the fields asked (values and « unknown » answers), null while one is not answered. */
export const completionOf = (draft: ArrivalDraft, fields: UnknownField[], teams: string[]): Omit<MembershipCompletion, 'membershipId'> | null => {
  if (!fields.every((f) => isAnswered(draft, f, teams))) return null;
  const out: Omit<MembershipCompletion, 'membershipId'> = {};
  const unknown = fields.filter((f) => draft.unknown.includes(f));
  if (fields.includes('membership_type') && !unknown.includes('membership_type')) out.membershipType = draft.membershipType as MembershipType;
  if (fields.includes('arrival_date') && !unknown.includes('arrival_date')) out.arrivalDate = typedDate(draft.arrivalDate);
  if (fields.includes('team') && !unknown.includes('team')) out.team = draft.team;
  if (unknown.length) out.unknown = unknown;
  return out;
};

/** Indicators « Complete » opens (« Mon suivi » table entry): the membership fields a lab knows. */
export const COMPLETABLE_INDICATORS: readonly UnknownField[] = ['membership_type', 'arrival_date', 'team'];

/** Values Druid proposes for an indicator, every group counted (the arrival dates are grouped without a value). */
export const proposedTotal = (proposals: { count: number }[] | undefined): number =>
  (proposals ?? []).reduce((n, p) => n + p.count, 0);

/** One row of the table entry: the value typed and the « unknown » box. */
export interface EntryDraft { value: string; unknown: boolean }

/**
 * What one row of the table entry writes: null when left blank (skipped), 'invalid' when the value typed is not one
 * (not a type, a date too vague for an arrival since 2020, a team of another lab), the completion otherwise.
 */
export const entryOf = (field: UnknownField, draft: EntryDraft | undefined, teams: string[]):
  Omit<MembershipCompletion, 'membershipId'> | null | 'invalid' => {
  if (!draft) return null;
  if (draft.unknown) return { unknown: [field] };
  const value = draft.value.trim();
  if (!value) return null;
  if (field === 'membership_type') return MEMBERSHIP_TYPES.includes(value as MembershipType) ? { membershipType: value as MembershipType } : 'invalid';
  if (field === 'arrival_date') return isArrivalDateSufficient(typedDate(value)) ? { arrivalDate: typedDate(value) } : 'invalid';
  return teams.includes(value) ? { team: value } : 'invalid';
};
