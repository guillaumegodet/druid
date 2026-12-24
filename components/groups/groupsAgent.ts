/**
 * @file groupsAgent.ts
 * @description « Functional groups » as seen by the assistant (lib/pageAgent.ts): search and open a group, create one,
 * add or remove members after approval; on the open group, its dashboard (build, open); in the « Identify the author »
 * window, the OpenAlex profile of a member without ORCID. Deleting a group or its dashboard only opens the confirmation
 * window of the screen.
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import type { Researcher } from '../../types';
import { pageAction, type PageAgent, type PageSection } from '../../lib/pageAgent';
import { findByName, normalizeName, researcherLabel, resolveNames } from '../../lib/globalPageActions';
import { isHarvestable, type AuthorCandidate } from './groupDashboardApi';

/** Most people added or removed in one approval, and most members given to the model. */
const MAX_PEOPLE = 50;
const MAX_GROUPS = 40;

export interface GroupsAgentDeps {
  groups: string[];
  /** Created in this session, without a member yet: not saved. */
  drafts: string[];
  researchers: Researcher[];
  search: string;
  setSearch: (text: string) => void;
  /** Group unfolded in the list, if any. */
  open: string | null;
  setOpen: (group: string | null) => void;
  /** Adds an empty group to the list (kept only once it has a member). */
  addDraft: (group: string) => void;
  /** Saves the groups of people, audited as the assistant's; throws on failure. */
  saveGroups: (updates: { id: string; groups: string[] }[]) => Promise<void>;
  /** Opens the confirmation window of the deletion. */
  confirmDelete: (group: string) => void;
  /** Opens the « Identify the author » window. */
  identify: (member: Researcher) => void;
}

const labOf = (r: Researcher) => r.affiliations.find((a) => a.isPrimary)?.structureName || r.affiliations[0]?.structureName || '';

/** The people named by the model, each one exactly; the lab may be added to tell homonyms apart. */
function peopleNamed(people: Researcher[], wanted: string[], where: string): Researcher[] {
  const found = wanted.map((name) => {
    const matches = findByName(people, name, (r) => {
      const [a, b, lab] = [`${r.firstName} ${r.lastName}`, `${r.lastName} ${r.firstName}`, labOf(r)];
      return lab ? [a, b, `${a} ${lab}`, `${b} ${lab}`] : [a, b];
    });
    if (matches.length === 1) return matches[0];
    throw new Error(matches.length
      ? `several people match « ${name} »: ${matches.slice(0, 8).map(researcherLabel).join(', ')} — ask which one, then give the name with the lab`
      : `nobody matches « ${name} » ${where}`);
  });
  return [...new Set(found)];
}

