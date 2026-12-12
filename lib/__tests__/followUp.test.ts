import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { i18n } from '@lingui/core';
import { TASK_TYPE_IDS } from '../tasks';
import { FOLLOW_UP_CARDS, TASK_GUIDANCE } from '../followUp';
import { TASK_FAMILIES, familyOfTaskType, audienceOfTaskType, alignCellFamilies, alignRowFamilies } from '../followUpFamilies';
import type { PersonAlignCell, PersonAlignRow } from '../directory/alignments';

// The server validates the task types with the CommonJS schema and filters them with scripts/lib/follow_up.mjs.
const schema = createRequire(import.meta.url)('../../scripts/lib/tasks_schema.cjs');
const followUpCjs = createRequire(import.meta.url)('../../scripts/lib/follow_up.mjs');

describe('task families (scripts/lib/follow_up.mjs)', () => {
  it('every task type of the schema belongs to exactly one family, with a known audience', () => {
    const all = Object.values(TASK_FAMILIES).flatMap((f) => f.types);
    expect([...all].sort()).toEqual(Object.keys(schema.TASK_TYPES).sort());
    expect([...all].sort()).toEqual([...TASK_TYPE_IDS].sort());
    expect(new Set(all).size).toBe(all.length);
    for (const { audience } of Object.values(TASK_FAMILIES)) expect(['management', 'identifiers', 'central']).toContain(audience);
  });
  it('the same module answers through require() (server.cjs, Node jobs)', () => {
    for (const type of TASK_TYPE_IDS) expect(followUpCjs.audienceOfTaskType(type)).toBe(audienceOfTaskType(type));
    expect(followUpCjs.familyOfTaskType('rh_depart')).toBe(familyOfTaskType('rh_depart'));
  });
  it('IdRef records and unknown types stay with the central team', () => {
    expect(audienceOfTaskType('idref_creer')).toBe('central');
    expect(audienceOfTaskType('not_a_type')).toBe('central');
    expect(familyOfTaskType('not_a_type')).toBe('central');
    expect(audienceOfTaskType('annuaire_double_rattachement')).toBe('management');
    expect(audienceOfTaskType('hal_deux_idhal')).toBe('identifiers');
  });
  it('a « why » and a « what to do » for every type a correspondent handles, none for the central ones', () => {
    for (const type of TASK_TYPE_IDS) {
      if (audienceOfTaskType(type) === 'central') expect(TASK_GUIDANCE[type]).toBeUndefined();
      else expect(TASK_GUIDANCE[type], type).toMatchObject({ why: expect.anything(), todo: expect.anything() });
    }
  });
  it('one card per family a correspondent sees, with its audience and a plural title', () => {
    for (const [family, { audience }] of Object.entries(TASK_FAMILIES)) {
      if (audience === 'central') expect(family in FOLLOW_UP_CARDS).toBe(false);
      else expect(FOLLOW_UP_CARDS[family as keyof typeof FOLLOW_UP_CARDS].audience).toBe(audience);
    }
    expect(FOLLOW_UP_CARDS.departures.title(1)).toBe('departure to confirm');
    expect(FOLLOW_UP_CARDS.departures.title(9)).toBe('departures to confirm');
    expect(i18n._(FOLLOW_UP_CARDS.proposed.hint)).toBeTruthy();
  });
});

describe('alignment families', () => {
  const cand = (score?: 'fort' | 'moyen' | 'faible') => ({ id: 'x', url: '', fullName: 'X', score, ids: {} });
  const cell = (c: Partial<PersonAlignCell>): PersonAlignCell => ({ status: 'none', ...c });
  it('strong → proposed; ambiguous with a clue, conflict, arbitration, redirection → review; namesakes left out', () => {
    expect(alignCellFamilies(cell({ status: 'strong' }))).toEqual(['proposed']);
    expect(alignCellFamilies(cell({ status: 'strong', conflicts: [{ reason: 'r', detail: 'd' }] }))).toEqual(['proposed', 'review']);
    expect(alignCellFamilies(cell({ status: 'ambiguous', ambiguous: { candidates: [cand('faible'), cand('moyen')] } }))).toEqual(['review']);
    expect(alignCellFamilies(cell({ status: 'ambiguous', ambiguous: { candidates: [cand('faible'), cand()] } }))).toEqual([]);
    for (const status of ['conflict', 'arbitrate', 'redirect'] as const) expect(alignCellFamilies(cell({ status }))).toEqual(['review']);
    for (const status of ['present', 'not_found', 'none'] as const) expect(alignCellFamilies(cell({ status }))).toEqual([]);
    expect(alignCellFamilies(undefined)).toEqual([]);
  });
  it('a person: the families of the cells, none without research duty', () => {
    const row = (group: PersonAlignRow['group']): PersonAlignRow => ({
      id: 'G-1', uid: 'u', displayName: 'X', group,
      sources: { orcid: cell({ status: 'strong' }), hal: cell({ status: 'strong' }), scopus: cell({ status: 'conflict' }) },
    });
    expect(alignRowFamilies(row('personnel')).sort()).toEqual(['proposed', 'review']);
    expect(alignRowFamilies(row('doctorants')).sort()).toEqual(['proposed', 'review']);
    expect(alignRowFamilies(row('hors_recherche'))).toEqual([]);
  });
});

