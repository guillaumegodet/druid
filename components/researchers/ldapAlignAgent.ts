/**
 * @file ldapAlignAgent.ts
 * @description The LDAP alignment as seen by the assistant (lib/pageAgent.ts). The screen: the records without uid and
 * their LDAP candidates (« Find missing »), the LDAP-authoritative fields to carry over (« Check existing ones »), the
 * tab, the two runs. Listing only reads; linking records and applying updates write after the user's approval, through
 * the same routes as the buttons; the merge of a duplicate only opens the merge assistant. The section: the « Arrivals
 * and departures » tab (date, view, categories), marking departures and attaching an arrival after approval, the
 * creation form filled from LDAP. Neither the email, the birth date nor the staff number goes to the model.
 * LdapAlignPage and LdapMovesPanel connect it.
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { flashHighlight, pageAction, type PageAction, type PageAgent, type PageSection } from '../../lib/pageAgent';
import { waitUntil } from '../../lib/pageKits/wait';
import { findByName } from '../../lib/globalPageActions';
import type { LdapCandidate, LdapAmbiguous, LdapCandidateMatch, LdapCandidatesDiff, LdapDiff, LdapResolved, LdapFieldChange } from '../../lib/directory/ldap';
import type { LdapArrival, LdapDeparture } from '../../lib/ldapMoves';
import type { MembershipCompletion } from '../../lib/directory/ports';
import { HR_ID_COLUMN } from '../../lib/hrId';
import { normalizeFuzzyDate } from '../../lib/dates';
import { completionOf, membershipTypeOfCategory, type ArrivalDraft } from '../../lib/followUpActions';
import { ARRIVAL_FIELDS, MEMBERSHIP } from './tasksAgent';

/** Tabs of the LDAP alignment page. */
export type LdapAlignMode = 'search' | 'verify' | 'moves';

export interface LdapAlignAgentDeps {
  mode: LdapAlignMode;
  /** Switches the tab; absent while a run is going on. */
  setMode?: (mode: LdapAlignMode) => void;
  candidates: LdapCandidatesDiff | null;
  candidatesRunning: boolean;
  updates: LdapDiff | null;
  syncRunning: boolean;
  /** Writes the uids, audited as the assistant's; throws on failure. Absent without the right to write. */
  link?: (entries: LdapResolved[]) => Promise<{ updated: number; skipped: number }>;
  /** Opens the merge assistant on the record without uid and the row of the same lab carrying the uid. */
  merge?: (rowIds: [number, number]) => void;
  /** Writes the LDAP values of the records given (ids G-…), audited as the assistant's; throws on failure. */
  update?: (ids: string[]) => Promise<number>;
  /** Starts the LDAP search of the records without uid (the page follows it). */
  runCandidates: () => void;
  /** Starts the LDAP sync (~93,000 accounts read); absent without server jobs. */
  runSync?: () => void;
}

const PAGE = '[data-agent-target="ldap-align"]';
const MOVES = '[data-agent-target="ldap-moves"]';
const MAX_ROWS = 8;
const MAX_LIST = 20;
const MAX_ITEMS = 50;
/** Fields whose values never go to the model (birth date, HR staff number). */
const PERSONAL_FIELDS = new Set(['DATE_DE_NAISSANCE_JJ_MM_AAAA', HR_ID_COLUMN]);

