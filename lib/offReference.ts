/**
 * @file offReference.ts
 * @description Values of the researcher list that are outside the reference (lot 6 of the value consolidation,
 * druid-internal docs/plan-consolidation-valeurs.md): a grade that is not a code of the typology (lib/gradeTypology.ts),
 * a team label that names no team declared under the lab of the primary affiliation. The « Grade » and « Team » filters
 * show them in italics, and the « Off-reference values » tab of « To process » counts them, lab by lab.
 *
 * A lab with no team declared at all is counted apart: its labels wait for the lab's teams to be declared (lot 4),
 * not for a correction of each record.
 */
import { findGradeByCode } from './gradeTypology';
import { normalizeAcronym } from './normalize';
import { primaryTeams } from './teamFilter';
import { StructureLevel, type Researcher, type Structure } from '../types';

/** Typology label of a grade code; null when the code is not in the typology. */
export const gradeReferenceLabel = (code: string): string | null => findGradeByCode(code)?.libelle ?? null;

/** Declared teams by lab: normalized lab acronym → normalized acronyms of its teams (level 1 structures). */
export type TeamReference = ReadonlyMap<string, ReadonlySet<string>>;

export const teamReferenceOf = (structures: readonly Pick<Structure, 'acronym' | 'level' | 'parentStructure'>[]): TeamReference => {
  const out = new Map<string, Set<string>>();
  for (const s of structures) {
    if (String(s.level) !== StructureLevel.EQUIPE || !s.parentStructure || !s.acronym) continue;
    const lab = normalizeAcronym(s.parentStructure);
    if (!out.has(lab)) out.set(lab, new Set());
    out.get(lab)!.add(normalizeAcronym(s.acronym));
  }
  return out;
};

/** Where a team label stands for a lab: a declared team, a label the lab does not declare, or a lab without any team. */
export type TeamLabelStatus = 'team' | 'unknown' | 'lab_without_teams';

export const teamLabelStatus = (reference: TeamReference, lab: string, label: string): TeamLabelStatus => {
  const teams = reference.get(normalizeAcronym(lab || ''));
  if (!teams || teams.size === 0) return 'lab_without_teams';
  return teams.has(normalizeAcronym(label)) ? 'team' : 'unknown';
};

const primaryLab = (r: Pick<Researcher, 'affiliations'>): string => r.affiliations.find((a) => a.isPrimary)?.structureName || '';

/**
 * Team labels of the filter that are off-reference for every record carrying them (a label such as « E1 » can be a
 * team in one lab and not in another: it is shown as off-reference only when it never names a declared team).
 */
export const offReferenceTeamLabels = (researchers: readonly Pick<Researcher, 'affiliations'>[], reference: TeamReference): Set<string> => {
  const resolved = new Set<string>();
  const seen = new Set<string>();
  for (const r of researchers) {
    const lab = primaryLab(r);
    for (const label of primaryTeams(r)) {
      seen.add(label);
      if (teamLabelStatus(reference, lab, label) === 'team') resolved.add(label);
    }
  }
  return new Set([...seen].filter((l) => !resolved.has(l)));
};

export interface OffReferenceSummary {
  /** Records with at least one off-reference value (grade or team of a lab that declares teams). */
  records: number;
  grades: Array<{ value: string; count: number }>;
  /** Labels a lab that declares teams does not know. */
  teams: Array<{ lab: string; label: string; count: number }>;
  /** Labs with team labels but no team declared: number of distinct labels and of records. */
  labsWithoutTeams: Array<{ lab: string; labels: number; count: number }>;
}

const byCount = <T extends { count: number }>(key: (x: T) => string) => (a: T, b: T) => b.count - a.count || key(a).localeCompare(key(b));

/** Off-reference values of the list, with the number of records carrying each one (most frequent first). */
export const offReferenceSummary = (
  researchers: readonly Pick<Researcher, 'affiliations' | 'employment'>[],
  reference: TeamReference,
): OffReferenceSummary => {
  const grades = new Map<string, number>();
  const teams = new Map<string, { lab: string; label: string; count: number }>();
  const labs = new Map<string, { lab: string; labels: Set<string>; count: number }>();
  let records = 0;
  for (const r of researchers) {
    let off = false;
    const grade = String(r.employment?.grade || '').trim();
    if (grade && !gradeReferenceLabel(grade)) { grades.set(grade, (grades.get(grade) || 0) + 1); off = true; }
    const lab = primaryLab(r);
    const labels = primaryTeams(r);
    let withoutTeams = false;
    for (const label of labels) {
      const status = teamLabelStatus(reference, lab, label);
      if (status === 'unknown') {
        const key = `${lab}\u0000${label}`;
        const row = teams.get(key) ?? { lab, label, count: 0 };
        row.count++;
        teams.set(key, row);
        off = true;
      } else if (status === 'lab_without_teams') {
        const row = labs.get(lab) ?? { lab, labels: new Set<string>(), count: 0 };
        row.labels.add(label);
        if (!withoutTeams) row.count++;
        withoutTeams = true;
        labs.set(lab, row);
      }
    }
    if (off) records++;
  }
  return {
    records,
    grades: [...grades].map(([value, count]) => ({ value, count })).sort(byCount((x) => x.value)),
    teams: [...teams.values()].sort(byCount((x) => `${x.lab} ${x.label}`)),
    labsWithoutTeams: [...labs.values()].map((x) => ({ lab: x.lab, labels: x.labels.size, count: x.count })).sort(byCount((x) => x.lab)),
  };
};
