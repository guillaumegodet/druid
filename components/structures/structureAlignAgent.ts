/**
 * @file structureAlignAgent.ts
 * @description The « Structures » tab of the alignment as seen by the assistant (lib/pageAgent.ts): the labs with
 * something to do on their identifiers, what each registry proposes and why. Filtering and explaining only change the
 * display; accepting candidates, refusing one (with the note given in the chat), adding an identifier and making one
 * primary write after the user's approval, through the same routes as the tab; a removal only opens its confirmation.
 * A search of every lab, of one lab, its stop and the build of the dashboards (SaaS tenants) are jobs, approved first.
 * StructureAlignPanel and DashboardBuildBar connect it.
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { flashHighlight, pageAction, type PageAction, type PageAgent, type PageSection } from '../../lib/pageAgent';
import { afterFilters } from '../../lib/pageKits/wait';
import { findByName } from '../../lib/globalPageActions';
import { normalizeStructureId, STRUCTURE_ID_META, type StructureIdType } from '../../lib/structures/identifiers';
import { isActionable, type StructureAlignRow, type StructureCandidateView } from '../../lib/structures/alignView';

export type StructureAlignKind = 'strong' | 'ambiguous' | 'arbitrate' | 'conflict';

export interface StructureAlignFilters {
  query: string;
  kind: StructureAlignKind | '';
  type: StructureIdType | '';
}

export interface StructureAlignRunState {
  running: boolean;
  total?: number;
  done?: number;
}

export interface StructureAlignAgentDeps {
  /** Types of identifier aligned (columns of the tab). */
  types: StructureIdType[];
  /** Structures listed (filters applied). */
  rows: StructureAlignRow[];
  /** Every structure of the tab: an action may name one the filters hide. */
  allRows: StructureAlignRow[];
  filters: StructureAlignFilters;
  applyFilters: (filters: StructureAlignFilters) => void;
  live: () => { filters: StructureAlignFilters; rows: StructureAlignRow[] };
  /** Opens the drawer of a structure's type (null closes it). */
  openCell: (key: string | null) => void;
  openKey: string | null;
  /** Writes of the tab with the assistant as origin; they throw on refusal. Absent without the right to write. */
  accept?: (items: { structureId: number; type: StructureIdType; candidateId: string }[]) => Promise<number>;
  reject?: (row: StructureAlignRow, type: StructureIdType, candidateId: string, note: string | null) => Promise<void>;
  add?: (row: StructureAlignRow, type: StructureIdType, value: string) => Promise<void>;
  setPrimary?: (row: StructureAlignRow, type: StructureIdType, value: string) => Promise<void>;
  /** Opens the confirmation of « remove », as its link does. */
  prepareRemove?: (row: StructureAlignRow, type: StructureIdType, value: string) => void;
  /** Runs of the registries (server jobs): every lab, or one lab searched again; absent without them. */
  run?: (params: { mode: 'search' | 'verify'; only?: number }) => Promise<void>;
  stop?: () => void;
  progress: StructureAlignRunState | null;
  /** Back to the « People » tab. */
  openPeople: () => void;
}

const TABLE = '[data-agent-target="structure-align-table"]';
const MAX_ROWS = 10;
const MAX_ITEMS = 20;
const KINDS: StructureAlignKind[] = ['strong', 'ambiguous', 'arbitrate', 'conflict'];

const cellKey = (row: StructureAlignRow, type: StructureIdType) => `${row.structureId}::${type}`;

/** A structure of the list for the model: the types with something to do. */
const rowOf = (r: StructureAlignRow, types: StructureIdType[]) => ({
  structure: r.acronym, name: r.name, level: r.level, ...(r.parentAcronym ? { parent: r.parentAcronym } : {}),
  todo: Object.fromEntries(types.filter((ty) => isActionable(r.cells[ty])).map((ty) => [ty, { status: r.cells[ty]!.status, candidates: r.cells[ty]!.candidates.length }])),
});

/** A candidate with the evidence the tab shows: who it names, how strong, why. */
const candidateOf = (c: StructureCandidateView) => {
  const e = c.evidence;
  return {
    id: c.candidateId, strength: c.strength, score: Math.round(c.score * 100), label: e.label,
    ...(e.acronym ? { acronym: e.acronym } : {}), ...(e.unitLabel ? { unit: e.unitLabel } : {}), ...(e.kind ? { kind: e.kind } : {}),
    ...(e.city ? { city: e.city } : {}), ...(e.tutelles.length ? { supervising_bodies: e.tutelles.slice(0, 4) } : {}),
    ...(e.worksCount !== null ? { works: e.worksCount } : {}), ...(e.closed ? { closed: true } : {}),
    reasons: e.reasons.slice(0, 8), ...(e.paths.length ? { reached_through: e.paths.slice(0, 3) } : {}),
    ...(e.conflictWith ? { contradicts: e.conflictWith } : {}),
  };
};

