// Import of a lab website directory (docs/decisions/0001-postgresql-seul-stockage.md).
//
// The druid-biblio skill `sync-annuaire-site` parses a lab's web directory and exports a `druid-site-import` v1 file
// (sync_annuaire.py --export). Druid matches it with the lab's members, shows the plan for review and applies the
// rows the user keeps. This module is the pure engine, ported from sync_annuaire.py (rules kept):
//   - matching of a site person with the lab's memberships: uid, then email (case-insensitive), then last + first
//     name, then the same last name with a compatible first name (prefix or same first word), or the only member
//     with that last name; a last name shared by several members without a compatible first name = ambiguous
//     (left out, listed);
//   - creation of the people the site has and the lab has not (membership not confirmed by default), typed from the site's
//     position (post-doc, PhD student) and grade, employer resolved from its label (the institution the lab already
//     uses first), with the other labs where the same email already exists (multi-affiliation, probably);
//   - complements: a site value written where Druid has none (email, team, profile URL, directory URL, grade, photo);
//   - differences: a site value other than Druid's (never applied unless the user ticks it — « the site is right »);
//     the photo is never overwritten;
//   - members present on the site whose membership is not confirmed, or was confirmed more than 18 months ago (to
//     confirm, docs/decisions/0017-presence-deduite-des-sources.md), and members absent from the site (to review:
//     departures, other spellings) — SECONDAIRE / HISTORIQUE memberships excepted, their absence is expected;
//   - teams the site declares and the lab has not (`teams` of the file, optional): created under the lab before the
//     records are written, so that the team labels of the members link to them
//     (docs/domaines/binomes-reseau.md: the themes of a lab site).
import { z } from 'zod';
import { MEMBERSHIP_TYPES, StructureLevel, type MembershipConfirmation, type MembershipType, type Researcher, type Structure } from '../../types';
import { isConfirmationStale } from '../confirmation';
import type { MembershipListEntry } from './ports';
import type { Institution } from './gristMapping';
import { canonicalGrade, membershipTypeOfGrade } from '../gradeAliases';
import { noResearchDutyFromCell } from '../researchDuty';
import { isResearchDutyUnverified } from '../researchDutyFilter';
import { sameTeamLabels } from './teamLabels';

const SITE_IMPORT_FORMAT = 'druid-site-import';

const Text = z.string().trim().max(2000).optional().default('');
export const SitePersonSchema = z.object({
  lastName: z.string().trim().min(1).max(200),
  firstName: Text,
  email: Text,
  /** Teams, pipe-separated. */
  team: Text,
  /** Employer label as written on the site (« Nantes Université », « CNRS »…). */
  employer: Text,
  /** Position as written on the site (« Doctorant », « Post-doctorant », « Maître de conférences »…). */
  position: Text,
  /** Parser category: « Chercheur », « Doctorant/Post-doc », « Support », « Direction ». */
  role: Text,
  profileUrl: Text,
  directoryUrl: Text,
  photoUrl: Text,
  /** Corps_grade code read on the site (MCF, PR, ATER, IE…). */
  grade: Text,
  /** Presence given by the site (PRESENT; INTERNE / EXTERNE read as PRESENT); a person given as left is not confirmed. */
  status: Text,
  uid: Text,
  /** Membership type in the lab (cdb vocabulary: stat_mmb, assoc_mmb…) when the site tells it; any other value = ''. */
  membershipType: Text.transform((v): MembershipType | '' => ((MEMBERSHIP_TYPES as string[]).includes(v) ? v as MembershipType : '')),
  /** « Sans obligation de recherche » when the site says it (a « support staff » page, not a guess from the grade or
   * the parser's `role`): oui / non, true / false…; anything else = ''. */
  noResearchDuty: Text.transform((v) => noResearchDutyFromCell(v) ?? ''),
}).transform((p) => {
  // « Chercheur associé », « Chercheur invité » read as a grade say how the person belongs to the lab, not their corps:
  // the membership type (when the site gave none), and no grade.
  const type = membershipTypeOfGrade(p.grade);
  return type ? { ...p, grade: '', membershipType: p.membershipType || type } : p;
});
export type SitePerson = z.infer<typeof SitePersonSchema>;