const recordId = (rowId: number) => `G-${rowId}`;
const nameOf = (c: { nom: string; prenom: string }) => `${String(c.nom).toUpperCase()} ${c.prenom}`.trim();
const stateOf = (etat?: string) => (etat === 'N' ? 'active' : etat === 'D' ? 'leaving' : etat || 'unknown');
/** An LDAP identity for the model: uid, name, state, category, corps. */
const identityOf = (m: LdapCandidateMatch) => ({
  uid: m.uid, name: m.displayName, state: stateOf(m.etat), ...(m.categorie ? { category: m.categorie } : {}), ...(m.empCorps ? { corps: m.empCorps } : {}),
});
const proposalOf = (p: LdapCandidate) => ({
  record_id: recordId(p.gristRowId), name: nameOf(p), lab: p.labo || '', matched_by: p.matchedBy ?? 'email', ldap: identityOf(p.ldap),
  ...(p.duplicateOf ? { uid_already_on: `${p.duplicateOf.name} (${p.duplicateOf.labo || '—'})` } : {}),
});
const homonymOf = (a: LdapAmbiguous) => ({ record_id: recordId(a.gristRowId), name: nameOf(a), lab: a.labo || '', candidates: a.candidates.map(identityOf) });
const changeOf = (c: LdapFieldChange) => (PERSONAL_FIELDS.has(c.field) ? { field: c.label, personal_value: true } : { field: c.label, before: c.before || '', after: c.after });
type UpdateRow = LdapDiff['aMettreAJour'][number];
const updateOf = (r: UpdateRow) => ({
  record_id: r.id, name: r.displayName, ...(r.labo !== undefined ? { lab: r.labo } : {}), changes: r.changes.map(changeOf),
  ...(r.hrIdConflict ? { different_staff_number: true } : {}),
});

