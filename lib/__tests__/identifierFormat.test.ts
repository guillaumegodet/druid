import { describe, expect, it } from 'vitest';
import { halIdNumOf, isOrcidChecksumValid, orcidOf, scopusIdOf } from '../identifierFormat';

describe('identifier readers', () => {
  it('checks the check digit of an ORCID iD', () => {
    // The fictitious iD of the ORCID documentation; no real person's iD in the repository (check_public_tree).
    expect(isOrcidChecksumValid('0000-0002-1825-0097')).toBe(true);
    expect(isOrcidChecksumValid('0000-0002-1825-0098')).toBe(false);
    expect(isOrcidChecksumValid(orcidOf('https://orcid.org/0000-0002-1825-0097/'))).toBe(true);
    expect(isOrcidChecksumValid('1234')).toBe(false);
    // A check character X (10): the first iD of the series 0000-0000-0000-0xxx that takes one, built here.
    const withX = Array.from({ length: 1000 }, (_, n) => `0000-0000-0000-0${String(n).padStart(3, '0')}`)
      .map((prefix) => `${prefix.slice(0, 18)}X`)
      .find((id) => isOrcidChecksumValid(id));
    expect(withX).toBeDefined();
    expect(isOrcidChecksumValid(orcidOf(withX!.toLowerCase()))).toBe(true);
    expect(isOrcidChecksumValid(withX!.replace(/X$/, '0'))).toBe(false);
  });

  it('reads a Scopus Author ID and a numeric IdHAL', () => {
    expect(scopusIdOf('https://www.scopus.com/authid/detail.uri?authorId=57193456789')).toBe('57193456789');
    expect(scopusIdOf(' 7004212771 ')).toBe('7004212771');
    expect(scopusIdOf('A5023888391')).toBe('');
    expect(halIdNumOf('1043617')).toBe('1043617');
    expect(halIdNumOf('jeanne-martin')).toBe('');
  });
});