describe('access of a correspondent (scripts/lib/follow_up.mjs)', () => {
  const norm = (s: string) => s.trim().toLowerCase();
  const follows = [
    { structureId: 1, lab: 'LS2N', name: 'Lab', roles: ['identifiers'] },
    { structureId: 2, lab: 'GeM', name: null, roles: ['management', 'identifiers'] },
  ];
  const task = (type: string, labo: string) => ({ type, labo });

  it('followedLabsOf keeps the labs followed for one role', () => {
    expect([...followUpCjs.followedLabsOf({ follows }, 'management', norm)]).toEqual(['gem']);
    expect([...followUpCjs.followedLabsOf({ follows }, 'identifiers', norm)].sort()).toEqual(['gem', 'ls2n']);
    expect(followUpCjs.followedLabsOf(undefined, 'management', norm).size).toBe(0);
  });

  it('taskAccessOf: the families of the roles held, in the labs followed, never the central team', () => {
    const can = followUpCjs.taskAccessOf({ allSlugs: false, labAnchors: ['ls2n', 'gem'], follows }, norm);
    expect(can(task('annuaire_depart_a_dater', 'GeM'))).toBe(true);
    expect(can(task('annuaire_depart_a_dater', 'LS2N'))).toBe(false);
    expect(can(task('orcid_deux_ids', 'LS2N'))).toBe(true);
    expect(can(task('idref_creer', 'GeM'))).toBe(false);
    expect(can(task('orcid_deux_ids', 'CRINI'))).toBe(false);
    expect(can({ ...task('annuaire_depart_a_dater', 'GeM'), renvoye_le: '2026-12-12T09:00:00Z' })).toBe(false);
    const inst = followUpCjs.taskAccessOf({ allSlugs: true }, norm);
    expect(inst({ ...task('orcid_deux_ids', 'GeM'), renvoye_le: '2026-12-12T09:00:00Z' })).toBe(false);
    expect(followUpCjs.taskAccessOf({ isSuperAdmin: true }, norm)({ ...task('orcid_deux_ids', 'GeM'), renvoye_le: '2026-12-12T09:00:00Z' })).toBe(true);
  });

  it('taskAccessOf: super admin all, institution right all but central, nobody else', () => {
    expect(followUpCjs.taskAccessOf({ isSuperAdmin: true }, norm)(task('idref_creer', 'GeM'))).toBe(true);
    const inst = followUpCjs.taskAccessOf({ allSlugs: true }, norm);
    expect([inst(task('orcid_deux_ids', 'X')), inst(task('idref_creer', 'X'))]).toEqual([true, false]);
    expect(followUpCjs.taskAccessOf({ allSlugs: false, labAnchors: ['ls2n'] }, norm)).toBeNull();
    expect(followUpCjs.taskAccessOf(null, norm)).toBeNull();
  });

  it('accountInLabs reads the main and the other assignments', () => {
    const labOfCode = new Map([['U1', 'gem'], ['U2', 'ls2n']]);
    expect(followUpCjs.accountInLabs({ affectationPrincipale: 'U9', affectationCodes: ['U1'] }, new Set(['gem']), labOfCode)).toBe(true);
    expect(followUpCjs.accountInLabs({ affectationPrincipale: 'U2' }, new Set(['gem']), labOfCode)).toBe(false);
    expect(followUpCjs.accountInLabs({ affectationPrincipale: 'U3' }, new Set(['']), labOfCode)).toBe(false);
  });
});
