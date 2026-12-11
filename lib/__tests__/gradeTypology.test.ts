import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GRADE_TYPOLOGY, gradeReferenceRows, getGradeFromNcorps } from '../gradeTypology';

const MIGRATIONS = join(__dirname, '../../db/migrations');
const upPart = (file: string) => readFileSync(join(MIGRATIONS, file), 'utf8').split('-- migrate:down')[0];

/** Rows the migrations leave in ref_corps_grade: the INSERT of the reload, less the codes removed since. */
const migrationRows = () => {
  const up = upPart('20261210180000_ref_corps_grade_hceres.sql');
  const removed = [...upPart('20261211100000_associates_membership_type.sql')
    .matchAll(/DELETE FROM ref_corps_grade WHERE code IN \(([^)]*)\)/g)]
    .flatMap((m) => [...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]));
  const lit = "'((?:[^']|'')*)'";
  const row = new RegExp(`^  \\(${lit}, ${lit}, ${lit}, ${lit}\\)`, 'gm');
  const un = (v: string) => v.replace(/''/g, "'");
  return [...up.matchAll(row)].map((m) => ({ code: un(m[1]), label: un(m[2]), category: un(m[3]), extra: JSON.parse(un(m[4])) }))
    .filter((r) => !removed.includes(r.code));
};

describe('GRADE_TYPOLOGY', () => {
  it('holds the 74 codes of the HCÉRES nomenclature and Doctorant, no associate or visitor (a membership type)', () => {
    const rows = gradeReferenceRows();
    expect(rows).toHaveLength(75);
    expect(rows.filter((r) => !r.extra.hceres).map((r) => r.code)).toEqual(['Doctorant']);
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
