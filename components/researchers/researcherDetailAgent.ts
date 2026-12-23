/**
 * @file researcherDetailAgent.ts
 * @description The record of a researcher as seen by the assistant (lib/pageAgent.ts): a summary without contact
 * details, date of birth, nationality or FTE, the actions that PREFILL the form (civil status, employment, HDR,
 * identifiers, memberships, photo, links), and those of its buttons: save (after approval, the card listing each field
 * before and after), PDF export, and the deletion, only prepared (the person confirms in the dialog of the screen).
 * The values go through the same readers as the imports (lib/identifierFormat.ts, lib/dates.ts); a personal value
 * given by the person is filled but never sent back to the model. ResearcherDetail connects it with usePageAgent().
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { flashHighlight, pageAction, type PageAction, type PageAgent } from '../../lib/pageAgent';
import { fillFormAction, type FormField } from '../../lib/pageKits/formActions';
import { checkDateOrder, fuzzyDate, resolveOne } from '../../lib/pageKits/values';
import { halIdNumOf, halIdOf, idrefOf, isOrcidChecksumValid, orcidOf, scopusIdOf } from '../../lib/identifierFormat';
import { canonicalGrade, isTypologyCode } from '../../lib/gradeAliases';
import { gradeReferenceRows } from '../../lib/gradeTypology';
import type { Affiliation, MembershipType, Researcher } from '../../types';
import { recordChanges } from './recordChanges';

type Employment = Researcher['employment'];

export interface ResearcherDetailAgentDeps {
  /** The record as being edited (unsaved changes included). */
  researcher: Researcher;
  affiliations: Affiliation[];
  /** The record as loaded, to tell what a save would change. */
  loaded: Researcher;
  isNew: boolean;
  setRecord: (update: (prev: Researcher) => Researcher) => void;
  setAffiliations: (update: (prev: Affiliation[]) => Affiliation[]) => void;
  /** Employing institutions offered by the form. */
  employerOptions: string[];
  /** Labs offered for a membership. */
  labOptions: string[];
  /** Teams offered for a lab (those attached to it in the structures). */
  teamsFor: (lab: string) => string[];
  /** The instance has the FTE fields. */
  showFte: boolean;
  /** « Save » of the screen; resolves false when the save failed (the screen shows the error). */
  save: () => Promise<boolean>;
  /** « Export PDF » of the screen. */
  exportPdf: () => void;
  /** Opens the « Delete the record » dialog with its note; absent when the person may not delete it. */
  openDelete?: (note: string) => void;
}

const IDENTIFIERS = '[data-agent-target="researcher-identifiers"]';
const CIVIL = '[data-agent-target="researcher-civil-status"]';
const EMPLOYMENT = '[data-agent-target="researcher-employment"]';
const MEMBERSHIPS = '[data-agent-target="researcher-memberships"]';
const LINKS = '[data-agent-target="researcher-links"]';
const PHOTO = '[data-agent-target="researcher-photo"]';
const SAVE = '[data-agent-target="researcher-save"]';

const MEMBERSHIP: Record<string, MembershipType> = {
  statutory: 'stat_mmb', associate: 'assoc_mmb', secondary: 'second_mmb', visiting: 'visit_mmb',
};
const MEMBERSHIP_KEYS = ['statutory', 'associate', 'secondary', 'visiting'] as const;
const CONTRACT_TYPES = ['TITULAIRE', 'CDI UNIVERSITE', 'CDD UNIVERSITE', 'APPRENTI'];
const NOT_SAVED = 'Prefilled in the form, NOT saved: the user checks the form and clicks Save, or asks you to save.';
const DATE = 'YYYY, YYYY-MM or YYYY-MM-DD';

/** An identifier read like the imports do (bare id or URL), else an error naming it. */
const identifier = (name: string, read: (raw: string) => string) => (raw: string) => {
  const value = read(raw);
  if (!value) throw new Error(`${name} « ${raw} » is not valid`);
  return value;
};

const nonEmpty = (what: string) => (raw: string) => {
  const value = raw.trim();
  if (!value) throw new Error(`${what} cannot be empty`);
  return value;
};

/** F or M, from the words a person may use. */
function civilityOf(raw: string): string {
  const value = raw.trim().toLowerCase().replace(/\.$/, '');
  if (/^(f|mme|madame|female|woman|femme)$/.test(value)) return 'F';
  if (/^(m|mr|monsieur|male|man|homme)$/.test(value)) return 'M';
  throw new Error(`title « ${raw} » is not F or M`);
}

