/**
 * @file unifiedAlignAgent.ts
 * @description The unified alignment of the researchers' identifiers as seen by the assistant (lib/pageAgent.ts): the
 * filters, the records listed with what each source proposes, and the actions. Filtering and explaining a record only
 * change the display; accepting candidates and rejecting one write to the database after the user's approval, through
 * the same routes as « Apply » and « Wrong candidate » / « Mixed identity ». UnifiedAlignPage connects it.
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { flashHighlight, pageAction, type PageAction, type PageAgent } from '../../lib/pageAgent';
import { findByName, resolveNames } from '../../lib/globalPageActions';
import {
  ALIGN_SOURCE_META, unifiedAmbigKey, unifiedCandidateId, unifiedFillKey,
  type AlignCandidate, type AlignGroup, type IdrefCandidate, type PersonAlignCell, type PersonAlignRow, type UnifiedAlignSource,
} from '../../lib/directory/alignments';
import type { AlignFamily } from '../../lib/followUpFamilies';

type Candidate = AlignCandidate | IdrefCandidate;

export interface AlignAgentFilters {
  lab: string;
  group: AlignGroup;
  source: UnifiedAlignSource | '';
  family: AlignFamily | '';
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
}

const FILTERS = '[data-agent-target="align-filters"]';
const TABLE = '[data-agent-target="align-table"]';
const MAX_ROWS = 10;
const MAX_ITEMS = 20;

const GROUPS = { staff: 'personnel', phd_students: 'doctorants', no_research_duty: 'hors_recherche' } as const;
type GroupKey = keyof typeof GROUPS;
const groupKeyOf = (g: AlignGroup): GroupKey => (Object.keys(GROUPS) as GroupKey[]).find((k) => GROUPS[k] === g) ?? 'staff';

const isMulti = (src: UnifiedAlignSource) => src !== 'idref' && !!ALIGN_SOURCE_META[src].multi;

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

/** Resolves when the list shows `wanted` filters (next render), at the latest after `timeoutMs`. */
function afterRender(live: UnifiedAlignAgentDeps['live'], wanted: AlignAgentFilters, timeoutMs = 2000): Promise<{ rows: PersonAlignRow[] }> {
  const key = JSON.stringify(wanted);
  const started = Date.now();
  return new Promise((resolve) => {
    const check = () => {
      const state = live();
      if (JSON.stringify(state.filters) === key || Date.now() - started > timeoutMs) resolve(state);
      else setTimeout(check, 50);
    };
    check();
  });
}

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
          group: GROUPS[args.group ?? 'staff'], source: args.source ?? '', family: args.family ?? '',
        };
        deps.applyFilters(next);
        flashHighlight(FILTERS);
        const shown = await afterRender(deps.live, next);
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

  return {
    id: 'unified_alignment',
    title: t`Identifier alignment`,
    getContext: () => ({
      filters: { lab: deps.filters.lab, group: groupKeyOf(deps.filters.group), source: deps.filters.source, family: deps.filters.family },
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
