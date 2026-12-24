/**
 * @file followUpAgent.ts
 * @description « My follow-up » as seen by the assistant (lib/pageAgent.ts). The screen: the lab chosen, the cards and
 * the screens they open, the new count. Its sections: the memberships to confirm and the quality indicators of one lab,
 * which open their window. The two windows: « Confirm my list » (listing, confirming the people named, declaring a
 * departure) and « Complete » an indicator (listing, confirming Druid's proposals by group, entering values or
 * « unknown »). Opening and listing only read; the rest writes after the user's approval, the card naming the people,
 * through the same routes as the buttons. FollowUpPage, ConfirmListModal and QualityCampaign connect it.
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { i18n } from '@lingui/core';
import { flashHighlight, pageAction, type PageAction, type PageAgent, type PageSection } from '../../lib/pageAgent';
import { waitUntil } from '../../lib/pageKits/wait';
import { findByName } from '../../lib/globalPageActions';
import { normalizeFuzzyDate } from '../../lib/dates';
import { MEMBERSHIP_LABELS } from '../../lib/researcherLabels';
import { MEMBERSHIP_TYPES, type MembershipType } from '../../types';
import { FOLLOW_UP_CARDS } from '../../lib/followUp';
import type { FollowUpFamily } from '../../lib/followUpFamilies';
import type { FollowUpLabSummary } from '../../lib/followUpSummary';
import { labTotal, labsByTotal } from '../../lib/followUpView';
import { entryOf } from '../../lib/followUpActions';
import type { MissingItem, ProposalGroup, ProposalSummary, QualityIndicator, UnconfirmedItem, UnknownField } from '../../lib/followUpQuality';
import type { MembershipCompletion } from '../../lib/directory/ports';
import { MEMBERSHIP } from '../researchers/tasksAgent';

const PAGE = '[data-agent-target="follow-up"]';
const CONFIRM_LIST = '[data-agent-target="confirm-list"]';
const CAMPAIGN = '[data-agent-target="quality-campaign"]';
const MAX_LABS = 15;
const MAX_ROWS = 8;
const MAX_LIST = 25;
/** Most memberships written per approval (the limit of a batch, lib/pageAgent.ts). */
const MAX_ITEMS = 50;
const LOAD_TIMEOUT_MS = 20000;

const typeKeyOf = (type: string) => Object.keys(MEMBERSHIP).find((k) => MEMBERSHIP[k] === type) ?? type;
const typeLabelOf = (type: string) => (MEMBERSHIP_TYPES.includes(type as MembershipType) ? i18n._(MEMBERSHIP_LABELS[type as MembershipType]) : type);

/** A membership named by its id or by the person's name, among the rows of a window. */
function rowOf<T extends { membershipId: number; name: string }>(rows: T[], wanted: string, absent: string): T {
  const byId = rows.find((x) => String(x.membershipId) === wanted.trim());
  if (byId) return byId;
  const found = findByName(rows, wanted, (x) => [x.name]);
  if (found.length === 1) return found[0];
  throw new Error(found.length
    ? `several people match « ${wanted} »: ${found.slice(0, 8).map((x) => `${x.name} (${x.membershipId})`).join(', ')} — ask which one, then give the id`
    : `« ${wanted} » ${absent}`);
}
const unique = <T extends { membershipId: number }>(rows: T[]): T[] => [...new Map(rows.map((x) => [x.membershipId, x])).values()];
const searched = <T extends { name: string }>(rows: T[], search?: string) => (search?.trim() ? findByName(rows, search, (x) => [x.name]) : rows);

/** Page (from 1) of a window; refused beyond the last one. */
const checkPage = (page: number, pages: number) => {
  if (page > pages) throw new Error(`page ${page} does not exist: ${pages} page(s)`);
  return page - 1;
};

// ── The screen ───────────────────────────────────────────────────────────────

