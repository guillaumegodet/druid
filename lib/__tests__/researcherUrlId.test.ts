// Record opened by the id of a RESEARCHER_DETAIL URL (lib/researcherUrlId.ts). People are fictitious.
import { describe, expect, it } from 'vitest';
import { findResearcherByUrlId } from '../researcherUrlId';
import type { Researcher } from '../../types';

const person = (id: string, gristRowId: number, affiliationRows: number[] = []): Researcher => ({
  id, gristRowId, affiliations: affiliationRows.map((rowId) => ({ gristRowId: rowId })),
} as unknown as Researcher);

const withUid = person('dupont-j', 10);
const withoutUid = person('ext_martin-c', 5561);
const grouped = person('durand-a', 20, [20, 21]);
const researchers = [withUid, withoutUid, grouped];

describe('findResearcherByUrlId', () => {
  it('opens a record by its public id', () => {
    expect(findResearcherByUrlId(researchers, 'dupont-j')).toBe(withUid);
    expect(findResearcherByUrlId(researchers, 'ext_martin-c')).toBe(withoutUid);
  });

  it('opens a record without uid by the g<rowId> key of the task links', () => {
    expect(findResearcherByUrlId(researchers, 'g5561')).toBe(withoutUid);
  });

  it('keeps the old G-<rowId> URLs', () => {
    expect(findResearcherByUrlId(researchers, 'G-5561')).toBe(withoutUid);
  });

  it('finds a grouped record by the row of a secondary membership', () => {
    expect(findResearcherByUrlId(researchers, 'g21')).toBe(grouped);
  });

  it('matches nothing outside the loaded records or for a malformed id', () => {
    expect(findResearcherByUrlId(researchers, 'g999')).toBeUndefined();
    expect(findResearcherByUrlId(researchers, 'g')).toBeUndefined();
    expect(findResearcherByUrlId(researchers, 'g12x')).toBeUndefined();
    expect(findResearcherByUrlId(researchers, 'inconnu')).toBeUndefined();
  });
});