/** A team (or research theme) of the lab as the site presents it. */
const SiteTeamSchema = z.object({
  acronym: z.string().trim().min(1).max(50),
  name: Text,
  description: z.string().trim().max(10000).optional().default(''),
  url: Text,
});
export type SiteTeam = z.infer<typeof SiteTeamSchema>;

export const SiteImportDocumentSchema = z.object({
  format: z.literal(SITE_IMPORT_FORMAT),
  version: z.literal(1),
  lab: z.string().trim().min(1).max(100),
  source: z.string().trim().max(300).optional().default(''),
  url: z.string().trim().max(2000).optional().default(''),
  generatedAt: z.string().max(40).optional().default(''),
  people: z.array(SitePersonSchema).max(5000),
  /** Teams of the lab on the site (optional): the ones missing under the lab are proposed for creation. */
  teams: z.array(SiteTeamSchema).max(200).optional().default([]),
});
type SiteImportDocument = z.infer<typeof SiteImportDocumentSchema>;

/** Fields the import may fill in (complement) or replace (difference ticked by the user). */
export type SiteField = 'email' | 'team' | 'profileUrl' | 'directoryUrl' | 'grade' | 'photoUrl' | 'membershipType' | 'noResearchDuty';
const SITE_FIELDS: SiteField[] = ['email', 'team', 'profileUrl', 'directoryUrl', 'grade', 'photoUrl', 'membershipType', 'noResearchDuty'];
/** Fields never overwritten: a photo is only added where there is none. */
const COMPLEMENT_ONLY: SiteField[] = ['photoUrl'];

type MatchedBy = 'uid' | 'email' | 'name' | 'firstName' | 'lastName';

export interface SiteImportCreation {
  /** Index of the person in the file (stable key of the review). */
  index: number;
  person: SitePerson;
  /** Typing deduced from the site: grade and stored employment type (TYPE_EMPLOI) of the new record. */
  grade: string;
  employmentType: string;
  /** Institution name the employer label resolves to ('' when none). */
  employer: string;
  /** Other labs whose members already have this email (probably the same person). */
  sameEmailLabs: string[];
}

export interface SiteImportMatch {
  index: number;
  person: SitePerson;
  researcherId: string;
  /** Annuaire row (membership) of the lab. */
  recordId: number | null;
  name: string;
  matchedBy: MatchedBy;
  complements: { field: SiteField; value: string }[];
  differences: { field: SiteField; current: string; site: string }[];
  /** Present on the site, membership of the lab not confirmed (or confirmed more than 18 months ago): proposed for
   * confirmation. A person the site gives as left is not. */
  toConfirm: boolean;
  /** The membership of the lab carries a confirmation less than 18 months old. */
  confirmed: boolean;
}

export interface SiteImportPlan {
  lab: string;
  source: string;
  url: string;
  siteCount: number;
  labCount: number;
  creations: SiteImportCreation[];
  matches: SiteImportMatch[];
  ambiguous: { index: number; person: SitePerson; candidates: { researcherId: string; name: string }[] }[];
  /** Lab members (PRINCIPAL or unqualified memberships) the site does not list. */
  absent: { researcherId: string; recordId: number | null; name: string; grade: string; team: string; confirmed: boolean }[];
  /** Teams of the file missing under the lab (to create), and the team labels of the people that match no team of
   * the lab nor of the file (left as free labels). */
  teams: { toCreate: SiteTeam[]; unknownLabels: string[] };
}

