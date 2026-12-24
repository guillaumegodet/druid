import { describe, expect, it, vi } from 'vitest';
import {
  buildConfirmListSection, buildFollowUpAgent, buildMembershipsSection, buildQualityCampaignSection, buildQualitySection,
} from '../../components/followUp/followUpAgent';
import { runToolCall, type PageAction } from '../pageAgent';
import { confirmListDeps, followUpDeps, qualityCampaignDeps, qualityDeps } from './fixtures/pageAgents';

const call = (actions: PageAction[], name: string, args: unknown, approve = true) =>
  runToolCall({ id: 'c', name, arguments: JSON.stringify(args) }, { actions, approve: async () => approve });

describe('« My follow-up » agent', () => {
  it('summarises the labs and the cards, and counts a card only where its role is held', () => {
    const context = buildFollowUpAgent(followUpDeps().deps()).getContext();
    expect(context).toMatchObject({ lab: 'all', labs_followed: 2, labs: [{ lab: 'LS2N', to_handle: 11 }, { lab: 'IMN', to_handle: 4 }] });
    expect(context.cards).toContainEqual(expect.objectContaining({ card: 'departures', count: 5 }));
    // No LDAP: no card of the accounts to add.
    expect((context.cards as { card: string }[]).map((c) => c.card)).not.toContain('arrivals');
  });

  it('chooses a lab by acronym or name, or all of them', async () => {
    const page = followUpDeps();
    const one = await call(buildFollowUpAgent(page.deps()).actions, 'set_follow_up_lab', { lab: 'institut des materiaux de nantes' });
    expect(one.output).toMatchObject({ lab: 'IMN' });
    expect(page.state.lab).toBe('IMN');
    await call(buildFollowUpAgent(page.deps()).actions, 'set_follow_up_lab', { lab: 'all' });
    expect(page.state.lab).toBeNull();
    expect((await call(buildFollowUpAgent(page.deps()).actions, 'set_follow_up_lab', { lab: 'CREN' })).error).toMatch(/not one of the labs followed/);
  });

  it('opens a card for the lab shown or given, not an empty one, nor one without the right', async () => {
    const page = followUpDeps('LS2N');
    const agent = buildFollowUpAgent(page.deps());
    await call(agent.actions, 'open_follow_up_card', { card: 'departures' });
    await call(agent.actions, 'open_follow_up_card', { card: 'departures', lab: 'all' });
    expect(page.calls).toEqual([['open', 'departures', 'LS2N'], ['open', 'departures', null]]);
    expect((await call(agent.actions, 'open_follow_up_card', { card: 'records' })).error).toMatch(/nothing to do/);
    const noRight = buildFollowUpAgent(followUpDeps(null, { openerOf: () => undefined }).deps());
    expect(noRight.actions.map((a) => a.name)).toEqual(['set_follow_up_lab', 'refresh_follow_up']);
  });

  it('opens the two windows of a lab, not an indicator already complete', async () => {
    const open = vi.fn();
    await call(buildMembershipsSection({ lab: 'LS2N', counts: { current: 60, notConfirmed: 12, toReconfirm: 2 }, open }).actions, 'open_confirm_list', {});
    expect(open).toHaveBeenCalledOnce();
    const quality = qualityDeps();
    const { actions } = buildQualitySection(quality.deps);
    await call(actions, 'open_quality_indicator', { field: 'membership_type' });
    expect(quality.calls).toEqual(['membership_type']);
    expect((await call(actions, 'open_quality_indicator', { field: 'team' })).error).toMatch(/nothing is missing/);
    expect(buildQualitySection(qualityDeps({ completable: [] }).deps).actions).toEqual([]);
  });
});