export function buildGroupsAgent(deps: GroupsAgentDeps): PageAgent {
  const membersOf = (group: string) => deps.researchers.filter((r) => r.groups.includes(group));
  const groupNamed = (name: string) => resolveNames(deps.groups, [name], 'groups')[0];
  const groupParam = z.string().min(1).max(100).describe('Name of a group of the list');
  const peopleParam = z.array(z.string().min(2).max(120)).min(1).max(MAX_PEOPLE).describe('Names; add the lab for homonyms: « Jeanne Martin (LS2N) »');
  const show = (group: string) => { if (deps.search) deps.setSearch(''); deps.setOpen(group); };
  const toAdd = (group: string, names: string[]) => {
    const people = peopleNamed(deps.researchers, names, 'in the staff list');
    return { people: people.filter((r) => !r.groups.includes(group)), already: people.filter((r) => r.groups.includes(group)) };
  };
  const newName = (name: string) => {
    const clash = deps.groups.find((g) => normalizeName(g) === normalizeName(name));
    if (clash) throw new Error(`the group « ${clash} » already exists: add members to it instead`);
    return name;
  };

  return {
    id: 'groups',
    title: t`Functional groups`,
    getContext: () => ({
      groups_total: deps.groups.length,
      groups: deps.groups.slice(0, MAX_GROUPS).map((g) => ({ name: g, members: membersOf(g).length, ...(deps.drafts.includes(g) ? { draft: true } : {}) })),
      ...(deps.search ? { search: deps.search } : {}),
      open_group: deps.open,
    }),
    suggestions: [t`Which groups have no member?`, t`Create a group with the people I name`],
    actions: [
      pageAction({
        name: 'search_groups',
        label: t`Search for a group`,
        description: 'Filters the list of groups by name; an empty text shows them all.',
        kind: 'read',
        params: z.object({ text: z.string().max(100) }),
        run: ({ text }) => {
          const before = deps.search;
          deps.setSearch(text);
          const found = deps.groups.filter((g) => g.toLowerCase().includes(text.toLowerCase()));
          return { output: { found: found.slice(0, MAX_GROUPS), total: found.length }, change: t`groups filtered`, undo: () => deps.setSearch(before) };
        },
      }),
      pageAction({
        name: 'open_group',
        label: t`Open a group`,
        description: `Unfolds a group and returns its members (${MAX_PEOPLE} at most), with those whose publications can be ` +
          'harvested (ORCID or OpenAlex profile known). Needed before acting on the dashboard of the group.',
        kind: 'read',
        params: z.object({ group: groupParam }),
        run: ({ group }) => {
          const name = groupNamed(group);
          const before = deps.open;
          show(name);
          const members = membersOf(name);
          return {
            output: {
              group: name, members: members.length,
              people: members.slice(0, MAX_PEOPLE).map(researcherLabel),
              to_identify: members.filter((r) => !isHarvestable(r)).slice(0, MAX_PEOPLE).map(researcherLabel),
            },
            change: t`group ${name} opened`,
            undo: () => deps.setOpen(before),
          };
        },
      }),
      pageAction({
        name: 'create_group',
        label: t`Create a group`,
        description: 'Creates a group with its first members. Without members, the group is only a draft of the list, lost when the page is left.',
        kind: 'write',
        params: z.object({ name: z.string().trim().min(1).max(100), people: peopleParam.optional() }),
        check: ({ name, people }) => { newName(name); if (people) toAdd(name, people); },
        preview: ({ name, people }) => ({
          ...(people ? { items: toAdd(name, people).people.map(researcherLabel) } : {}),
          note: people ? t`New group « ${name} »` : t`New group « ${name} », kept once it has a member`,
        }),
        run: async ({ name, people }) => {
          const group = newName(name);
          const added = people ? toAdd(group, people).people : [];
          if (added.length) await deps.saveGroups(added.map((r) => ({ id: r.id, groups: [...r.groups, group] })));
          else deps.addDraft(group);
          show(group);
          return { output: { created: group, members: added.length, saved: added.length > 0 } };
        },
      }),
      pageAction({
        name: 'add_group_members',
        label: t`Add members to a group`,
        description: `Adds people of the staff list to a group (${MAX_PEOPLE} at most).`,
        kind: 'write',
        params: z.object({ group: groupParam, people: peopleParam }),
        check: ({ group, people }) => {
          if (!toAdd(groupNamed(group), people).people.length) throw new Error('all these people are already in the group');
        },
        preview: ({ group, people }) => {
          const name = groupNamed(group);
          const { people: added, already } = toAdd(name, people);
          return { items: added.map(researcherLabel), note: t`Group « ${name} »` + (already.length ? ` · ${t`already in it: ${already.length}`}` : '') };
        },
        run: async ({ group, people }) => {
          const name = groupNamed(group);
          const { people: added } = toAdd(name, people);
          await deps.saveGroups(added.map((r) => ({ id: r.id, groups: [...r.groups, name] })));
          show(name);
          return { output: { group: name, added: added.length } };
        },
      }),
      pageAction({
        name: 'remove_group_members',
        label: t`Remove members from a group`,
        description: 'Removes people from a group; their records stay. A group without a member disappears.',
        kind: 'write',
        params: z.object({ group: groupParam, people: peopleParam }),
        check: ({ group, people }) => { const g = groupNamed(group); peopleNamed(membersOf(g), people, `in the group ${g}`); },
        preview: ({ group, people }) => {
          const name = groupNamed(group);
          const removed = peopleNamed(membersOf(name), people, `in the group ${name}`);
          const last = removed.length === membersOf(name).length;
          return { items: removed.map(researcherLabel), note: last ? t`Group « ${name} »: no member left, it will disappear` : t`Group « ${name} »` };
        },
        run: async ({ group, people }) => {
          const name = groupNamed(group);
          const removed = peopleNamed(membersOf(name), people, `in the group ${name}`);
          await deps.saveGroups(removed.map((r) => ({ id: r.id, groups: r.groups.filter((g) => g !== name) })));
          return { output: { group: name, removed: removed.length } };
        },
      }),
      pageAction({
        name: 'open_author_search',
        label: t`Identify an OpenAlex author`,
        description: 'Opens the window that looks for the OpenAlex profile of a member without ORCID or profile; the profile is then chosen there.',
        kind: 'read',
        params: z.object({ group: groupParam, person: z.string().min(2).max(120) }),
        run: ({ group, person }) => {
          const name = groupNamed(group);
          const [member] = peopleNamed(membersOf(name), [person], `in the group ${name}`);
          if (isHarvestable(member)) throw new Error(`${researcherLabel(member)} already has an ORCID or an OpenAlex profile`);
          show(name);
          deps.identify(member);
          return { output: { opened: 'author_search', person: researcherLabel(member) } };
        },
      }),
      pageAction({
        name: 'prepare_delete_group',
        label: t`Prepare the deletion of a group`,
        description: 'Asks the user to confirm the deletion of a group (its members lose the group, their records stay).',
        kind: 'prepare',
        params: z.object({ group: groupParam }),
        run: ({ group }) => {
          const name = groupNamed(group);
          deps.confirmDelete(name);
          return { output: { confirming: name, members: membersOf(name).length } };
        },
      }),
    ],
  };
}

