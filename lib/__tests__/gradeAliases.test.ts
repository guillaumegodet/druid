import { describe, it, expect } from 'vitest';
import { GRADE_ALIASES, MEMBERSHIP_TYPE_GRADES, TYPOLOGY_CODES, canonicalGrade, isTypologyCode, membershipTypeOfGrade } from '../gradeAliases';
import { normalizeAcronym } from '../normalize';
import { noResearchDutyFromGrade } from '../researchDuty';

describe('canonicalGrade', () => {
  it('writes a typology code as the typology does, whatever the case and punctuation', () => {
    expect(canonicalGrade('DOCTORANT')).toBe('Doctorant');
    expect(canonicalGrade('POST-DOC')).toBe('Post-doc');
    expect(canonicalGrade('MC_autMin')).toBe('MC_AutMin');
    expect(canonicalGrade('CHPJ')).toBe('ChPJ');
    expect(canonicalGrade('ch_cdd')).toBe('Ch_CDD');
    expect(canonicalGrade(' mcf ')).toBe('MCF');
  });

  it('maps the known aliases, spaces and case ignored', () => {
    expect(canonicalGrade('ChC')).toBe('Ch_CDD');
    expect(canonicalGrade('Chercheur post-doctorant')).toBe('Post-doc');
    expect(canonicalGrade('Cadre de santé infirmier')).toBe('CS');
  });

  it('takes a step or class of a corps back to the corps', () => {
    expect(canonicalGrade('PR1')).toBe('PR');
    expect(canonicalGrade('PREX')).toBe('PR');
    expect(canonicalGrade('MCFHC')).toBe('MCF');
    expect(canonicalGrade('DR CNRS')).toBe('DR');
    expect(canonicalGrade('CR HC')).toBe('CR');
    expect(canonicalGrade('CRHC')).toBe('CR');
    expect(canonicalGrade('CRCN')).toBe('CR');
    expect(canonicalGrade('PUPHEX')).toBe('PUPH');
    expect(canonicalGrade('MCUPHHC')).toBe('MCUPH');
    expect(canonicalGrade('IE HC')).toBe('IE');
  });

  it('maps the synonyms to the typology code', () => {
    expect(canonicalGrade('TCH')).toBe('TECH');
    expect(canonicalGrade('TCE')).toBe('TECH');
    expect(canonicalGrade('TSH')).toBe('TEC');
    expect(canonicalGrade('INGH')).toBe('Igh');
    expect(canonicalGrade('MAST')).toBe('PAST');
    expect(canonicalGrade('Maître de Conférences Associé')).toBe('PAST');
  });

  it('files staff on contract, interns and ATER under the HCÉRES codes', () => {
    for (const v of ['CT.A', 'CT.B', 'CT.C', 'CDD', 'Autre_AP']) expect(canonicalGrade(v)).toBe('PAR_CDD');
    for (const v of ['CDI.A', 'CDI.C', 'CDI', 'Cadre_confirmé', 'Cadre_EPIC', 'Cadre_supérieur', 'Cadre supérieur']) {
      expect(canonicalGrade(v)).toBe('PAR_CDI');
    }
    expect(canonicalGrade('Ch_contractuel')).toBe('Ch_CDD');
    expect(canonicalGrade('STAGIAIRE')).toBe('Stag');
    expect(canonicalGrade('ETUDIANT STAGIAIRE')).toBe('Stag');
    expect(canonicalGrade('Apprenti')).toBe('Autre_PAR');
    expect(canonicalGrade('ATER')).toBe('ATER');
    expect(canonicalGrade('Ater')).toBe('ATER');
  });

  it('keeps a value nobody can file by its spelling unchanged', () => {
    for (const v of ['PAST/CH_ASSOCIE', 'MCU', 'C-INNOV', 'DIRP', 'Enseignante', 'Prof chaire industrielle']) {
      expect(canonicalGrade(v)).toBe(v);
    }
  });

  it('gives the same « no research duty » default before and after (the grade_rule values stay true)', () => {
    for (const [alias, code] of Object.entries(GRADE_ALIASES)) {
      expect([alias, noResearchDutyFromGrade(code)]).toEqual([alias, noResearchDutyFromGrade(alias)]);
    }
  });

  it('leaves null, undefined and empty values alone', () => {
    expect(canonicalGrade(null)).toBeNull();
    expect(canonicalGrade(undefined)).toBeUndefined();
    expect(canonicalGrade('  ')).toBe('');
  });

  it('is idempotent and returns typology codes as they are', () => {
    for (const code of TYPOLOGY_CODES) expect(canonicalGrade(code)).toBe(code);
    for (const alias of Object.keys(GRADE_ALIASES)) {
      const once = canonicalGrade(alias) as string;
      expect(canonicalGrade(once)).toBe(once);
    }
  });

  it('has no two typology codes, nor an alias and a code, sharing a normalized key', () => {
    const keys = TYPOLOGY_CODES.map(normalizeAcronym);
    expect(new Set(keys).size).toBe(keys.length);
    for (const alias of Object.keys(GRADE_ALIASES)) expect(keys).not.toContain(normalizeAcronym(alias));
  });

  it('only aliases to codes of the typology', () => {
    for (const code of Object.values(GRADE_ALIASES)) expect(isTypologyCode(code)).toBe(true);
  });
});

describe('membershipTypeOfGrade', () => {
  it('reads an associate or a visitor written as a grade as a membership type, spelling ignored', () => {
    for (const v of ['Chercheur_Asso', 'CH_ASSOCIÉ', 'ch_associe', 'Chercheur associé']) expect(membershipTypeOfGrade(v)).toBe('assoc_mmb');
    for (const v of ['Chercheur_inv', 'CH_INVITÉ', 'Chercheur invité']) expect(membershipTypeOfGrade(v)).toBe('visit_mmb');
  });

  it('is null for a corps, a mixed value or nothing', () => {
    for (const v of ['MCF', 'PAST', 'PAST/CH_ASSOCIE', 'Invité', '', null, undefined]) expect(membershipTypeOfGrade(v)).toBeNull();
  });

  it('shares no key with a code of the typology or an alias', () => {
    const keys = [...TYPOLOGY_CODES, ...Object.keys(GRADE_ALIASES)].map(normalizeAcronym);
    for (const g of Object.keys(MEMBERSHIP_TYPE_GRADES)) expect(keys).not.toContain(normalizeAcronym(g));
  });
});
