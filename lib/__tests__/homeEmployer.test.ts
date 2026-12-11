import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { HOME_EMPLOYER, isExternalEmployer } from '../homeEmployer';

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