export interface FollowUpAgentDeps {
  labs: FollowUpLabSummary[];
  /** Lab chosen, null = every lab. */
  lab: string | null;
  setLab: (lab: string | null) => void;
  /** Cards shown for a lab (null = every lab), with their number. */
  cardsOf: (lab: string | null) => { family: FollowUpFamily; count: number }[];
  /** Opens the screen of a card for a lab; undefined without the right to. */
  openerOf: (family: FollowUpFamily) => ((lab: string | null) => void) | undefined;
  settled: number;
  reload: () => Promise<void>;
  live: () => { lab: string | null };
}

export function buildFollowUpAgent(deps: FollowUpAgentDeps): PageAgent {
  const labOf = (wanted: string): string | null => {
    if (wanted.trim().toLowerCase() === 'all') return null;
    const found = findByName(deps.labs, wanted, (l) => [l.lab, l.name ?? '']);
    if (found.length === 1) return found[0].lab;
    const sample = (found.length ? found : deps.labs).slice(0, MAX_LABS).map((l) => l.lab).join(', ');
    throw new Error(found.length ? `several labs match « ${wanted} »: ${sample} — ask which one` : `« ${wanted} » is not one of the labs followed; labs: ${sample}`);
  };
  const cardRows = (lab: string | null) => deps.cardsOf(lab).map((c) => ({ card: c.family, count: c.count, title: FOLLOW_UP_CARDS[c.family].title(c.count) }));
  const labName = (lab: string | null) => lab ?? t`all the labs`;

  const actions: PageAction[] = [];
  if (deps.labs.length > 1) {
    actions.push(pageAction({
      name: 'set_follow_up_lab',
      label: t`Choose a lab`,
      description: 'Shows one of the labs followed, or all of them (« all »): its cards, and for one lab its memberships ' +
        'to confirm and the quality of its directory. Needed before confirming a list or completing an indicator.',
      kind: 'read',
      params: z.object({ lab: z.string().min(1).max(120).describe('Acronym of a lab followed, or "all"') }),
      run: async ({ lab }) => {
        const before = deps.lab;
        const next = labOf(lab);
        deps.setLab(next);
        await waitUntil(() => deps.live().lab === next);
        flashHighlight(PAGE);
        return { output: { lab: next ?? 'all', cards: cardRows(next) }, change: t`My follow-up: ${labName(next)}`, undo: () => deps.setLab(before) };
      },
    }));
  }

  const families = deps.cardsOf(null).map((c) => c.family).filter((f) => deps.openerOf(f));
  if (families.length) {
    actions.push(pageAction({
      name: 'open_follow_up_card',
      navigates: true,
      label: t`Open a card of my follow-up`,
      description: 'Opens the screen where the cases of a card are handled, filtered on it, as « Get started »: arrivals ' +
        '(accounts to add), new_arrivals (to complete), departures (to confirm), undated_departures, still_here, new_doctors ' +
        '(PhD students now doctors), records (to complete), proposed (identifiers proposed), review (identifiers to review), ' +
        'contact (researchers to contact), doubtful (identifiers).',
      kind: 'read',
      params: z.object({
        card: z.enum(families as [FollowUpFamily, ...FollowUpFamily[]]),
        lab: z.string().max(120).optional().describe('A lab followed, or "all"; the lab shown by default'),
      }),
      run: ({ card, lab }) => {
        const target = lab ? labOf(lab) : deps.lab;
        const count = deps.cardsOf(target).find((c) => c.family === card)?.count ?? 0;
        if (!count) throw new Error(`nothing to do on this card for ${target ?? 'the labs followed'}`);
        deps.openerOf(card)!(target);
        return { output: { opened: card, lab: target ?? 'all', count }, change: t`Card opened: ${FOLLOW_UP_CARDS[card].title(count)}`, undo: () => window.history.back() };
      },
    }));
  }

  actions.push(pageAction({
    name: 'refresh_follow_up',
    label: t`Count again`,
    description: 'Counts again what waits for the labs, as « Refresh ».',
    kind: 'read',
    params: z.object({}),
    run: async () => { await deps.reload(); return { output: { refreshed: true } }; },
  }));

  return {
    id: 'follow_up',
    title: t`My follow-up`,
    getContext: () => ({
      lab: deps.lab ?? (deps.labs.length === 1 ? deps.labs[0].lab : 'all'),
      labs_followed: deps.labs.length,
      labs: labsByTotal(deps.labs).slice(0, MAX_LABS).map((l) => ({ lab: l.lab, to_handle: labTotal(l), roles: l.roles })),
      cards: cardRows(deps.lab),
      settled_last_30_days: deps.settled,
      ...(!deps.lab && deps.labs.length > 1 ? { note: 'Choose a lab (set_follow_up_lab) to confirm its list or complete its directory.' } : {}),
    }),
    actions,
    suggestions: [t`What should I start with?`, t`Which lab has the most departures to confirm?`],
  };
}