describe('« Confirm my list » section', () => {
  it('lists by page and view, and searches both lists', async () => {
    const page = confirmListDeps();
    const second = await call(buildConfirmListSection(page.deps()).actions, 'list_memberships_to_confirm', { page: 2 });
    expect(second.output).toMatchObject({ memberships: 3, page: 2, pages: 2, rows: [{ id: '13', type: 'statutory' }] });
    // Another list starts at its first page.
    await call(buildConfirmListSection(page.deps()).actions, 'list_memberships_to_confirm', { list: 'stale' });
    expect(page.state).toEqual({ view: 'stale', page: 0 });
    expect((await call(buildConfirmListSection(page.deps()).actions, 'list_memberships_to_confirm', { page: 4 })).error).toMatch(/does not exist/);
    expect((await call(buildConfirmListSection(page.deps()).actions, 'list_memberships_to_confirm', { search: 'dupont' })).output).toMatchObject({ found: 2 });
  });

  it('confirms the people named or the page minus the exceptions, each on the card', async () => {
    const page = confirmListDeps();
    const { actions } = buildConfirmListSection(page.deps());
    const named = await call(actions, 'confirm_list_members', { people: ['Jeanne Martin', '14', 'MARTIN Jeanne'] });
    expect(named.preview?.items?.map((x) => x.split(' · ')[0])).toEqual(['MARTIN Jeanne', 'LEROY Luc']);
    await call(actions, 'confirm_list_members', { whole_page: true, except: ['Paul Dupont'] });
    expect(page.calls).toEqual([['confirm', [11, 14]], ['confirm', [11]]]);
    expect((await call(actions, 'confirm_list_members', { people: ['Dupont'] })).error).toMatch(/several people/);
    expect((await call(actions, 'confirm_list_members', {})).error).toMatch(/nobody to confirm/);
    expect((await call(actions, 'confirm_list_members', { people: ['Martin'] }, false)).status).toBe('denied');
    expect(page.calls).toHaveLength(2);
  });

  it('declares a departure on a date, never without one', async () => {
    const page = confirmListDeps();
    const { actions } = buildConfirmListSection(page.deps());
    const record = await call(actions, 'declare_list_departure', { person: 'Paul Dupont', date: '2026-08' });
    expect(record.preview?.changes).toMatchObject([{ before: '', after: '2026-08' }]);
    expect(page.calls).toEqual([['depart', 12, '2026-08']]);
    expect((await call(actions, 'declare_list_departure', { person: 'Martin' })).error).toMatch(/invalid_arguments/);
    expect((await call(actions, 'declare_list_departure', { person: 'Martin', date: 'bientôt' })).error).toMatch(/not a date/);
    expect((await call(buildConfirmListSection(confirmListDeps({ busy: true }).deps()).actions, 'declare_list_departure', { person: 'Martin', date: '2026' })).error).toMatch(/in progress/);
  });
});

describe('« Complete » an indicator section', () => {
  it('confirms a group of proposals, minus the exceptions', async () => {
    const page = qualityCampaignDeps();
    const { actions } = buildQualityCampaignSection(page.deps());
    const record = await call(actions, 'confirm_proposed_values', { group: 'tenured', except: ['Rosa Garcia'] });
    expect(record.preview).toMatchObject({ items: [expect.stringMatching(/^NGUYEN Linh → /)], note: 'group tenured' });
    expect(page.calls).toEqual([['group', 'tenured', [21]]]);
    expect((await call(actions, 'confirm_proposed_values', { group: 'tenured', people: ['Fabre'] })).error).toMatch(/not in the group/);
  });

  it('confirms a large group 50 at a time', async () => {
    const items = Array.from({ length: 70 }, (_, i) => ({ membershipId: i + 1, personId: `G-${i}`, name: `PERSON ${i}`, value: 'stat_mmb' }));
    const page = qualityCampaignDeps('membership_type', { proposals: [{ group: 'phd_student', value: 'stat_mmb', count: 70, items }] });
    const record = await call(buildQualityCampaignSection(page.deps()).actions, 'confirm_proposed_values', { group: 'phd_student' });
    expect(record.preview?.items).toHaveLength(50);
    expect(record.preview?.note).toMatch(/20 more/);
    expect(record.output).toEqual({ confirmed: 50, left_in_group: 20 });
  });

  it('writes the values given or « unknown », and refuses a wrong one', async () => {
    const type = qualityCampaignDeps();
    await call(buildQualityCampaignSection(type.deps()).actions, 'complete_missing_values', { entries: [{ person: 'Fabre', value: 'associate' }] });
    expect(type.calls).toEqual([['complete', [[23, { membershipType: 'assoc_mmb' }]]]]);

    const team = qualityCampaignDeps('team');
    const { actions } = buildQualityCampaignSection(team.deps());
    expect(actions.map((a) => a.name)).toEqual(['list_missing_values', 'complete_missing_values']);
    await call(actions, 'complete_missing_values', { entries: [{ person: 'Emma Fabre', value: 'taln' }, { person: 'Garcia', unknown: true }] });
    expect(team.calls).toEqual([['complete', [[23, { team: 'TALN' }], [22, { unknown: ['team'] }]]]]);
    expect((await call(actions, 'complete_missing_values', { entries: [{ person: 'Fabre', value: 'IPI' }] })).error).toMatch(/no team « IPI »/);
    expect((await call(actions, 'complete_missing_values', { entries: [{ person: 'Fabre' }] })).error).toMatch(/either a value or unknown/);

    const date = buildQualityCampaignSection(qualityCampaignDeps('arrival_date').deps()).actions;
    expect((await call(date, 'complete_missing_values', { entries: [{ person: 'Fabre', value: '2025' }] })).error).toMatch(/precise enough/);
    expect((await call(date, 'complete_missing_values', { entries: [{ person: 'Fabre', value: '2025-09' }] })).status).toBe('done');
  });
});
