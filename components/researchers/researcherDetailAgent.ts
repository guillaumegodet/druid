/**
 * @file researcherDetailAgent.ts
 * @description The record of a researcher as seen by the assistant (lib/pageAgent.ts): a summary without contact
 * details, date of birth or FTE, and the actions that PREFILL the form — identifiers, employment, a membership. The
 * values go through the same readers as the imports (lib/identifierFormat.ts, lib/dates.ts); nothing is saved: the
 * person checks the form and clicks « Save ». ResearcherDetail connects it with usePageAgent().
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { flashHighlight, pageAction, type PageAction, type PageAgent } from '../../lib/pageAgent';
import { fillFormAction } from '../../lib/pageKits/formActions';
import { checkDateOrder, fuzzyDate, resolveOne } from '../../lib/pageKits/values';
import { halIdNumOf, halIdOf, idrefOf, isOrcidChecksumValid, orcidOf, scopusIdOf } from '../../lib/identifierFormat';
import type { Affiliation, MembershipType, Researcher } from '../../types';

type Identifiers = Researcher['identifiers'];
type Employment = Researcher['employment'];

export interface ResearcherDetailAgentDeps {
  /** The record as being edited (unsaved changes included). */
  researcher: Researcher;
  affiliations: Affiliation[];
  /** The record differs from the one loaded. */
  unsaved: boolean;
  isNew: boolean;
  setIdentifiers: (update: (prev: Identifiers) => Identifiers) => void;
  setEmployment: (update: (prev: Employment) => Employment) => void;
  setAffiliations: (update: (prev: Affiliation[]) => Affiliation[]) => void;
  /** Employing institutions offered by the form. */
  employerOptions: string[];
  /** Teams offered for a lab (those attached to it in the structures). */
  teamsFor: (lab: string) => string[];
}

const IDENTIFIERS = '[data-agent-target="researcher-identifiers"]';
const EMPLOYMENT = '[data-agent-target="researcher-employment"]';
const MEMBERSHIPS = '[data-agent-target="researcher-memberships"]';
const SAVE = '[data-agent-target="researcher-save"]';

const MEMBERSHIP: Record<string, MembershipType> = {
  statutory: 'stat_mmb', associate: 'assoc_mmb', secondary: 'second_mmb', visiting: 'visit_mmb',
};
const NOT_SAVED = 'Prefilled in the form, NOT saved: the user checks the form and clicks Save.';

/** An identifier read like the imports do (bare id or URL), else an error naming it. */
const identifier = (name: string, read: (raw: string) => string) => (raw: string) => {
  const value = read(raw);
  if (!value) throw new Error(`${name} « ${raw} » is not valid`);
  return value;
};

const teamsOf = (team: string): string[] => team.split('|').map((x) => x.trim()).filter(Boolean);

/** Summary of a membership for the model. */
const describeMembership = (a: Affiliation) => ({
  lab: a.structureName || null,
  teams: teamsOf(a.team || ''),
  type: Object.keys(MEMBERSHIP).find((k) => MEMBERSHIP[k] === a.membershipType) ?? null,
  start: a.startDate || null,
  end: a.endDate || null,
  primary: a.isPrimary,
});

