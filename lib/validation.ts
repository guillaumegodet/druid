import { Presence } from '../types';

/**
 * @file validation.ts
 * @description "Reliability" layer for the status and the affiliation.
 *
 * The displayed status is normally *derived* from unreliable sources: LDAP
 * (late HR updates) for internal staff, and employment dates for external
 * staff (collected through uneven lab surveys). From time to time a reliable
 * list arrives (e.g. researchers from Centrale, from LPPL): we then want to
 * mark these rows as **manually validated**, with a date and a source, so
 * that this information takes precedence over the derived status and is not
 * overwritten by the next LDAP sync.
 *
 * Validation is an axis **orthogonal** to the status ("reliability" axis vs
 * "state" axis): a person can be "validated INTERNE" or "validated DEPART".
 * So we do NOT create a 5th enum value; we overlay Grist columns instead.
 *
 * This module is deliberately pure (no network / DOM access) so that it is
 * testable and replicated verbatim in both Druids (Nantes U + demo).
 */

/** What a reliable list can validate. */
export type ValidationScope = 'statut' | 'rattachement';

const SCOPE_VALUES: readonly ValidationScope[] = ['statut', 'rattachement'];

/** Manual validation layer applied to a researcher record. */
export interface ValidationInfo {
  /** Has the row been manually validated? */
  validated: boolean;
  /** Authoritative presence when `scope` includes 'statut' (takes precedence over LDAP/dates).
   * Grist `validated_status`: PRESENT / DEPART / PARTI; INTERNE and EXTERNE (before 2026-10-07) read as PRESENT. */
  validatedStatus?: Presence;
  /** Validation date (YYYY-MM-DD) — drives staleness. */
  validationDate?: string;
  /** Source: « Liste Centrale 2026-06 », « Enquête LPPL »… (traceability). */
  validationSource?: string;
  /** What the validation covers. Historical default: status + affiliation. */
  validationScope: ValidationScope[];
  /** Author of the validation (application account), optional. */
  validatedBy?: string;
}

/** Beyond this age, a validation is considered "stale" (to be reviewed). */
const VALIDATION_STALE_MONTHS = 18;

/**
 * Column names of the validation layer in the Annuaire rows (PostgreSQL table view, former Grist columns).
 * `validated` = Bool, `validation_date` = Date, the others = Text.
 */
const GRIST_VALIDATION_COLUMNS = {
  validated: 'validated',
  validatedStatus: 'validated_status',
  validationDate: 'validation_date',
  validationSource: 'validation_source',
  validationScope: 'validation_scope',
  validatedBy: 'validated_by',
} as const;

/**
 * "Home" institution (the one whose LDAP is synchronized). A person whose employer is known and
 * different (INSERM, CNRS, Centrale Nantes, CHU…) is EXTERNE whatever their LDAP state: they may
 * have an account hosted at Nantes Université (dynaEtat N) without being employed by it, and their
 * LDAP "departure" (dynaEtat D, datefin) says nothing about their actual employment (rule of
 * 2026-09-15, geoffroy-v / INSERM case). Empty employer ⇒ we rely on LDAP as before.
 * `isExternalEmployer`: employer filled in AND different from the home institution (compared on the
 * UAI, else the label). Both are defined once in scripts/lib/home_employer.mjs, which the Node jobs
 * (scripts/sync_tasks.cjs) read too.
 */
export { HOME_EMPLOYER, isExternalEmployer } from '../scripts/lib/home_employer.mjs';

/**
 * Single definition of a "validated cell", shared by `validation.ts` and
 * `mergeProposal.ts` (review lot 3, finding 8: three diverging definitions
 * meant that a `1`/`'true'` cell was validated for `parseValidation`
 * but not for `autoMergeEligibility`).
 */
export const isValidatedCell = (v: any): boolean =>
  v === true || v === 1 || v === 'true' || v === 'OUI' || v === 'oui' || v === 'yes';

const truthy = isValidatedCell;

/**
 * Validated status cell or list value → presence (else undefined). PRESENT / DEPART / PARTI, plus the
 * values written before the three axes (2026-10-07): INTERNE and EXTERNE both meant « present ».
 */
