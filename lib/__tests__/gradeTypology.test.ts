import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GRADE_TYPOLOGY, gradeReferenceRows, getGradeFromNcorps } from '../gradeTypology';

const MIGRATION = join(__dirname, '../../db/migrations/20261210180000_ref_corps_grade_hceres.sql');

/** Rows of the INSERT of the migration's up part, read back from the SQL literals. */
const migrationRows = () => {
  const up = readFileSync(MIGRATION, 'utf8').split('-- migrate:down')[0];
  const lit = "'((?:[^']|'')*)'";
  const row = new RegExp(`^  \\(${lit}, ${lit}, ${lit}, ${lit}\\)`, 'gm');
  const un = (v: string) => v.replace(/''/g, "'");
  return [...up.matchAll(row)].map((m) => ({ code: un(m[1]), label: un(m[2]), category: un(m[3]), extra: JSON.parse(un(m[4])) }));
};

describe('GRADE_TYPOLOGY', () => {
  it('holds the 74 codes of the HCÉRES nomenclature and the 6 codes of Druid', () => {
    const rows = gradeReferenceRows();
    expect(rows).toHaveLength(80);
    expect(rows.filter((r) => !r.extra.hceres).map((r) => r.code).sort())
      .toEqual(['Benevole', 'CREM', 'ChC', 'Chercheur_Asso', 'Chercheur_inv', 'Doctorant']);
    expect(new Set(rows.map((r) => r.code)).size).toBe(rows.length);
    expect(GRADE_TYPOLOGY.map((c) => c.categorie)).toEqual(['Enseignants-chercheurs et assimilés', 'Chercheurs et assimilés', 'Autres personnels']);
  });

  it('is the list the migration loads into ref_corps_grade', () => {
    expect(migrationRows()).toEqual(gradeReferenceRows());
  });
});

describe('getGradeFromNcorps', () => {
  it('reads ATER as ATER, a code of the typology', () => {
    expect(getGradeFromNcorps('ATER')).toBe('ATER');
    expect(getGradeFromNcorps('300')).toBe('PR');
  });
});