export function buildLdapAlignAgent(deps: LdapAlignAgentDeps): PageAgent {
  const proposals = deps.candidates?.proposals ?? [];
  const ambiguous = deps.candidates?.ambiguous ?? [];
  const toUpdate = deps.updates?.aMettreAJour ?? [];
  const show = (mode: LdapAlignMode) => { if (deps.mode !== mode) deps.setMode?.(mode); };

  /** A record without uid of the « Find missing » tab, by its id (G-…) or its name. */
  const missingOf = (wanted: string): LdapCandidate | LdapAmbiguous => {
    const all: (LdapCandidate | LdapAmbiguous)[] = [...proposals, ...ambiguous];
    const byId = all.find((c) => recordId(c.gristRowId) === wanted.trim().toUpperCase());
    if (byId) return byId;
    const found = findByName(all, wanted, (c) => [`${c.prenom} ${c.nom}`, `${c.nom} ${c.prenom}`]);
    if (found.length === 1) return found[0];
    throw new Error(found.length
      ? `several records match « ${wanted} »: ${found.slice(0, 8).map((c) => `${nameOf(c)} (${recordId(c.gristRowId)}, ${c.labo})`).join(', ')} — give the record_id`
      : `« ${wanted} » has no LDAP candidate: list_ldap_candidates lists the records without uid`);
  };
  /** A record of the « To update » list, by its id or its name. */
  const updateRowOf = (wanted: string): UpdateRow => {
    const byId = toUpdate.find((r) => r.id === wanted.trim().toUpperCase());
    if (byId) return byId;
    const found = findByName(toUpdate, wanted, (r) => [r.displayName]);
    if (found.length === 1) return found[0];
    throw new Error(found.length
      ? `several records match « ${wanted} »: ${found.slice(0, 8).map((r) => `${r.displayName} (${r.id}${r.labo ? `, ${r.labo}` : ''})`).join(', ')} — give the record_id`
      : `« ${wanted} » has nothing to update from LDAP`);
  };
  const searchFilter = <T>(items: T[], search: string | undefined, names: (x: T) => string[]) =>
    (search?.trim() ? items.filter((x) => findByName([x], search, names).length > 0) : items);

  const actions: PageAction[] = [];
  if (deps.setMode) {
    const setMode = deps.setMode;
    actions.push(pageAction({
      name: 'set_ldap_alignment_mode',
      label: t`Switch the LDAP tab`,
      description: 'Shows a tab of the LDAP alignment: search (records without uid and their LDAP candidates), verify ' +
        '(LDAP fields to carry over to existing records, orphans), moves (staff accounts created or left since a date).',
      kind: 'read',
      params: z.object({ mode: z.enum(['search', 'verify', 'moves']) }),
      run: ({ mode }) => {
        const before = deps.mode;
        setMode(mode);
        return { output: { tab: mode }, change: t`LDAP tab: ${mode}`, undo: () => setMode(before) };
      },
    }));
  }

  actions.push(pageAction({
    name: 'list_ldap_candidates',
    label: t`List the LDAP candidates`,
    description: 'Lists records without uid with their LDAP candidates (« Find missing » tab): by email or by name (one ' +
      'candidate each), homonyms (several candidates to choose among), duplicates (the uid is already on another row). ' +
      'Optionally by part of the name or the lab.',
    kind: 'read',
    params: z.object({
      search: z.string().max(80).optional().describe('Part of the name, or a lab'),
      kind: z.enum(['email', 'name', 'homonyms', 'duplicates']).optional(),
    }),
    run: ({ search, kind }) => {
      if (!deps.candidates) throw new Error('the LDAP candidates are not loaded yet');
      show('search');
      const names = (c: LdapCandidate | LdapAmbiguous) => [`${c.prenom} ${c.nom}`, c.labo || ''];
      const single = searchFilter(proposals, search, names)
        .filter((p) => (kind === 'duplicates' ? !!p.duplicateOf : kind === 'email' || kind === 'name' ? (p.matchedBy ?? 'email') === kind && !p.duplicateOf : kind !== 'homonyms'));
      const homonyms = kind && kind !== 'homonyms' ? [] : searchFilter(ambiguous, search, names);
      flashHighlight(PAGE);
      return {
        output: {
          records: single.length + homonyms.length,
          single_candidate: single.slice(0, MAX_LIST).map(proposalOf),
          homonyms: homonyms.slice(0, MAX_LIST).map(homonymOf),
          ...(single.length + homonyms.length > MAX_LIST * 2 ? { truncated: true } : {}),
        },
      };
    },
  }));

  if (deps.link) {
    const link = deps.link;
    const item = z.object({ record: z.string().describe('record_id (G-…) or name'), uid: z.string().min(1).max(64) });
    /** The entries to write: the records named with their uid (one of their candidates), or every email match. */
    const resolve = ({ items, all_email_matches }: { items?: z.infer<typeof item>[]; all_email_matches?: boolean }) => {
      if (deps.candidatesRunning) throw new Error('the LDAP search is running: wait for its end');
      const out: { entry: LdapResolved; label: string; byName: boolean }[] = [];
      const seen = new Set<number>();
      const add = (c: LdapCandidate | LdapAmbiguous, match: LdapCandidateMatch, byName: boolean) => {
        if (seen.has(c.gristRowId)) throw new Error(`${nameOf(c)} is given twice`);
        seen.add(c.gristRowId);
        out.push({ entry: { gristRowId: c.gristRowId, email: c.email, ldap: match }, label: `${nameOf(c)} (${c.labo || '—'}) → ${match.uid} (${match.displayName})`, byName });
      };
      if (all_email_matches) for (const p of proposals) if ((p.matchedBy ?? 'email') === 'email' && !p.duplicateOf) add(p, p.ldap, false);
      for (const it of items ?? []) {
        const c = missingOf(it.record);
        if (all_email_matches && seen.has(c.gristRowId)) continue;
        const uid = it.uid.trim().toLowerCase();
        if ('candidates' in c) {
          const match = c.candidates.find((m) => m.uid.toLowerCase() === uid);
          if (!match) throw new Error(`${uid} is not a candidate of ${nameOf(c)}; candidates: ${c.candidates.map((m) => m.uid).join(', ')}`);
          const taken = deps.candidates?.uidTaken?.[`${match.uid}::${(c.labo || '').trim()}`] ?? deps.candidates?.uidTaken?.[match.uid.toLowerCase()];
          if (taken) throw new Error(`${match.uid} is already on ${taken.name} (${taken.labo || '—'}): linking would make a duplicate`);
          add(c, match, true);
        } else {
          if (c.ldap.uid.toLowerCase() !== uid) throw new Error(`the LDAP candidate of ${nameOf(c)} is ${c.ldap.uid}, not ${uid}`);
          if (c.duplicateOf) {
            throw new Error(c.duplicateOf.labo === (c.labo || '').trim()
              ? `${c.ldap.uid} is already on ${c.duplicateOf.name} in the same lab: merge the two rows (prepare_ldap_merge)`
              : `${c.ldap.uid} is already on ${c.duplicateOf.name} (${c.duplicateOf.labo}): add this membership to that record instead`);
          }
          add(c, c.ldap, c.matchedBy === 'name');
        }
      }
      if (!out.length) throw new Error('nothing to link: no record given, and no email match left');
      return out;
    };
    actions.push(pageAction({
      name: 'link_ldap_records',
      label: t`Link records to LDAP`,
      description: `Gives records without uid their LDAP uid, as ticking them and « Link selection » (at most ${MAX_ITEMS} ` +
        'per approval): writes the uid, and the title, grade and birth date when empty. items: the records with the uid ' +
        'chosen (the single candidate, or one of the homonyms); all_email_matches: every match by email, as ticked by default.',
      kind: 'write',
      params: z.object({ items: z.array(item).max(MAX_ITEMS).optional(), all_email_matches: z.boolean().optional() }),
      check: (args) => { resolve(args); },
      preview: (args) => {
        const out = resolve(args);
        const byName = out.filter((o) => o.byName).length;
        return { items: out.map((o) => o.label), ...(byName ? { note: t`${byName} matched by name or chosen among homonyms: less sure than the email.` } : {}) };
      },
      run: async (args) => {
        const out = resolve(args);
        const { updated, skipped } = await link(out.map((o) => o.entry));
        flashHighlight(PAGE);
        return { output: { linked: updated, ...(skipped ? { skipped_duplicates: skipped } : {}) }, change: t`${updated} record(s) linked to LDAP.` };
      },
    }));
  }

  if (deps.merge) {
    const merge = deps.merge;
    actions.push(pageAction({
      name: 'prepare_ldap_merge',
      label: t`Merge with the row carrying the uid`,
      description: 'Opens the merge assistant for a record without uid whose LDAP candidate is already on another row of ' +
        'the same lab (a duplicate). The user merges there.',
      kind: 'prepare',
      params: z.object({ record: z.string().describe('record_id (G-…) or name') }),
      run: ({ record }) => {
        const c = missingOf(record);
        if ('candidates' in c || !c.duplicateOf) throw new Error(`${nameOf(c)} is not a duplicate`);
        if (c.duplicateOf.labo !== (c.labo || '').trim()) throw new Error(`the uid is on a record of another lab (${c.duplicateOf.labo}): add this membership to it instead of merging`);
        show('search');
        merge([c.gristRowId, c.duplicateOf.gristRowId]);
        return { output: { merging: [recordId(c.gristRowId), recordId(c.duplicateOf.gristRowId)] } };
      },
    }));
  }

  actions.push(pageAction({
    name: 'run_ldap_candidate_search',
    label: t`Search LDAP for the records without uid`,
    description: 'Searches the LDAP staff for every record without uid (by email, then by name), as « Run LDAP search »; ' +
      'the candidates reload at the end.',
    kind: 'job',
    params: z.object({}),
    check: () => { if (deps.candidatesRunning) throw new Error('the LDAP search is already running'); },
    preview: () => ({ cost: t`Every record without uid; a few minutes.` }),
    run: () => { show('search'); deps.runCandidates(); return { output: { started: true, then: 'the candidates reload at the end' } }; },
  }));

  actions.push(pageAction({
    name: 'list_ldap_updates',
    label: t`List the LDAP updates`,
    description: 'Lists the existing records whose LDAP-authoritative fields differ (« Check existing ones » tab: status, ' +
      'grade, employment type, employment end, title…), and the orphans (uid gone from LDAP). Optionally by name or lab, ' +
      'by field label, or only the records holding another staff number than LDAP.',
    kind: 'read',
    params: z.object({
      search: z.string().max(80).optional().describe('Part of the name, or a lab'),
      field: z.string().max(40).optional().describe('Part of a field label, e.g. Grade, Statut'),
      different_staff_number: z.boolean().optional(),
    }),
    run: ({ search, field, different_staff_number }) => {
      if (!deps.updates) throw new Error('the LDAP comparison is not loaded yet');
      show('verify');
      const f = field?.trim().toLowerCase();
      const rows = searchFilter(toUpdate, search, (r) => [r.displayName, r.labo || ''])
        .filter((r) => (!f || r.changes.some((c) => c.label.toLowerCase().includes(f) || c.field.toLowerCase().includes(f))) && (!different_staff_number || r.hrIdConflict));
      flashHighlight(PAGE);
      const orphans = deps.updates.orphelins;
      return {
        output: {
          to_update: rows.length, records: rows.slice(0, MAX_LIST).map(updateOf),
          orphans: orphans.length, ...(orphans.length ? { first_orphans: orphans.slice(0, 10).map((o) => `${o.displayName} (${o.id})`) } : {}),
        },
      };
    },
  }));

  if (deps.update) {
    const update = deps.update;
    const resolve = ({ records, all }: { records?: string[]; all?: boolean }) => {
      if (deps.syncRunning) throw new Error('the LDAP sync is running: wait for its end');
      const rows = new Map<string, UpdateRow>();
      if (all) for (const r of toUpdate) if (!r.hrIdConflict) rows.set(r.id, r);
      for (const name of records ?? []) { const r = updateRowOf(name); rows.set(r.id, r); }
      if (!rows.size) throw new Error('nothing to update: no record given');
      return [...rows.values()];
    };
    actions.push(pageAction({
      name: 'apply_ldap_updates',
      label: t`Apply the LDAP updates`,
      description: `Writes the LDAP values to the records given, as ticking them and « Apply » (at most ${MAX_ITEMS} per ` +
        'approval). all: every record except those holding another staff number than LDAP (unticked by default: name ' +
        'them one by one after checking).',
      kind: 'write',
      params: z.object({ records: z.array(z.string()).max(MAX_ITEMS).optional().describe('record_id (G-…) or names'), all: z.boolean().optional() }),
      check: (args) => { resolve(args); },
      preview: (args) => {
        const rows = resolve(args);
        const risky = rows.filter((r) => r.hrIdConflict);
        return {
          items: rows.map((r) => `${r.displayName}${r.labo ? ` (${r.labo})` : ''} — ${r.changes.map((c) => `${c.label} : ${c.before || '∅'} → ${c.after}`).join(' ; ')}`),
          ...(risky.length ? { note: t`Another staff number than LDAP, check it is the same person: ${risky.map((r) => r.displayName).join(', ')}` } : {}),
        };
      },
      run: async (args) => {
        const rows = resolve(args);
        const updated = await update(rows.map((r) => r.id));
        flashHighlight(PAGE);
        return { output: { updated }, change: t`${updated} record(s) updated from LDAP.` };
      },
    }));
  }

  if (deps.runSync) {
    const runSync = deps.runSync;
    actions.push(pageAction({
      name: 'run_ldap_sync',
      label: t`Re-run the LDAP sync`,
      description: 'Reads LDAP again (every staff account, in the background) then recomputes what to carry over to the ' +
        'records, as « Re-run the LDAP sync ».',
      kind: 'job',
      params: z.object({}),
      check: () => { if (deps.syncRunning) throw new Error('the LDAP sync is already running'); },
      preview: () => ({ cost: t`About 93,000 LDAP accounts read in the background; several minutes.` }),
      run: () => { show('verify'); runSync(); return { output: { started: true, then: 'the comparison reloads at the end' } }; },
    }));
  }

  return {
    id: 'ldap_alignment',
    title: t`LDAP alignment`,
    getContext: () => ({
      tab: deps.mode,
      ...(deps.candidatesRunning ? { candidate_search: 'running' } : {}),
      ...(deps.syncRunning ? { sync: 'running' } : {}),
      ...(deps.candidates ? {
        without_uid: {
          by_email: proposals.filter((p) => (p.matchedBy ?? 'email') === 'email' && !p.duplicateOf).length,
          by_name: proposals.filter((p) => p.matchedBy === 'name' && !p.duplicateOf).length,
          duplicates: proposals.filter((p) => p.duplicateOf).length,
          homonyms: ambiguous.length,
        },
      } : {}),
      ...(deps.updates ? {
        to_update: toUpdate.length, different_staff_number: toUpdate.filter((r) => r.hrIdConflict).length,
        orphans: deps.updates.orphelins.length, ldap_without_record: deps.updates.ldapWithoutRecord.length,
      } : {}),
      ...(deps.mode === 'search' ? { first_rows: [...proposals.slice(0, MAX_ROWS).map(proposalOf), ...ambiguous.slice(0, 3).map(homonymOf)] } : {}),
      ...(deps.mode === 'verify' ? { first_rows: toUpdate.slice(0, MAX_ROWS).map(updateOf) } : {}),
    }),
    actions,
    suggestions: [t`Link the records matched by email`, t`Who has a grade to update?`],
  };
}