export interface GroupDashboardSectionDeps {
  group: string;
  members: Researcher[];
  hasDashboard: boolean;
  running: boolean;
  lastBuild: string | null;
  /** Last line of the log, or the failure of the last run. */
  message: string | null;
  years: { from: number; to: number };
  maxYear: number;
  /** Starts the build; throws when it does not start. */
  build: (from: number, to: number) => Promise<void>;
  openDashboard: () => void;
  confirmDelete: () => void;
}

/** Dashboard of the open group. */
export function buildGroupDashboardSection(deps: GroupDashboardSectionDeps): PageSection {
  const harvestable = deps.members.filter(isHarvestable).length;
  const period = ({ from, to }: { from?: number; to?: number }) => {
    const years = { from: from ?? deps.years.from, to: to ?? deps.years.to };
    if (years.from > years.to) throw new Error('the first year is after the last one');
    return years;
  };
  const actions = [
    pageAction({
      name: 'build_group_dashboard',
      label: t`Build the dashboard of the group`,
      description: 'Harvests the publications of the members of the open group and builds its dashboard, or builds it again. ' +
        'Its progress is in the summary of the screen (group_dashboard).',
      kind: 'job',
      params: z.object({
        from: z.number().int().min(1950).max(deps.maxYear).optional(),
        to: z.number().int().min(1950).max(deps.maxYear).optional(),
      }),
      check: (args) => {
        period(args);
        if (deps.running) throw new Error('a build is already running for this group');
        if (!harvestable) throw new Error('no member can be harvested: an ORCID or an OpenAlex profile is needed');
      },
      preview: (args) => {
        const { from, to } = period(args);
        const left = deps.members.length - harvestable;
        return {
          cost: t`Members harvested: ${harvestable}, publications ${from}–${to}`,
          ...(left ? { note: t`Left out, without ORCID or OpenAlex profile: ${left}` } : {}),
        };
      },
      run: async (args) => {
        const { from, to } = period(args);
        await deps.build(from, to);
        return { output: { started: true, from, to, members: harvestable } };
      },
    }),
  ];
  if (deps.hasDashboard && !deps.running) {
    actions.push(pageAction({
      name: 'open_group_dashboard',
      navigates: true,
      label: t`Open the dashboard of the group`,
      description: 'Opens the dashboard of the open group.',
      kind: 'read',
      params: z.object({}),
      run: () => { deps.openDashboard(); return { output: { opened: deps.group }, change: t`dashboard of ${deps.group}`, undo: () => window.history.back() }; },
    }), pageAction({
      name: 'prepare_delete_group_dashboard',
      label: t`Prepare the deletion of the dashboard`,
      description: 'Asks the user to confirm the deletion of the dashboard of the open group; the group stays.',
      kind: 'prepare',
      params: z.object({}),
      run: () => { deps.confirmDelete(); return { output: { confirming: deps.group } }; },
    }));
  }
  return {
    id: 'group_dashboard',
    getContext: () => ({
      group: deps.group, members: deps.members.length, harvestable, has_dashboard: deps.hasDashboard, running: deps.running,
      period: deps.years,
      ...(deps.lastBuild ? { last_build: deps.lastBuild } : {}),
      ...(deps.message ? { message: deps.message.slice(0, 200) } : {}),
    }),
    actions,
  };
}

