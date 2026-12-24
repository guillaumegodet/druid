/**
 * @file rightsAgent.ts
 * @description « Access rights » (Administration) as seen by the assistant (lib/pageAgent.ts): its sub-tabs, and the
 * correspondents of the labs (« Lab follow-up »): list them, name one after approval, prepare a withdrawal. The
 * logins and the e-mails never go to the model: a person is found by name, their login is read in the directory.
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import type { FollowableLab, FollowerRole, LabFollowerRow } from '../../lib/labFollowers';
import type { Researcher } from '../../types';
import { findByName, researcherLabel } from '../../lib/globalPageActions';
import { pageAction, type PageSection } from '../../lib/pageAgent';
import { tabAction } from '../../lib/pageKits/listActions';
import { resolveOne } from '../../lib/pageKits/values';

export type RightsTab = 'users' | 'groups' | 'roles' | 'followUp';

export interface RightsSectionDeps {
  tab: RightsTab;
  tabs: { key: RightsTab; label: string }[];
  setTab: (tab: RightsTab) => void;
  /** People with a right recognised by Druid, once read. */
  users: number | null;
}

export function buildRightsSection(deps: RightsSectionDeps): PageSection {
  const tabs = tabAction({
    name: 'set_rights_tab', label: t`Change tab`, what: 'the access rights', tabs: deps.tabs, current: () => deps.tab, open: deps.setTab,
  });
  return {
    id: 'rights',
    getContext: () => ({
      tab: deps.tab, ...(deps.users === null ? {} : { people_with_a_right: deps.users }),
      note: 'Rights are given in Keycloak, not in Druid. Only the correspondents of the labs (followUp tab) are named here.',
    }),
    actions: tabs ? [tabs] : [],
  };
}

export interface LabFollowersSectionDeps {
  followers: LabFollowerRow[];
  labs: FollowableLab[];
  /** Acronyms of the labs with staff and no correspondent. */
  withoutFollower: string[];
  researchers: Researcher[];
  roles: { key: FollowerRole; label: string }[];
  view: 'labs' | 'people';
  onlyUnfollowed: boolean;
  show: (view: 'labs' | 'people', onlyUnfollowed: boolean) => void;
  /** Throws on failure. */
  add: (naming: { username: string; structureId: number; role: FollowerRole }) => Promise<void>;
  /** Opens the confirmation window of the withdrawal. */
  confirmRemove: (follower: LabFollowerRow) => void;
}

const MAX_ROWS = 40;
const LOGIN = /^[a-z0-9][a-z0-9._-]*$/i;

