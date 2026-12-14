// Quality indicators of the « Mon suivi » page (docs/domaines/taches-doublons.md): for each lab followed, how many of its
// current members have their membership type, arrival date, team, employer and identifiers filled in, against a
// threshold; and the values Druid can propose by group (membership type by employment type, arrival date from the
// employment start), confirmed in one go by the correspondent.
//
// Pure: the records come from the repository, the « unknown » answers from the `membership_unknown` table. No Lingui
// macro (bundled in server-api.cjs).
import { Presence, type MembershipType, type Researcher } from '../types';
import { normalizeAcronym } from './normalize';
import { fuzzyDateLowerBound, fuzzyDateUpperBound, fuzzyDateYear, todayIso } from './dates';
import { isArrivalDateSufficient } from '../scripts/lib/follow_up.mjs';
import { hasEmeritusTrace } from './emeritus';
import { isConfirmationStale } from './confirmation';

type Membership = NonNullable<Researcher['affiliations']>[number];

/** Fields a correspondent may answer « unknown »: the indicator no longer asks for them. */
export const UNKNOWN_FIELDS = ['membership_type', 'arrival_date', 'team'] as const;
export type UnknownField = typeof UNKNOWN_FIELDS[number];

export const QUALITY_INDICATORS = ['membership_type', 'arrival_date', 'team', 'employer', 'orcid', 'idhal', 'idref'] as const;
export type QualityIndicator = typeof QUALITY_INDICATORS[number];

/** Share of filled values expected (D12); null: a coverage shown without a threshold (the identifiers). Adjustable by
 * the central team: one place. */
const QUALITY_THRESHOLDS: Record<QualityIndicator, number | null> = {
  membership_type: 0.95, arrival_date: 0.95, team: 0.95, employer: 0.95, orcid: null, idhal: null, idref: null,
};

/** Shared with the task rules of scripts/sync_tasks.cjs (« new arrivals to complete »). */
export { isArrivalDateSufficient };

/** Groups of the proposals, by field. */
export type MembershipTypeGroup = 'tenured' | 'phd_student' | 'partner';
export type ArrivalDateGroup = 'employment_start';
export type ProposalField = 'membership_type' | 'arrival_date';
export type ProposalGroup = MembershipTypeGroup | ArrivalDateGroup;

/** Membership type by employment type (D14). Emeritus, contract staff, visitors and the rest: no proposal. */
const TYPE_GROUPS: Record<MembershipTypeGroup, { types: string[]; value: MembershipType }> = {
  tenured: { types: ['TITULAIRE', 'CNRS INSERM'], value: 'stat_mmb' },
  phd_student: { types: ['DOCTORANT'], value: 'stat_mmb' },
  partner: { types: ['PERSONNEL STRUCTURE PARTENAIRE', 'VACATAIRE', 'ENSEIGNANT HEBERGE'], value: 'assoc_mmb' },
};
const normType = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]+/g, ' ').trim();

export interface Proposal { group: ProposalGroup; value: string }

/** Membership type Druid proposes for a membership without one (D14), null when none. */
export const proposedMembershipType = (r: Researcher, a: Membership): Proposal | null => {
  if (a.membershipType) return null;
  const e = r.employment || ({} as Researcher['employment']);
  if (hasEmeritusTrace({ grade: e.grade, typeEmploi: e.contractType })) return null;
  const type = normType(e.contractType);
  if (!type) return null;
  for (const [group, g] of Object.entries(TYPE_GROUPS) as [MembershipTypeGroup, typeof TYPE_GROUPS[MembershipTypeGroup]][]) {
    if (g.types.includes(type)) return { group, value: g.value };
  }
  return null;
};

/** Arrival date Druid proposes for a membership whose date is missing or too vague: the employment start, when it is
 * precise enough, not in the future, and in the year already known, if any. */
export const proposedArrivalDate = (r: Researcher, a: Membership, today: string): Proposal | null => {
  if (isArrivalDateSufficient(a.startDate)) return null;
  const start = r.employment?.startDate;
  if (!start || !isArrivalDateSufficient(start) || fuzzyDateLowerBound(start) > today) return null;
  const knownYear = fuzzyDateYear(a.startDate);
  if (knownYear && knownYear !== fuzzyDateYear(start)) return null;
  // The same value as the one stored: nothing to confirm.
  if (start === a.startDate) return null;
  return { group: 'employment_start', value: start };
};

export const proposalFor = (field: ProposalField, r: Researcher, a: Membership, today: string): Proposal | null =>
  (field === 'membership_type' ? proposedMembershipType(r, a) : proposedArrivalDate(r, a, today));

/** « Unknown » answers by membership id. */
export type UnknownAnswers = Map<number, Set<UnknownField>>;

