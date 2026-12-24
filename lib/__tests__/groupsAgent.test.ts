import { describe, expect, it } from 'vitest';
import { buildAuthorSearchSection, buildGroupDashboardSection, buildGroupsAgent } from '../../components/groups/groupsAgent';
import { runToolCall, type PageAction } from '../pageAgent';
import { authorSearchDeps, groupDashboardDeps, groupPeople, groupsDeps } from './fixtures/reportsAndGroups';

const call = (x: { actions: PageAction[] }, name: string, args: unknown, approve = true) =>
  runToolCall({ id: 'c', name, arguments: JSON.stringify(args) }, { actions: x.actions, approve: async () => approve });

describe('groups', () => {
  it('adds the people named after approval only, homonyms told apart by their lab', async () => {
    const d = groupsDeps();
    const agent = buildGroupsAgent(d);
    expect((await call(agent, 'add_group_members', { group: 'pcm', people: ['Luc Petit'] })).error).toMatch(/several people match/);
    await call(agent, 'add_group_members', { group: 'pcm', people: ['Luc Petit (IMN)'] }, false);
    expect(d.saveGroups).not.toHaveBeenCalled();
    const done = await call(agent, 'add_group_members', { group: 'pcm', people: ['Luc Petit (IMN)', 'Emma Fabre', 'Jeanne Martin'] });
    expect(done.output).toEqual({ group: 'PCM', added: 2 });
    expect(d.saveGroups).toHaveBeenCalledWith([
      { id: groupPeople[3].id, groups: ['PCM'] }, { id: groupPeople[0].id, groups: ['Conseil scientifique', 'PCM'] },
    ]);
  });

  it('removes a member of the group only', async () => {
    const d = groupsDeps();
    const agent = buildGroupsAgent(d);
    expect((await call(agent, 'remove_group_members', { group: 'PCM', people: ['Jeanne Martin'] })).error).toMatch(/in the group PCM/);
    await call(agent, 'remove_group_members', { group: 'Conseil scientifique', people: ['Jeanne Martin'] });
    expect(d.saveGroups).toHaveBeenCalledWith([{ id: groupPeople[0].id, groups: [] }]);
  });

  it('creates a group with members, or a draft without', async () => {
    const d = groupsDeps();
    const agent = buildGroupsAgent(d);
    expect((await call(agent, 'create_group', { name: 'conseil  SCIENTIFIQUE' })).error).toMatch(/already exists/);
    expect((await call(agent, 'create_group', { name: 'Vague E' })).output).toMatchObject({ saved: false });
    expect(d.addDraft).toHaveBeenCalledWith('Vague E');
    expect((await call(agent, 'create_group', { name: 'Vague F', people: ['Emma Fabre'] })).output).toMatchObject({ members: 1, saved: true });
    expect(d.saveGroups).toHaveBeenCalledWith([{ id: groupPeople[4].id, groups: ['PCM', 'Vague F'] }]);
  });

  it('only prepares a deletion, and reports a failed save', async () => {
    const d = groupsDeps({ saveGroups: async () => { throw new Error('refused'); } });
    const agent = buildGroupsAgent(d);
    await call(agent, 'prepare_delete_group', { group: 'PCM' });
    expect(d.confirmDelete).toHaveBeenCalledWith('PCM');
    expect(await call(agent, 'add_group_members', { group: 'PCM', people: ['Jeanne Martin'] })).toMatchObject({ status: 'error', error: 'refused' });
  });

  it('gives no email address to the model', async () => {
    const agent = buildGroupsAgent(groupsDeps());
    const opened = await call(agent, 'open_group', { group: 'Conseil scientifique' });
    expect(opened.output).toMatchObject({ members: 2, to_identify: ['Paul Dupont (IMN)'] });
    expect(JSON.stringify([agent.getContext(), opened.output])).not.toContain('@');
  });
});

describe('dashboard of a group', () => {
  it('builds after approval, with the members left out', async () => {
    const d = groupDashboardDeps();
    const section = buildGroupDashboardSection(d);
    const build = section.actions.find((a) => a.name === 'build_group_dashboard')!;
    expect(await build.preview!({ from: 2018 })).toEqual({ cost: 'Members harvested: 1, publications 2018–2026', note: 'Left out, without ORCID or OpenAlex profile: 1' });
    expect((await call(section, 'build_group_dashboard', { from: 2026, to: 2020 })).status).toBe('error');
    await call(section, 'build_group_dashboard', { from: 2018 });
    expect(d.build).toHaveBeenCalledWith(2018, 2026);
    expect(buildGroupDashboardSection(groupDashboardDeps({ running: true })).actions.map((a) => a.name)).toEqual(['build_group_dashboard']);
  });

  it('associates a profile of the list only', async () => {
    const d = authorSearchDeps();
    const section = buildAuthorSearchSection(d);
    expect((await call(section, 'choose_author_profile', { profile: 'A999' })).status).toBe('error');
    await call(section, 'choose_author_profile', { profile: 'a5001' });
    expect(d.choose).toHaveBeenCalledWith(d.candidates![0]);
  });
});
