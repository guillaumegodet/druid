import { describe, it, expect } from 'vitest';
import { computeAbesDiff } from '../abesExport';
import type { Researcher } from '../../types';

// Records reduced to what the scope filter reads; no IdRef, so no row is produced: only the scope counts.
const person = (uid: string, noResearchDuty?: boolean): Researcher => ({
  id: uid, uid, lastName: uid, firstName: 'A', status: 'INTERNE', affiliations: [], identifiers: {},
  employment: { employer: 'Nantes Université', grade: 'IGR', contractType: 'TITULAIRE', noResearchDuty },
} as unknown as Researcher);

const scope = (excludeNoResearchDuty: boolean) =>
  computeAbesDiff([person('a', true), person('b', false), person('c')], [], [], {}, {
    extractionDate: '2026-12-10', excludeNoResearchDuty,
  }).stats.perimetre;

describe('ABES export scope: no research duty', () => {
  it('leaves out the records whose box is ticked when asked', () => {
    expect(scope(true)).toBe(2);
  });
  it('keeps everybody otherwise', () => {
    expect(scope(false)).toBe(3);
  });
});