export function buildStructureAlignAgent(deps: StructureAlignAgentDeps): PageAgent {
  const typeEnum = z.enum(deps.types as [StructureIdType, ...StructureIdType[]]);
  /** A structure of the tab by acronym, name or S-id, shown or not. */
  const structureOf = (wanted: string): StructureAlignRow => {
    const byId = deps.allRows.find((r) => r.id === wanted.trim());
    if (byId) return byId;
    const exact = deps.allRows.filter((r) => r.acronym.toLowerCase() === wanted.trim().toLowerCase());
    if (exact.length === 1) return exact[0];
    const found = findByName(deps.allRows, wanted, (r) => [r.acronym, r.name]);
    if (found.length === 1) return found[0];
    throw new Error(found.length
      ? `several structures match « ${wanted} »: ${found.slice(0, 8).map((r) => r.acronym).join(', ')}`
      : `no lab « ${wanted} » in the alignment of the structures (labs only)`);
  };
  const candidateIn = (structure: string, type: StructureIdType, id: string) => {
    const row = structureOf(structure);
    const cell = row.cells[type];
    const candidate = cell?.candidates.find((c) => c.candidateId.toLowerCase() === id.trim().toLowerCase());
    if (!candidate) throw new Error(`no ${type} candidate ${id} for ${row.acronym}; candidates: ${cell?.candidates.map((c) => c.candidateId).join(', ') || 'none'}`);
    return { row, cell: cell!, candidate };
  };
  const existingIn = (structure: string, type: StructureIdType, value: string) => {
    const row = structureOf(structure);
    const normal = normalizeStructureId(type, value) ?? value.trim();
    const found = row.cells[type]?.existing.find((i) => i.value.toLowerCase() === normal.toLowerCase());
    if (!found) throw new Error(`${row.acronym} has no ${type} ${value}; it has: ${row.cells[type]?.existing.map((i) => i.value).join(', ') || 'none'}`);
    return { row, found };
  };
  const structureParam = z.string().min(2).describe('Acronym or name of the structure');

  const actions: PageAction[] = [
    pageAction({
      name: 'filter_structure_alignment',
      label: t`Filter the structures`,
      description: 'Filters the structures of the « Structures » tab. The filters given replace ALL the current ones. ' +
        'Without search, only the structures with something to do are listed; search lists any structure.',
      kind: 'read',
      params: z.object({
        search: z.string().max(80).optional().describe('Part of the acronym, the name or the parent'),
        kind: z.enum(KINDS as [StructureAlignKind, ...StructureAlignKind[]]).optional()
          .describe('strong: candidates to accept; ambiguous: several strong candidates; arbitrate: medium candidates to judge; conflict: a confirmed value contradicted or failing its check'),
        type: typeEnum.optional(),
      }),
      run: async ({ search, kind, type }) => {
        const before = deps.filters;
        const next: StructureAlignFilters = { query: search?.trim() ?? '', kind: kind ?? '', type: type ?? '' };
        deps.applyFilters(next);
        flashHighlight(TABLE);
        const shown = await afterFilters(deps.live, next);
        return {
          output: { results: shown.rows.length, first_rows: shown.rows.slice(0, 5).map((r) => rowOf(r, deps.types)) },
          change: t`list filtered: ${shown.rows.length} structures`,
          undo: () => deps.applyFilters(before),
        };
      },
    }),
    pageAction({
      name: 'explain_structure',
      label: t`Explain a structure`,
      description: 'Opens what a registry proposes for a structure and returns its confirmed values and the candidates ' +
        'with their evidence (label, unit number, city, supervising bodies, works, reasons). Use it before accepting or refusing.',
      kind: 'read',
      params: z.object({ structure: structureParam, type: typeEnum.optional() }),
      run: ({ structure, type }) => {
        const row = structureOf(structure);
        const ty = type ?? deps.types.find((x) => isActionable(row.cells[x])) ?? deps.types[0];
        const cell = row.cells[ty];
        const before = { open: deps.openKey, filters: deps.filters };
        // A lab hidden by the filters is shown first, by its acronym, so that its drawer opens on the screen.
        const hidden = !deps.rows.some((r) => r.structureId === row.structureId);
        if (hidden) deps.applyFilters({ query: row.acronym || row.name, kind: '', type: '' });
        deps.openCell(cellKey(row, ty));
        flashHighlight(TABLE);
        return {
          output: {
            structure: row.acronym, type: ty, status: cell?.status ?? 'none', one_value_only: !STRUCTURE_ID_META[ty].multi,
            confirmed: (cell?.existing ?? []).map((i) => ({ value: i.value, ...(i.isPrimary ? { primary: true } : {}), ...(i.checkResult && (i.checkResult as { ok?: boolean }).ok === false ? { check: 'problem' } : {}) })),
            candidates: (cell?.candidates ?? []).map(candidateOf),
            ...(cell?.error ? { error: cell.error } : {}),
            other_types: Object.keys(rowOf(row, deps.types).todo).filter((x) => x !== ty),
          },
          change: t`${row.acronym}: ${STRUCTURE_ID_META[ty].label} opened`,
          undo: () => { if (hidden) deps.applyFilters(before.filters); deps.openCell(before.open); },
        };
      },
    }),
    pageAction({
      name: 'open_people_alignment',
      label: t`Open the alignment of the people`,
      description: 'Back to the « People » tab: the identifiers of the researchers.',
      kind: 'read',
      params: z.object({}),
      run: () => { deps.openPeople(); return { output: { opened: 'people' } }; },
    }),
  ];

  if (deps.accept) {
    const accept = deps.accept;
    const item = z.object({ structure: structureParam, type: typeEnum, candidate_id: z.string() });
    const resolve = (items: z.infer<typeof item>[]) => {
      const perCell = new Map<string, number>();
      return items.map((it) => {
        const { row, cell, candidate } = candidateIn(it.structure, it.type, it.candidate_id);
        const key = cellKey(row, it.type);
        perCell.set(key, (perCell.get(key) ?? 0) + 1);
        if (perCell.get(key)! > 1 && !STRUCTURE_ID_META[it.type].multi) throw new Error(`${STRUCTURE_ID_META[it.type].label} holds one value: choose one candidate for ${row.acronym}`);
        return { row, cell, candidate, type: it.type };
      });
    };
    actions.push(pageAction({
      name: 'accept_structure_candidates',
      label: t`Accept candidates`,
      description: `Confirms candidates as identifiers of their structure (at most ${MAX_ITEMS} at once), as ticking ` +
        'them and « Confirm ». A conflict candidate accepted becomes primary in place of the value it contradicts (kept as secondary).',
      kind: 'write',
      params: z.object({ items: z.array(item).min(1).max(MAX_ITEMS) }),
      check: ({ items }) => { resolve(items); },
      preview: ({ items }) => {
        const resolved = resolve(items);
        const replacing = resolved.filter((r) => r.candidate.strength === 'conflict' && r.cell.existing.length);
        return {
          items: resolved.map((r) => `${r.row.acronym} — ${STRUCTURE_ID_META[r.type].label} ${r.candidate.candidateId} (${r.candidate.evidence.label})`),
          ...(replacing.length ? { note: t`Becomes primary in place of the value it contradicts (kept as secondary): ${replacing.map((r) => `${r.row.acronym} (${(r.cell.existing.find((i) => i.isPrimary) ?? r.cell.existing[0]).value})`).join(', ')}` } : {}),
        };
      },
      run: async ({ items }) => {
        const resolved = resolve(items);
        const accepted = await accept(resolved.map((r) => ({ structureId: r.row.structureId, type: r.type, candidateId: r.candidate.candidateId })));
        flashHighlight(TABLE);
        return { output: { accepted }, change: t`${accepted} identifier(s) confirmed.` };
      },
    }));
  }
  if (deps.reject) {
    const reject = deps.reject;
    actions.push(pageAction({
      name: 'refuse_structure_candidate',
      label: t`Refuse a candidate`,
      description: 'Refuses a candidate of a structure: it will never be proposed again. The note says why (kept with the refusal).',
      kind: 'write',
      params: z.object({ structure: structureParam, type: typeEnum, candidate_id: z.string(), note: z.string().max(300).optional() }),
      check: ({ structure, type, candidate_id }) => { candidateIn(structure, type, candidate_id); },
      preview: ({ structure, type, candidate_id, note }) => {
        const { row, candidate } = candidateIn(structure, type, candidate_id);
        return { items: [`${row.acronym} — ${STRUCTURE_ID_META[type].label} ${candidate.candidateId} (${candidate.evidence.label})`], ...(note ? { note } : {}) };
      },
      run: async ({ structure, type, candidate_id, note }) => {
        const { row, candidate } = candidateIn(structure, type, candidate_id);
        await reject(row, type, candidate.candidateId, note?.trim() || null);
        return { output: { refused: candidate.candidateId, structure: row.acronym }, change: t`Candidate ${candidate.candidateId} refused for ${row.acronym}.` };
      },
    }));
  }
  if (deps.add) {
    const add = deps.add;
    actions.push(pageAction({
      name: 'add_structure_identifier',
      label: t`Add an identifier`,
      description: 'Types an identifier for a structure by hand, as the field of the drawer (written at once, with its check).',
      kind: 'write',
      params: z.object({ structure: structureParam, type: typeEnum, value: z.string().min(1).max(200).describe('Identifier or URL') }),
      check: ({ structure, type, value }) => {
        const row = structureOf(structure);
        const normal = normalizeStructureId(type, value);
        if (!normal) throw new Error(`« ${value} » is not a valid ${STRUCTURE_ID_META[type].label}`);
        const existing = row.cells[type]?.existing ?? [];
        if (existing.some((i) => i.value.toLowerCase() === normal.toLowerCase())) throw new Error(`${normal} is already confirmed for ${row.acronym}`);
        if (existing.length && !STRUCTURE_ID_META[type].multi) throw new Error(`${STRUCTURE_ID_META[type].label} holds one value: remove ${existing[0].value} first`);
      },
      preview: ({ structure, type, value }) => {
        const row = structureOf(structure);
        const existing = (row.cells[type]?.existing ?? []).map((i) => i.value);
        return { changes: [{ field: `${row.acronym} — ${STRUCTURE_ID_META[type].label}`, before: existing.join(', ') || '—', after: [...existing, normalizeStructureId(type, value)!].join(', ') }] };
      },
      run: async ({ structure, type, value }) => {
        const row = structureOf(structure);
        const normal = normalizeStructureId(type, value)!;
        await add(row, type, normal);
        return { output: { added: { structure: row.acronym, type, value: normal } }, change: t`${STRUCTURE_ID_META[type].label} identifier added to ${row.acronym}.` };
      },
    }));
  }
  if (deps.setPrimary) {
    const setPrimary = deps.setPrimary;
    const multi = deps.types.filter((ty) => STRUCTURE_ID_META[ty].multi);
    if (multi.length) {
      actions.push(pageAction({
        name: 'make_identifier_primary',
        label: t`Make an identifier primary`,
        description: `Makes a confirmed identifier the primary one of its type (types with several values: ${multi.join(', ')}).`,
        kind: 'write',
        params: z.object({ structure: structureParam, type: z.enum(multi as [StructureIdType, ...StructureIdType[]]), value: z.string().min(1).max(200) }),
        check: ({ structure, type, value }) => { if (existingIn(structure, type, value).found.isPrimary) throw new Error('it is already the primary one'); },
        preview: ({ structure, type, value }) => {
          const { row, found } = existingIn(structure, type, value);
          return { changes: [{ field: `${row.acronym} — ${t`Primary ${STRUCTURE_ID_META[type].label}`}`, before: row.cells[type]?.existing.find((i) => i.isPrimary)?.value ?? '—', after: found.value }] };
        },
        run: async ({ structure, type, value }) => {
          const { row, found } = existingIn(structure, type, value);
          await setPrimary(row, type, found.value);
          return { output: { primary: { structure: row.acronym, type, value: found.value } }, change: t`${found.value} made primary` };
        },
      }));
    }
  }
  if (deps.prepareRemove) {
    const prepareRemove = deps.prepareRemove;
    actions.push(pageAction({
      name: 'prepare_remove_structure_identifier',
      label: t`Remove an identifier`,
      description: 'Opens the confirmation of « remove » for a confirmed identifier of a structure; once removed, it is never ' +
        'suggested again. The user confirms in the dialog.',
      kind: 'prepare',
      params: z.object({ structure: structureParam, type: typeEnum, value: z.string().min(1).max(200) }),
      run: ({ structure, type, value }) => {
        const { row, found } = existingIn(structure, type, value);
        prepareRemove(row, type, found.value);
        return { output: { confirming: { structure: row.acronym, type, value: found.value } } };
      },
    }));
  }
  if (deps.run) {
    const run = deps.run;
    const free = () => { if (deps.progress?.running) throw new Error('a search of the structures is running: wait for its end or stop it'); };
    actions.push(pageAction({
      name: 'run_structure_alignment',
      label: t`Search the registries`,
      description: 'search: searches the registries (RNSR, ROR, HAL, OpenAlex, IdRef, Wikidata) for the identifiers the labs lack, ' +
        'as « Find missing identifiers »; verify: reads the records of every confirmed identifier, as « Check existing ' +
        'ones » (missing, closed or contradicted records become conflicts). Runs in the background; the list reloads at the end.',
      kind: 'job',
      params: z.object({ mode: z.enum(['search', 'verify']) }),
      check: () => free(),
      preview: ({ mode }) => ({ cost: mode === 'search' ? t`Every lab without an identifier of some type; a few minutes.` : t`Every confirmed identifier is read again; a few minutes.` }),
      run: async ({ mode }) => { await run({ mode }); return { output: { started: mode, then: 'the list reloads at the end' } }; },
    }));
    actions.push(pageAction({
      name: 'search_one_structure',
      label: t`Search one structure again`,
      description: 'Searches every registry again for one lab, even the types already searched, as « Search this structure again ».',
      kind: 'job',
      params: z.object({ structure: structureParam }),
      check: ({ structure }) => { free(); structureOf(structure); },
      preview: ({ structure }) => ({ items: [structureOf(structure).acronym], cost: t`One structure: a few requests per registry.` }),
      run: async ({ structure }) => {
        const row = structureOf(structure);
        await run({ mode: 'search', only: row.structureId });
        return { output: { started: row.acronym } };
      },
    }));
    if (deps.stop && deps.progress?.running) {
      const stop = deps.stop;
      actions.push(pageAction({
        name: 'stop_structure_alignment',
        label: t`Stop the search`,
        description: 'Stops the search of the structures: what was found is kept.',
        kind: 'job',
        params: z.object({}),
        run: () => { stop(); return { output: { stopping: true } }; },
      }));
    }
  }

  return {
    id: 'structure_alignment',
    title: t`Alignment of the structures`,
    getContext: () => {
      const counts = { strong: 0, ambiguous: 0, arbitrate: 0, conflict: 0 } as Record<StructureAlignKind, number>;
      for (const r of deps.rows) for (const ty of deps.types) { const s = r.cells[ty]?.status; if (s && s in counts) counts[s as StructureAlignKind]++; }
      return {
        types: deps.types,
        filters: { ...(deps.filters.query ? { search: deps.filters.query } : {}), ...(deps.filters.kind ? { kind: deps.filters.kind } : {}), ...(deps.filters.type ? { type: deps.filters.type } : {}) },
        results: deps.rows.length,
        counts,
        ...(deps.progress?.running ? { searching: `${deps.progress.done ?? 0}/${deps.progress.total ?? '?'}` } : {}),
        first_rows: deps.rows.slice(0, MAX_ROWS).map((r) => rowOf(r, deps.types)),
      };
    },
    actions,
    suggestions: [t`Which labs have a strong ROR candidate?`, t`Why is this candidate proposed?`],
  };
}

