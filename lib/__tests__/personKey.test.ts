// Key of a person in the directory (scripts/lib/person_key.mjs) and the reading of the caches computed while a
// record without uid was keyed g<row id> (until migration 20261215090000). People are fictitious.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { entryOf, isPersonUuid, personKeyOf, recordKeyOf, recordResolver, withCurrentKeys } from '../../scripts/lib/person_key.mjs';
import { withCurrentKeys as withCurrentSignalKeys } from '../affiliationHistory';

const { adoptLegacyKeys } = createRequire(import.meta.url)('../../scripts/lib/align_common.cjs');

const UUID_A = '0b9e3f6c-1d2a-5b7e-9c4d-111111111111';
const UUID_B = '0b9e3f6c-1d2a-5b7e-9c4d-222222222222';
const rec = (id: number, uid: string, person: string) => ({ id, fields: { uid_dyna: uid, person_key: person, Nom: 'X' } });

const withUid = rec(10, 'dupont-j', UUID_B);
const withoutUid = rec(5561, '', UUID_A);
const secondRow = rec(5562, '', UUID_A);
const records = [withUid, withoutUid, secondRow];

describe('person key (scripts/lib/person_key.mjs)', () => {
  it('is the uid, else the UUID of the person', () => {
    expect(personKeyOf(withUid.fields)).toBe('dupont-j');
    expect(personKeyOf(withoutUid.fields)).toBe(UUID_A);
    expect(personKeyOf({ uid_dyna: '  ', person_key: '' })).toBe('');
    expect(recordKeyOf({ id: 7, fields: {} })).toBe('g7');
    expect(isPersonUuid(UUID_A)).toBe(true);
    expect(isPersonUuid('dupont-j')).toBe(false);
  });

  it('names one record per person, whatever its row', () => {
    const resolve = recordResolver(records);
    expect(resolve('dupont-j')).toBe(withUid);
    expect(resolve(UUID_A)).toBe(withoutUid);
    expect(resolve('g5562')).toBe(secondRow);   // a former key still names its row
    expect(resolve(UUID_B)).toBe(withUid);      // the UUID of a person with a uid too
    expect(resolve('inconnu')).toBeUndefined();
    expect(resolve('')).toBeUndefined();
  });

  it('reads an entry still filed under g<row> for a record without uid only', () => {
    const cache = { g5561: { status: 'found' }, g10: { status: 'stale' }, 'dupont-j': { status: 'ok' } };
    expect(entryOf(cache, UUID_A, 5561)).toEqual({ status: 'found' });
    expect(entryOf(cache, 'dupont-j', 10)).toEqual({ status: 'ok' });
    // A uid was already the key: its row is never read in its place (a uid may start with « g »).
    expect(entryOf({ g10: 1 }, 'gautier-m', 10)).toBeUndefined();
    expect(entryOf(null, UUID_A, 5561)).toBeUndefined();
  });

  it('copies the entries of the former keys under the current ones, without touching the cache', () => {
    const cache = { g5562: { signals: ['depart_observe'] }, 'dupont-j': { signals: [] } };
    const out = withCurrentKeys(cache, records);
    expect(out[UUID_A]).toEqual({ signals: ['depart_observe'] });   // found through its second row
    expect(out['dupont-j']).toEqual({ signals: [] });
    expect(cache).not.toHaveProperty(UUID_A);
  });
});

describe('alignment caches (scripts/lib/align_common.cjs adoptLegacyKeys)', () => {
  it('moves the entries of the records without uid to the UUID of their person, in place', () => {
    const cache: Record<string, unknown> = { g5561: { status: 'found' }, g10: { status: 'other' }, 'dupont-j': { status: 'ok' } };
    expect(adoptLegacyKeys(cache, records)).toBe(1);
    expect(cache).toEqual({ [UUID_A]: { status: 'found' }, g10: { status: 'other' }, 'dupont-j': { status: 'ok' } });
    expect(adoptLegacyKeys(cache, records)).toBe(0);   // idempotent
  });

  it('keeps an entry already under the new key', () => {
    const cache: Record<string, unknown> = { g5561: { status: 'old' }, [UUID_A]: { status: 'new' } };
    adoptLegacyKeys(cache, records);
    expect(cache).toEqual({ [UUID_A]: { status: 'new' } });
  });
});

describe('career-path signals of the list (lib/affiliationHistory.ts withCurrentKeys)', () => {
  it('serves the signals of a record without uid under its UUID until the job runs again', () => {
    const researchers = [
      { uid: 'dupont-j', personId: UUID_B, gristRowId: 10 },
      { uid: '', personId: UUID_A, gristRowId: 5561, affiliations: [{ gristRowId: 5561 }, { gristRowId: 5562 }] },
    ];
    const out = withCurrentSignalKeys({ g5562: ['depart_observe'], 'dupont-j': ['statut_incoherent'] }, researchers);
    expect(out[UUID_A]).toEqual(['depart_observe']);
    expect(out['dupont-j']).toEqual(['statut_incoherent']);
  });
});
