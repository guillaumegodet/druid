import { describe, it, expect } from 'vitest';
import { gradeReferenceLabel, offReferenceSummary, offReferenceTeamLabels, teamLabelStatus, teamReferenceOf } from '../offReference';
import { StructureLevel } from '../../types';

const structures = [
  { acronym: 'LAB', level: StructureLevel.ENTITE },
  { acronym: 'ALPHA', level: StructureLevel.EQUIPE, parentStructure: 'LAB' },
  { acronym: 'BÊTA', level: StructureLevel.EQUIPE, parentStructure: 'Lab' },
  { acronym: 'NOTEAMS', level: StructureLevel.ENTITE },
  { acronym: 'E1', level: StructureLevel.EQUIPE, parentStructure: 'OTHER' },
] as any[];
const reference = teamReferenceOf(structures);

const rec = (lab: string, team: string, grade = '') => ({
  affiliations: [{ structureName: lab, team, isPrimary: true }],
  employment: { grade },
}) as any;

describe('teamLabelStatus', () => {
  it('compares the label with the teams declared under the lab, on normalized acronyms', () => {
    expect(teamLabelStatus(reference, 'lab', 'Alpha')).toBe('team');
    expect(teamLabelStatus(reference, 'LAB', 'BETA')).toBe('team');
    expect(teamLabelStatus(reference, 'LAB', 'E1')).toBe('unknown');
    expect(teamLabelStatus(reference, 'NOTEAMS', 'E1')).toBe('lab_without_teams');
    expect(teamLabelStatus(reference, '', 'E1')).toBe('lab_without_teams');
  });
});

describe('gradeReferenceLabel', () => {
  it('gives the typology label of a code, null outside the typology', () => {
    expect(gradeReferenceLabel('MCF')).toBe('Maître de conférences');
    expect(gradeReferenceLabel('Chercheur_Asso')).toBeNull();
    expect(gradeReferenceLabel('mcf')).toBeNull();
  });
});

describe('offReferenceTeamLabels', () => {
  it('flags a label only when it never names a declared team', () => {
    const list = [rec('LAB', 'ALPHA|E1'), rec('OTHER', 'E1'), rec('LAB', 'SC'), rec('NOTEAMS', 'X')];
    expect([...offReferenceTeamLabels(list, reference)].sort()).toEqual(['SC', 'X']);
  });
});

describe('offReferenceSummary', () => {
  it('counts the records, the grades and the unknown labels, labs without teams apart', () => {
    const list = [
      rec('LAB', 'ALPHA', 'MCF'),
      rec('LAB', 'E1', 'MCF'),
      rec('LAB', 'E1|SC', 'PREX'),
      rec('LAB', '', 'PREX'),
      rec('NOTEAMS', 'X|Y', 'Chercheur_Asso'),
      rec('NOTEAMS', 'X'),
    ];
    expect(offReferenceSummary(list, reference)).toEqual({
      records: 4,
      grades: [{ value: 'PREX', count: 2 }, { value: 'Chercheur_Asso', count: 1 }],
      teams: [{ lab: 'LAB', label: 'E1', count: 2 }, { lab: 'LAB', label: 'SC', count: 1 }],
      labsWithoutTeams: [{ lab: 'NOTEAMS', labels: 2, count: 2 }],
    });
  });
});
