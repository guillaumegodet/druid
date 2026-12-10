import { describe, it, expect } from 'vitest';
import { GRADE_ALIASES, TYPOLOGY_CODES, canonicalGrade, isTypologyCode } from '../gradeAliases';
import { normalizeAcronym } from '../normalize';

describe('canonicalGrade', () => {
  it('writes a typology code as the typology does, whatever the case and punctuation', () => {
    expect(canonicalGrade('DOCTORANT')).toBe('Doctorant');
    expect(canonicalGrade('POST-DOC')).toBe('Post-doc');
    expect(canonicalGrade('MC_autMin')).toBe('MC_AutMin');
    expect(canonicalGrade('CHPJ')).toBe('ChPJ');
    expect(canonicalGrade('BÉNÉVOLE')).toBe('Benevole');
    expect(canonicalGrade(' mcf ')).toBe('MCF');
  });

  it('maps the known aliases, spaces and case ignored', () => {
    expect(canonicalGrade('CH_ASSOCIÉ')).toBe('Chercheur_Asso');
    expect(canonicalGrade('CH_INVITÉ')).toBe('Chercheur_inv');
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

  it('keeps a value out of lot 1 unchanged (synonyms and values out of the typology are decisions)', () => {
    for (const v of ['TCH', 'INGH', 'CT.A', 'CDI.A', 'STAGIAIRE', 'ATER', 'Ch_contractuel', 'PAST/CH_ASSOCIE', 'C-INNOV', 'Cadre supérieur']) {
      expect(canonicalGrade(v)).toBe(v);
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
