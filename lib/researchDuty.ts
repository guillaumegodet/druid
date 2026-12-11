/**
 * « Sans obligation de recherche » (person.no_research_duty, merged by source): the two automatic sources.
 *
 * - `grade_rule`: a default from the grade, only where the grade settles it. Teacher-researchers, researchers,
 *   post-docs, associates, PhD students and emeriti do research (false); administrative and library staff do not
 *   (true). Engineers, technicians, hospital practitioners, secondary-school teachers, managers and contract staff
 *   without a corps get no default: their lab says it (lab file, lab website, record).
 * - `legacy`: the former HR label `LIB_TYPE_EMPLOI`, a Grist leftover taken over once on 2026-12-10 (« … n'ayant pas
 *   d'obligation statutaire de recherche » ⇒ true, « Enseignant-chercheur … » and « Chercheur … » ⇒ false), then
 *   no longer read (its column is dropped one release later). Its observations stay, at the lowest rank: any other source wins over them.
 *
 * Values are the normalized forms of the field: 'true', 'false', or null (no value).
 *
 * The imports read the box from their own data: a cell of a lab file or a lab website document (`lab_file`, `site`),
 * and the « Type de population » of the HR list (`hr_file`, decision D6: it only says who does research).
 */
import { booleanRule } from './directory/fieldMerge';

/** Grade code in a comparable form: accents removed, upper case, single spaces. */
const code = (v: unknown): string =>
  String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().replace(/\s+/g, ' ').toUpperCase();

// Teacher-researchers, tenured or not, hospital-university staff included.
const TEACHER_RESEARCHER = /^(PR|PR\d|PREX|PR CE\d?|PUPH\w*|MCF|MCF\d|MCFHC|MCF HC|MCF CE|MCFEX|MCUPH\w*|MCU|MC_AUTMIN|PR_AUTMIN|PHYS|ASTRO|PHYS_ADJ|ASTRO_ADJ|ATER|ECC|PAST|PAST\/CH_ASSOCIE|MAST|MCF CONTRACTUEL|AUTRE_EC|EC_CDD|EC_CDI|CHPJ|CPJ|CCA|AHU|PHU|MAITRE DE CONFERENCES ASSOCIE)$/;
// Researchers, tenured or not: post-docs, associates and invited researchers included.
const RESEARCHER = /^(DR|DR\d|DREX|CR|CR\d|CRCN|CRHC|CR HC|DR CNRS|CR CNRS|POST-DOC|CHERCHEUR POST-DOCTORANT|CH_CONTRACTUEL|CHC|CH_ASSOCIE|CH_INVITE|CHERCHEUR_INV|CHERCHEUR_ASSO|AUTRE_CH|CHERCHEUR IRHC|PROF CHAIRE INDUSTRIELLE|CH_CDD|CH_CDI|CJC|CS-CEA|CS-CEA-NP|INVITE)$/;
const PHD_STUDENT = /^DOCTORANT$/;
const EMERITUS = /^(PREM|MCFEM|DREM|CREM)$/;
// Administrative and library staff (the only grades that settle « no research duty » on their own).
const ADMINISTRATIVE = /^(ADJAENES|SAENES|ADAENES|ADMAENES|AAE|ATRF\w*|BIB|BIBAS|ASBIB|MABIB|SEC|ASPM)$/;

// Membership types of an associate or a visitor (cdb vocabulary): researchers of another institution.
const ASSOCIATE_MEMBERSHIP = new Set(['assoc_mmb', 'visit_mmb']);

/**
 * Default from the grade (and the employment type, for PhD students): 'true', 'false', or null when it does not settle
 * it. An associate or a visitor whose corps is not known (no grade, `assoc_mmb` / `visit_mmb` membership) does
 * research.
 */
export const noResearchDutyFromGrade = (grade: unknown, employmentType?: unknown, membershipType?: unknown): 'true' | 'false' | null => {
  const g = code(grade);
  if (code(employmentType) === 'DOCTORANT' || PHD_STUDENT.test(g)) return 'false';
  if (TEACHER_RESEARCHER.test(g) || RESEARCHER.test(g) || EMERITUS.test(g)) return 'false';
  if (ADMINISTRATIVE.test(g)) return 'true';
  if (!g && ASSOCIATE_MEMBERSHIP.has(String(membershipType ?? '').trim())) return 'false';
  return null;
};

/** A cell that says « Sans obligation de recherche » (oui / non, x, 1 / 0, true / false…): 'true', 'false', '' when
 * empty, null when it cannot be read. */
export const noResearchDutyFromCell = (cell: unknown): 'true' | 'false' | '' | null =>
  booleanRule.normalize(cell) as 'true' | 'false' | '' | null;

/** « Type de population » of the HR list: teacher-researchers, researchers and PhD students do research ('false');
 * « ITA-BIATSS » and anything else say nothing (null), the lab decides. */
export const noResearchDutyFromPopulationType = (type: unknown): 'false' | null => {
  const s = String(type ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
  return /^(enseignant[- ]chercheur|chercheur|doctorant)/.test(s) ? 'false' : null;
};