/** Account state of a departure for the model. */
const accountOf = (d: LdapDeparture) => (d.person.account?.state === 'A' ? 'grace_period' : d.person.account?.state === 'S' ? 'locked' : 'inactive');
const arrivalName = (a: LdapArrival) => `${a.lastName.toUpperCase()} ${a.firstName}`.trim();

export interface LdapMovesFilters {
  since: string;
  view: 'arrivals' | 'departures';
  /** Categories hidden from the arrivals. */
  hidden: string[];
  labOnly: boolean;
}

export interface LdapMovesSectionDeps {
  filters: LdapMovesFilters;
  applyFilters: (filters: LdapMovesFilters) => void;
  /** Categories of the arrivals, with their counts. */
  categories: string[];
  loading: boolean;
  /** Arrivals shown (filters applied) and departures since the date. */
  arrivals: LdapArrival[];
  departures: LdapDeparture[];
  /** `loadedSince`: date of the LDAP search shown; `error`: of the last search. */
  live: () => { filters: LdapMovesFilters; loadedSince: string; error: string; arrivals: LdapArrival[]; departures: LdapDeparture[] };
  /** Marks a departure, audited as the assistant's; throws on failure. Absent without the right to write. */
  markDeparted?: (d: LdapDeparture) => Promise<void>;
  /** Labs an arrival can be attached to (within the user's scope). */
  attachLabsOf: (a: LdapArrival) => string[];
  teamsOf: (lab: string) => string[];
  /** Creates the record of an arrival in a lab, audited as the assistant's. Absent without « Attach ». */
  attach?: (a: LdapArrival, lab: string, completion: Omit<MembershipCompletion, 'membershipId'>) => Promise<void>;
  /** Opens the creation form filled from LDAP. */
  create?: (uid: string) => void;
}