export interface AuthorSearchSectionDeps {
  person: Researcher;
  candidates: AuthorCandidate[] | null;
  loading: boolean;
  /** Searches under another name; resolves to the profiles found, throws on failure. */
  search: (name: string) => Promise<AuthorCandidate[]>;
  /** Saves the profile on the record, audited as the assistant's, and closes the window; throws on failure. */
  choose: (candidate: AuthorCandidate) => Promise<void>;
}

const profile = (c: AuthorCandidate) => ({
  id: c.id, name: c.display_name, publications: c.works_count,
  other_names: c.alternatives.slice(0, 3), institutions: c.last_known_institutions.slice(0, 3),
});

/** « Identify the OpenAlex author » window. */
export function buildAuthorSearchSection(deps: AuthorSearchSectionDeps): PageSection {
  const candidateOf = (id: string) => {
    const found = deps.candidates?.find((c) => c.id.toLowerCase() === id.trim().toLowerCase());
    if (!found) throw new Error(`no profile ${id} in the list: ${(deps.candidates ?? []).map((c) => c.id).join(', ') || 'it is empty'}`);
    return found;
  };
  return {
    id: 'author_search',
    layer: 'dialog',
    getContext: () => ({
      person: researcherLabel(deps.person), loading: deps.loading, profiles: (deps.candidates ?? []).slice(0, 10).map(profile),
    }),
    actions: [
      pageAction({
        name: 'search_author_profiles',
        label: t`Search the OpenAlex profiles`,
        description: 'Searches the OpenAlex profiles of the person again, under another form of their name.',
        kind: 'read',
        params: z.object({ name: z.string().min(2).max(120) }),
        run: async ({ name }) => ({ output: { profiles: (await deps.search(name)).slice(0, 10).map(profile) } }),
      }),
      pageAction({
        name: 'choose_author_profile',
        label: t`Associate the OpenAlex profile`,
        description: 'Saves an OpenAlex profile of the list on the record of the person. When several profiles are plausible, ask the user which one.',
        kind: 'write',
        params: z.object({ profile: z.string().max(80).describe('id of a profile listed') }),
        check: ({ profile: id }) => { candidateOf(id); },
        preview: ({ profile: id }) => {
          const c = candidateOf(id);
          return {
            changes: [{ field: researcherLabel(deps.person), before: '—', after: `${c.display_name} (${c.id})` }],
            note: [t`${c.works_count} publications`, ...c.last_known_institutions.slice(0, 2)].join(' · '),
          };
        },
        run: async ({ profile: id }) => {
          const c = candidateOf(id);
          await deps.choose(c);
          return { output: { associated: c.id } };
        },
      }),
    ],
  };
}
