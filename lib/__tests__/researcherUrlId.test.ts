// Record opened by the id of a RESEARCHER_DETAIL URL (lib/researcherUrlId.ts) and public ids of the records
// (assignPublicIds, lib/directory/people.ts). People are fictitious.
import { describe, expect, it } from 'vitest';
import { findResearcherByUrlId } from '../researcherUrlId';
import { assignPublicIds } from '../directory/people';
import type { Researcher } from '../../types';

const UUID_A = '0b9e3f6c-1d2a-5b7e-9c4d-111111111111';
const UUID_B = '0b9e3f6c-1d2a-5b7e-9c4d-222222222222';
const UUID_C = '0b9e3f6c-1d2a-5b7e-9c4d-333333333333';

const person = (id: string, gristRowId: number, extra: Partial<Researcher> = {}, affiliationRows: number[] = []): Researcher => ({
  id, gristRowId, affiliations: affiliationRows.map((rowId) => ({ gristRowId: rowId })), ...extra,
} as unknown as Researcher);

const withUid = person('dupont-j', 10, { uid: 'dupont-j', personId: UUID_C });
const withoutUid = person(UUID_A, 5561, { personId: UUID_A, formerUid: 'ext_martin-c' });
const grouped = person('durand-a', 20, { uid: 'durand-a' }, [20, 21]);
const researchers = [withUid, withoutUid, grouped];

describe('findResearcherByUrlId', () => {
  it('opens a record by its public id', () => {
    expect(findResearcherByUrlId(researchers, 'dupont-j')).toBe(withUid);
    expect(findResearcherByUrlId(researchers, UUID_A)).toBe(withoutUid);
  });

  it('opens a record with a uid by the UUID of its person (link written before the LDAP account)', () => {
    expect(findResearcherByUrlId(researchers, UUID_C)).toBe(withUid);
  });

  it('opens a record by its former ext_ uid', () => {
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
    expect(findResearcherByUrlId(researchers, 'ext_inconnu-x')).toBeUndefined();
  });
});

describe('assignPublicIds', () => {
  const ids = (rows: any[]) => { assignPublicIds(rows); return rows.map((r) => r.id); };

  it('gives the uid, else the UUID of the person — never a name', () => {
    expect(ids([
      { uid: 'dupont-j', personId: UUID_C, gristRowId: 1 },
      { uid: '', personId: UUID_A, gristRowId: 2, lastName: 'Martin', firstName: 'Claire' },
    ])).toEqual(['dupont-j', UUID_A]);
  });

  it('keeps homonyms apart: two people without uid get their own UUID', () => {
    expect(ids([
      { uid: '', personId: UUID_A, gristRowId: 2, lastName: 'Martin', firstName: 'Claire' },
      { uid: '', personId: UUID_B, gristRowId: 3, lastName: 'Martin', firstName: 'Camille' },
    ])).toEqual([UUID_A, UUID_B]);
  });

  it('gives g<rowId> to the next rows of a person not grouped, and uid-<rowId> to a repeated uid', () => {
    expect(ids([
      { uid: '', personId: UUID_A, gristRowId: 2 },
      { uid: '', personId: UUID_A, gristRowId: 7 },
      { uid: 'dupont-j', gristRowId: 1 },
      { uid: 'dupont-j', gristRowId: 9 },
    ])).toEqual([UUID_A, 'g7', 'dupont-j', 'dupont-j-9']);
  });

  it('falls back on g<rowId> without a person id', () => {
    expect(ids([{ uid: '', gristRowId: 4 }])).toEqual(['g4']);
  });
});