/** A grade code of the typology, from a code, an alias (« MCF HC ») or a label (« Maître de conférences »). */
function gradeOf(raw: string): string {
  const code = String(canonicalGrade(raw.trim()));
  if (isTypologyCode(code)) return code;
  const rows = gradeReferenceRows();
  const label = resolveOne(rows.map((r) => r.label), raw, 'grade');
  return rows.find((r) => r.label === label)!.code;
}

/** An FTE between 0 and 1, from 0.8 or from a whole percentage (80). */
function fteOf(raw: number): number {
  const value = raw > 1 && Number.isInteger(raw) ? raw / 100 : raw;
  if (!(value >= 0 && value <= 1)) throw new Error(`FTE « ${raw} » is not between 0 and 1 (or 0 and 100 %)`);
  return Math.round(value * 1000) / 1000;
}

const url = (what: string) => (raw: string) => {
  const value = raw.trim();
  if (!/^https?:\/\/\S+$/i.test(value)) throw new Error(`${what}: « ${raw} » is not an http(s) address`);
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

/** Links of the « Digital identity » block: argument for the model, key in the record, part of the record. */
const LINK_FIELDS: { arg: string; key: string; part: 'socials' | 'profiles' }[] = [
  ...['bluesky', 'mastodon', 'youtube', 'podcast', 'blog', 'linkedin'].map((key) => ({ arg: key, key, part: 'socials' as const })),
  ...([['cv_institutional', 'cvInstitutionnel'], ['cv_lab_site', 'cvSiteLabo'], ['cv_pdf', 'cvPdf'], ['cv_hal', 'cvHal'],
    ['academia', 'academia'], ['researchgate', 'researchgate'], ['google_scholar', 'googleScholar'], ['website', 'website']] as const)
    .map(([arg, key]) => ({ arg, key, part: 'profiles' as const })),
];

export function buildResearcherDetailAgent(deps: ResearcherDetailAgentDeps): PageAgent {
  const r = deps.researcher;
  const ldapLocked = r.employment.ldapFields ?? [];
  const lockedByLdap = (key: string, fromLdap: string[]) => () =>
    (fromLdap.includes(key) ? 'comes from LDAP and cannot be changed here' : undefined);
  const changes = () => recordChanges(
    { researcher: deps.loaded, affiliations: deps.loaded.affiliations || [] },
    { researcher: deps.researcher, affiliations: deps.affiliations },
  );

  /** Index of the membership of a lab (or the primary one), else an error. */
  const membershipIndex = (lab: string | undefined, start?: string, startArg = 'start') => {
    if (!lab?.trim()) {
      const primary = deps.affiliations.findIndex((a) => a.isPrimary);
      if (primary < 0) throw new Error('the record has no primary membership: name the lab');
      return primary;
    }
    const name = resolveOne([...new Set(deps.affiliations.map((x) => x.structureName).filter(Boolean))], lab, 'membership lab');
    const rows = deps.affiliations.map((a, i) => ({ a, i })).filter(({ a }) => a.structureName === name
      && (!start?.trim() || a.startDate === fuzzyDate(start, 'arrival')));
    if (rows.length > 1) throw new Error(`several memberships in ${name}: give \`${startArg}\` (${rows.map(({ a }) => a.startDate || '—').join(', ')})`);
    if (!rows.length) throw new Error(`no membership in ${name} starts on ${start}`);
    return rows[0].i;
  };
  /** Replaces the memberships, with an undo that puts the previous list back. */
  const replaceMemberships = (next: Affiliation[]) => {
    const before = deps.affiliations;
    deps.setAffiliations(() => next);
    flashHighlight(MEMBERSHIPS);
    flashHighlight(SAVE);
    return () => deps.setAffiliations(() => before);
  };
  const membershipPatch = (lab: string, { teams, type, start, end }: { teams?: string[]; type?: string; start?: string; end?: string }) => {
    const patch: Partial<Affiliation> = {};
    if (teams?.length) {
      const known = deps.teamsFor(lab);
      patch.team = teams.map((x) => resolveOne(known, x, `team of ${lab}`)).join('|');
    }
    if (type) patch.membershipType = MEMBERSHIP[type];
    if (start?.trim()) patch.startDate = fuzzyDate(start, 'arrival');
    if (end?.trim()) patch.endDate = fuzzyDate(end, 'departure');
    return patch;
  };
  const membershipFields = {
    teams: z.array(z.string().max(100)).max(5).optional().describe('Teams of this membership (replace the current ones)'),
    type: z.enum(MEMBERSHIP_KEYS).optional(),
    start: z.string().max(10).optional().describe(`Arrival in the lab: ${DATE}`),
    end: z.string().max(10).optional().describe(`Departure from the lab: ${DATE}`),
    primary: z.boolean().optional().describe('true: this membership becomes the primary one'),
  };
  const withPrimary = (list: Affiliation[], index: number, primary: boolean | undefined) =>
    (primary ? list.map((a, i) => ({ ...a, isPrimary: i === index })) : list);

  const employmentFields: FormField[] = [
    { arg: 'employer', key: 'employer', schema: z.string().max(120).describe('Employing institution, among those of the form'),
      read: (raw: string) => resolveOne(deps.employerOptions, raw, 'employer') },
    { arg: 'grade', key: 'grade', schema: z.string().max(120).describe('Grade: code (PR, MCF, DR, CR…) or its label'), read: gradeOf },
    { arg: 'contract_type', key: 'contractType', schema: z.enum(CONTRACT_TYPES as [string, ...string[]]), read: (raw: string) => raw },
    { arg: 'start', key: 'startDate', schema: z.string().max(10).describe(`Employment start: ${DATE}`),
      read: (raw: string) => fuzzyDate(raw, 'employment start') },
    { arg: 'end', key: 'endDate', schema: z.string().max(10).describe(`Employment end (end of contract, retirement): ${DATE}`),
      read: (raw: string) => fuzzyDate(raw, 'employment end') },
    ...(deps.showFte ? [
      { arg: 'fte', key: 'fte', schema: z.number().min(0).max(100).describe('Working time: 0 to 1 (0.8) or a percentage (80)'), read: fteOf, personal: true },
      { arg: 'research_fte', key: 'researchFte', schema: z.number().min(0).max(100).describe('Research time: 0 to 1 or a percentage'), read: fteOf, personal: true },
    ] : []),
  ].map((f) => ({ ...f, locked: lockedByLdap(f.key, ldapLocked) }));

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
      apply: (patch) => deps.setRecord((prev) => ({ ...prev, identifiers: { ...prev.identifiers, ...patch } })),
      changed: t`identifiers prefilled — not saved`,
      highlight: [IDENTIFIERS, SAVE],
    }),
    fillFormAction({
      name: 'fill_civil_status',
      label: t`Prefill the civil status`,
      description: 'Prefills the civil status of the record: title, last and first name, date of birth, nationality. ' +
        'Only with values the user gave in the conversation: the record never shows you its date of birth or ' +
        'nationality, and you will not see them back.',
      fields: [
        { arg: 'title', key: 'civility', schema: z.string().max(20).describe('F or M'), read: civilityOf },
        { arg: 'last_name', key: 'lastName', schema: z.string().max(100), read: nonEmpty('last name') },
        { arg: 'first_name', key: 'firstName', schema: z.string().max(100), read: nonEmpty('first name') },
        { arg: 'birth_date', key: 'birthDate', schema: z.string().max(10).describe(DATE), personal: true,
          read: (raw: string) => fuzzyDate(raw, 'date of birth'), locked: lockedByLdap('birthDate', r.ldapFields ?? []) },
        { arg: 'nationality', key: 'nationality', schema: z.string().max(60), personal: true, read: nonEmpty('nationality') },
      ],
      current: () => ({ civility: r.civility, lastName: r.lastName, firstName: r.firstName, birthDate: r.birthDate, nationality: r.nationality }),
      apply: (patch) => deps.setRecord((prev) => ({ ...prev, ...patch })),
      changed: t`civil status prefilled — not saved`,
      highlight: [CIVIL, SAVE],
    }),
    fillFormAction({
      name: 'set_employment',
      label: t`Prefill the employment`,
      description: 'Prefills the employment of the record: employer, grade, employment type, start and end of the ' +
        'employment (not of the lab membership: a departure from the lab only is set with set_membership)' +
        (deps.showFte ? ', working and research time (only values the user gave; you will not see them back)' : '') +
        '. Fields that come from LDAP cannot be changed.',
      fields: employmentFields,
      current: () => ({ ...r.employment }),
      apply: (patch) => deps.setRecord((prev) => ({ ...prev, employment: { ...prev.employment, ...patch } as Employment })),
      validate: (patch, current) => checkDateOrder(
        (patch.startDate ?? current.startDate) as string | undefined, (patch.endDate ?? current.endDate) as string | undefined, 'employment',
      ),
      changed: t`employment prefilled — not saved`,
      highlight: [EMPLOYMENT, SAVE],
    }),
    pageAction({
      name: 'set_hdr',
      label: t`Prefill the HDR`,
      description: `Prefills the accreditation to supervise research (HDR) and its year. ${NOT_SAVED}`,
      kind: 'prefill',
      params: z.object({ hdr: z.boolean(), year: z.string().regex(/^\d{4}$/).optional() }),
      run: ({ hdr, year }) => {
        const before = { hdr: r.nuFields?.hdr, hdrYear: r.nuFields?.hdrYear };
        const set = (value: { hdr?: boolean; hdrYear?: string }) =>
          deps.setRecord((prev) => ({ ...prev, nuFields: { ...prev.nuFields, ...value } as Researcher['nuFields'] }));
        set({ hdr, hdrYear: hdr ? (year ?? before.hdrYear ?? '') : '' });
        flashHighlight(EMPLOYMENT);
        flashHighlight(SAVE);
        return { output: { hdr, year: hdr ? year ?? null : null, saved: false }, change: t`HDR prefilled — not saved`, undo: () => set(before) };
      },
    }),
    pageAction({
      name: 'set_membership',
      label: t`Prefill a membership`,
      description: 'Changes a lab membership of the record (the primary one, or the one of `lab`; ' +
        '`membership_start` tells two memberships of the same lab apart, by their current arrival date): teams of ' +
        `the lab, membership type, arrival and departure dates, primary. ${NOT_SAVED}`,
      kind: 'prefill',
      params: z.object({
        lab: z.string().max(100).optional().describe('Lab of the membership; the primary one when omitted'),
        membership_start: z.string().max(10).optional().describe('Current arrival date of the membership, when the lab has several'),
        ...membershipFields,
      }),
      run: ({ lab, membership_start, primary, ...rest }) => {
        const index = membershipIndex(lab, membership_start, 'membership_start');
        const current = deps.affiliations[index];
        const patch = membershipPatch(current.structureName, rest);
        if (!Object.keys(patch).length && !primary) throw new Error('nothing to fill');
        checkDateOrder(patch.startDate ?? current.startDate, patch.endDate ?? current.endDate, 'membership');
        const next = withPrimary(deps.affiliations.map((a, i) => (i === index ? { ...a, ...patch } : a)), index, primary);
        const undo = replaceMemberships(next);
        const structureName = current.structureName;
        return {
          output: { membership: structureName, prefilled: { ...patch, ...(primary ? { primary } : {}) }, saved: false },
          change: t`membership ${structureName} prefilled — not saved`,
          undo,
        };
      },
    }),
    pageAction({
      name: 'add_membership',
      label: t`Add a membership`,
      description: `Adds a lab membership to the record, among the labs of the form. ${NOT_SAVED}`,
      kind: 'prefill',
      params: z.object({ lab: z.string().max(100), ...membershipFields }),
      run: ({ lab, primary, ...rest }) => {
        const name = resolveOne(deps.labOptions, lab, 'lab');
        const open = deps.affiliations.find((a) => a.structureName === name && !a.endDate);
        if (open) throw new Error(`the record already has a current membership in ${name}: change it with set_membership`);
        const patch = membershipPatch(name, rest);
        checkDateOrder(patch.startDate, patch.endDate, 'membership');
        const added: Affiliation = { structureName: name, team: '', startDate: '', isPrimary: deps.affiliations.length === 0, ...patch };
        const list = [...deps.affiliations, added];
        const undo = replaceMemberships(withPrimary(list, list.length - 1, primary));
        return { output: { added: name, saved: false }, change: t`membership ${name} added — not saved`, undo };
      },
    }),
    pageAction({
      name: 'remove_membership',
      label: t`Remove a membership`,
      description: 'Removes a lab membership from the form (a mistake; a departure is an end date, set with ' +
        `set_membership). \`start\` tells two memberships of the same lab apart. ${NOT_SAVED}`,
      kind: 'prefill',
      params: z.object({ lab: z.string().max(100), start: z.string().max(10).optional() }),
      run: ({ lab, start }) => {
        const index = membershipIndex(lab, start);
        const name = deps.affiliations[index].structureName;
        const undo = replaceMemberships(deps.affiliations.filter((_, i) => i !== index));
        return { output: { removed: name, saved: false }, change: t`membership ${name} removed — not saved`, undo };
      },
    }),
    pageAction({
      name: 'set_photo',
      label: t`Prefill the photo`,
      description: `Sets the address (http/https) of the photo of the record, or removes it with an empty url. ${NOT_SAVED}`,
      kind: 'prefill',
      params: z.object({ url: z.string().max(500) }),
      run: ({ url: raw }) => {
        const value = raw.trim() ? url('photo')(raw) : '';
        const before = r.photoUrl || '';
        const set = (photoUrl: string) => deps.setRecord((prev) => ({ ...prev, photoUrl }));
        set(value);
        flashHighlight(PHOTO);
        flashHighlight(SAVE);
        return { output: { photo: value ? 'set' : 'removed', saved: false }, change: t`photo prefilled — not saved`, undo: () => set(before) };
      },
    }),
    fillFormAction({
      name: 'fill_links',
      label: t`Prefill the links`,
      description: 'Prefills public accounts and profiles of the record (http/https addresses): social media followed ' +
        'by the media watch, CVs, academic profiles, website.',
      fields: LINK_FIELDS.map(({ arg, key }) => ({ arg, key, schema: z.string().max(500), read: url(arg) })),
      current: () => ({ ...r.socials, ...r.profiles }),
      apply: (patch) => deps.setRecord((prev) => {
        const part = (name: 'socials' | 'profiles') => Object.fromEntries(Object.entries(patch)
          .filter(([key]) => LINK_FIELDS.some((f) => f.key === key && f.part === name)));
        return { ...prev, socials: { ...prev.socials, ...part('socials') }, profiles: { ...prev.profiles, ...part('profiles') } };
      }),
      changed: t`links prefilled — not saved`,
      highlight: [LINKS, SAVE],
    }),
    pageAction({
      name: 'save_record',
      label: deps.isNew ? t`Create the record` : t`Save the record`,
      description: 'Saves the form, as « Save » does (« Create the record » for a new one): the user approves the list ' +
        'of the changed fields. Then the screen goes back to the list.',
      kind: 'write',
      navigates: true,
      params: z.object({}),
      check: () => { if (!deps.isNew && !changes().length) throw new Error('nothing to save: the form has no change'); },
      preview: () => ({ changes: changes() }),
      run: async () => {
        const fields = changes().map((c) => c.field);
        if (!(await deps.save())) throw new Error('the save failed: the screen shows the error');
        return { output: { saved: true, fields } };
      },
    }),
    pageAction({
      name: 'export_record_pdf',
      label: t`Export the record as PDF`,
      description: 'Downloads the PDF of the record, as « Export PDF » does. You never see its content.',
      kind: 'export',
      params: z.object({}),
      run: () => {
        deps.exportPdf();
        return { output: { file: 'PDF of the record, downloaded by the browser' } };
      },
    }),
  ];
  if (deps.openDelete) {
    const openDelete = deps.openDelete;
    actions.push(pageAction({
      name: 'prepare_delete_record',
      label: t`Prepare the deletion of the record`,
      description: 'Opens the « Delete the record » dialog with its note filled in. Only for a record that should not ' +
        'exist (duplicate, stray row); a departure is an end date. Nothing is deleted until the user confirms in the dialog.',
      kind: 'prepare',
      params: z.object({ note: z.string().max(300).optional().describe('Why the record is deleted') }),
      run: ({ note }) => {
        openDelete(note?.trim() ?? '');
        return { output: { dialog: 'delete_record' } };
      },
    }));
  }

  return {
    id: 'researcher-record',
    title: r.displayName ? t`Record — ${r.displayName}` : t`New record`,
    getContext: () => ({
      name: deps.researcher.displayName || null,
      new_record: deps.isNew,
      presence: deps.researcher.presence ?? null,
      unsaved_fields: changes().map((c) => c.field),
      memberships: deps.affiliations.map(describeMembership),
      employment: {
        employer: deps.researcher.employment.employer || null,
        grade: deps.researcher.employment.grade || null,
        type: deps.researcher.employment.contractType || null,
        start: deps.researcher.employment.startDate || null,
        end: deps.researcher.employment.endDate || null,
        from_ldap: ldapLocked,
      },
      hdr: deps.researcher.nuFields?.hdr ? deps.researcher.nuFields.hdrYear || true : false,
      identifiers: {
        orcid: deps.researcher.identifiers.orcid || null,
        idref: deps.researcher.identifiers.idref || null,
        idhal: deps.researcher.identifiers.halId || null,
        idhal_i: deps.researcher.identifiers.halIdNum || null,
        scopus: deps.researcher.identifiers.scopusId || null,
      },
      photo: !!deps.researcher.photoUrl,
      links: LINK_FIELDS.filter((f) => deps.researcher[f.part]?.[f.key as never]).map((f) => f.arg),
    }),
    actions,
    suggestions: [
      t`Which identifiers are missing?`,
      t`Note the departure from the lab at the end of August 2025`,
      t`Statutory member of the lab since 2021`,
    ],
  };
}
