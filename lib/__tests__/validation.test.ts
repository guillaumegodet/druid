import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import {
  parseValidation,
  validationToGristFields,
  isValidationStale,
  isAffiliationValidated,
  normStatus,
  parseValidationScope,
  HOME_EMPLOYER,
  isExternalEmployer,
} from '../validation';
import { Presence, type ValidationInfo } from '../../types';

const validated = (over: Partial<ValidationInfo> = {}): ValidationInfo => ({
  validated: true,
  validatedStatus: Presence.PRESENT,
  validationDate: '2026-06-01',
  validationSource: 'Liste Centrale 2026-06',
  validationScope: ['statut', 'rattachement'],
  ...over,
});

// ─── normStatus: validated values → presence ──────────────────────────────────

describe('normStatus', () => {
  it('reads the presence values and the legacy statuses (INTERNE / EXTERNE = present)', () => {
    expect(normStatus('PRESENT')).toBe(Presence.PRESENT);
    expect(normStatus('interne')).toBe(Presence.PRESENT);
    expect(normStatus('EXTERNE')).toBe(Presence.PRESENT);
    expect(normStatus('Départ')).toBe(Presence.DEPART);
    expect(normStatus('PARTI')).toBe(Presence.PARTI);
    expect(normStatus('?')).toBeUndefined();
  });
});

// ─── isValidationStale ────────────────────────────────────────────────────────

describe('isValidationStale', () => {
  it('not stale right after the validation', () => {
    expect(isValidationStale(validated({ validationDate: '2026-06-01' }), new Date('2026-09-01'))).toBe(false);
  });

  it('stale beyond 18 months', () => {
    expect(isValidationStale(validated({ validationDate: '2024-01-01' }), new Date('2026-06-01'))).toBe(true);
  });

  it('configurable horizon (12 months)', () => {
    expect(isValidationStale(validated({ validationDate: '2025-01-01' }), new Date('2026-06-01'), 12)).toBe(true);
  });

  it('false if not validated or no date', () => {
    expect(isValidationStale(validated({ validated: false }), new Date('2030-01-01'))).toBe(false);
    expect(isValidationStale(validated({ validationDate: undefined }), new Date('2030-01-01'))).toBe(false);
  });
});

// ─── isAffiliationValidated ───────────────────────────────────────────────────

describe('verrou rattachement', () => {
  it('affiliation locked when the scope covers it', () => {
    expect(isAffiliationValidated(validated())).toBe(true);
    expect(isAffiliationValidated(validated({ validationScope: ['statut'] }))).toBe(false);
  });
});

// ─── parse / serialize Grist ──────────────────────────────────────────────────

describe('parseValidationScope', () => {
  it('decodes the « statut,rattachement » text', () => {
    expect(parseValidationScope('statut,rattachement')).toEqual(['statut', 'rattachement']);
  });
  it('decodes a Grist list and ignores unknown values', () => {
    expect(parseValidationScope(['statut', 'bidon'])).toEqual(['statut']);
  });
  it('vide si rien', () => {
    expect(parseValidationScope(null)).toEqual([]);
  });
});

describe('parseValidation', () => {
  it('reads the Grist columns', () => {
    const v = parseValidation({
      validated: true,
      validated_status: 'INTERNE',
      validation_date: '2026-06-01',
      validation_source: 'Liste LPPL',
      validation_scope: 'statut,rattachement',
      validated_by: 'durand-j',
    });
    expect(v.validated).toBe(true);
    expect(v.validatedStatus).toBe(Presence.PRESENT);
    expect(v.validationDate).toBe('2026-06-01');
    expect(v.validationSource).toBe('Liste LPPL');
    expect(v.validationScope).toEqual(['statut', 'rattachement']);
    expect(v.validatedBy).toBe('durand-j');
  });

  it('default scope = both axes if validated without scope', () => {
    const v = parseValidation({ validated: true, validated_status: 'INTERNE' });
    expect(v.validationScope).toEqual(['statut', 'rattachement']);
  });

  it('not validated if the column is missing', () => {
    expect(parseValidation({}).validated).toBe(false);
  });
});

describe('validationToGristFields', () => {
  it('serializes a validation', () => {
    const f = validationToGristFields(validated());
    expect(f.validated).toBe(true);
    expect(f.validated_status).toBe(Presence.PRESENT);
    expect(f.validation_scope).toBe('statut,rattachement');
  });

  it('resets to null/false when not validated (un-validation)', () => {
    const f = validationToGristFields(undefined);
    expect(f.validated).toBe(false);
    expect(f.validated_status).toBeNull();
    expect(f.validation_date).toBeNull();
  });

  it('round-trip parse∘serialize', () => {
    const f = validationToGristFields(validated());
    const v = parseValidation(f);
    expect(v.validatedStatus).toBe(Presence.PRESENT);
    expect(v.validationScope).toEqual(['statut', 'rattachement']);
  });
});

// ─── Bulk import ──────────────────────────────────────────────────────────────

describe('isExternalEmployer (home institution, scripts/lib/home_employer.mjs)', () => {
  it('compares on the UAI first, else on the normalized label', () => {
    expect(isExternalEmployer('CNRS', '0753639Y')).toBe(true);
    expect(isExternalEmployer('anything', HOME_EMPLOYER.uai.toLowerCase())).toBe(false);
    expect(isExternalEmployer('Nantes Université')).toBe(false);
    expect(isExternalEmployer('INSERM')).toBe(true);
  });

  it('treats an empty or « non renseigné » employer as not external', () => {
    expect(isExternalEmployer('')).toBe(false);
    expect(isExternalEmployer(undefined, '  ')).toBe(false);
    expect(isExternalEmployer('non renseigné')).toBe(false);
  });

  it('is the definition the CommonJS jobs load (scripts/sync_tasks.cjs)', () => {
    const shared = createRequire(import.meta.url)('../../scripts/lib/home_employer.mjs');
    expect(shared.HOME_EMPLOYER).toEqual(HOME_EMPLOYER);
    for (const [name, uai] of [['CNRS', '0753639Y'], ['Nantes Université', ''], ['non renseigné', ''], ['X', HOME_EMPLOYER.uai]]) {
      expect(shared.isExternalEmployer(name, uai)).toBe(isExternalEmployer(name, uai));
    }
  });
});
