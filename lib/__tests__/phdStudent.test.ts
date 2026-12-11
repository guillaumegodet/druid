import { describe, it, expect } from 'vitest';
import { isPhdStudent } from '../phdStudent';

const v = (value: string | null, rank = 10) => ({ value, rank });

describe('isPhdStudent', () => {
  it('takes the grade Doctorant or, without a grade, the employment type DOCTORANT', () => {
    expect(isPhdStudent(v('Doctorant'), v('DOCTORANT'))).toBe(true);
    expect(isPhdStudent(v('DOCTORANT'), v(null))).toBe(true);
    expect(isPhdStudent(v(null), v('DOCTORANT'))).toBe(true);
    expect(isPhdStudent(v(''), v(' doctorant '))).toBe(true);
    expect(isPhdStudent(v('MCF'), v('TITULAIRE'))).toBe(false);
    expect(isPhdStudent(v(null), v(null))).toBe(false);
  });

  it('lets the grade win a disagreement, unless the employment type comes from a better ranked source', () => {
    // LDAP (10) says DOCTORANT, the former Grist load (90) says Post-doc: the PhD student.
    expect(isPhdStudent(v('Post-doc', 90), v('DOCTORANT', 10))).toBe(true);
    // Same source, or the grade better ranked: the grade.
    expect(isPhdStudent(v('Post-doc', 10), v('DOCTORANT', 10))).toBe(false);
    expect(isPhdStudent(v('Post-doc', 20), v('DOCTORANT', 90))).toBe(false);
    // A correction typed in the record (rank -1) wins.
    expect(isPhdStudent(v('ATER', -1), v('DOCTORANT', 10))).toBe(false);
  });

  it('settles the other direction the same way: the grade Doctorant against another employment type', () => {
    // Former Grist load (90) says Doctorant, LDAP (10) says VACATAIRE: left alone.
    expect(isPhdStudent(v('Doctorant', 90), v('VACATAIRE', 10))).toBe(false);
    // Same source, or the grade better ranked: the PhD student.
    expect(isPhdStudent(v('Doctorant', 90), v('VACATAIRE', 90))).toBe(true);
    expect(isPhdStudent(v('Doctorant', -1), v('CDD UNIVERSITE', 10))).toBe(true);
  });
});
