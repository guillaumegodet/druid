/**
 * « Sans obligation de recherche » (person.no_research_duty, merged by source): the two automatic sources.
 *
 * - `grade_rule`: a default from the grade, only where the grade settles it. Teacher-researchers, researchers,
 *   post-docs, associates, PhD students and emeriti do research (false); administrative and library staff do not
 *   (true). Engineers, technicians, hospital practitioners, secondary-school teachers, managers and contract staff
 *   without a corps get no default: their lab says it (lab file, lab website, record).
 * - `legacy`: the former HR label `LIB_TYPE_EMPLOI` (employment_type_label), a Grist leftover that no source feeds
 *   any more: « … n'ayant pas d'obligation statutaire de recherche » (true), « Enseignant-chercheur … » and
 *   « Chercheur … » (false). Lowest rank: any other source wins over it.
 *
 * Values are the normalized forms of the field: 'true', 'false', or null (no value).
 */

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

/** Default from the grade (and the employment type, for PhD students): 'true', 'false', or null when it does not settle it. */
export const noResearchDutyFromGrade = (grade: unknown, employmentType?: unknown): 'true' | 'false' | null => {
  const g = code(grade);
  if (code(employmentType) === 'DOCTORANT' || PHD_STUDENT.test(g)) return 'false';
  if (TEACHER_RESEARCHER.test(g) || RESEARCHER.test(g) || EMERITUS.test(g)) return 'false';
  if (ADMINISTRATIVE.test(g)) return 'true';
  return null;
};

/** Value of the former HR label `LIB_TYPE_EMPLOI`: 'true', 'false', or null (empty, « EMERITE », free text). */
export const noResearchDutyFromLegacyLabel = (label: unknown): 'true' | 'false' | null => {
  const s = String(label ?? '').replace(/[’‘]/g, "'").trim();
  if (/n'ayant pas d'obligation statutaire de recherche/i.test(s)) return 'true';
  if (/^(Enseignant-chercheur|Chercheur)\b/i.test(s)) return 'false';
  return null;
};
