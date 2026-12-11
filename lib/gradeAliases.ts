/**
 * @file gradeAliases.ts
 * @description Canonical grade code of a raw `corps_grade` value. The sources (LDAP, the former Grist load, HR files,
 * lab websites) do not write the same code for one grade (« DOCTORANT » / « Doctorant », « POST-DOC » / « Post-doc »,
 * « PR1 » / « PR »), and the researcher list offers one filter option per distinct value.
 *
 * Two rules, in this order:
 *   1. a known alias (a spelling or a step of a corps, GRADE_ALIASES), compared on its normalized key;
 *   2. the code of GRADE_TYPOLOGY whose normalized key is the same (case, accents and punctuation ignored).
 * A value matched by neither is returned trimmed, unchanged: it is out of the typology, and where it belongs is a
 * decision to take value by value, not a spelling.
 *
 * The aliases also bring the local codes of the sources into the typology: synonyms (TCH → TECH), support staff on
 * contract (CT.A, CDI.B, Cadre_* → PAR_CDD / PAR_CDI, the A/B/C category is not kept), interns (→ Stag). What is left
 * out is a free value to sort by hand.
 */
import { GRADE_TYPOLOGY } from './gradeTypology';
import { normalizeAcronym } from './normalize';

/**
 * Alias → typology code. Keys are written as found in the data; they are compared on `normalizeAcronym`, so
 * « CR HC » and « CRHC » are one alias.
 */
export const GRADE_ALIASES: Readonly<Record<string, string>> = {
  // Spellings and labels of a typology code
  'Chercheur post-doctorant': 'Post-doc',
  'CPJ': 'ChPJ',
  'Cadre de santé infirmier': 'CS',
  // Step or class of a corps → the corps (the step is kept in the audit log only)
  'PR1': 'PR', 'PR2': 'PR', 'PREX': 'PR',
  'MCFHC': 'MCF',
  'DR1': 'DR', 'DR2': 'DR', 'DREX': 'DR', 'DR CNRS': 'DR',
  'CR1': 'CR', 'CR2': 'CR', 'CRCN': 'CR', 'CRHC': 'CR', 'CR CNRS': 'CR',
  'IR1': 'IR', 'IR CNRS': 'IR',
  'IE HC': 'IE',
  'PUPH1': 'PUPH', 'PUPH2': 'PUPH', 'PUPHEX': 'PUPH',
  'MCUPH1': 'MCUPH', 'MCUPH2': 'MCUPH', 'MCUPHHC': 'MCUPH',
  // Synonyms
  'TCH': 'TECH', 'TCE': 'TECH',
  'TSH': 'TEC', // senior hospital technician
  'INGH': 'Igh',
  'MAST': 'PAST', 'Maître de Conférences Associé': 'PAST',
  // Staff on contract, category not kept
  'CT.A': 'PAR_CDD', 'CT.B': 'PAR_CDD', 'CT.C': 'PAR_CDD', 'CDD': 'PAR_CDD', 'Autre_AP': 'PAR_CDD',
  'CDI.A': 'PAR_CDI', 'CDI.B': 'PAR_CDI', 'CDI.C': 'PAR_CDI', 'CDI': 'PAR_CDI',
  'Cadre_confirmé': 'PAR_CDI', 'Cadre_EPIC': 'PAR_CDI', 'Cadre_supérieur': 'PAR_CDI',
  'Ch_contractuel': 'Ch_CDD', 'ChC': 'Ch_CDD',
  // Interns and apprentices
  'STAGIAIRE': 'Stag', 'ETUDIANT STAGIAIRE': 'Stag',
  'Apprenti': 'Autre_PAR',
};

/**
 * Grades that say how the person belongs to the lab, not their corps: an associate or a visitor (CRISalid membership
 * types, `assoc_mmb` / `visit_mmb`). Compared on their normalized key, like the aliases.
 */
export const MEMBERSHIP_TYPE_GRADES: Readonly<Record<string, 'assoc_mmb' | 'visit_mmb'>> = {
  'Chercheur_Asso': 'assoc_mmb', 'CH_ASSOCIÉ': 'assoc_mmb', 'Chercheur associé': 'assoc_mmb',
  'Chercheur_inv': 'visit_mmb', 'CH_INVITÉ': 'visit_mmb', 'Chercheur invité': 'visit_mmb',
};

/** Codes of the typology, in its order. */
export const TYPOLOGY_CODES: readonly string[] = GRADE_TYPOLOGY
  .flatMap((cat) => cat.sous_categories.flatMap((scat) => scat.items.map((item) => item.code as string)));

const byKey = (entries: Array<[string, string]>): Map<string, string> => {
  const map = new Map<string, string>();
  for (const [raw, code] of entries) {
    const key = normalizeAcronym(raw);
    if (key) map.set(key, code);
  }
  return map;
};

const ALIAS_BY_KEY = byKey(Object.entries(GRADE_ALIASES));
const CODE_BY_KEY = byKey(TYPOLOGY_CODES.map((code) => [code, code]));

const MEMBERSHIP_TYPE_BY_KEY = byKey(Object.entries(MEMBERSHIP_TYPE_GRADES));

/** Membership type a raw grade stands for (an associate, a visitor), null for a corps or an unknown value. */
export const membershipTypeOfGrade = (raw: string | null | undefined): 'assoc_mmb' | 'visit_mmb' | null =>
  (MEMBERSHIP_TYPE_BY_KEY.get(normalizeAcronym(String(raw ?? ''))) as 'assoc_mmb' | 'visit_mmb' | undefined) ?? null;

/** Canonical code of a raw grade; null/empty stays as is, an unknown value is returned trimmed. */
export const canonicalGrade = <T extends string | null | undefined>(raw: T): T | string => {
  if (raw === null || raw === undefined) return raw;
  const value = raw.trim();
  if (!value) return value;
  const key = normalizeAcronym(value);
  return ALIAS_BY_KEY.get(key) ?? CODE_BY_KEY.get(key) ?? value;
};

/** True when the value is a code of the typology, as written there. */
export const isTypologyCode = (value: string): boolean => TYPOLOGY_CODES.includes(value);
