/**
 * @file gradeAliases.ts
 * @description Canonical grade code of a raw `corps_grade` value. The sources (LDAP, the former Grist load, HR files,
 * lab websites) do not write the same code for one grade (« DOCTORANT » / « Doctorant », « POST-DOC » / « Post-doc »,
 * « PR1 » / « PR »), and the researcher list offers one filter option per distinct value.
 *
 * Two rules, in this order:
 *   1. a known alias (a spelling or a step of a corps, GRADE_ALIASES), compared on its normalized key;
 *   2. the code of GRADE_TYPOLOGY whose normalized key is the same (case, accents and punctuation ignored).
 * A value matched by neither is returned trimmed, unchanged: it is out of the typology and a decision of the
 * consolidation plan (druid-internal docs/plan-consolidation-valeurs.md, lots 3 and later).
 *
 * Lot 1 of that plan: spellings and steps only. Synonyms (TCH → TECH…) and the values out of the typology come later.
 */
import { GRADE_TYPOLOGY } from './gradeTypology';
import { normalizeAcronym } from './normalize';

/**
 * Alias → typology code. Keys are written as found in the data; they are compared on `normalizeAcronym`, so
 * « CR HC » and « CRHC » are one alias.
 */
export const GRADE_ALIASES: Readonly<Record<string, string>> = {
  // Spellings and labels of a typology code
  'CH_ASSOCIÉ': 'Chercheur_Asso',
  'CH_INVITÉ': 'Chercheur_inv',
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
