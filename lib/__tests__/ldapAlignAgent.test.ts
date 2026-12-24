import { describe, expect, it } from 'vitest';
import { buildLdapAlignAgent, buildLdapMovesSection } from '../../components/researchers/ldapAlignAgent';
import { runToolCall, type PageAction } from '../pageAgent';
import { ldapAlignDeps, ldapMovesDeps } from './fixtures/pageAgents';

const call = (actions: PageAction[], name: string, args: unknown, approve = true) =>
  runToolCall({ id: 'c', name, arguments: JSON.stringify(args) }, { actions, approve: async () => approve });

describe('LDAP alignment agent', () => {
  it('offers the actions of both tabs and keeps emails, birth dates and staff numbers from the model', () => {
    const agent = buildLdapAlignAgent(ldapAlignDeps().deps());
    expect(agent.actions.map((a) => a.name)).toEqual([
      'set_ldap_alignment_mode', 'list_ldap_candidates', 'link_ldap_records', 'prepare_ldap_merge', 'run_ldap_candidate_search',
      'list_ldap_updates', 'apply_ldap_updates', 'run_ldap_sync',
    ]);
    const search = JSON.stringify(agent.getContext());
    expect(agent.getContext()).toMatchObject({ tab: 'search', without_uid: { by_email: 2, by_name: 1, duplicates: 2, homonyms: 1 }, to_update: 3, orphans: 1 });
    expect(search).not.toMatch(/example\.org|1980/);
    const verify = JSON.stringify(buildLdapAlignAgent(ldapAlignDeps('verify').deps()).getContext());
    expect(verify).toContain('"personal_value":true');
    expect(verify).not.toMatch(/1975|12345|67890/);
  });

  it('lists the candidates by kind and the updates by field, on their tab', async () => {
    const page = ldapAlignDeps('verify');
    const agent = buildLdapAlignAgent(page.deps());
    const dup = await call(agent.actions, 'list_ldap_candidates', { kind: 'duplicates' });
    expect(dup.output).toMatchObject({ records: 2, single_candidate: [{ record_id: 'G-103', uid_already_on: 'LEROY Anne (IMN)' }, { record_id: 'G-104' }], homonyms: [] });
    expect(page.state.mode).toBe('search');
    const grade = await call(buildLdapAlignAgent(page.deps()).actions, 'list_ldap_updates', { field: 'grade' });
    expect(grade.output).toMatchObject({ to_update: 1, records: [{ record_id: 'G-201', changes: [{ field: 'Grade', before: 'MCF', after: 'PR' }, { field: 'Date naissance', personal_value: true }] }] });
    expect(page.state.mode).toBe('verify');
  });

  it('links the email matches and a chosen homonym, and refuses a duplicate or a wrong uid', async () => {
    const page = ldapAlignDeps();
    const agent = buildLdapAlignAgent(page.deps());
    const record = await call(agent.actions, 'link_ldap_records', { all_email_matches: true, items: [{ record: 'Claire Bernard', uid: 'bernard-c' }] });
    expect(record.preview?.items).toEqual(['MARTIN Jeanne (LS2N) → martin-j (Jeanne Martin)', 'SIMON Hugo (IMN) → simon-h (Hugo Simon)', 'BERNARD Claire (LS2N) → bernard-c (Claire Bernard)']);
    expect(record.preview?.note).toMatch(/1 matched by name/);
    expect(page.calls).toEqual([['link', [[101, 'martin-j'], [106, 'simon-h'], [105, 'bernard-c']]]]);
    expect((await call(agent.actions, 'link_ldap_records', { items: [{ record: 'Durand', uid: 'durand-x' }] })).error).toMatch(/is durand-p/);
    expect((await call(agent.actions, 'link_ldap_records', { items: [{ record: 'G-103', uid: 'leroy-a' }] })).error).toMatch(/prepare_ldap_merge/);
    expect((await call(agent.actions, 'link_ldap_records', { items: [{ record: 'Luc Petit', uid: 'petit-l' }] })).error).toMatch(/LS2N.*membership/);
    expect((await call(agent.actions, 'link_ldap_records', { items: [{ record: 'Martin', uid: 'martin-j' }] }, false)).status).toBe('denied');
    expect(page.calls).toHaveLength(1);
  });

  it('opens the merge of a duplicate of the same lab only', async () => {
    const page = ldapAlignDeps();
    const agent = buildLdapAlignAgent(page.deps());
    await call(agent.actions, 'prepare_ldap_merge', { record: 'Anne Leroy' });
    expect(page.calls).toEqual([['merge', [103, 203]]]);
    expect((await call(agent.actions, 'prepare_ldap_merge', { record: 'Petit' })).error).toMatch(/another lab/);
  });

  it('applies the updates without the staff number conflicts unless named, and runs the two searches', async () => {
    const page = ldapAlignDeps('verify');
    const agent = buildLdapAlignAgent(page.deps());
    await call(agent.actions, 'apply_ldap_updates', { all: true });
    const roux = await call(agent.actions, 'apply_ldap_updates', { records: ['Roux'] });
    expect(roux.preview?.note).toMatch(/ROUX Marc/);
    await call(agent.actions, 'run_ldap_sync', {});
    await call(agent.actions, 'run_ldap_candidate_search', {});
    expect(page.calls).toEqual([['update', ['G-201', 'G-202']], ['update', ['G-203']], ['sync'], ['candidates']]);
    expect(page.state.mode).toBe('search');
  });

  it('refuses while a run is going on and hides what the instance cannot do', async () => {
    const agent = buildLdapAlignAgent(ldapAlignDeps('verify', { syncRunning: true, candidatesRunning: true, setMode: undefined, runSync: undefined, link: undefined }).deps());
    const names = agent.actions.map((a) => a.name);
    expect(names).not.toContain('set_ldap_alignment_mode');
    expect(names).not.toContain('run_ldap_sync');
    expect(names).not.toContain('link_ldap_records');
    expect((await call(agent.actions, 'apply_ldap_updates', { all: true })).error).toMatch(/sync is running/);
    expect((await call(agent.actions, 'run_ldap_candidate_search', {})).error).toMatch(/already running/);
  });
});

