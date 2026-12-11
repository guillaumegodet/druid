// Follow-up portfolio (lib/labFollowers.ts): roles of a correspondent, logins, labs of a portfolio.
import { describe, expect, it } from 'vitest';
import { FOLLOWER_ROLES, followedLabsOf, normalizeFollowerUsername } from '../labFollowers';

describe('follow-up portfolio', () => {
  it('has the audiences of the tasks as roles, without the central team', () => {
    expect(FOLLOWER_ROLES).toEqual(['management', 'identifiers']);
  });

  it('stores the login in lower case and refuses anything else than an account name', () => {
    expect(normalizeFollowerUsername('  Dupont-J ')).toBe('dupont-j');
    expect(normalizeFollowerUsername('a.b_c')).toBe('a.b_c');
    for (const bad of ['', '  ', 'two words', '-lead', 'x'.repeat(101), null]) {
      expect(() => normalizeFollowerUsername(bad)).toThrow('Invalid username');
    }
  });

  it('merges the roles per lab, in a fixed order, and drops a lab without acronym', () => {
    expect(followedLabsOf([
      { structure_id: 2, acronym: 'BETA', name: null, role: 'identifiers' },
      { structure_id: 1, acronym: 'ALPHA', name: 'Alpha', role: 'identifiers' },
      { structure_id: 1, acronym: 'ALPHA', name: 'Alpha', role: 'management' },
      { structure_id: 3, acronym: null, name: 'No acronym', role: 'management' },
    ])).toEqual([
      { structureId: 1, lab: 'ALPHA', name: 'Alpha', roles: ['management', 'identifiers'] },
      { structureId: 2, lab: 'BETA', name: null, roles: ['identifiers'] },
    ]);
  });
});