export interface ProposalItem { membershipId: number; personId: string; name: string; value: string }
export interface ProposalSummary { group: ProposalGroup; value: string | null; count: number; items: ProposalItem[] }
export interface IndicatorSummary {
  /** Members counted (memberships, or people for the employer and the identifiers). */
  total: number;
  filled: number;
  /** Answered « unknown » (D13): neither filled nor asked for. */
  unknown: number;
  threshold: number | null;
  /** Below its threshold: the indicator asks for something. */
  belowThreshold: boolean;
  proposals?: ProposalSummary[];
}
export interface LabQuality {
  lab: string;
  members: number;
  indicators: Partial<Record<QualityIndicator, IndicatorSummary>>;
}

const labKey = (lab: unknown): string => normalizeAcronym(String(lab ?? '').trim());
const PARKING_LAB = 'zzz';

/** Is a membership of a record current in its lab (presence of the record, row not historical, end not passed)? Also
 * the memberships counted by the summary (lib/followUpSummary.ts). */
export const isCurrentMembership = (r: Researcher, a: Membership, today: string): boolean =>
  r.presence !== Presence.PARTI && a.role !== 'HISTORIQUE' && labKey(a.structureName) !== PARKING_LAB
  && !(a.endDate && fuzzyDateUpperBound(a.endDate) && fuzzyDateUpperBound(a.endDate) < today);

/** Id of a membership (its directory row): carried by the membership when the person has several, by the record when
 * it has one (lib/directory/people.ts groups the rows of a person). */
export const membershipIdOf = (r: Researcher, a: Membership): number | null => {
  const id = a.gristRowId ?? ((r.affiliations || []).length === 1 ? r.gristRowId : undefined);
  return id ? Number(id) : null;
};
const nameOf = (r: Researcher) => r.displayName || [r.lastName, r.firstName].filter(Boolean).join(' ');

/** Is a field of a membership filled (the arrival date precise enough, the month since 2020)? */
const isMembershipFieldFilled = (a: Membership, field: UnknownField): boolean =>
  (field === 'membership_type' ? !!a.membershipType
    : field === 'arrival_date' ? isArrivalDateSufficient(a.startDate)
      : !!String(a.team || '').trim());

/** Current memberships of the wanted labs (key: normalized acronym), with their record. */
const currentMembersByLab = (people: Researcher[], labs: Iterable<string>, today: string) => {
  const wanted = new Set([...labs].map(labKey));
  const out = new Map<string, { r: Researcher; a: Membership }[]>();
  for (const r of people) {
    for (const a of r.affiliations || []) {
      const lab = labKey(a.structureName);
      if (!wanted.has(lab) || !isCurrentMembership(r, a, today)) continue;
      if (!out.has(lab)) out.set(lab, []);
      out.get(lab)!.push({ r, a });
    }
  }
  return out;
};

const indicator = (name: QualityIndicator, total: number, filled: number, unknown: number): IndicatorSummary => {
  const threshold = QUALITY_THRESHOLDS[name];
  const asked = total - unknown;
  return { total, filled, unknown, threshold, belowThreshold: threshold !== null && asked > 0 && filled / asked < threshold };
};

const groupProposals = (entries: { proposal: Proposal; r: Researcher; a: Membership }[], byValue: boolean): ProposalSummary[] => {
  const groups = new Map<string, ProposalSummary>();
  for (const { proposal, r, a } of entries) {
    const key = byValue ? `${proposal.group}|${proposal.value}` : proposal.group;
    if (!groups.has(key)) groups.set(key, { group: proposal.group, value: byValue ? proposal.value : null, count: 0, items: [] });
    const g = groups.get(key)!;
    g.count++;
    g.items.push({ membershipId: membershipIdOf(r, a)!, personId: r.id, name: nameOf(r), value: proposal.value });
  }
  return [...groups.values()].sort((x, y) => y.count - x.count);
};

