/**
 * @file unifiedAlignAgent.ts
 * @description The unified alignment of the researchers' identifiers as seen by the assistant (lib/pageAgent.ts): the
 * mode, the filters, the records listed with what each source proposes, and the actions. Filtering and explaining a
 * record only change the display; accepting candidates, rejecting one, settling a name mismatch and updating a replaced
 * IdRef write to the database after the user's approval, through the same routes as the buttons. A search (all the
 * records of the filters, or one record) and its stop are jobs, approved with the records and the calls they cost.
 * UnifiedAlignPage connects it.
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { flashHighlight, pageAction, type PageAction, type PageAgent } from '../../lib/pageAgent';
import { afterFilters } from '../../lib/pageKits/wait';
import { findByName, resolveNames } from '../../lib/globalPageActions';
import {
  ALIGN_SOURCE_META, unifiedAmbigKey, unifiedCandidateId, unifiedFillKey,
  type AlignCandidate, type AlignGroup, type AlignMode, type IdrefCandidate, type PersonAlignCell, type PersonAlignRow,
  type UnifiedAlignSource, type UnifiedArbitrateDecision,
} from '../../lib/directory/alignments';
import type { AlignFamily } from '../../lib/followUpFamilies';
import { estimateCost, exceedsBudget, SCOPUS_DEFAULT_LIMIT, type AlignEstimate, type UnifiedRunProgress } from '../../lib/unifiedAlignRuns';
import type { AlignLaunchChoice } from './AlignLaunchModal';

type Candidate = AlignCandidate | IdrefCandidate;

export interface AlignAgentFilters {
  lab: string;
  group: AlignGroup;
  source: UnifiedAlignSource | '';
  family: AlignFamily | '';
  /** Kind of work (the stat cards): strong candidates, ambiguous cases, name mismatches and replaced records, conflicts. */
  kind: AlignKind | '';
}

export type AlignKind = 'strong' | 'ambiguous' | 'arbitrate' | 'conflict';

/** Searches of the page: the launch window's estimate and launch, the stop of a source. Absent without server jobs. */
export interface AlignSearchDeps {
  estimate: () => Promise<AlignEstimate>;
  launch: (choice: AlignLaunchChoice) => void;
  /** Stops the run of a source (the records in progress finish, what was found is kept). */
  stop?: (src: UnifiedAlignSource) => Promise<void>;
  progress: Partial<Record<UnifiedAlignSource, UnifiedRunProgress>> | null;
  /** Correspondent of « Mon suivi »: one of its labs, the records never searched, no cap. */
  restricted: boolean;
}

/** What « Apply » sends: the server rebuilds the writes from its own diff. */
export interface AlignAgentSelection {
  selected: string[];
  chosen: Record<string, string>;
}

export interface UnifiedAlignAgentDeps {
  filters: AlignAgentFilters;
  applyFilters: (filters: AlignAgentFilters) => void;
  labs: string[];
  sources: UnifiedAlignSource[];
  /** Records listed (filters applied), in their order. */
  rows: PersonAlignRow[];
  counts: { strong: number; ambiguous: number; arbitrate: number; conflicts: number };
  /** Opens the drawer of a record's source (null closes it). */
  openCell: (key: string | null) => void;
  openKey: string | null;
  /** Writes the accepted candidates (audited as made by the assistant); returns the number of records written. Absent
   * on a read-only instance. */
  apply?: (selection: AlignAgentSelection) => Promise<number>;
  /** Rejects a candidate (« Wrong candidate ») or flags a mixed identity; false when it failed. */
  reject?: (src: UnifiedAlignSource, row: PersonAlignRow, candidate: Candidate, candidateCount: number, mixed: boolean, note: string) => Promise<boolean>;
  live: () => { filters: AlignAgentFilters; rows: PersonAlignRow[] };
  mode: AlignMode;
  /** Switches between « Find missing » and « Check existing ones » (reloads the records); absent while a search runs. */
  setMode?: (mode: AlignMode) => void;
  /** Opens the « Structures » tab (identifiers of the labs); absent when the instance has none. */
  openStructures?: () => void;
  /** Writes the decision on a name mismatch (IdRef, check mode), audited as the assistant's; the number of records written. */
  arbitrate?: (row: PersonAlignRow, decision: UnifiedArbitrateDecision) => Promise<number>;
  /** Writes the new PPN of a replaced IdRef record, audited as the assistant's. */
  redirect?: (row: PersonAlignRow, ppn: string) => Promise<number>;
  search?: AlignSearchDeps;
  /** Ticks or decisions of the user not applied yet: a search would clear them. */
  unsaved: boolean;
}