export function buildLabFollowersSection(deps: LabFollowersSectionDeps): PageSection {
  const labOf = (name: string) => {
    const acronym = resolveOne(deps.labs.map((l) => l.lab), name, 'lab');
    return deps.labs.find((l) => l.lab === acronym)!;
  };
  const roleLabel = (key: FollowerRole) => deps.roles.find((r) => r.key === key)?.label ?? key;
  /** Name shown to the model: never the login. */
  const nameOf = (f: LabFollowerRow) => f.personName ?? '(login without a directory record)';
  const followersNamed = (person: string) => {
    const byLogin = deps.followers.filter((f) => f.username.toLowerCase() === person.trim().toLowerCase());
    return byLogin.length ? byLogin : findByName(deps.followers.filter((f) => f.personName), person, (f) => [f.personName!]);
  };
  /** A person of the directory by login or by name, else the login the user wrote. */
  const accountOf = (person: string): { username: string; label: string } => {
    const login = person.trim().toLowerCase();
    const known = deps.researchers.find((r) => r.uid?.toLowerCase() === login);
    const found = known ? [known] : findByName(deps.researchers, person, (r) => {
      const [a, b] = [`${r.firstName} ${r.lastName}`, `${r.lastName} ${r.firstName}`];
      return [a, b, researcherLabel(r)];
    });
    if (found.length > 1) throw new Error(`several people match « ${person} »: ${found.slice(0, 8).map(researcherLabel).join(', ')} — ask which one`);
    if (found.length === 1) {
      if (!found[0].uid) throw new Error(`${researcherLabel(found[0])} has no directory login: ask the user for it`);
      return { username: found[0].uid, label: researcherLabel(found[0]) };
    }
    if (!LOGIN.test(login)) throw new Error(`nobody matches « ${person} » in the directory: ask the user for the login`);
    return { username: login, label: login };
  };
  const roleParam = z.enum(['management', 'identifiers']).describe('management: arrivals, departures and records of the lab; identifiers: researcher identifiers and alignment');
  const naming = ({ person, lab, role }: { person: string; lab: string; role: FollowerRole }) => {
    const account = accountOf(person);
    const target = labOf(lab);
    if (target.followers[role].some((u) => u.toLowerCase() === account.username.toLowerCase())) throw new Error(`already correspondent of ${target.lab} for this role`);
    return { account, target, role };
  };
  return {
    id: 'lab_followers',
    getContext: () => ({
      view: deps.view === 'labs' ? 'by_lab' : 'by_person',
      only_labs_without_correspondent: deps.onlyUnfollowed,
      correspondents: new Set(deps.followers.map((f) => f.username)).size,
      labs_without_correspondent: { total: deps.withoutFollower.length, labs: deps.withoutFollower.slice(0, MAX_ROWS) },
    }),
    actions: [
      pageAction({
        name: 'show_lab_followers',
        label: t`Show the correspondents`,
        description: 'Changes the view of the correspondents: by lab (all of them, or only those without one) or by person.',
        kind: 'read',
        params: z.object({ view: z.enum(['by_lab', 'by_person']), only_without_correspondent: z.boolean().optional() }),
        run: ({ view, only_without_correspondent }) => {
          const before = [deps.view, deps.onlyUnfollowed] as const;
          deps.show(view === 'by_lab' ? 'labs' : 'people', view === 'by_lab' && !!only_without_correspondent);
          return { output: { view }, change: t`view of the correspondents changed`, undo: () => deps.show(...before) };
        },
      }),
      pageAction({
        name: 'list_lab_followers',
        label: t`List the correspondents`,
        description: `Returns who follows a lab, or which labs a person follows, with the role (${MAX_ROWS} at most).`,
        kind: 'read',
        params: z.object({ lab: z.string().max(100).optional(), person: z.string().max(120).optional() }),
        run: ({ lab, person }) => {
          const id = lab ? labOf(lab).structureId : null;
          const found = (person ? followersNamed(person) : deps.followers).filter((f) => id === null || f.structureId === id);
          return { output: { total: found.length, correspondents: found.slice(0, MAX_ROWS).map((f) => ({ person: nameOf(f), lab: f.lab, role: f.role })) } };
        },
      }),
      pageAction({
        name: 'add_lab_follower',
        label: t`Name a correspondent`,
        description: 'Names the correspondent of a lab, who then sees the lab in « My follow-up » from their next login. When the user does not say the role, ask.',
        kind: 'write',
        params: z.object({ person: z.string().min(2).max(120).describe('Name of a person of the directory (add the lab for homonyms), or the login the user gave'), lab: z.string().min(1).max(100), role: roleParam }),
        check: (args) => { naming(args); },
        preview: (args) => {
          const { account, target, role } = naming(args);
          return {
            items: [account.label === account.username ? account.username : `${account.label} — ${account.username}`],
            note: t`Correspondent of ${target.lab}: ${roleLabel(role)}`,
          };
        },
        run: async (args) => {
          const { account, target, role } = naming(args);
          await deps.add({ username: account.username, structureId: target.structureId, role });
          return { output: { named: account.label, lab: target.lab, role } };
        },
      }),
      pageAction({
        name: 'prepare_remove_lab_follower',
        label: t`Prepare the withdrawal of a correspondent`,
        description: 'Asks the user to confirm the withdrawal of a correspondent from a lab.',
        kind: 'prepare',
        params: z.object({ person: z.string().min(2).max(120), lab: z.string().min(1).max(100), role: roleParam.optional() }),
        run: ({ person, lab, role }) => {
          const target = labOf(lab);
          const found = followersNamed(person).filter((f) => f.structureId === target.structureId && (!role || f.role === role));
          if (!found.length) throw new Error(`no correspondent « ${person} » on ${target.lab}`);
          if (found.length > 1) throw new Error(`several matches on ${target.lab}: ${found.map((f) => `${nameOf(f)} (${f.role})`).join(', ')} — ask which one, with the role`);
          deps.confirmRemove(found[0]);
          return { output: { confirming: nameOf(found[0]), lab: target.lab, role: found[0].role } };
        },
      }),
    ],
  };
}
