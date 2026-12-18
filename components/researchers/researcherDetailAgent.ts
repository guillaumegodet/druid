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
import { findByName } from '../../lib/globalPageActions';
import { fuzzyDateLowerBound, normalizeFuzzyDate } from '../../lib/dates';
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

/** A date of the model as stored by the form (YYYY, YYYY-MM or YYYY-MM-DD). */
function fuzzyDate(value: string, field: string): string {
  const date = normalizeFuzzyDate(value);
  if (!date) throw new Error(`${field}: « ${value} » is not a date — write YYYY, YYYY-MM or YYYY-MM-DD`);
  return date;
}

/** The end is not before the start (compared on the first day of each, so that `2025` and `2025-08` agree). */
function checkOrder(start: string | undefined, end: string | undefined, what: string) {
  if (start && end && fuzzyDateLowerBound(end) < fuzzyDateLowerBound(start)) {
    throw new Error(`${what}: the end (${end}) is before the start (${start})`);
  }
}

/** The one known value matching `wanted`, else an error with the known values. */
function resolveOne(known: string[], wanted: string, what: string): string {
  const found = findByName(known, wanted, (k) => [k]);
  if (found.length === 1) return found[0];
  const sample = (found.length ? found : known).slice(0, 15).join(', ') || '—';
  throw new Error(found.length ? `several ${what}s match « ${wanted} »: ${sample}` : `no ${what} matches « ${wanted} »; known: ${sample}`);
}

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

  const identifierParams = z.object({
    orcid: z.string().max(60).optional(),
    idref: z.string().max(60).optional(),
    idhal: z.string().max(120).optional().describe('Text IdHAL (« firstname-lastname »)'),
    idhal_i: z.string().max(20).optional().describe('Numeric HAL person id'),
    scopus: z.string().max(80).optional().describe('Scopus Author ID'),
  });
  const employmentParams = z.object({
    employer: z.string().max(120).optional().describe('Employing institution, among those of the form'),
    start: z.string().max(10).optional().describe('Employment start: YYYY, YYYY-MM or YYYY-MM-DD'),
    end: z.string().max(10).optional().describe('Employment end (end of contract, retirement): YYYY, YYYY-MM or YYYY-MM-DD'),
  });
  const membershipParams = z.object({
    lab: z.string().max(100).optional().describe('Lab of the membership to change; the primary one when omitted'),
    teams: z.array(z.string().max(100)).max(5).optional().describe('Teams of this membership (replace the current ones)'),
    type: z.enum(['statutory', 'associate', 'secondary', 'visiting']).optional(),
    start: z.string().max(10).optional().describe('Arrival in the lab: YYYY, YYYY-MM or YYYY-MM-DD'),
    end: z.string().max(10).optional().describe('Departure from the lab: YYYY, YYYY-MM or YYYY-MM-DD'),
  });

  const actions: PageAction[] = [
    pageAction({
      name: 'fill_identifiers',
      label: t`Prefill identifiers`,
      description: 'Prefills identifiers of the record (bare id or URL). Every value is checked (ORCID check digit, IdRef, ' +
        'IdHAL, Scopus); if one is invalid nothing is filled. ' + NOT_SAVED,
      kind: 'prefill',
      params: identifierParams,
      run: (args) => {
        const readers: Record<keyof typeof args, { key: keyof Identifiers; read: (s: string) => string; name: string }> = {
          orcid: { key: 'orcid', read: (s) => { const v = orcidOf(s); return v && isOrcidChecksumValid(v) ? v : ''; }, name: 'ORCID' },
          idref: { key: 'idref', read: idrefOf, name: 'IdRef' },
          idhal: { key: 'halId', read: halIdOf, name: 'IdHAL' },
          idhal_i: { key: 'halIdNum', read: halIdNumOf, name: 'IdHAL_i' },
          scopus: { key: 'scopusId', read: scopusIdOf, name: 'Scopus' },
        };
        const patch: Partial<Identifiers> = {};
        const invalid: string[] = [];
        for (const [arg, raw] of Object.entries(args) as [keyof typeof args, string | undefined][]) {
          if (!raw?.trim()) continue;
          const reader = readers[arg];
          const value = reader.read(raw);
          if (value) patch[reader.key] = value as never;
          else invalid.push(`${reader.name} « ${raw} »`);
        }
        if (invalid.length) throw new Error(`invalid identifier(s), nothing filled: ${invalid.join(', ')}`);
        const keys = Object.keys(patch) as (keyof Identifiers)[];
        if (!keys.length) throw new Error('no identifier given');
        const before = Object.fromEntries(keys.map((k) => [k, r.identifiers[k]])) as Partial<Identifiers>;
        const replaced = keys.filter((k) => before[k] && before[k] !== patch[k]);
        deps.setIdentifiers((prev) => ({ ...prev, ...patch }));
        flashHighlight(IDENTIFIERS);
        flashHighlight(SAVE);
        return {
          output: { prefilled: patch, ...(replaced.length ? { replaced: Object.fromEntries(replaced.map((k) => [k, before[k]])) } : {}), saved: false },
          change: t`identifiers prefilled — not saved`,
          undo: () => deps.setIdentifiers((prev) => ({ ...prev, ...before })),
        };
      },
    }),
    pageAction({
      name: 'set_employment',
      label: t`Prefill the employment`,
      description: 'Prefills the employment of the record: employer, start and end of the employment (not of the lab ' +
        'membership: a departure from the lab only is set with set_membership). Fields that come from LDAP cannot be ' +
        'changed. ' + NOT_SAVED,
      kind: 'prefill',
      params: employmentParams,
      run: ({ employer, start, end }) => {
        const patch: Partial<Employment> = {};
        if (employer?.trim()) patch.employer = resolveOne(deps.employerOptions, employer, 'employer');
        if (start?.trim()) patch.startDate = fuzzyDate(start, 'employment start');
        if (end?.trim()) patch.endDate = fuzzyDate(end, 'employment end');
        const keys = Object.keys(patch) as (keyof Employment)[];
        if (!keys.length) throw new Error('nothing to fill');
        const locked = keys.filter((k) => ldapLocked.includes(k));
        if (locked.length) throw new Error(`${locked.join(', ')} come(s) from LDAP and cannot be changed here`);
        checkOrder(patch.startDate ?? r.employment.startDate, patch.endDate ?? r.employment.endDate, 'employment');
        const before = Object.fromEntries(keys.map((k) => [k, r.employment[k]])) as Partial<Employment>;
        deps.setEmployment((prev) => ({ ...prev, ...patch }));
        flashHighlight(EMPLOYMENT);
        flashHighlight(SAVE);
        return {
          output: { prefilled: patch, saved: false },
          change: t`employment prefilled — not saved`,
          undo: () => deps.setEmployment((prev) => ({ ...prev, ...before })),
        };
      },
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
        checkOrder(patch.startDate ?? current.startDate, patch.endDate ?? current.endDate, 'membership');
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