export interface DashboardBuildSectionDeps {
  /** Labs whose OpenAlex identifier or HAL collection is confirmed, out of all. */
  ready: number;
  total: number;
  /** State of the last build (`running`, `done`, `failed`, `cancelled`, or none). */
  status: string | null;
  start: () => Promise<void>;
  stop?: () => Promise<void>;
}

/** The first build of the dashboards of a SaaS tenant (DashboardBuildBar). */
export function buildDashboardBuildSection(deps: DashboardBuildSectionDeps): PageSection {
  const running = deps.status === 'queued' || deps.status === 'running';
  const actions: PageAction[] = [];
  if (!running) {
    actions.push(pageAction({
      name: 'build_dashboards',
      label: t`Build the dashboards`,
      description: 'Harvests the publications of the ready labs (confirmed OpenAlex identifier or HAL collection) and builds ' +
        'their dashboards, as « Build the dashboards ». The other labs are left out until then.',
      kind: 'job',
      params: z.object({}),
      check: () => { if (!deps.ready) throw new Error('no lab is ready: accept an OpenAlex identifier or a HAL collection first'); },
      preview: () => ({ cost: t`${deps.ready} lab(s) of ${deps.total}; several minutes per lab.` }),
      run: async () => { await deps.start(); return { output: { queued: true, labs: deps.ready } }; },
    }));
  } else if (deps.stop) {
    const stop = deps.stop;
    actions.push(pageAction({
      name: 'stop_dashboard_build',
      label: t`Stop the build`,
      description: 'Stops the build of the dashboards in progress.',
      kind: 'job',
      params: z.object({}),
      run: async () => { await stop(); return { output: { stopping: true } }; },
    }));
  }
  return {
    id: 'dashboard_build',
    getContext: () => ({ labs_ready: deps.ready, labs: deps.total, last_build: deps.status ?? 'never' }),
    actions,
  };
}
