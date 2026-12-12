import { describe, it, expect } from 'vitest';
import type { Researcher } from '../../types';
import { defenceDateOf, membershipsToEnd, taskActionOf, typedDate } from '../followUpActions';

const person = (affiliations: Partial<Researcher['affiliations'][number]>[], gristRowId = 10): Researcher =>
  ({ gristRowId, affiliations: affiliations.map((a) => ({ structureName: '', team: '', startDate: '', isPrimary: false, ...a })) }) as unknown as Researcher;

describe('« Mon suivi » — value asked by each task (lib/followUpActions.ts)', () => {
  it('a departure, a new doctor and an ended record still active ask for their value; the rest uses the workflow', () => {
    expect(['parcours_depart_confirme', 'rh_retraite', 'annuaire_depart_a_dater', 'annuaire_doctorant_docteur', 'parcours_statut_incoherent', 'orcid_deux_ids', 'idref_creer']
      .map(taskActionOf)).toEqual(['departure', 'departure', 'departure', 'doctor', 'still_here', null, null]);
  });

  it('dates: the year or the month is enough, a French date is read, anything else is empty', () => {
    expect([typedDate('2026'), typedDate('2026-3'), typedDate('31/12/2026'), typedDate('demain'), typedDate('')]).toEqual(['2026', '2026-03', '2026-12-31', '', '']);
    expect(defenceDateOf('Thèse soutenue le 12/03/2025 (Nantes Université), NNT 2025NANU1234')).toBe('2025-03-12');
    expect(defenceDateOf('Sans date')).toBe('');
  });

  it('a departure ends the open memberships of the task\'s lab only', () => {
    const r = person([
      { structureName: 'GeM', gristRowId: 11 },
      { structureName: 'GeM', gristRowId: 12, endDate: '2020' },
      { structureName: 'LS2N', gristRowId: 13 },
    ]);
    expect(membershipsToEnd(r, ' gem ')).toEqual([11]);
    expect(membershipsToEnd(r, '')).toEqual([11, 13]);
    expect(membershipsToEnd(r, 'CRINI')).toEqual([]);
    // A record read without its row ids: the first membership is the record's row.
    expect(membershipsToEnd(person([{ structureName: 'GeM' }], 42), 'GeM')).toEqual([42]);
  });
});