export const normStatus = (raw: any): Presence | undefined => {
  const s = String(raw ?? '').trim().toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (s === 'PRESENT' || s === 'INTERNE' || s === 'EXTERNE') return Presence.PRESENT;
  if (s === 'DEPART') return Presence.DEPART;
  if (s === 'PARTI') return Presence.PARTI;
  return undefined;
};

/** Decodes the scope from a Grist cell (text « statut,rattachement » or list). */
export const parseValidationScope = (raw: any): ValidationScope[] => {
  const items: string[] = Array.isArray(raw)
    ? raw.map(String)
    : String(raw ?? '').split(/[,;|]/);
  const out = items
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is ValidationScope => (SCOPE_VALUES as readonly string[]).includes(s));
  return Array.from(new Set(out));
};

/**
 * Reads the validation layer from the raw fields of a Grist record.
 * `decodeDate` injects the GristService date decoder (Grist dates arrive
 * as Unix timestamps) without creating an import cycle.
 */
export const parseValidation = (
  f: Record<string, any>,
  decodeDate: (raw: any) => string = (raw) => (raw ? String(raw) : ''),
): ValidationInfo => {
  const C = GRIST_VALIDATION_COLUMNS;
  return validationInfo({
    validated: truthy(f[C.validated]),
    status: f[C.validatedStatus],
    date: decodeDate(f[C.validationDate]),
    source: f[C.validationSource],
    scope: parseValidationScope(f[C.validationScope]),
    by: f[C.validatedBy],
  });
};

/** Validation layer from its decoded values, whatever the storage (Grist cells above, PostgreSQL columns). */
export const validationInfo = (v: { validated: boolean; status: unknown; date: string; source: unknown; scope: ValidationScope[]; by: unknown }): ValidationInfo => {
  let scope = v.scope;
  // Backward compatibility: a validated row without explicit scope covers both axes.
  if (v.validated && scope.length === 0) scope = ['statut', 'rattachement'];
  return {
    validated: v.validated,
    validatedStatus: normStatus(v.status),
    validationDate: v.date || undefined,
    validationSource: v.source ? String(v.source) : undefined,
    validationScope: scope,
    validatedBy: v.by ? String(v.by) : undefined,
  };
};

/**
 * Serializes the validation layer to Grist fields. When the row is not
 * validated, the columns are reset to null/false (allows "un-validating").
 * `encodeDate` injects the GristService date encoder (ISO → Grist format).
 */
export const validationToGristFields = (
  v: ValidationInfo | undefined,
  encodeDate: (raw: any) => any = (raw) => raw ?? null,
): Record<string, any> => {
  const C = GRIST_VALIDATION_COLUMNS;
  if (!v || !v.validated) {
    return {
      [C.validated]: false,
      [C.validatedStatus]: null,
      [C.validationDate]: null,
      [C.validationSource]: null,
      [C.validationScope]: null,
      [C.validatedBy]: null,
    };
  }
  return {
    [C.validated]: true,
    [C.validatedStatus]: v.validatedStatus || null,
    [C.validationDate]: v.validationDate ? encodeDate(v.validationDate) : null,
    [C.validationSource]: v.validationSource || null,
    [C.validationScope]: v.validationScope.length ? v.validationScope.join(',') : null,
    [C.validatedBy]: v.validatedBy || null,
  };
};

/** Is the affiliation (lab/team) locked by a validation? */
export const isAffiliationValidated = (v?: ValidationInfo): boolean =>
  !!v?.validated && v.validationScope.includes('rattachement');

/**
 * Is a validation stale (older than `months`)? Used to gray out the badge
 * and to prompt a re-check.
 */
export const isValidationStale = (
  validation: ValidationInfo | undefined,
  now: Date,
  months: number = VALIDATION_STALE_MONTHS,
): boolean => {
  if (!validation?.validated || !validation.validationDate) return false;
  const d = new Date(validation.validationDate);
  if (Number.isNaN(d.getTime())) return false;
  const threshold = new Date(d);
  threshold.setMonth(threshold.getMonth() + months);
  return now.getTime() > threshold.getTime();
};