/** Quality of the wanted labs (pure). */
export const computeQuality = (people: Researcher[], unknown: UnknownAnswers, labs: string[], today: string = todayIso()): LabQuality[] => {
  const members = currentMembersByLab(people, labs, today);
  return labs.map((lab) => {
    const rows = members.get(labKey(lab)) ?? [];
    const isUnknown = (r: Researcher, a: Membership, f: UnknownField) => unknown.get(membershipIdOf(r, a) ?? 0)?.has(f) ?? false;
    const indicators: LabQuality['indicators'] = {};

    // Membership fields, per membership.
    for (const field of ['membership_type', 'arrival_date'] as const) {
      let filled = 0; let unknownCount = 0;
      const proposals: { proposal: Proposal; r: Researcher; a: Membership }[] = [];
      for (const { r, a } of rows) {
        if (isMembershipFieldFilled(a, field)) { filled++; continue; }
        if (isUnknown(r, a, field)) { unknownCount++; continue; }
        const proposal = proposalFor(field, r, a, today);
        if (proposal && membershipIdOf(r, a)) proposals.push({ proposal, r, a });
      }
      indicators[field] = { ...indicator(field, rows.length, filled, unknownCount), proposals: groupProposals(proposals, field === 'membership_type') };
    }
    // The team: only in a lab where teams are used.
    if (rows.some(({ a }) => isMembershipFieldFilled(a, 'team'))) {
      const filled = rows.filter(({ a }) => isMembershipFieldFilled(a, 'team')).length;
      const unknownCount = rows.filter(({ r, a }) => !isMembershipFieldFilled(a, 'team') && isUnknown(r, a, 'team')).length;
      indicators.team = indicator('team', rows.length, filled, unknownCount);
    }
    // Person fields, once per person.
    const persons = [...new Map(rows.map(({ r }) => [r.id, r])).values()];
    indicators.employer = indicator('employer', persons.length, persons.filter((r) => String(r.employment?.employer || '').trim()).length, 0);
    const research = persons.filter((r) => !r.employment?.noResearchDuty);
    const ids: Record<'orcid' | 'idhal' | 'idref', (r: Researcher) => unknown> = {
      orcid: (r) => r.identifiers?.orcid, idhal: (r) => r.identifiers?.halId, idref: (r) => r.identifiers?.idref,
    };
    for (const [name, get] of Object.entries(ids) as [keyof typeof ids, (r: Researcher) => unknown][]) {
      indicators[name] = indicator(name, research.length, research.filter((r) => String(get(r) ?? '').trim()).length, 0);
    }
    return { lab, members: rows.length, indicators };
  });
};

/** A current membership of a lab missing one field: a row of the table entry of « Mon suivi ». */
export interface MissingItem {
  membershipId: number;
  personId: string;
  name: string;
  /** What the membership holds already (context of the row). */
  startDate: string;
  membershipType: string;
  team: string;
  /** Employment type of the record (context of the membership type). */
  employmentType: string;
  /** Value Druid proposes for the field, null when none (the team: never). */
  proposal: string | null;
}

/** Current memberships of a lab missing one field, neither filled nor answered « unknown », the latest arrivals first
 * (an unknown date last): the table entry opened by « Complete » on an indicator (pure). */
export const missingMemberships = (people: Researcher[], unknown: UnknownAnswers, lab: string, field: UnknownField,
  today: string = todayIso()): MissingItem[] => {
  const rows = currentMembersByLab(people, [lab], today).get(labKey(lab)) ?? [];
  const out: MissingItem[] = [];
  for (const { r, a } of rows) {
    const id = membershipIdOf(r, a);
    if (!id || isMembershipFieldFilled(a, field) || unknown.get(id)?.has(field)) continue;
    out.push({
      membershipId: id, personId: r.id, name: nameOf(r), startDate: a.startDate || '', membershipType: a.membershipType || '',
      team: a.team || '', employmentType: r.employment?.contractType || '',
      proposal: field === 'team' ? null : proposalFor(field, r, a, today)?.value ?? null,
    });
  }
  const since = (x: MissingItem) => (x.startDate ? fuzzyDateLowerBound(x.startDate) : '');
  return out.sort((x, y) => since(y).localeCompare(since(x)) || x.name.localeCompare(y.name, 'fr'));
};

/** A current membership of the lab without a confirmation, or with one older than 18 months (« to confirm again »). */
export interface UnconfirmedItem {
  membershipId: number;
  personId: string;
  name: string;
  startDate: string;
  membershipType: string;
  team: string;
  employmentType: string;
  /** Day of the last confirmation (YYYY-MM-DD), null when never confirmed. */
  confirmedOn: string | null;
  confirmedSource: string;
}

/**
 * The memberships a lab confirms in series (« Confirm my list »): current, never confirmed or confirmed more than
 * 18 months ago — the criteria of the « Memberships confirmed » gauge (followUpSummary countMemberships). Never
 * confirmed first, then the latest arrivals, then by name.
 */
export const unconfirmedMemberships = (people: Researcher[], lab: string, today: string = todayIso()): UnconfirmedItem[] => {
  const now = new Date(`${today}T12:00:00Z`);
  const out: UnconfirmedItem[] = [];
  for (const { r, a } of currentMembersByLab(people, [lab], today).get(labKey(lab)) ?? []) {
    const id = membershipIdOf(r, a);
    if (!id || (a.confirmation?.date && !isConfirmationStale(a.confirmation, now))) continue;
    out.push({
      membershipId: id, personId: r.id, name: nameOf(r), startDate: a.startDate || '', membershipType: a.membershipType || '',
      team: a.team || '', employmentType: r.employment?.contractType || '',
      confirmedOn: a.confirmation?.date || null, confirmedSource: a.confirmation?.source || '',
    });
  }
  const since = (x: UnconfirmedItem) => (x.startDate ? fuzzyDateLowerBound(x.startDate) : '');
  return out.sort((x, y) => Number(!!x.confirmedOn) - Number(!!y.confirmedOn) || since(y).localeCompare(since(x))
    || x.name.localeCompare(y.name, 'fr'));
};
