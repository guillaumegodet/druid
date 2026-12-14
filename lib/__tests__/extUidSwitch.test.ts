// Rewriting of the person keys at the switch of the `ext_` uids (lib/directory/pg/extUidSwitch.ts). Fictitious names.
import { describe, expect, it } from 'vitest';
import { planTaskRewrites, rekeyCallPairId, rekeyLink, rekeyPairKey, rekeyTaskKey, type TaskRow } from '../directory/pg/extUidSwitch';

const UUID_A = '0b9e3f6c-1d2a-5b7e-9c4d-aaaaaaaaaaaa';
const UUID_B = '0b9e3f6c-1d2a-5b7e-9c4d-bbbbbbbbbbbb';
const map = new Map([['ext_zz-a', UUID_A], ['ext_zz-b', UUID_B]]);

describe('task keys', () => {
  it('replaces the key of the record, and the source of a move to an LDAP uid', () => {
    expect(rekeyTaskKey('parcours_depart_observe:ext_zz-a', map)).toBe(`parcours_depart_observe:${UUID_A}`);
    expect(rekeyTaskKey('annuaire_uid_ldap:ext_zz-a>zz-a', map)).toBe(`annuaire_uid_ldap:${UUID_A}>zz-a`);
    expect(rekeyTaskKey('orcid_deux_ids:dupont-j', map)).toBe('orcid_deux_ids:dupont-j');
    // Only whole keys: a uid that merely starts like a switched one stays.
    expect(rekeyTaskKey('orcid_deux_ids:ext_zz-a-1', map)).toBe('orcid_deux_ids:ext_zz-a-1');
  });

  it('sorts the members of a group again, as the detection job builds them', () => {
    expect(rekeyTaskKey('annuaire_doublon:ext_zz-a+gautier-m', map)).toBe(`annuaire_doublon:${UUID_A}+gautier-m`);
    expect(rekeyTaskKey('annuaire_doublon:ext_zz-b+ext_zz-a', map)).toBe(`annuaire_doublon:${UUID_A}+${UUID_B}`);
    expect(rekeyTaskKey('annuaire_identifiant_partage:0a00+ext_zz-b+zz-c', map)).toBe(`annuaire_identifiant_partage:0a00+${UUID_B}+zz-c`);
  });

  it('record links, connections and call matches', () => {
    expect(rekeyLink('/?page=RESEARCHER_DETAIL&id=ext_zz-a', map)).toBe(`/?page=RESEARCHER_DETAIL&id=${UUID_A}`);
    expect(rekeyLink('https://druid.example/?page=RESEARCHER_DETAIL&search=X&id=ext_zz-b&tab=1', map))
      .toBe(`https://druid.example/?page=RESEARCHER_DETAIL&search=X&id=${UUID_B}&tab=1`);
    expect(rekeyLink('/?page=RESEARCHER_DETAIL&id=ext_zz-c', map)).toBe('/?page=RESEARCHER_DETAIL&id=ext_zz-c');
    expect(rekeyPairKey('u:ext_zz-a|u:zz-c', map)).toBe(`u:${UUID_A}|u:zz-c`);
    expect(rekeyPairKey('n:han han|u:ext_zz-b', map)).toBe(`n:han han|u:${UUID_B}`);
    expect(rekeyPairKey('u:aaa-z|u:ext_zz-b', map)).toBe(`u:${UUID_B}|u:aaa-z`);
    expect(rekeyPairKey('u:zz-c|u:zz-d', map)).toBe('u:zz-c|u:zz-d');
    expect(rekeyCallPairId('HORIZON-ZZ-01|local-ext_zz-a', map)).toBe(`HORIZON-ZZ-01|local-${UUID_A}`);
    expect(rekeyCallPairId('HORIZON-ZZ-01|local-zz-c', map)).toBe('HORIZON-ZZ-01|local-zz-c');
  });
});

describe('task rewrites', () => {
  const task = (id: number, key: string | null, extra: Partial<TaskRow> = {}): TaskRow => ({
    id: String(id), type: String(key).split(':')[0], key, link: null, uid: null, person_id: null, status: 'a_faire', ...extra,
  });

  it('key, link and uid follow; the person of the task is filled in; the former values are kept', () => {
    const { rewrites } = planTaskRewrites([
      task(1, 'parcours_depart_observe:ext_zz-a', { link: '/?page=RESEARCHER_DETAIL&id=ext_zz-a', uid: 'ext_zz-a' }),
    ], map, new Set());
    expect(rewrites).toEqual([{
      id: '1', key: `parcours_depart_observe:${UUID_A}`, link: `/?page=RESEARCHER_DETAIL&id=${UUID_A}`, uid: null, person_id: UUID_A,
      former: { key: 'parcours_depart_observe:ext_zz-a', link: '/?page=RESEARCHER_DETAIL&id=ext_zz-a', uid: 'ext_zz-a' },
    }]);
  });

  it('a key already taken: the task keeps it, its link and uid follow; between two tasks of the switch the open one wins', () => {
    const { rewrites, collisions } = planTaskRewrites([
      task(1, 'orcid_deux_ids:ext_zz-a', { uid: 'ext_zz-a', person_id: UUID_A }),
      task(2, 'annuaire_doublon:ext_zz-a+ext_zz-b', { status: 'fait' }),
      task(3, 'annuaire_doublon:ext_zz-b+ext_zz-a'),
    ], map, new Set([`orcid_deux_ids:${UUID_A}`]));
    expect(collisions.map((c) => c.id).sort()).toEqual(['1', '2']);
    expect(rewrites).toEqual([
      { id: '1', uid: null, former: { uid: 'ext_zz-a' } },
      { id: '3', key: `annuaire_doublon:${UUID_A}+${UUID_B}`, former: { key: 'annuaire_doublon:ext_zz-b+ext_zz-a' } },
    ]);
  });

  it('leaves the rename tasks and the tasks of other persons alone', () => {
    const { rewrites, skippedRename } = planTaskRewrites([
      task(1, 'crisalid_renommer:ext_zz-a>zz-a', { uid: 'zz-a' }),
      task(2, 'orcid_deux_ids:dupont-j', { uid: 'dupont-j', link: '/?page=RESEARCHER_DETAIL&id=dupont-j' }),
    ], map, new Set());
    expect(rewrites).toEqual([]);
    expect(skippedRename).toBe(1);
  });
});
