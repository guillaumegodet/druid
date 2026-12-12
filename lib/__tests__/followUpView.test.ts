import { describe, it, expect } from 'vitest';
import type { FollowUpLabSummary, FollowUpSummary } from '../followUpSummary';
import { FAMILIES_BY_AUDIENCE, TABLE_COLUMNS, audiencesOf, badgeCount, columnTotal, columnsOf, familyTotal, labTotal, labsByTotal, membershipsOf, settledTotal } from '../followUpView';
import { FOLLOW_UP_CARDS } from '../followUp';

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
});
