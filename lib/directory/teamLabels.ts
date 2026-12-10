/**
 * @file teamLabels.ts
 * @description Team labels of a membership rewritten as the acronym of the team structure they already resolve to.
 * `resolveStructures` (pg/recordFields.ts) links « CODEx » to the team CODEX of the lab (comparison on
 * `normalizeAcronym`) and stores the acronym; labels stored before that kept the spelling typed, and the « Team »
 * filter offered both spellings (scripts/consolidate_values.ts rewrites them).
 *
 * A label is rewritten only when exactly one team of the membership's lab bears the same normalized acronym — the
 * rule of `resolveStructures`. A label naming no team of the lab (E1, SC, a former team…) is left as is: lot 4 of
 * the consolidation plan, lab by lab.
 */
import { normalizeAcronym } from '../normalize';

export interface LabTeam {
  id: string;
  acronym: string;
}

export interface TeamLabelChange {
  before: string[];
  after: string[];
  /** Ids of the teams the rewritten labels name, for the membership_team links. */
  teamIds: string[];
}

/**
 * Labels with the canonical acronym of the lab's team, duplicates removed (first occurrence kept);
 * null when nothing changes.
 */
export const canonicalTeamLabels = (labels: readonly string[], labTeams: readonly LabTeam[]): TeamLabelChange | null => {
  const teamsByKey = new Map<string, LabTeam[]>();
  for (const t of labTeams) {
    const key = normalizeAcronym(t.acronym || '');
    if (!key) continue;
    if (!teamsByKey.has(key)) teamsByKey.set(key, []);
    teamsByKey.get(key)!.push(t);
  }
  const after: string[] = [];
  const teamIds: string[] = [];
  for (const label of labels) {
    const candidates = teamsByKey.get(normalizeAcronym(label)) || [];
    const team = candidates.length === 1 ? candidates[0] : null;
    const value = team ? team.acronym : label;
    if (team && team.acronym !== label) teamIds.push(team.id);
    if (!after.includes(value)) after.push(value);
  }
  const changed = after.length !== labels.length || after.some((v, i) => v !== labels[i]);
  return changed ? { before: [...labels], after, teamIds: [...new Set(teamIds)] } : null;
};

/** Labels of a cell or a stored value: « A|B », « A | B », « A; B », « A, B ». */
const labelsOf = (s: string): string[] => s.split(/[|;,]/).map((t) => t.trim()).filter(Boolean);

/**
 * Same teams on both sides, compared on their normalized acronyms and in any order: an import does not report
 * « CODEx » against « CODEX », nor « A | B » against « B|A », as a difference.
 */
export const sameTeamLabels = (a: string, b: string): boolean => {
  const keys = (s: string) => [...new Set(labelsOf(s).map(normalizeAcronym))].sort().join('|');
  return keys(a) === keys(b);
};