/** The « Arrivals and departures » tab of the LDAP alignment (LdapMovesPanel). */
export function buildLdapMovesSection(deps: LdapMovesSectionDeps): PageSection {
  const arrivalRow = (a: LdapArrival) => ({
    arrival: arrivalName(a), uid: a.uid, ...(a.categorie ? { category: a.categorie } : {}), labs: a.labs,
    created: a.upcoming ? 'to come' : a.createdAt, ...(a.dateFin ? { contract_end: a.dateFin } : {}),
  });
  const departureRow = (d: LdapDeparture) => ({
    person: d.researcher.displayName, record_id: d.researcher.id,
    labs: [...new Set((d.researcher.affiliations ?? []).filter((x) => !x.endDate).map((x) => x.structureName).filter(Boolean))],
    account: accountOf(d), since: d.since, ...(d.person.categorie ? { category: d.person.categorie } : {}),
  });
  const arrivalOf = (wanted: string): LdapArrival => {
    const byUid = deps.arrivals.find((a) => a.uid.toLowerCase() === wanted.trim().toLowerCase());
    if (byUid) return byUid;
    const found = findByName(deps.arrivals, wanted, (a) => [`${a.firstName} ${a.lastName}`, `${a.lastName} ${a.firstName}`]);
    if (found.length === 1) return found[0];
    throw new Error(found.length
      ? `several arrivals match « ${wanted} »: ${found.slice(0, 8).map((a) => `${arrivalName(a)} (${a.uid})`).join(', ')} — give the uid`
      : `« ${wanted} » is not among the arrivals shown: change the date or the categories first`);
  };
  const departureOf = (wanted: string): LdapDeparture => {
    const found = deps.departures.filter((d) => d.researcher.id === wanted.trim() || d.person.uid.toLowerCase() === wanted.trim().toLowerCase());
    const byName = found.length ? found : findByName(deps.departures, wanted, (d) => [`${d.researcher.firstName} ${d.researcher.lastName}`, `${d.researcher.lastName} ${d.researcher.firstName}`]);
    if (byName.length === 1) return byName[0];
    throw new Error(byName.length
      ? `several departures match « ${wanted} »: ${byName.slice(0, 8).map((d) => `${d.researcher.displayName} (${d.researcher.id})`).join(', ')}`
      : `« ${wanted} » is not among the departures since ${deps.filters.since}`);
  };

  const actions: PageAction[] = [pageAction({
    name: 'filter_ldap_moves',
    label: t`Filter the arrivals and departures`,
    description: 'Arrivals and departures tab: the date since which LDAP accounts were created or left (searches LDAP ' +
      'again), the list shown, the categories of the arrivals shown (the others hidden), the arrivals assigned to a lab only.',
    kind: 'read',
    params: z.object({
      since: z.string().max(10).optional().describe('YYYY-MM-DD'),
      view: z.enum(['arrivals', 'departures']).optional(),
      categories: z.array(z.string()).max(30).optional().describe('Categories of the arrivals to show, among those listed'),
      lab_only: z.boolean().optional(),
    }),
    run: async ({ since, view, categories, lab_only }) => {
      const before = deps.filters;
      let date = before.since;
      if (since) {
        const d = normalizeFuzzyDate(since);
        if (!d || d.length !== 10) throw new Error(`« ${since} » is not a full date (YYYY-MM-DD)`);
        if (d > new Date().toISOString().slice(0, 10)) throw new Error('the date is in the future');
        date = d;
      }
      let hidden = before.hidden;
      if (categories) {
        const wanted = categories.map((c) => {
          const found = deps.categories.find((k) => k.toLowerCase() === c.trim().toLowerCase());
          if (found === undefined) throw new Error(`no category « ${c} »; categories: ${deps.categories.join(', ')}`);
          return found;
        });
        // Categories hidden but absent from this list stay hidden.
        hidden = [...before.hidden.filter((h) => !deps.categories.includes(h)), ...deps.categories.filter((k) => !wanted.includes(k))];
      }
      const next: LdapMovesFilters = { since: date, view: view ?? before.view, hidden, labOnly: lab_only ?? before.labOnly };
      deps.applyFilters(next);
      await waitUntil(() => { const l = deps.live(); return l.loadedSince === next.since || !!l.error; }, 30000, 200);
      const shown = deps.live();
      if (shown.error) throw new Error(shown.error);
      flashHighlight(MOVES);
      return {
        output: {
          since: next.since, arrivals: shown.arrivals.length, departures: shown.departures.length,
          first_rows: next.view === 'arrivals' ? shown.arrivals.slice(0, MAX_ROWS).map(arrivalRow) : shown.departures.slice(0, MAX_ROWS).map(departureRow),
        },
        change: t`Arrivals and departures since ${next.since}`,
        undo: () => deps.applyFilters(before),
      };
    },
  })];

  if (deps.markDeparted) {
    const markDeparted = deps.markDeparted;
    actions.push(pageAction({
      name: 'mark_ldap_departed',
      label: t`Mark as left`,
      description: 'Marks records whose LDAP account left as « Left », as « Mark as left »: status DEPART, employment and ' +
        `membership end on the date the account left. At most ${MAX_ITEMS} per approval.`,
      kind: 'write',
      params: z.object({ people: z.array(z.string()).min(1).max(MAX_ITEMS).describe('Names, record ids or uids of the departures listed') }),
      check: ({ people }) => { people.forEach(departureOf); },
      preview: ({ people }) => ({ items: people.map(departureOf).map((d) => `${d.researcher.displayName} — ${t`left on ${d.since}`}`) }),
      run: async ({ people }) => {
        const failed: string[] = [];
        let done = 0;
        for (const d of people.map(departureOf)) {
          try { await markDeparted(d); done++; } catch (e) { failed.push(`${d.researcher.displayName}: ${e instanceof Error ? e.message : String(e)}`); }
        }
        if (!done) throw new Error(failed.join('; '));
        return { output: { marked: done, ...(failed.length ? { failed } : {}) }, change: t`${done} record(s) marked as left.` };
      },
    }));
  }

  if (deps.attach) {
    const attach = deps.attach;
    const params = z.object({
      arrival: z.string().describe('Name or uid of an arrival listed'),
      lab: z.string().max(40).optional().describe('One of its labs; the first one by default'),
      membership_type: z.enum(Object.keys(MEMBERSHIP) as [string, ...string[]]).optional().describe('Proposed from the LDAP category when not given'),
      arrival_date: z.string().max(10).optional().describe('YYYY-MM or YYYY-MM-DD; the account creation by default'),
      team: z.string().max(100).optional().describe('A team of the lab'),
      unknown: z.array(z.enum(ARRIVAL_FIELDS)).optional().describe('Fields the user says nobody knows'),
    });
    const completion = (args: z.infer<typeof params>) => {
      const a = arrivalOf(args.arrival);
      const labs = deps.attachLabsOf(a);
      if (!labs.length) throw new Error(`${arrivalName(a)} is assigned to none of your labs: create the record instead`);
      const lab = args.lab ? labs.find((l) => l.toLowerCase() === args.lab!.trim().toLowerCase()) : labs[0];
      if (!lab) throw new Error(`${arrivalName(a)} can be attached to: ${labs.join(', ')}`);
      const teams = deps.teamsOf(lab);
      const team = args.team ? teams.find((x) => x.toLowerCase() === args.team!.trim().toLowerCase()) : undefined;
      if (args.team && !team) throw new Error(`no team « ${args.team} » in ${lab}; teams: ${teams.join(', ') || 'none'}`);
      const draft: ArrivalDraft = {
        membershipType: args.membership_type ? MEMBERSHIP[args.membership_type] : membershipTypeOfCategory(a.categorie),
        arrivalDate: args.arrival_date ?? (a.upcoming ? '' : a.createdAt || ''),
        team: team ?? '',
        unknown: args.unknown ?? [],
      };
      const fields = teams.length ? [...ARRIVAL_FIELDS] : ARRIVAL_FIELDS.filter((f) => f !== 'team');
      const out = completionOf(draft, fields, teams);
      if (!out) throw new Error(`answer ${fields.join(', ')} (or give them as unknown)${teams.length ? `; teams of ${lab}: ${teams.join(', ')}` : ''}`);
      return { a, lab, out };
    };
    actions.push(pageAction({
      name: 'attach_ldap_arrival',
      label: t`Attach an arrival`,
      description: 'Creates the record of an LDAP arrival in one of its labs, as « Attach »: filled from LDAP, membership ' +
        'with type, arrival date and team, confirmed by the lab.',
      kind: 'write',
      params,
      check: (args) => { completion(args); },
      preview: (args) => {
        const { a, lab, out } = completion(args);
        return { changes: [
          { field: t`Record`, before: '', after: `${arrivalName(a)} (${a.uid})` },
          { field: t`Lab`, before: '', after: lab },
          ...(out.membershipType ? [{ field: t`Membership type`, before: '', after: out.membershipType }] : []),
          ...(out.arrivalDate ? [{ field: t`Arrival date`, before: '', after: out.arrivalDate }] : []),
          ...(out.team ? [{ field: t`Team`, before: '', after: out.team }] : []),
          ...(out.unknown ?? []).map((f) => ({ field: f, before: '', after: t`unknown` })),
        ] };
      },
      run: async (args) => {
        const { a, lab, out } = completion(args);
        await attach(a, lab, out);
        return { output: { attached: arrivalName(a), lab }, change: t`${arrivalName(a)} attached to ${lab}.` };
      },
    }));
  }

  if (deps.create) {
    const create = deps.create;
    actions.push(pageAction({
      name: 'create_record_from_ldap',
      label: t`Create the record from LDAP`,
      description: 'Opens the creation form of an arrival filled from LDAP, as « Create »; the user checks and saves it.',
      kind: 'prepare',
      params: z.object({ arrival: z.string().describe('Name or uid of an arrival listed') }),
      run: ({ arrival }) => {
        const a = arrivalOf(arrival);
        create(a.uid);
        return { output: { creating: arrivalName(a) } };
      },
    }));
  }

  return {
    id: 'ldap_moves',
    getContext: () => ({
      since: deps.filters.since, view: deps.filters.view, ...(deps.loading ? { loading: true } : {}),
      arrivals: deps.arrivals.length, departures: deps.departures.length,
      ...(deps.filters.hidden.length ? { hidden_categories: deps.filters.hidden } : {}), ...(deps.filters.labOnly ? { lab_only: true } : {}),
      first_rows: deps.filters.view === 'arrivals' ? deps.arrivals.slice(0, MAX_ROWS).map(arrivalRow) : deps.departures.slice(0, MAX_ROWS).map(departureRow),
    }),
    actions,
  };
}