// ── Its sections, for one lab ────────────────────────────────────────────────

export interface MembershipsSectionDeps {
  lab: string;
  counts: { current: number; notConfirmed: number; toReconfirm: number };
  open: () => void;
}

/** The gauge of the memberships of one lab managed: opens « Confirm my list ». */
export function buildMembershipsSection(deps: MembershipsSectionDeps): PageSection {
  return {
    id: 'memberships',
    getContext: () => ({ lab: deps.lab, current: deps.counts.current, never_confirmed: deps.counts.notConfirmed, to_confirm_again: deps.counts.toReconfirm }),
    actions: [pageAction({
      name: 'open_confirm_list',
      label: t`Open « Confirm my list »`,
      description: 'Opens the window of the current memberships of the lab shown that were never confirmed or are to confirm ' +
        'again: there, confirm who still belongs to the lab or declare a departure. Nothing is written by opening it.',
      kind: 'read',
      params: z.object({}),
      run: () => { deps.open(); return { output: { opened: true, lab: deps.lab }, change: t`List of ${deps.lab} opened` }; },
    })],
  };
}

export interface QualityRow {
  indicator: QualityIndicator;
  filled: number;
  total: number;
  missing: number;
  proposed: number;
}

export interface QualitySectionDeps {
  lab: string;
  /** null while loading. */
  rows: QualityRow[] | null;
  /** Fields « Complete » offers; none without the right to write. */
  completable: UnknownField[];
  open: (field: UnknownField) => void;
  live: () => { rows: QualityRow[] | null; error: string };
}

/** The quality indicators of one lab: opens « Complete » on one of them. */
export function buildQualitySection(deps: QualitySectionDeps): PageSection {
  return {
    id: 'directory_quality',
    getContext: () => ({ lab: deps.lab, ...(deps.rows ? { indicators: deps.rows } : { loading: true }) }),
    actions: deps.completable.length ? [pageAction({
      name: 'open_quality_indicator',
      label: t`Complete an indicator`,
      description: 'Opens the window that completes one field of the memberships of the lab shown (« Complete »): ' +
        'membership_type, arrival_date or team. There, confirm the values Druid proposes or enter them. Nothing is written by opening it.',
      kind: 'read',
      params: z.object({ field: z.enum(deps.completable as [UnknownField, ...UnknownField[]]) }),
      run: async ({ field }) => {
        await waitUntil(() => { const l = deps.live(); return !!l.rows || !!l.error; }, LOAD_TIMEOUT_MS);
        const { rows, error } = deps.live();
        if (!rows) throw new Error(error || 'the indicators are not loaded yet');
        const row = rows.find((r) => r.indicator === field);
        if (!row?.missing) throw new Error(`nothing is missing for ${field} in ${deps.lab}`);
        deps.open(field);
        return { output: { opened: field, missing: row.missing, proposed: row.proposed }, change: t`Indicator opened for ${deps.lab}` };
      },
    })] : [],
  };
}

// ── « Confirm my list » ──────────────────────────────────────────────────────

export type ConfirmListView = 'never' | 'stale';

export interface ConfirmListSectionDeps {
  lab: string;
  /** null while loading. */
  items: UnconfirmedItem[] | null;
  view: ConfirmListView;
  /** Page shown, from 0. */
  page: number;
  pageSize: number;
  busy: boolean;
  show: (view: ConfirmListView, page: number) => void;
  /** Confirms memberships as of today, audited as the assistant's; throws on failure. */
  confirm: (items: UnconfirmedItem[]) => Promise<number>;
  /** Ends a membership on a date, audited as the assistant's; throws on failure. */
  depart: (item: UnconfirmedItem, date: string) => Promise<void>;
  live: () => { items: UnconfirmedItem[] | null; error: string };
}

