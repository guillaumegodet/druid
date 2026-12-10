import { describe, expect, it } from 'vitest';
import { noResearchDutyFromCell, noResearchDutyFromGrade, noResearchDutyFromLegacyLabel, noResearchDutyFromPopulationType } from '../researchDuty';

describe('« Sans obligation de recherche » — default from the grade', () => {
  it('teacher-researchers, researchers, post-docs, associates, PhD students and emeriti do research', () => {
    for (const g of ['MCF', 'PR', 'PR1', 'PREX', 'PUPH', 'PUPH2', 'MCUPH', 'MCFHC', 'MC_AUTMIN', 'ATER', 'ECC', 'PAST/CH_ASSOCIE',
      'CR', 'DR2', 'CRCN', 'DR CNRS', 'POST-DOC', 'Post-doc', 'CH_ASSOCIÉ', 'CH_CONTRACTUEL', 'AUTRE_CH', 'DOCTORANT', 'Doctorant',
      'PREM', 'MCFEM', 'DREM', 'Maître de conférences associé']) {
      expect(noResearchDutyFromGrade(g), g).toBe('false');
    }
    // A PhD student by employment type, whatever the grade says.
    expect(noResearchDutyFromGrade('', 'DOCTORANT')).toBe('false');
  });

  it('administrative and library staff have no research duty', () => {
    for (const g of ['ADJAENES', 'SAENES', 'AAE', 'ATRF', 'BIBAS', 'SEC']) expect(noResearchDutyFromGrade(g), g).toBe('true');
  });

  it('engineers, technicians, hospital practitioners, teachers and contract staff are left to their lab', () => {
    for (const g of ['IR', 'IE', 'AI', 'TCH', 'TECH', 'AJT', 'INGH', 'PH', 'PRAG', 'CT.A', 'CDI.A', 'CDD', 'CADRE_CONFIRMé', 'BÉNÉVOLE', 'DIR', '', null]) {
      expect(noResearchDutyFromGrade(g), String(g)).toBeNull();
    }
  });
});

describe('« Sans obligation de recherche » — former HR label', () => {
  it('reads the label of the former directory', () => {
    expect(noResearchDutyFromLegacyLabel("Personnel titulaire n'ayant pas d'obligation statutaire de recherche")).toBe('true');
    expect(noResearchDutyFromLegacyLabel('Personnel non titulaire n’ayant pas d’obligation statutaire de recherche')).toBe('true');
    expect(noResearchDutyFromLegacyLabel('Enseignant-chercheur titulaire')).toBe('false');
    expect(noResearchDutyFromLegacyLabel('Chercheur non titulaire')).toBe('false');
    for (const l of ['EMERITE', 'MC ENSA Nantes', 'CDD', '', null]) expect(noResearchDutyFromLegacyLabel(l), String(l)).toBeNull();
  });
});

describe('« Sans obligation de recherche » — what the imports read', () => {
  it('reads a file or site cell as a box', () => {
    expect(['oui', 'X', '1', 'true', 'Vrai'].map(noResearchDutyFromCell)).toEqual(['true', 'true', 'true', 'true', 'true']);
    expect(['non', '0', 'false', 'N'].map(noResearchDutyFromCell)).toEqual(['false', 'false', 'false', 'false']);
    expect(noResearchDutyFromCell('  ')).toBe('');
    expect(noResearchDutyFromCell('peut-être')).toBeNull();
  });
  it('reads the « Type de population » of the HR list: only research staff and PhD students say something', () => {
    expect(noResearchDutyFromPopulationType('Enseignant-chercheur et assimilé')).toBe('false');
    expect(noResearchDutyFromPopulationType('Chercheur et assimilé')).toBe('false');
    expect(noResearchDutyFromPopulationType('Doctorant')).toBe('false');
    expect(noResearchDutyFromPopulationType('ITA-BIATSS')).toBeNull();
    expect(noResearchDutyFromPopulationType('')).toBeNull();
  });
});
