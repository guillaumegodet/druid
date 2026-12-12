import { describe, it, expect } from 'vitest';
import type { FollowUpLabSummary, FollowUpSummary } from '../followUpSummary';
import { FAMILIES_BY_AUDIENCE, TABLE_COLUMNS, alignLabOf, cellInFamily, isAlignFamily, isTaskFamily, openTasksOf, audiencesOf, badgeCount, columnTotal, columnsOf, familyTotal, labTotal, labsByTotal, membershipsOf, settledTotal } from '../followUpView';
import { FOLLOW_UP_CARDS } from '../followUp';
import type { PersonAlignCell } from '../directory/alignments';

const lab = (name: string, roles: FollowUpLabSummary['roles'], actions: FollowUpLabSummary['actions'], extra: Partial<FollowUpLabSummary> = {}): FollowUpLabSummary => ({
  lab: name, structureId: 1, name: null, roles, actions, settled: { tasks: 1, tasksAuto: 2, alignment: 3, confirmations: 4 }, ...extra,
});
const gem = lab('GeM', ['management', 'identifiers'], { departures: 3, arrivals: 1, proposed: 8 }, { memberships: { current: 100, notConfirmed: 40, toReconfirm: 5, recentNotConfirmed: 2 } });
const ls2n = lab('LS2N', ['identifiers'], { proposed: 11, review: 4 });

describe('« Mon suivi » page (lib/followUpView.ts)', () => {
  it('every card family is in one block and one column', () => {
    const inBlocks = Object.values(FAMILIES_BY_AUDIENCE).flat();
    expect(new Set(inBlocks)).toEqual(new Set(Object.keys(FOLLOW_UP_CARDS)));
    for (const [audience, families] of Object.entries(FAMILIES_BY_AUDIENCE)) for (const f of families) expect(FOLLOW_UP_CARDS[f].audience).toBe(audience);
    expect(Object.values(TABLE_COLUMNS).flat().sort()).toEqual(inBlocks.sort());
  });

  it('totals per lab, per family, per column', () => {
    expect([labTotal(gem), labTotal(ls2n)]).toEqual([12, 15]);
    expect(familyTotal([gem, ls2n], 'proposed')).toBe(19);
    expect([columnTotal(gem, 'identifiers'), columnTotal(gem, 'departures'), columnTotal(gem, 'arrivals')]).toEqual([8, 3, 1]);
    expect(labsByTotal([gem, ls2n]).map((l) => l.lab)).toEqual(['LS2N', 'GeM']);
    expect(settledTotal([gem, ls2n])).toBe(20);
  });

  it('blocks and columns follow the roles held', () => {
    expect(audiencesOf([ls2n])).toEqual(['identifiers']);
    expect(audiencesOf([ls2n, gem])).toEqual(['management', 'identifiers']);
    expect(columnsOf([ls2n])).toEqual(['identifiers']);
    expect(columnsOf([gem])).toEqual(['arrivals', 'departures', 'doctors', 'records', 'identifiers']);
  });

  it('memberships are summed over the labs that have them', () => {
    expect(membershipsOf([gem, ls2n])).toEqual({ current: 100, notConfirmed: 40, toReconfirm: 5, recentNotConfirmed: 2 });
  });

  it('the badge counts the actions of a correspondent, never an institution-wide view', () => {
    const summary: FollowUpSummary = { generatedAt: '', labs: [gem, ls2n], alignmentAt: null, arrivalsAt: null, arrivalsSince: null };
    expect(badgeCount(summary, false)).toBe(27);
    expect(badgeCount(summary, true)).toBeNull();
    expect(badgeCount(null, false)).toBeNull();
  });

  it('a card opens the open tasks of its family, in its lab', () => {
    const task = (id: number, type: string, labo: string, statut = 'a_faire') => ({ id, type, labo, statut });
    const tasks = [task(1, 'annuaire_depart_a_dater', 'GeM'), task(2, 'annuaire_depart_sans_date', 'LS2N'), task(3, 'annuaire_depart_a_dater', 'GeM', 'fait'),
      task(4, 'orcid_deux_ids', 'GeM'), task(5, 'annuaire_depart_a_dater', ' gem ')];
    const open = (statut: string) => statut === 'a_faire';
    const key = (labo: string) => labo.trim().toUpperCase();
    expect(openTasksOf(tasks, 'undated_departures', null, key, open).map((x) => x.id)).toEqual([1, 2, 5]);
    expect(openTasksOf(tasks, 'undated_departures', 'GEM', key, open).map((x) => x.id)).toEqual([1, 5]);
    expect(openTasksOf(tasks, 'contact', 'GEM', key, open).map((x) => x.id)).toEqual([4]);
  });

  it('only the task families are valid in the URL', () => {
    expect([isTaskFamily('departures'), isTaskFamily('central'), isTaskFamily('proposed'), isTaskFamily('toString')]).toEqual([true, true, false, false]);
  });

  it('the alignment page finds the lab of a card among the labels of the diff', () => {
    const options = ['GeM', 'LS2N', 'IETR'];
    expect(alignLabOf(options, 'gem', false)).toBe('GeM');
    expect(alignLabOf(options, ' LS2N ', true)).toBe('LS2N');
    expect(alignLabOf(options, 'LPPL', true)).toBe('');
    expect(alignLabOf(options, '', false)).toBe('');
    expect(alignLabOf(['LS2N'], '', true)).toBe('LS2N');
    expect(alignLabOf(['LS2N'], '', false)).toBe('');
    expect([isAlignFamily('proposed'), isAlignFamily('review'), isAlignFamily('departures')]).toEqual([true, true, false]);
  });

  it('a cell counts in the family of its card, except for the staff without research duty', () => {
    const strong = { status: 'strong' } as PersonAlignCell;
    const conflict = { status: 'conflict' } as PersonAlignCell;
    expect(cellInFamily({ group: 'personnel' }, strong, 'proposed')).toBe(true);
    expect(cellInFamily({ group: 'personnel' }, strong, 'review')).toBe(false);
    expect(cellInFamily({ group: 'doctorants' }, conflict, 'review')).toBe(true);
    expect(cellInFamily({ group: 'hors_recherche' }, strong, 'proposed')).toBe(false);
    expect(cellInFamily({ group: 'personnel' }, undefined, 'proposed')).toBe(false);
  });
});