/** Same normalization as sync_annuaire._norm: no accents, lower case, hyphens and apostrophes as spaces. */
export const normName = (s: unknown): string =>
  String(s ?? '').normalize('NFD').toLowerCase().replace(/\p{M}/gu, '')
    .replace(/[-'’]/g, ' ').replace(/\s+/g, ' ').trim();

export const normLab = (s: unknown): string =>
  String(s ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/²/g, '2').replace(/[^a-z0-9]/g, '');

/** Same value for the import: an email compared without case (« Ali.Assaf@… » = « ali.assaf@… »), a grade on its
 * code (« POST-DOC » = « Post-doc »), teams on their acronyms (« CODEx » = « CODEX »). */
const sameValue = (field: SiteField, a: string, b: string): boolean => {
  if (field === 'email') return a.toLowerCase() === b.toLowerCase();
  if (field === 'grade') return canonicalGrade(a) === canonicalGrade(b);
  if (field === 'team') return sameTeamLabels(a, b);
  return a === b;
};

/** Compatible first names: one starts with the other, or same first word. */
const firstNamesMatch = (a: string, b: string): boolean =>
  !!a && !!b && (a.startsWith(b) || b.startsWith(a) || a.split(' ')[0] === b.split(' ')[0]);

/** Typing of a new record from the site (sync_annuaire._classify_new), then the site's grade. */
export const typingOf = (p: SitePerson): { grade: string; employmentType: string } => {
  const position = p.position.toLowerCase();
  let grade = '';
  let employmentType = '';
  if (position.includes('post') && position.includes('doc')) {
    grade = 'Post-doc';
    employmentType = 'Ch_aut';
  } else if (['doctora', 'phd', 'these', 'thèse'].some((t) => position.includes(t)) || p.role === 'Doctorant/Post-doc') {
    employmentType = 'DOCTORANT';
  }
  if (p.grade && !membershipTypeOfGrade(p.grade)) grade = String(canonicalGrade(p.grade));
  return { grade, employmentType };
};

/** Value of a field on a researcher's membership of the lab. */
const currentValue = (r: Researcher, m: { team: string; membershipType: string }, field: SiteField): string => {
  switch (field) {
    case 'email': return r.email || '';
    case 'team': return m.team || '';
    case 'membershipType': return m.membershipType || '';
    case 'profileUrl': return r.profiles?.cvSiteLabo || '';
    case 'directoryUrl': return r.annuaireUrl || '';
    case 'grade': return r.employment?.grade || '';
    case 'photoUrl': return r.photoUrl || '';
    // A box nobody checked counts as empty: the site's value is then a complement, which verifies it.
    case 'noResearchDuty': return isResearchDutyUnverified(r) ? '' : r.fieldProvenance?.noResearchDuty?.value || '';
  }
};

/** Institution name for an employer label: the institutions the lab's members already use first (the list holds
 * duplicates), then any institution whose name or long label matches. */
export const employerResolver = (institutions: Institution[], labMembers: Researcher[]) => {
  const used = new Map<string, Map<string, number>>();
  for (const r of labMembers) {
    const name = r.employment?.employer || '';
    if (!name) continue;
    const key = normName(name);
    const counts = used.get(key) ?? new Map<string, number>();
    counts.set(name, (counts.get(name) ?? 0) + 1);
    used.set(key, counts);
  }
  const global = new Map<string, string>();
  for (const i of institutions) {
    for (const label of [i.name, i.label]) {
      const key = normName(label);
      if (key && !global.has(key)) global.set(key, i.name);
    }
  }
  return (label: string): string => {
    const key = normName(label);
    if (!key) return '';
    const counts = used.get(key);
    if (counts) return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    return global.get(key) ?? '';
  };
};

interface LabMembership {
  researcher: Researcher; recordId: number | null; team: string; role: string; membershipType: string; confirmation?: MembershipConfirmation;
}

const normTeam = (s: unknown): string => String(s ?? '').trim().toUpperCase();

/** The membership carries a confirmation less than 18 months old (lib/confirmation.ts). */
const isConfirmed = (m: LabMembership, now = new Date()): boolean => !!m.confirmation?.date && !isConfirmationStale(m.confirmation, now);

/** The lab's structure and its teams, matched on the lab of the file. */
const labStructures = (lab: string, structures: Structure[]) => ({
  lab: structures.find((s) => String(s.level) === StructureLevel.ENTITE && normLab(s.acronym) === lab),
  teams: structures.filter((s) => String(s.level) === StructureLevel.EQUIPE && normLab(s.parentStructure) === lab),
});

/**
 * Plan of an import. `people` = the whole directory (institution scope: the other labs are needed for the
 * multi-affiliation hint), `institutions` = the employers, `structures` = the directory's structures (teams of the
 * lab). Pure.
 */
export function planSiteImport(doc: SiteImportDocument, people: Researcher[], institutions: Institution[], structures: Structure[] = []): SiteImportPlan {
  const lab = normLab(doc.lab);
  const memberships: LabMembership[] = [];
  const emailLabs = new Map<string, Set<string>>();
  for (const r of people) {
    for (const a of r.affiliations || []) {
      if (normLab(a.structureName) === lab) {
        // Row of the membership; a single-membership record carries it on the researcher only (PostgreSQL model).
        memberships.push({
          researcher: r, recordId: a.gristRowId ?? r.gristRowId ?? null, team: a.team || '', role: String(a.role || '').toUpperCase(),
          membershipType: a.membershipType || '', confirmation: a.confirmation,
        });
      }
      const email = (r.email || '').trim().toLowerCase();
      if (email) {
        const labs = emailLabs.get(email) ?? new Set<string>();
        labs.add(a.structureName || '');
        emailLabs.set(email, labs);
      }
    }
  }
  const byUid = new Map<string, LabMembership>();
  const byEmail = new Map<string, LabMembership>();
  const byFull = new Map<string, LabMembership>();
  const byLast = new Map<string, LabMembership[]>();
  for (const m of memberships) {
    const r = m.researcher;
    const uid = (r.uid || '').trim();
    if (uid && !byUid.has(uid)) byUid.set(uid, m);
    const email = (r.email || '').trim().toLowerCase();
    if (email && !byEmail.has(email)) byEmail.set(email, m);
    byFull.set(`${normName(r.lastName)}|${normName(r.firstName)}`, m);
    const last = normName(r.lastName);
    byLast.set(last, [...(byLast.get(last) ?? []), m]);
  }

  const match = (p: SitePerson): { m: LabMembership; by: MatchedBy } | null => {
    if (p.uid && byUid.has(p.uid)) return { m: byUid.get(p.uid)!, by: 'uid' };
    const email = p.email.toLowerCase();
    if (email && byEmail.has(email)) return { m: byEmail.get(email)!, by: 'email' };
    const last = normName(p.lastName);
    const first = normName(p.firstName);
    const full = byFull.get(`${last}|${first}`);
    if (full) return { m: full, by: 'name' };
    const candidates = byLast.get(last) ?? [];
    const compatible = candidates.find((c) => firstNamesMatch(normName(c.researcher.firstName), first));
    if (compatible) return { m: compatible, by: 'firstName' };
    return candidates.length === 1 ? { m: candidates[0], by: 'lastName' } : null;
  };

  const resolveEmployer = employerResolver(institutions, memberships.map((m) => m.researcher));
  const plan: SiteImportPlan = {
    lab: doc.lab, source: doc.source, url: doc.url, siteCount: doc.people.length, labCount: memberships.length,
    creations: [], matches: [], ambiguous: [], absent: [], teams: { toCreate: [], unknownLabels: [] },
  };
  const existingTeams = new Set(labStructures(lab, structures).teams.map((t) => normTeam(t.acronym)));
  const fileTeams = new Map<string, SiteTeam>();
  for (const t of doc.teams) if (!fileTeams.has(normTeam(t.acronym))) fileTeams.set(normTeam(t.acronym), t);
  plan.teams.toCreate = [...fileTeams.entries()].filter(([k]) => !existingTeams.has(k)).map(([, t]) => t);
  const labels = new Set(doc.people.flatMap((p) => p.team.split('|').map((t) => t.trim()).filter(Boolean)));
  plan.teams.unknownLabels = [...labels].filter((l) => !existingTeams.has(normTeam(l)) && !fileTeams.has(normTeam(l))).sort();
  const seen = new Set<LabMembership>();
  doc.people.forEach((p, index) => {
    const found = match(p);
    if (!found) {
      const homonyms = byLast.get(normName(p.lastName)) ?? [];
      if (homonyms.length) {
        plan.ambiguous.push({ index, person: p, candidates: homonyms.map((c) => ({ researcherId: c.researcher.id, name: c.researcher.displayName })) });
        return;
      }
      const email = p.email.toLowerCase();
      const otherLabs = email ? [...(emailLabs.get(email) ?? [])].filter((l) => normLab(l) !== lab).sort() : [];
      plan.creations.push({ index, person: p, ...typingOf(p), employer: resolveEmployer(p.employer), sameEmailLabs: otherLabs });
      return;
    }
    const { m, by } = found;
    seen.add(m);
    const complements: SiteImportMatch['complements'] = [];
    const differences: SiteImportMatch['differences'] = [];
    for (const field of SITE_FIELDS) {
      const site = p[field];
      if (!site) continue;
      const current = currentValue(m.researcher, m, field).trim();
      if (!current) complements.push({ field, value: site });
      else if (!sameValue(field, current, site) && !COMPLEMENT_ONLY.includes(field)) differences.push({ field, current, site });
    }
    const confirmed = isConfirmed(m);
    plan.matches.push({
      index, person: p, researcherId: m.researcher.id, recordId: m.recordId, name: m.researcher.displayName, matchedBy: by,
      complements, differences, confirmed,
      // A SECONDAIRE / HISTORIQUE membership is not confirmed from another lab's site.
      toConfirm: !confirmed && presenceOfSite(p.status) !== 'PARTI' && m.role !== 'SECONDAIRE' && m.role !== 'HISTORIQUE',
    });
  });
  // Present on the site under another spelling than the matched one: the name rule of sync_annuaire also counts
  // them as present.
  const siteNames = doc.people.map((p) => ({ last: normName(p.lastName), first: normName(p.firstName) }));
  const onSite = (r: Researcher) => {
    const last = normName(r.lastName);
    const first = normName(r.firstName);
    return siteNames.some((s) => s.last === last && (s.first === first || firstNamesMatch(s.first, first)));
  };
  for (const m of memberships) {
    if (seen.has(m) || m.role === 'SECONDAIRE' || m.role === 'HISTORIQUE' || !normName(m.researcher.lastName)) continue;
    if (onSite(m.researcher)) continue;
    plan.absent.push({
      researcherId: m.researcher.id, recordId: m.recordId, name: m.researcher.displayName,
      grade: m.researcher.employment?.grade || '', team: m.team, confirmed: isConfirmed(m),
    });
  }
  return plan;
}

// ── Application (8 d3) ──────────────────────────────────────────────────────────────────────────────────────

/** What the user kept in the review. Indexes are the people's positions in the file. */
export const SiteImportSelectionSchema = z.object({
  /** Acronyms of the teams to create under the lab (`plan.teams.toCreate`). */
  teams: z.array(z.string().trim().min(1).max(50)).max(200).default([]),
  creations: z.array(z.number().int().min(0)).max(5000).default([]),
  /** Fields to write on matched members: complements and the differences ticked (« the site is right »). */
  fields: z.array(z.object({ index: z.number().int().min(0), field: z.enum(SITE_FIELDS as [SiteField, ...SiteField[]]) })).max(30000).default([]),
  /** Matched members whose membership of the lab is confirmed (present on the site). */
  confirm: z.array(z.number().int().min(0)).max(5000).default([]),
  /** Confirm the membership of the created records too. */
  confirmNew: z.boolean().default(false),
});
export type SiteImportSelection = z.infer<typeof SiteImportSelectionSchema>;

export interface SiteImportResult {
  teamsCreated: number;
  created: number;
  updated: number;
  /** Memberships confirmed (matched members and created records). */
  confirmed: number;
  /** Items the plan no longer has (the directory changed since the preview): not applied. */
  stale: number;
  errors: { index: number; name: string; error: string }[];
}

/** Commands the application needs (lib/directory/commands.ts, Grist or PostgreSQL). */
export interface SiteImportCommands {
  /** PostgreSQL: batch of the import (lib/directory/commands.ts), absent on Grist. */
  openImportBatch?(source: string, label: string, ctx: any): Promise<string>;
  createStructure(structure: Structure, ctx: any): Promise<{ id: string }>;
  createPerson(researcher: Researcher, ctx: any): Promise<{ recordId: number }>;
  updatePerson(recordId: number, researcher: Researcher, ctx: any): Promise<void>;
  confirmMemberships(entries: MembershipListEntry[], ctx: any): Promise<number>;
}

/** Presence the site gives (INTERNE / EXTERNE written by older parsers read as PRESENT). */
const presenceOfSite = (status: string): 'PRESENT' | 'DEPART' | 'PARTI' => {
  const s = status.trim().toUpperCase();
  return s === 'DEPART' || s === 'PARTI' ? s : 'PRESENT';
};

/**
 * Command context of a write that also reports the grade read on the site (source `site` of the fields merged by source,
 * docs/decisions/0010-provenance-par-champ.md): stored as the site's value even when the reviewer did not keep it.
 */
type SiteValues = { corps_grade?: string; employment_type?: string; employer_id?: string; no_research_duty?: string };
const siteObservation = (ctx: any, values: SiteValues, importBatchId: string | null = null) => {
  const given = Object.fromEntries(Object.entries(values).filter(([, v]) => !!v));
  // Identifiers it completes carry the import's source too (lot 4 b), with or without merged values.
  const withSource = { ...ctx, identifierSource: 'site' };
  return Object.keys(given).length ? { ...withSource, fieldObservation: { source: 'site', values: given, importBatchId } } : withSource;
};

/**
 * Batch of an import, opened at the first value it observes (no empty batch): `openImportBatch` on PostgreSQL, none on
 * Grist (null). Shared by the site and file imports.
 */
export const lazyImportBatch = (commands: { openImportBatch?(source: string, label: string, ctx: any): Promise<string> }, source: string, label: string, ctx: any) => {
  let batch: Promise<string | null> | null = null;
  return (): Promise<string | null> => (batch ??= commands.openImportBatch ? commands.openImportBatch(source, label, ctx) : Promise.resolve(null));
};

/** Confirmation of a membership by an import (the site, a file of the establishment). */
export const confirmationOf = (source: string, today: string, actor: string): MembershipConfirmation =>
  ({ date: today, source, ...(actor ? { by: actor } : {}) });

/** A researcher with the site's values written on the given fields (the lab's membership for the team). */
const withSiteFields = (r: Researcher, lab: string, p: SitePerson, fields: SiteField[]): Researcher => {
  const out: Researcher = structuredClone(r);
  for (const field of fields) {
    const v = p[field];
    if (!v) continue;
    if (field === 'email') out.email = v;
    else if (field === 'profileUrl') out.profiles = { ...(out.profiles || {}), cvSiteLabo: v };
    else if (field === 'directoryUrl') out.annuaireUrl = v;
    else if (field === 'grade') out.employment = { ...out.employment, grade: v };
    else if (field === 'photoUrl') out.photoUrl = v;
    // Stored as the site's value (siteObservation), not written on the record: it is no manual correction.
    else if (field === 'noResearchDuty') continue;
    else if (field === 'team' || field === 'membershipType') {
      const a = out.affiliations.find((x) => normLab(x.structureName) === normLab(lab));
      if (a && field === 'team') a.team = v;
      else if (a) a.membershipType = v as MembershipType;
    }
  }
  return out;
};

/** New record of a site person (creation of the plan). */
const newResearcherOf = (c: SiteImportCreation, lab: string, source: string): Researcher => {
  const p = c.person;
  return {
    id: '', uid: p.uid, lastName: p.lastName, firstName: p.firstName, displayName: `${p.lastName.toUpperCase()} ${p.firstName}`.trim(),
    civility: '', email: p.email, status: '' as any,
    employment: { employer: c.employer, grade: c.grade, contractType: c.employmentType },
    affiliations: [{ structureName: lab, team: p.team, startDate: '', isPrimary: true, ...(p.membershipType ? { membershipType: p.membershipType } : {}) }],
    groups: [], identifiers: {}, photoUrl: p.photoUrl, annuaireUrl: p.directoryUrl,
    profiles: p.profileUrl ? { cvSiteLabo: p.profileUrl } : {},
    importSource: source,
  } as Researcher;
};

/** New team of the lab from the site (level team, under the lab's structure). */
export const newTeamOf = (t: SiteTeam, labAcronym: string): Structure => ({
  level: StructureLevel.EQUIPE, type: 'TEAM', acronym: t.acronym, officialName: t.name || t.acronym,
  description: t.description, website: t.url, parentStructure: labAcronym,
} as unknown as Structure);

/**
 * Applies the rows the user kept. The plan is computed again here from the file and the current directory (the
 * browser's copy is never trusted): an item the plan no longer has is counted as stale and skipped. Order: teams,
 * creations, then field updates, then confirmations.
 */
export async function applySiteImport(args: {
  doc: SiteImportDocument; selection: SiteImportSelection; people: Researcher[]; institutions: Institution[];
  structures?: Structure[]; commands: SiteImportCommands; ctx: any; today: string; actor: string;
}): Promise<SiteImportResult> {
  const { doc, selection, people, institutions, structures = [], commands, ctx, today, actor } = args;
  const plan = planSiteImport(doc, people, institutions, structures);
  const source = doc.source || `Site ${doc.lab}`;
  const batchOf = lazyImportBatch(commands, 'site', source, ctx);
  const observing = async (values: SiteValues) =>
    siteObservation(ctx, values, Object.values(values).some(Boolean) ? await batchOf() : null);
  // Lab label as the directory writes it (the file may differ in case or accents).
  const lab = people.flatMap((r) => r.affiliations || []).find((a) => normLab(a.structureName) === normLab(doc.lab))?.structureName || doc.lab;
  const result: SiteImportResult = { teamsCreated: 0, created: 0, updated: 0, confirmed: 0, stale: 0, errors: [] };
  const confirmations: MembershipListEntry[] = [];
  const fail = (index: number, name: string, e: unknown) =>
    result.errors.push({ index, name, error: e instanceof Error ? e.message : String(e) });

  // Teams first: the records written next link their team labels to them.
  const toCreate = new Map(plan.teams.toCreate.map((t) => [normTeam(t.acronym), t]));
  const labStructure = labStructures(normLab(doc.lab), structures).lab;
  for (const acronym of new Set(selection.teams.map(normTeam))) {
    const t = toCreate.get(acronym);
    if (!t || !labStructure) { result.stale++; continue; }
    try {
      await commands.createStructure(newTeamOf(t, labStructure.acronym), ctx);
      result.teamsCreated++;
    } catch (e) { fail(-1, t.acronym, e); }
  }

  const creations = new Map(plan.creations.map((c) => [c.index, c]));
  for (const index of new Set(selection.creations)) {
    const c = creations.get(index);
    if (!c) { result.stale++; continue; }
    try {
      const created = newResearcherOf(c, lab, source);
      const { recordId } = await commands.createPerson(created, await observing({
        corps_grade: created.employment?.grade, employment_type: created.employment?.contractType, employer_id: created.employment?.employer,
        no_research_duty: c.person.noResearchDuty,
      }));
      result.created++;
      if (selection.confirmNew && recordId && presenceOfSite(c.person.status) !== 'PARTI') {
        confirmations.push({ recordId, confirmation: confirmationOf(source, today, actor) });
      }
    } catch (e) { fail(index, `${c.person.firstName} ${c.person.lastName}`.trim(), e); }
  }

  const matches = new Map(plan.matches.map((m) => [m.index, m]));
  const fieldsOf = new Map<number, Set<SiteField>>();
  for (const { index, field } of selection.fields) fieldsOf.set(index, (fieldsOf.get(index) ?? new Set()).add(field));
  const byId = new Map(people.map((r) => [r.id, r]));
  for (const [index, fields] of fieldsOf) {
    const m = matches.get(index);
    const offered = new Set([...(m?.complements ?? []).map((c) => c.field), ...(m?.differences ?? []).map((d) => d.field)]);
    const kept = [...fields].filter((f) => offered.has(f));
    if (!m || kept.length < fields.size) result.stale++;
    if (!m || !kept.length) continue;
    const r = byId.get(m.researcherId);
    try {
      if (!r?.gristRowId) throw new Error('record without row id');
      // The box only when the reviewer kept it (the site outranks the HR list and the grade for this field).
      await commands.updatePerson(r.gristRowId, withSiteFields(r, lab, m.person, kept), await observing({
        corps_grade: m.person.grade, ...(kept.includes('noResearchDuty') ? { no_research_duty: m.person.noResearchDuty } : {}),
      }));
      result.updated++;
    } catch (e) { fail(index, m.name, e); }
  }

  for (const index of new Set(selection.confirm)) {
    const m = matches.get(index);
    if (!m || !m.toConfirm || !m.recordId) { result.stale++; continue; }
    confirmations.push({ recordId: m.recordId, confirmation: confirmationOf(source, today, actor) });
  }
  if (confirmations.length) {
    try { result.confirmed = await commands.confirmMemberships(confirmations, ctx); } catch (e) { fail(-1, 'confirmations', e); }
  }
  return result;
}