export function buildResearcherDetailAgent(deps: ResearcherDetailAgentDeps): PageAgent {
  const r = deps.researcher;
  const ldapLocked = r.employment.ldapFields ?? [];

  const membershipParams = z.object({
    lab: z.string().max(100).optional().describe('Lab of the membership to change; the primary one when omitted'),
    teams: z.array(z.string().max(100)).max(5).optional().describe('Teams of this membership (replace the current ones)'),
    type: z.enum(['statutory', 'associate', 'secondary', 'visiting']).optional(),
    start: z.string().max(10).optional().describe('Arrival in the lab: YYYY, YYYY-MM or YYYY-MM-DD'),
    end: z.string().max(10).optional().describe('Departure from the lab: YYYY, YYYY-MM or YYYY-MM-DD'),
  });

  const actions: PageAction[] = [
    fillFormAction({
      name: 'fill_identifiers',
      label: t`Prefill identifiers`,
      description: 'Prefills identifiers of the record (bare id or URL), each checked like the imports do (ORCID check ' +
        'digit, IdRef, IdHAL, Scopus).',
      fields: [
        { arg: 'orcid', key: 'orcid', schema: z.string().max(60),
          read: identifier('ORCID', (raw) => { const v = orcidOf(raw); return v && isOrcidChecksumValid(v) ? v : ''; }) },
        { arg: 'idref', key: 'idref', schema: z.string().max(60), read: identifier('IdRef', idrefOf) },
        { arg: 'idhal', key: 'halId', schema: z.string().max(120).describe('Text IdHAL (« firstname-lastname »)'), read: identifier('IdHAL', halIdOf) },
        { arg: 'idhal_i', key: 'halIdNum', schema: z.string().max(20).describe('Numeric HAL person id'), read: identifier('IdHAL_i', halIdNumOf) },
        { arg: 'scopus', key: 'scopusId', schema: z.string().max(80).describe('Scopus Author ID'), read: identifier('Scopus', scopusIdOf) },
      ],
      current: () => ({ ...r.identifiers }),
      apply: (patch) => deps.setIdentifiers((prev) => ({ ...prev, ...patch })),
      changed: t`identifiers prefilled — not saved`,
      highlight: [IDENTIFIERS, SAVE],
    }),
    fillFormAction({
      name: 'set_employment',
      label: t`Prefill the employment`,
      description: 'Prefills the employment of the record: employer, start and end of the employment (not of the lab ' +
        'membership: a departure from the lab only is set with set_membership). Fields that come from LDAP cannot be ' +
        'changed.',
      fields: [
        { arg: 'employer', key: 'employer', schema: z.string().max(120).describe('Employing institution, among those of the form'),
          read: (raw: string) => resolveOne(deps.employerOptions, raw, 'employer') },
        { arg: 'start', key: 'startDate', schema: z.string().max(10).describe('Employment start: YYYY, YYYY-MM or YYYY-MM-DD'),
          read: (raw: string) => fuzzyDate(raw, 'employment start') },
        { arg: 'end', key: 'endDate', schema: z.string().max(10).describe('Employment end (end of contract, retirement): YYYY, YYYY-MM or YYYY-MM-DD'),
          read: (raw: string) => fuzzyDate(raw, 'employment end') },
      ].map((f) => ({ ...f, locked: () => (ldapLocked.includes(f.key as keyof Employment) ? 'comes from LDAP and cannot be changed here' : undefined) })),
      current: () => ({ ...r.employment }),
      apply: (patch) => deps.setEmployment((prev) => ({ ...prev, ...patch })),
      validate: (patch, current) => checkDateOrder(
        (patch.startDate ?? current.startDate) as string | undefined, (patch.endDate ?? current.endDate) as string | undefined, 'employment',
      ),
      changed: t`employment prefilled — not saved`,
      highlight: [EMPLOYMENT, SAVE],
    }),
    pageAction({
      name: 'set_membership',
      label: t`Prefill a membership`,
      description: 'Prefills a lab membership of the record (the primary one, or the one of `lab`): teams of the lab, ' +
        'membership type, arrival and departure dates. It cannot add a membership. ' + NOT_SAVED,
      kind: 'prefill',
      params: membershipParams,
      run: ({ lab, teams, type, start, end }) => {
        const index = lab?.trim()
          ? deps.affiliations.findIndex((a) => a.structureName === resolveOne(deps.affiliations.map((x) => x.structureName).filter(Boolean), lab, 'membership lab'))
          : deps.affiliations.findIndex((a) => a.isPrimary);
        if (index < 0) throw new Error('the record has no membership to fill: add one by hand first');
        const current = deps.affiliations[index];
        const patch: Partial<Affiliation> = {};
        if (teams?.length) {
          const known = deps.teamsFor(current.structureName);
          patch.team = teams.map((x) => resolveOne(known, x, `team of ${current.structureName}`)).join('|');
        }
        if (type) patch.membershipType = MEMBERSHIP[type];
        if (start?.trim()) patch.startDate = fuzzyDate(start, 'arrival');
        if (end?.trim()) patch.endDate = fuzzyDate(end, 'departure');
        if (!Object.keys(patch).length) throw new Error('nothing to fill');
        checkDateOrder(patch.startDate ?? current.startDate, patch.endDate ?? current.endDate, 'membership');
        const before = { ...current };
        const structureName = current.structureName;
        const replaceAt = (update: (a: Affiliation) => Affiliation) =>
          deps.setAffiliations((prev) => prev.map((a, i) => (i === index && a.structureName === structureName ? update(a) : a)));
        replaceAt((a) => ({ ...a, ...patch }));
        flashHighlight(MEMBERSHIPS);
        flashHighlight(SAVE);
        return {
          output: { membership: structureName, prefilled: patch, saved: false },
          change: t`membership ${structureName} prefilled — not saved`,
          undo: () => replaceAt(() => before),
        };
      },
    }),
  ];

  return {
    id: 'researcher-record',
    title: r.displayName ? t`Record — ${r.displayName}` : t`New record`,
    getContext: () => ({
      name: deps.researcher.displayName || null,
      new_record: deps.isNew,
      presence: deps.researcher.presence ?? null,
      unsaved_changes: deps.unsaved,
      memberships: deps.affiliations.map(describeMembership),
      employment: {
        employer: deps.researcher.employment.employer || null,
        grade: deps.researcher.employment.grade || null,
        start: deps.researcher.employment.startDate || null,
        end: deps.researcher.employment.endDate || null,
        from_ldap: ldapLocked,
      },
      identifiers: {
        orcid: deps.researcher.identifiers.orcid || null,
        idref: deps.researcher.identifiers.idref || null,
        idhal: deps.researcher.identifiers.halId || null,
        idhal_i: deps.researcher.identifiers.halIdNum || null,
        scopus: deps.researcher.identifiers.scopusId || null,
      },
    }),
    actions,
    suggestions: [
      t`Which identifiers are missing?`,
      t`Note the departure from the lab at the end of August 2025`,
      t`Statutory member of the lab since 2021`,
    ],
  };
}