const FILTERS = '[data-agent-target="align-filters"]';
const TABLE = '[data-agent-target="align-table"]';
const MAX_ROWS = 10;
const MAX_ITEMS = 20;

const GROUPS = { staff: 'personnel', phd_students: 'doctorants', no_research_duty: 'hors_recherche' } as const;
type GroupKey = keyof typeof GROUPS;
const groupKeyOf = (g: AlignGroup): GroupKey => (Object.keys(GROUPS) as GroupKey[]).find((k) => GROUPS[k] === g) ?? 'staff';

const isMulti = (src: UnifiedAlignSource) => src !== 'idref' && !!ALIGN_SOURCE_META[src].multi;
const sourceLabel = (s: UnifiedAlignSource) => (s === 'idref' ? 'IdRef' : ALIGN_SOURCE_META[s].label);
const KINDS: AlignKind[] = ['strong', 'ambiguous', 'arbitrate', 'conflict'];
const ARBITRATE: Record<string, UnifiedArbitrateDecision> = { same_person: 'confirm', detach: 'detach' };
const runningSources = (p: AlignSearchDeps['progress']) => (Object.keys(p ?? {}) as UnifiedAlignSource[]).filter((s) => p?.[s]?.running);
/** Calls of a run as a sentence part: « ≈ 120 requests », « ≈ 300 search + 40 author ». */
const costText = (unit: Record<string, number>, n: number) => {
  const cost = estimateCost(unit, n);
  return Object.keys(cost).length ? `≈ ${Object.entries(cost).map(([pool, c]) => (pool === 'requests' ? `${c} requests` : `${c} ${pool}`)).join(' + ')}` : '';
};

/** A candidate as the model needs it to explain a match: who, how strong, on what evidence. */
const candidateOf = (src: UnifiedAlignSource, c: Candidate, kind: 'strong' | 'to_choose') => {
  if (src === 'idref') {
    const i = c as IdrefCandidate;
    return {
      id: i.ppn, kind, name: i.fullName, ...(i.job ? { job: i.job } : {}), ...(i.birth ? { birth: i.birth } : {}),
      ...(i.affiliations?.length ? { affiliations: i.affiliations.slice(0, 3).map((a) => `${a.label} ${a.dates}`.trim()) } : {}),
      ...(i.orcid ? { orcid: i.orcid } : {}), ...(i.idhal ? { idhal: i.idhal } : {}),
    };
  }
  const a = c as AlignCandidate;
  return {
    id: a.id, kind, name: a.fullName, ...(a.score ? { score: a.score } : {}),
    ...(a.matchedIds?.length ? { shared_identifiers: a.matchedIds } : {}),
    ...(a.evidence?.length ? { evidence: a.evidence.slice(0, 5) } : {}),
    ...(a.details?.length ? { details: a.details.slice(0, 5) } : {}),
    ...(a.suspect?.length ? { mixed_identity_signals: a.suspect } : {}),
    ...(a.emptyRecord ? { empty_profile: true } : {}),
  };
};

