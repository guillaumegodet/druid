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