/** The window « Confirm my list » of one lab (ConfirmListModal). */
export function buildConfirmListSection(deps: ConfirmListSectionDeps): PageSection {
  const ABSENT = 'is not among the memberships to confirm of this lab';
  const inView = (items: UnconfirmedItem[], view: ConfirmListView) => items.filter((x) => (view === 'never' ? !x.confirmedOn : !!x.confirmedOn));
  const pagesOf = (n: number) => Math.max(1, Math.ceil(n / deps.pageSize));
  const loaded = async () => {
    await waitUntil(() => { const l = deps.live(); return !!l.items || !!l.error; }, LOAD_TIMEOUT_MS);
    const { items, error } = deps.live();
    if (!items) throw new Error(error || 'the list is not loaded yet');
    return items;
  };
  const row = (x: UnconfirmedItem) => ({
    id: String(x.membershipId), name: x.name, ...(x.employmentType ? { employment: x.employmentType } : {}),
    ...(x.membershipType ? { type: typeKeyOf(x.membershipType) } : {}), ...(x.startDate ? { arrived: x.startDate } : {}),
    ...(x.team ? { team: x.team } : {}), ...(x.confirmedOn ? { confirmed_on: x.confirmedOn } : {}),
  });
  const shownRows = (items: UnconfirmedItem[]) => inView(items, deps.view).slice(deps.page * deps.pageSize, (deps.page + 1) * deps.pageSize);

  const confirmParams = z.object({
    people: z.array(z.string().max(120)).max(MAX_ITEMS).optional().describe('Names or ids of the people who still belong to the lab'),
    whole_page: z.boolean().optional().describe('Everyone on the page shown'),
    except: z.array(z.string().max(120)).max(MAX_ITEMS).optional().describe('With whole_page: people to leave out'),
  });
  const picked = (items: UnconfirmedItem[], { people, whole_page, except }: z.infer<typeof confirmParams>) => {
    if (except?.length && !whole_page) throw new Error('except goes with whole_page');
    const page = whole_page ? shownRows(items) : [];
    const left = new Set((except ?? []).map((name) => rowOf(page, name, 'is not on the page shown').membershipId));
    const rows = unique([...page.filter((x) => !left.has(x.membershipId)), ...(people ?? []).map((name) => rowOf(items, name, ABSENT))]);
    if (!rows.length) throw new Error('nobody to confirm: name the people, or whole_page');
    return rows;
  };
  const endOf = (date: string) => {
    const end = normalizeFuzzyDate(date.trim());
    if (!end) throw new Error(`« ${date} » is not a date (YYYY, YYYY-MM or YYYY-MM-DD)`);
    return end;
  };
  const free = () => { if (deps.busy) throw new Error('a write is in progress in this window'); };

  return {
    id: 'confirm_list',
    layer: 'dialog',
    getContext: () => ({
      lab: deps.lab,
      ...(deps.items ? {
        never_confirmed: inView(deps.items, 'never').length, to_confirm_again: inView(deps.items, 'stale').length,
        list: deps.view, page: deps.page + 1, pages: pagesOf(inView(deps.items, deps.view).length),
        first_rows: shownRows(deps.items).slice(0, MAX_ROWS).map(row),
      } : { loading: true }),
    }),
    actions: [
      pageAction({
        name: 'list_memberships_to_confirm',
        label: t`List the memberships to confirm`,
        description: 'Shows a list of the window (never: never confirmed; stale: confirmed more than 18 months ago) and a page ' +
          `of it (${deps.pageSize} rows), and returns its rows; or searches a name in both lists.`,
        kind: 'read',
        params: z.object({
          list: z.enum(['never', 'stale']).optional(),
          page: z.number().int().min(1).optional(),
          search: z.string().max(80).optional().describe('Part of a name'),
        }),
        run: async ({ list, page, search }) => {
          const items = await loaded();
          if (search?.trim()) {
            const found = searched(items, search);
            return { output: { found: found.length, rows: found.slice(0, MAX_LIST).map(row) } };
          }
          const view = list ?? deps.view;
          const rows = inView(items, view);
          const index = page ? checkPage(page, pagesOf(rows.length)) : view === deps.view ? deps.page : 0;
          const before = { view: deps.view, page: deps.page };
          deps.show(view, index);
          flashHighlight(CONFIRM_LIST);
          return {
            output: { list: view, memberships: rows.length, page: index + 1, pages: pagesOf(rows.length), rows: rows.slice(index * deps.pageSize, (index + 1) * deps.pageSize).map(row) },
            change: t`Memberships to confirm: page ${index + 1}`,
            undo: () => deps.show(before.view, before.page),
          };
        },
      }),
      pageAction({
        name: 'confirm_list_members',
        label: t`Confirm memberships`,
        description: `Confirms, as of today, that people of the list still belong to the lab (at most ${MAX_ITEMS} per approval): ` +
          'the people named, or the whole page shown minus the exceptions. Someone who left: declare_list_departure instead.',
        kind: 'write',
        params: confirmParams,
        check: free,
        preview: async (args) => {
          const rows = picked(await loaded(), args);
          return { items: rows.map((x) => [x.name, x.employmentType, x.startDate && t`arrived ${x.startDate}`].filter(Boolean).join(' · ')), note: t`Still in ${deps.lab} today, confirmed by the lab.` };
        },
        run: async (args) => {
          const updated = await deps.confirm(picked(await loaded(), args));
          flashHighlight(CONFIRM_LIST);
          return { output: { confirmed: updated }, change: t`${updated} membership(s) confirmed.` };
        },
      }),
      pageAction({
        name: 'declare_list_departure',
        label: t`Declare a departure`,
        description: 'Declares that a person of the list left the lab: ends the membership on the date the user wrote. ' +
          'When the message gives no date (« X a quitté le labo »), do not call this: ask when the person left. Never deduce the ' +
          'date from the list or from today.',
        kind: 'write',
        params: z.object({ person: z.string().max(120).describe('Name or id'), date: z.string().max(10).describe('Date written by the user: YYYY, YYYY-MM or YYYY-MM-DD') }),
        check: ({ date }) => { free(); endOf(date); },
        preview: async ({ person, date }) => {
          const x = rowOf(await loaded(), person, ABSENT);
          return { changes: [{ field: t`${x.name}: end of membership in ${deps.lab}`, before: '', after: endOf(date) }] };
        },
        run: async ({ person, date }) => {
          const x = rowOf(await loaded(), person, ABSENT);
          await deps.depart(x, endOf(date));
          flashHighlight(CONFIRM_LIST);
          return { output: { departed: x.name, date: endOf(date) }, change: t`Departure of ${x.name} recorded.` };
        },
      }),
    ],
  };
}

