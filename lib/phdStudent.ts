/**
 * PhD students: the grade `Doctorant` and the employment type `DOCTORANT` go together. Either one makes the person a
 * PhD student, and the other follows (source `grade_rule` of both fields, lib/directory/pg/fieldValues.ts).
 *
 * When they disagree (one says PhD student, the other something else), the field whose source ranks better wins, and
 * the grade wins a tie: a current LDAP entry « DOCTORANT » beats a grade left by the former Grist load, and a current
 * LDAP entry « VACATAIRE » is not overwritten because that load said `Doctorant`. A disagreement the PhD side loses is
 * left as it is, for a person to settle.
 */
export const PHD_GRADE = 'Doctorant';
export const PHD_EMPLOYMENT_TYPE = 'DOCTORANT';

/** A merged value and the rank of its source (smaller = more trusted; a correction typed in the record ranks first). */
export interface RankedValue {
  value: string | null;
  rank: number;
}

const text = (v: string | null): string => String(v ?? '').trim();

export const isPhdStudent = (grade: RankedValue, employmentType: RankedValue): boolean => {
  const g = text(grade.value);
  const t = text(employmentType.value);
  if (g.toLowerCase() === PHD_GRADE.toLowerCase()) return !t || t.toUpperCase() === PHD_EMPLOYMENT_TYPE || grade.rank <= employmentType.rank;
  if (t.toUpperCase() !== PHD_EMPLOYMENT_TYPE) return false;
  return !g || employmentType.rank < grade.rank;
};