/** Candidates of a cell: strong ones (to tick), then those to choose among. */
const candidatesOf = (src: UnifiedAlignSource, cell: PersonAlignCell | undefined) => [
  ...(cell?.fill ?? []).map((f) => ({ candidate: f.candidate, kind: 'strong' as const, count: 1 })),
  ...(cell?.ambiguous?.candidates ?? []).map((c, _, all) => ({ candidate: c, kind: 'to_choose' as const, count: all.length })),
].map((x) => ({ ...x, id: unifiedCandidateId(src, x.candidate) }));

/** One record of the list for the model: what each source has to do, without the details. */
const rowOf = (r: PersonAlignRow, sources: UnifiedAlignSource[]) => ({
  record_id: r.id, name: r.displayName || r.uid, lab: r.labo || '',
  sources: Object.fromEntries(sources.filter((s) => r.sources[s] && r.sources[s]!.status !== 'none' && r.sources[s]!.status !== 'present')
    .map((s) => [s, { status: r.sources[s]!.status, candidates: candidatesOf(s, r.sources[s]).length }])),
});

export function buildUnifiedAlignAgent(deps: UnifiedAlignAgentDeps): PageAgent {
  const sourceEnum = z.enum(deps.sources as [UnifiedAlignSource, ...UnifiedAlignSource[]]);
  /** A record of the list, by its record_id or its name. */
  const recordOf = (record: string): PersonAlignRow => {
    const byId = deps.rows.find((r) => r.id === record);
    if (byId) return byId;
    const found = findByName(deps.rows, record, (r) => [r.displayName, r.uid].filter(Boolean));
    if (found.length === 1) return found[0];
    throw new Error(found.length
      ? `several records match « ${record} »: ${found.slice(0, 8).map((r) => `${r.displayName} (${r.id})`).join(', ')} — give the record_id`
      : `« ${record} » is not in the list shown: filter the list first`);
  };
  /** A candidate a source proposes for a record of the list. */
  const candidateIn = (record: string, src: UnifiedAlignSource, id: string) => {
    const row = recordOf(record);
    const found = candidatesOf(src, row.sources[src]).find((c) => c.id.toLowerCase() === id.trim().toLowerCase());
    if (!found) {
      const known = candidatesOf(src, row.sources[src]).map((c) => c.id);
      throw new Error(`${src} proposes no candidate ${id} for ${row.displayName}; candidates: ${known.join(', ') || 'none'}`);
    }
    return { row, ...found };
  };
  const item = z.object({ record: z.string().describe('record_id (G-…) or name'), source: sourceEnum, candidate_id: z.string() });
  /** The selection of « Apply » for the items: strong candidates ticked, candidates to choose chosen. */
  const selectionOf = (items: z.infer<typeof item>[]): AlignAgentSelection => {
    const selected: string[] = [];
    const chosen: Record<string, string> = {};
    const perCell = new Map<string, string[]>();
    for (const it of items) {
      const { row, id, kind } = candidateIn(it.record, it.source, it.candidate_id);
      const cellKey = unifiedAmbigKey(row.id, it.source);
      const ids = [...(perCell.get(cellKey) ?? []), id];
      if (ids.length > 1 && !isMulti(it.source)) throw new Error(`${it.source} takes one identifier per record: choose one candidate for ${row.displayName}`);
      perCell.set(cellKey, ids);
      if (kind === 'strong') selected.push(unifiedFillKey(row.id, it.source, id));
      else chosen[cellKey] = [...(chosen[cellKey] || '').split('|').filter(Boolean), id].join('|');
    }
    return { selected, chosen };
  };

  const filterParams = z.object({
    lab: z.string().optional().describe(`Lab acronym (empty = all). Known: ${deps.labs.slice(0, 40).join(', ')}`),
    group: z.enum(Object.keys(GROUPS) as [GroupKey, ...GroupKey[]]).optional().describe('staff (default), phd_students, no_research_duty'),
    source: sourceEnum.optional().describe('Only what this source proposes'),
    family: z.enum(['proposed', 'review']).optional().describe('proposed: identifiers to accept; review: cases to examine'),
    kind: z.enum(KINDS as [AlignKind, ...AlignKind[]]).optional()
      .describe('strong: candidates to check; ambiguous: several candidates; arbitrate: name mismatches and replaced IdRef records; conflict'),
  });

  const actions: PageAction[] = [
    pageAction({
      name: 'filter_alignment',
      label: t`Filter the alignment`,
      description: 'Filters the records with something to do. The filters given replace ALL the current ones. Returns ' +
        'the number of records and the first ones, with the status of each source (strong: candidate to accept; ' +
        'ambiguous: several candidates to choose among; conflict, arbitrate, redirect: to examine).',
      kind: 'read',
      params: filterParams,
      run: async (args) => {
        const before = deps.filters;
        const next: AlignAgentFilters = {
          lab: args.lab ? resolveNames(deps.labs, [args.lab], 'lab')[0] : '',
          group: GROUPS[args.group ?? 'staff'], source: args.source ?? '', family: args.family ?? '', kind: args.kind ?? '',
        };
        deps.applyFilters(next);
        flashHighlight(FILTERS);
        const shown = await afterFilters(deps.live, next);
        return {
          output: { results: shown.rows.length, first_rows: shown.rows.slice(0, 5).map((r) => rowOf(r, deps.sources)) },
          change: t`alignment filtered: ${shown.rows.length} records`,
          undo: () => deps.applyFilters(before),
        };
      },
    }),
    pageAction({
      name: 'explain_record',
      label: t`Explain a record`,
      description: 'Opens what a source proposes for a record of the list and returns the values already in the ' +
        'record, the candidates (strong ones first) with their score, shared identifiers and evidence, and the cases ' +
        'to examine. Use it before accepting or rejecting.',
      kind: 'read',
      params: z.object({ record: z.string().describe('record_id (G-…) or name'), source: sourceEnum.optional() }),
      run: ({ record, source }) => {
        const row = recordOf(record);
        const src = source ?? deps.sources.find((s) => candidatesOf(s, row.sources[s]).length) ?? deps.sources.find((s) => row.sources[s]);
        if (!src) throw new Error(`nothing to do for ${row.displayName}`);
        const cell = row.sources[src];
        const before = deps.openKey;
        deps.openCell(unifiedAmbigKey(row.id, src));
        flashHighlight(TABLE);
        return {
          output: {
            record_id: row.id, name: row.displayName, lab: row.labo || '', source: src, status: cell?.status ?? 'none',
            already_in_record: cell?.existing ?? [],
            one_identifier_only: !isMulti(src),
            candidates: candidatesOf(src, cell).map((c) => candidateOf(src, c.candidate, c.kind)),
            ...(cell?.conflicts?.length ? { to_examine: cell.conflicts.map((c) => `${c.reason}: ${c.detail}`) } : {}),
            ...(cell?.arbitrate ? {
              name_mismatch: {
                idref: cell.arbitrate.ppn, idref_name: cell.arbitrate.notice.fullName, record_name: cell.arbitrate.displayName,
                probable_error: cell.arbitrate.suspect, idref_says: candidateOf('idref', cell.arbitrate.notice, 'strong'),
                settle_with: 'arbitrate_name_mismatch: same_person or detach',
              },
            } : {}),
            ...(cell?.redirection ? {
              replaced_idref: { old: cell.redirection.ppn, new: cell.redirection.newPpn, name_mismatch: cell.redirection.nameMismatch, update_with: 'update_replaced_idref' },
            } : {}),
            other_sources: Object.keys(rowOf(row, deps.sources).sources).filter((s) => s !== src),
          },
          change: t`${row.displayName}: ${src} opened`,
          undo: () => deps.openCell(before),
        };
      },
    }),
  ];
  if (deps.apply) {
    const apply = deps.apply;
    const params = z.object({ items: z.array(item).min(1).max(MAX_ITEMS) });
    actions.push(pageAction({
      name: 'accept_candidates',
      label: t`Accept candidates`,
      description: `Writes the identifiers of the candidates given into the records (at most ${MAX_ITEMS} at once), ` +
        'as « Apply » does. Only candidates explain_record or filter_alignment showed; one per record for a ' +
        'single-identifier source. The list is shown to the user, who approves it or not.',
      kind: 'write',
      params,
      check: ({ items }) => { selectionOf(items); },
      run: async ({ items }) => {
        const written = await apply(selectionOf(items));
        flashHighlight(TABLE);
        return { output: { records_written: written }, change: t`${written} record(s) written to the directory` };
      },
    }));
  }
  if (deps.reject) {
    const reject = deps.reject;
    const params = z.object({
      record: z.string(), source: sourceEnum, candidate_id: z.string(),
      mixed_identity: z.boolean().optional().describe('true: the profile mixes several people (ticket), not just a wrong person'),
      note: z.string().max(300).optional().describe('Why (kept in the review table)'),
    });
    actions.push(pageAction({
      name: 'reject_candidate',
      label: t`Reject a candidate`,
      description: 'Rejects one candidate of a record: it will not be proposed again (« Wrong candidate »), or, with ' +
        'mixed_identity, flags a profile mixing several people. Writes to the review table of the source.',
      kind: 'write',
      params,
      check: ({ record, source, candidate_id }) => { candidateIn(record, source, candidate_id); },
      run: async ({ record, source, candidate_id, mixed_identity, note }) => {
        const { row, candidate, count, id } = candidateIn(record, source, candidate_id);
        if (!(await reject(source, row, candidate, count, !!mixed_identity, note ?? ''))) throw new Error('the rejection failed: see the message on the page');
        return {
          output: { record_id: row.id, source, candidate_id: id, decision: mixed_identity ? 'mixed_identity' : 'rejected' },
          change: mixed_identity ? t`${id} flagged as mixed identity` : t`${id} rejected for ${row.displayName}`,
        };
      },
    }));
  }

  if (deps.setMode) {
    const setMode = deps.setMode;
    actions.push(pageAction({
      name: 'set_alignment_mode',
      label: t`Change the alignment mode`,
      description: 'search: find the identifiers missing from the records; verify: check the identifiers already in the ' +
        'records (name mismatches, replaced IdRef records, closed profiles). Reloads the list.',
      kind: 'read',
      params: z.object({ mode: z.enum(['search', 'verify']) }),
      run: ({ mode }) => {
        const before = deps.mode;
        if (mode === before) return { output: { mode, unchanged: true } };
        setMode(mode);
        return { output: { mode, then: 'the list reloads: read it again before acting' }, change: t`mode changed`, undo: () => setMode(before) };
      },
    }));
  }
  if (deps.openStructures) {
    const open = deps.openStructures;
    actions.push(pageAction({
      name: 'open_structures_alignment',
      label: t`Open the alignment of the structures`,
      description: 'Opens the « Structures » tab: the identifiers of the labs (RNSR, ROR, HAL…) and their candidates.',
      kind: 'read',
      params: z.object({}),
      run: () => { open(); return { output: { opened: 'structures' } }; },
    }));
  }
  /** The cell of a record that holds a name mismatch or a replaced record (IdRef, check mode). */
  const idrefCell = (record: string, what: 'arbitrate' | 'redirection') => {
    const row = recordOf(record);
    const cell = row.sources.idref;
    if (!cell?.[what]) throw new Error(`${row.displayName} has no ${what === 'arbitrate' ? 'name mismatch' : 'replaced IdRef record'} to settle${deps.mode === 'search' ? ' (they show in the verify mode)' : ''}`);
    return { row, cell };
  };
  if (deps.arbitrate) {
    const arbitrate = deps.arbitrate;
    const params = z.object({
      record: z.string().describe('record_id (G-…) or name'),
      decision: z.enum(['same_person', 'detach']).describe('same_person: the IdRef record is the person despite the names (validated); detach: wrong person, the IdRef is removed from the record'),
    });
    actions.push(pageAction({
      name: 'arbitrate_name_mismatch',
      label: t`Settle a name mismatch`,
      description: 'Settles a name mismatch between a record and its IdRef record (verify mode), as « Same person » or ' +
        '« Detach »: same_person also copies the ORCID and IdHAL of the IdRef record when the record has none.',
      kind: 'write',
      params,
      check: ({ record }) => { idrefCell(record, 'arbitrate'); },
      preview: ({ record, decision }) => {
        const { cell } = idrefCell(record, 'arbitrate');
        const a = cell.arbitrate!;
        return decision === 'detach'
          ? { changes: [{ field: 'IdRef', before: a.ppn, after: '—' }] }
          : { changes: [{ field: t`Name checked (IdRef)`, before: '—', after: `${a.ppn} — ${a.notice.fullName}` }, ...a.proposals.map((p) => ({ field: p.label || p.field, before: '—', after: p.after }))] };
      },
      run: async ({ record, decision }) => {
        const { row } = idrefCell(record, 'arbitrate');
        const written = await arbitrate(row, ARBITRATE[decision]);
        if (!written) throw new Error('nothing was written: see the message on the page');
        return { output: { record_id: row.id, decision }, change: t`${row.displayName}: name mismatch settled` };
      },
    }));
  }
  if (deps.redirect) {
    const redirect = deps.redirect;
    actions.push(pageAction({
      name: 'update_replaced_idref',
      label: t`Update a replaced IdRef`,
      description: 'Writes the new PPN of an IdRef record ABES merged or replaced (verify mode), as « Update ».',
      kind: 'write',
      params: z.object({ record: z.string().describe('record_id (G-…) or name') }),
      check: ({ record }) => { idrefCell(record, 'redirection'); },
      preview: ({ record }) => {
        const r = idrefCell(record, 'redirection').cell.redirection!;
        return { changes: [{ field: 'IdRef', before: r.ppn, after: r.newPpn }], ...(r.nameMismatch ? { note: t`The name of the new record differs from the record's.` } : {}) };
      },
      run: async ({ record }) => {
        const { row, cell } = idrefCell(record, 'redirection');
        if (!(await redirect(row, cell.redirection!.ppn))) throw new Error('nothing was written: see the message on the page');
        return { output: { record_id: row.id, idref: cell.redirection!.newPpn }, change: t`IdRef of ${row.displayName} updated` };
      },
    }));
  }
  if (deps.search) {
    const search = deps.search;
    const running = runningSources(search.progress);
    const free = () => {
      if (runningSources(search.progress).length) throw new Error(`a search is running (${runningSources(search.progress).join(', ')}): wait for its end or stop it`);
      if (deps.unsaved) throw new Error('the user has ticks or decisions not applied yet, which a search clears: ask them to apply or clear them first');
    };
    /** Records and calls of a search of the filtered lab and group, as the launch window computes them. */
    const plan = async (sources: UnifiedAlignSource[] | undefined, all: boolean) => {
      if (search.restricted && !deps.filters.lab) throw new Error('choose one of your labs first (filter_alignment lab)');
      if (search.restricted && all) throw new Error('a correspondent searches only the records never searched');
      const estimate = await search.estimate();
      const wanted = (sources?.length ? sources : deps.sources).filter((s) => estimate.sources[s]);
      const items: string[] = [];
      const chosen: UnifiedAlignSource[] = [];
      const limits: AlignLaunchChoice['limits'] = {};
      for (const s of wanted) {
        const e = estimate.sources[s]!;
        const count = all ? e.eligible : e.pending;
        if (!count) continue;
        const limit = s === 'scopus' && !search.restricted ? SCOPUS_DEFAULT_LIMIT : 0;
        const size = limit ? Math.min(count, limit) : count;
        if (s === 'scopus' && exceedsBudget(e.unit || {}, size, estimate.scopus.pools)) {
          throw new Error(`Scopus: ${size} records exceed the Elsevier calls left this week: leave scopus out, or let the user set a cap in « Search everywhere… »`);
        }
        if (limit && count > limit) limits[s] = limit;
        chosen.push(s);
        items.push(`${sourceLabel(s)} : ${size} ${costText(e.unit || {}, size)}`.trim());
      }
      if (!chosen.length) throw new Error(`no record to search${all ? '' : ' (every record was searched: all=true searches them again)'} for these filters`);
      return { choice: { sources: chosen, force: all, limits }, items };
    };
    actions.push(pageAction({
      name: 'run_alignment_search',
      label: t`Search the identifiers`,
      description: 'Searches the sources for the records of the lab and group filtered, as « Search everywhere… »: by ' +
        'default the records never searched, every source with some. The user approves the records and the calls per ' +
        'source. Runs in the background; the list reloads at the end.',
      kind: 'job',
      params: z.object({
        sources: z.array(sourceEnum).optional().describe('Default: every source with records to search'),
        all: z.boolean().optional().describe('true: search again the records already searched'),
      }),
      check: () => free(),
      preview: async ({ sources, all }) => {
        const { items } = await plan(sources, !!all);
        return { items, cost: t`Lab: ${deps.filters.lab || '—'}, group: ${groupKeyOf(deps.filters.group)}. Runs in the background.` };
      },
      run: async ({ sources, all }) => {
        const { choice } = await plan(sources, !!all);
        search.launch(choice);
        return { output: { started: choice.sources, then: 'the list reloads at the end' } };
      },
    }));
    if (!search.restricted) {
      actions.push(pageAction({
        name: 'search_one_record',
        label: t`Search one record`,
        description: 'Searches one source for one record of the list, even if already searched (« Search this record »).',
        kind: 'job',
        params: z.object({ record: z.string().describe('record_id (G-…) or name'), source: sourceEnum }),
        check: ({ record }) => { free(); recordOf(record); },
        preview: ({ record, source }) => ({ items: [`${recordOf(record).displayName} — ${sourceLabel(source)}`], cost: t`One record: a few requests.` }),
        run: ({ record, source }) => {
          const row = recordOf(record);
          const rec = parseInt(row.id.replace(/^G-/, ''), 10);
          if (!rec) throw new Error('this record cannot be searched alone');
          search.launch({ sources: [source], force: false, limits: {}, record: rec });
          return { output: { started: source, record_id: row.id } };
        },
      }));
    }
    if (search.stop && running.length) {
      const stop = search.stop;
      actions.push(pageAction({
        name: 'stop_alignment_search',
        label: t`Stop a search`,
        description: `Stops the search of a source (running: ${running.join(', ')}): the records in progress finish, what ` +
          'was found is kept; the next search resumes with the records not searched yet.',
        kind: 'job',
        params: z.object({ source: z.enum(running as [UnifiedAlignSource, ...UnifiedAlignSource[]]) }),
        run: async ({ source }) => { await stop(source); return { output: { stopping: source } }; },
      }));
    }
  }

  return {
    id: 'unified_alignment',
    title: t`Identifier alignment`,
    getContext: () => ({
      mode: deps.mode,
      filters: { lab: deps.filters.lab, group: groupKeyOf(deps.filters.group), source: deps.filters.source, family: deps.filters.family, kind: deps.filters.kind },
      ...(deps.search && runningSources(deps.search.progress).length ? {
        searching: Object.fromEntries(runningSources(deps.search.progress).map((s) => [s, `${deps.search!.progress![s]!.done ?? 0}/${deps.search!.progress![s]!.total ?? '?'}`])),
      } : {}),
      sources: deps.sources,
      results: deps.rows.length,
      counts: deps.counts,
      first_rows: deps.rows.slice(0, MAX_ROWS).map((r) => rowOf(r, deps.sources)),
    }),
    actions,
    suggestions: [
      t`Which records have a strong ORCID candidate?`,
      t`Explain the first record`,
      t`Why is this candidate proposed?`,
    ],
  };
}