// ── « Complete » an indicator ────────────────────────────────────────────────

type Completion = Omit<MembershipCompletion, 'membershipId'>;

export interface QualityCampaignSectionDeps {
  lab: string;
  field: UnknownField;
  /** Teams of the lab (the team field). */
  teams: string[];
  proposals: ProposalSummary[];
  groupLabel: (group: ProposalGroup) => string;
  /** Rows of the table entry, null while loading. */
  missing: MissingItem[] | null;
  /** Page shown, from 0. */
  page: number;
  pageSize: number;
  busy: boolean;
  setPage: (page: number) => void;
  /** Confirms the proposal of a group on memberships, audited as the assistant's; throws on failure. */
  confirmGroup: (group: ProposalSummary, membershipIds: number[]) => Promise<{ updated: number; skipped: number }>;
  /** Writes the values entered, audited as the assistant's → rows written and failures; throws when none was written. */
  complete: (entries: { item: MissingItem; completion: Completion }[]) => Promise<{ saved: number; failed: string[] }>;
  live: () => { missing: MissingItem[] | null; error: string };
}

/** The window « Complete » of one indicator (QualityCampaign). */
export function buildQualityCampaignSection(deps: QualityCampaignSectionDeps): PageSection {
  const { field } = deps;
  const pagesOf = (n: number) => Math.max(1, Math.ceil(n / deps.pageSize));
  const loaded = async () => {
    await waitUntil(() => { const l = deps.live(); return !!l.missing || !!l.error; }, LOAD_TIMEOUT_MS);
    const { missing, error } = deps.live();
    if (!missing) throw new Error(error || 'the list is not loaded yet');
    return missing;
  };
  const free = () => { if (deps.busy) throw new Error('a write is in progress in this window'); };
  const forModel = (value: string) => (field === 'membership_type' ? typeKeyOf(value) : value);
  const forCard = (value: string) => (field === 'membership_type' ? typeLabelOf(value) : value);
  const row = (x: MissingItem) => ({
    id: String(x.membershipId), name: x.name, ...(x.employmentType ? { employment: x.employmentType } : {}),
    ...(x.startDate ? { arrived: x.startDate } : {}), ...(field !== 'team' && x.team ? { team: x.team } : {}),
    ...(x.proposal ? { druid_proposes: forModel(x.proposal) } : {}),
  });

  const actions: PageAction[] = [pageAction({
    name: 'list_missing_values',
    label: t`List the memberships to complete`,
    description: `Shows a page of the memberships without this value (${deps.pageSize} rows, the latest arrivals first) and returns ` +
      'its rows, with the value Druid proposes; or searches a name.',
    kind: 'read',
    params: z.object({ page: z.number().int().min(1).optional(), search: z.string().max(80).optional().describe('Part of a name') }),
    run: async ({ page, search }) => {
      const items = await loaded();
      if (search?.trim()) {
        const found = searched(items, search);
        return { output: { found: found.length, rows: found.slice(0, MAX_LIST).map(row) } };
      }
      const index = page ? checkPage(page, pagesOf(items.length)) : deps.page;
      const before = deps.page;
      deps.setPage(index);
      flashHighlight(CAMPAIGN);
      return {
        output: { memberships: items.length, page: index + 1, pages: pagesOf(items.length), rows: items.slice(index * deps.pageSize, (index + 1) * deps.pageSize).map(row) },
        change: t`Memberships to complete: page ${index + 1}`,
        undo: () => deps.setPage(before),
      };
    },
  })];

  if (field !== 'team' && deps.proposals.length) {
    const groups = deps.proposals.map((g) => g.group) as [ProposalGroup, ...ProposalGroup[]];
    const params = z.object({
      group: z.enum(groups),
      people: z.array(z.string().max(120)).max(MAX_ITEMS).optional().describe('Only these people of the group (names or ids)'),
      except: z.array(z.string().max(120)).max(MAX_ITEMS).optional().describe('People of the group to leave out'),
    });
    /** The memberships of one approval: the first MAX_ITEMS of the group when it holds more. */
    const picked = ({ group, people, except }: z.infer<typeof params>) => {
      const g = deps.proposals.find((x) => x.group === group);
      if (!g) throw new Error(`no proposal left in the group ${group}`);
      const absent = `is not in the group ${group}`;
      const left = new Set((except ?? []).map((name) => rowOf(g.items, name, absent).membershipId));
      const all = unique(people?.length ? people.map((name) => rowOf(g.items, name, absent)) : g.items).filter((x) => !left.has(x.membershipId));
      if (!all.length) throw new Error('nobody left to confirm in this group');
      return { g, rows: all.slice(0, MAX_ITEMS), rest: Math.max(0, all.length - MAX_ITEMS) };
    };
    actions.push(pageAction({
      name: 'confirm_proposed_values',
      label: t`Confirm Druid's proposals`,
      description: 'Confirms the values Druid proposes for a group of memberships, as « Confirm the group » (the whole group, ' +
        `the people named, or all but the exceptions). A group of more than ${MAX_ITEMS} is confirmed ${MAX_ITEMS} at a time: call again for the rest.`,
      kind: 'write',
      params,
      check: (args) => { free(); picked(args); },
      preview: (args) => {
        const { g, rows, rest } = picked(args);
        return {
          items: rows.map((x) => `${x.name} → ${forCard(x.value)}`),
          note: rest ? t`${deps.groupLabel(g.group)}. ${rest} more left for another approval.` : deps.groupLabel(g.group),
        };
      },
      run: async (args) => {
        const { g, rows, rest } = picked(args);
        const { updated, skipped } = await deps.confirmGroup(g, rows.map((x) => x.membershipId));
        flashHighlight(CAMPAIGN);
        return { output: { confirmed: updated, ...(skipped ? { skipped_changed_meanwhile: skipped } : {}), ...(rest ? { left_in_group: rest } : {}) }, change: t`${updated} membership(s) completed.` };
      },
    }));
  }

  const value = field === 'membership_type' ? z.enum(Object.keys(MEMBERSHIP) as [string, ...string[]]).optional()
    : z.string().max(120).optional().describe(field === 'arrival_date' ? 'YYYY-MM or YYYY-MM-DD (the year alone only before 2020)' : 'A team of the lab');
  const entry = z.object({
    person: z.string().max(120).describe('Name or id'), value,
    unknown: z.boolean().optional().describe('true when the user says nobody knows: the value is no longer asked for'),
  });
  const completionsOf = (items: MissingItem[], entries: z.infer<typeof entry>[]) => {
    const seen = new Set<number>();
    return entries.map((e) => {
      const item = rowOf(items, e.person, 'has no such value to complete in this lab');
      if (seen.has(item.membershipId)) throw new Error(`${item.name} is given twice`);
      seen.add(item.membershipId);
      if (!!e.value === !!e.unknown) throw new Error(`${item.name}: give either a value or unknown`);
      const typed = !e.value ? '' : field === 'membership_type' ? MEMBERSHIP[e.value]
        : field === 'team' ? deps.teams.find((x) => x.toLowerCase() === e.value!.trim().toLowerCase()) ?? e.value : e.value;
      const completion = entryOf(field, { value: typed, unknown: !!e.unknown }, deps.teams);
      if (!completion || completion === 'invalid') {
        throw new Error(field === 'team' ? `no team « ${e.value} » in ${deps.lab}; teams: ${deps.teams.join(', ')}`
          : `« ${e.value} » is not a precise enough date for ${item.name}: YYYY-MM or YYYY-MM-DD, the year alone only before 2020`);
      }
      return { item, completion, shown: e.unknown ? t`unknown` : forCard(completion.arrivalDate ?? typed) };
    });
  };
  actions.push(pageAction({
    name: 'complete_missing_values',
    label: t`Complete memberships`,
    description: `Writes the ${field} of memberships of the list, as given by the user, or « unknown » (at most ${MAX_ITEMS} per ` +
      'approval). To accept what Druid proposes, use confirm_proposed_values when offered. Never invent a value.',
    kind: 'write',
    params: z.object({ entries: z.array(entry).min(1).max(MAX_ITEMS) }),
    check: free,
    preview: async ({ entries }) => ({ items: completionsOf(await loaded(), entries).map((c) => `${c.item.name} → ${c.shown}`) }),
    run: async ({ entries }) => {
      const { saved, failed } = await deps.complete(completionsOf(await loaded(), entries));
      flashHighlight(CAMPAIGN);
      return { output: { completed: saved, ...(failed.length ? { failed } : {}) }, change: t`${saved} membership(s) completed.` };
    },
  }));

  return {
    id: 'quality_campaign',
    layer: 'dialog',
    getContext: () => ({
      lab: deps.lab, field,
      ...(field === 'team' ? { teams: deps.teams } : {}),
      ...(deps.proposals.length ? {
        druid_proposals: deps.proposals.map((g) => ({ group: g.group, count: g.count, ...(g.value ? { value: forModel(g.value) } : {}) })),
      } : {}),
      ...(deps.missing ? {
        to_complete: deps.missing.length, page: deps.page + 1, pages: pagesOf(deps.missing.length),
        rows: deps.missing.slice(deps.page * deps.pageSize, (deps.page + 1) * deps.pageSize).map(row),
      } : { loading: true }),
    }),
    actions,
  };
}