describe('LDAP arrivals and departures section', () => {
  it('filters by date, list and categories', async () => {
    const moves = ldapMovesDeps();
    const section = buildLdapMovesSection(moves.deps());
    const record = await call(section.actions, 'filter_ldap_moves', { since: '2026-10-01', view: 'departures' });
    expect(record.output).toMatchObject({ since: '2026-10-01', departures: 1, first_rows: [{ person: 'GIRARD Thomas', account: 'locked', since: '2026-11-30', labs: ['LS2N'] }] });
    await call(buildLdapMovesSection(moves.deps()).actions, 'filter_ldap_moves', { view: 'arrivals', categories: ['titulaire'] });
    expect(moves.state.filters).toMatchObject({ since: '2026-10-01', view: 'arrivals', hidden: ['CONTRACTUEL', 'BIATSS'] });
    expect(JSON.stringify(buildLdapMovesSection(moves.deps()).getContext?.())).not.toContain('example.org');
    expect((await call(section.actions, 'filter_ldap_moves', { since: '2027-05-01' })).error).toMatch(/future/);
  });

  it('marks departures and attaches an arrival after approval, or opens its creation form', async () => {
    const moves = ldapMovesDeps();
    const section = buildLdapMovesSection(moves.deps());
    await call(section.actions, 'mark_ldap_departed', { people: ['Thomas Girard'] });
    const attach = await call(section.actions, 'attach_ldap_arrival', { arrival: 'Linh Nguyen', membership_type: 'statutory', team: 'duke' });
    expect(attach.preview?.changes).toContainEqual({ field: 'Arrival date', before: '', after: '2026-12-01' });
    expect((await call(section.actions, 'attach_ldap_arrival', { arrival: 'Nguyen', membership_type: 'statutory' })).error).toMatch(/teams of LS2N: DUKe, TALN/);
    expect((await call(section.actions, 'attach_ldap_arrival', { arrival: 'Emma Fabre', membership_type: 'statutory' })).error).toMatch(/arrival_date/);
    await call(section.actions, 'attach_ldap_arrival', { arrival: 'fabre-e', membership_type: 'statutory', unknown: ['arrival_date'] });
    expect((await call(section.actions, 'attach_ldap_arrival', { arrival: 'Rosa Garcia' })).error).toMatch(/create the record/);
    await call(section.actions, 'create_record_from_ldap', { arrival: 'Rosa Garcia' });
    expect(moves.calls).toEqual([
      ['departed', 'girard-t'],
      ['attach', 'nguyen-l', 'LS2N', { membershipType: 'stat_mmb', arrivalDate: '2026-12-01', team: 'DUKe' }],
      ['attach', 'fabre-e', 'IMN', { membershipType: 'stat_mmb', unknown: ['arrival_date'] }],
      ['create', 'garcia-r'],
    ]);
  });
});
