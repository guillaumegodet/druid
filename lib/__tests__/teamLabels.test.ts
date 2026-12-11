import { describe, it, expect } from 'vitest';
import { canonicalTeamLabels, parseTeamLabelAliases, sameTeamLabels } from '../directory/teamLabels';

const teams = [
  { id: '1', acronym: 'ALPHA' },
  { id: '2', acronym: 'BÊTA' },
  { id: '3', acronym: 'Gamma' },
];

describe('canonicalTeamLabels', () => {
  it('rewrites a label as the acronym of the team it resolves to', () => {
    expect(canonicalTeamLabels(['Alpha'], teams)).toEqual({ before: ['Alpha'], after: ['ALPHA'], teamIds: ['1'] });
    expect(canonicalTeamLabels(['BETA'], teams)).toEqual({ before: ['BETA'], after: ['BÊTA'], teamIds: ['2'] });
  });

  it('returns null when every label is already the acronym', () => {
    expect(canonicalTeamLabels(['ALPHA', 'Gamma'], teams)).toBeNull();
  });

  it('leaves a label naming no team of the lab as is', () => {
    expect(canonicalTeamLabels(['E1', 'SC'], teams)).toBeNull();
    expect(canonicalTeamLabels(['E1', 'alpha'], teams)).toEqual({ before: ['E1', 'alpha'], after: ['E1', 'ALPHA'], teamIds: ['1'] });
  });

  it('removes the duplicate a rewrite makes', () => {
    expect(canonicalTeamLabels(['ALPHA', 'Alpha'], teams)).toEqual({ before: ['ALPHA', 'Alpha'], after: ['ALPHA'], teamIds: ['1'] });
  });

  it('does not choose between two teams of the lab with the same normalized acronym', () => {
    const twins = [{ id: '1', acronym: 'DELTA' }, { id: '4', acronym: 'Delta' }];
    expect(canonicalTeamLabels(['delta'], twins)).toBeNull();
  });

  it('changes nothing for a lab without teams', () => {
    expect(canonicalTeamLabels(['Alpha'], [])).toBeNull();
  });

  it('replaces a label by the lab table before looking up the team', () => {
    const aliases = parseTeamLabelAliases({ LAB: { 'E1 - A Alpha': 'ALPHA', '2': 'BÊTA', raster: 'RASTeR' } }).get('lab')!;
    expect(canonicalTeamLabels(['E1 - A Alpha'], teams, aliases)).toEqual({ before: ['E1 - A Alpha'], after: ['ALPHA'], teamIds: ['1'] });
    expect(canonicalTeamLabels(['2', 'Gamma'], teams, aliases)).toEqual({ before: ['2', 'Gamma'], after: ['BÊTA', 'Gamma'], teamIds: ['2'] });
    // A team not declared as a structure: one spelling, no link.
    expect(canonicalTeamLabels(['RASTER'], teams, aliases)).toEqual({ before: ['RASTER'], after: ['RASTeR'], teamIds: [] });
    expect(canonicalTeamLabels(['RASTeR', 'ALPHA'], teams, aliases)).toBeNull();
    expect(canonicalTeamLabels(['ALPHA', 'e1 - a alpha'], teams, aliases)).toEqual({ before: ['ALPHA', 'e1 - a alpha'], after: ['ALPHA'], teamIds: ['1'] });
  });
});

describe('parseTeamLabelAliases', () => {
  it('keys the tables on the normalized lab and label', () => {
    const t = parseTeamLabelAliases({ CReAAH: { plateforme: 'Plateforme' } });
    expect(t.get('creaah')?.get('plateforme')).toBe('Plateforme');
  });

  it('refuses a malformed file', () => {
    expect(() => parseTeamLabelAliases([])).toThrow();
    expect(() => parseTeamLabelAliases({ LAB: ['E1'] })).toThrow();
    expect(() => parseTeamLabelAliases({ LAB: { E1: '' } })).toThrow();
    expect(() => parseTeamLabelAliases({ LAB: { E1: 'A', e1: 'B' } })).toThrow();
  });
});

describe('sameTeamLabels', () => {
  it('compares the teams on their normalized acronyms, in any order and with any separator', () => {
    expect(sameTeamLabels('CODEX', 'CODEx')).toBe(true);
    expect(sameTeamLabels('MÉLUHSINE', 'MELUHSINE')).toBe(true);
    expect(sameTeamLabels('A|B', 'b ; a')).toBe(true);
    expect(sameTeamLabels('A|B', 'A')).toBe(false);
    expect(sameTeamLabels('', '')).toBe(true);
  });
});
