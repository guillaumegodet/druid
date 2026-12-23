/**
 * @file conflictsAgent.ts
 * @description The « Conflicts » tab of « To process » as seen by the assistant (lib/pageAgent.ts, two sections):
 * - the conflicts of a directory import (ImportConflictsPage): the filters, the rows shown, and after approval the
 *   choice for some rows or for all the rows shown (keep, take the import, another value), as the buttons do;
 * - the source conflicts (FieldConflictsPage): a manual correction a source contradicts (keep it, back to the
 *   sources, another grade), an identifier set aside but brought again (keep it aside or accept it), and « Cancel
 *   this import's values », which only opens its inline confirmation.
 * Dates of birth, nationalities and emails are never sent to the model (« hidden »).
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { i18n } from '@lingui/core';
import { flashHighlight, pageAction, type PageSection } from '../../lib/pageAgent';
import { afterFilters } from '../../lib/pageKits/wait';
import { findByName } from '../../lib/globalPageActions';
import { FIELD_LABELS, FAMILY_LABELS, type ConflictDecision, type ConflictFamily, type ConflictTable, type ImportConflict } from '../../lib/importConflicts';
import { MERGED_FIELD_LABELS, type FieldConflict, type FieldConflictAction, type FieldImport, type IdentifierConflict } from '../../lib/fieldConflicts';

const HIDDEN = 'hidden';
const MAX_ROWS = 10;
const MAX_ITEMS = 50;

// ---------------------------------------------------------------------------------------------------------------------
// Conflicts of a directory import

const IMPORT_TARGET = '[data-agent-target="import-conflicts"]';
/** Columns whose values stay out of the model: personal data. */
const PERSONAL_COLUMNS = new Set(['DATE_DE_NAISSANCE_JJ_MM_AAAA', 'Nationalite', 'Email']);
const shownValue = (field: string, value: string) => (PERSONAL_COLUMNS.has(field) ? (value ? HIDDEN : '') : value);

export interface ImportConflictFilters { family: ConflictFamily | ''; field: string; query: string }

export interface ImportConflictsLive {
  filters: ImportConflictFilters;
  /** Every open conflict of the table (null while loading). */
  items: ImportConflict[] | null;
  /** The rows the filters keep. */
  rows: ImportConflict[];
}

export interface ImportConflictsSectionDeps {
  tables: ConflictTable[];
  table: string;
  setTable: (id: string) => void;
  setFilters: (filters: ImportConflictFilters) => void;
  live: () => ImportConflictsLive;
  /** Writes the decisions with the assistant as origin; throws on failure. */
  resolve: (decisions: ConflictDecision[]) => Promise<void>;
}

const CHOICES = { keep: 'current', take_import: 'import', other: 'other' } as const;

export function buildImportConflictsSection(deps: ImportConflictsSectionDeps): PageSection {
  const source = deps.tables.find((x) => x.id === deps.table)?.source ?? '';
  const fieldLabel = (f: string) => (FIELD_LABELS[f] ? i18n._(FIELD_LABELS[f]) : f);
  const rowOf = (c: ImportConflict) => ({
    id: c.id, person: c.person, lab: c.lab || null, field: c.field,
    current: shownValue(c.field, c.current), imported: shownValue(c.field, c.imported),
    ...(c.changedSinceImport ? { edited_since_import: true } : {}),
  });
  const fieldOf = (wanted: string, items: ImportConflict[]): string => {
    const fields = [...new Set(items.map((c) => c.field))];
    const w = wanted.trim().toLowerCase();
    const found = fields.find((f) => f.toLowerCase() === w || fieldLabel(f).toLowerCase() === w);
    if (!found) throw new Error(`no conflict on « ${wanted} »; fields with conflicts: ${fields.join(', ')}`);
    return found;
  };

  const choiceParams = z.object({
    ids: z.array(z.number().int()).max(MAX_ITEMS).optional().describe('Conflict ids (from the rows shown)'),
    all_shown: z.boolean().optional().describe('Every row the filters keep, instead of ids'),
    choice: z.enum(['keep', 'take_import', 'other']).describe('keep = the current Druid value; take_import = the imported value'),
    value: z.string().max(200).optional().describe('With choice other: the value to write (one conflict)'),
  });
  type ChoiceArgs = z.infer<typeof choiceParams>;
  const decisionsOf = (args: ChoiceArgs) => {
    const { rows, items } = deps.live();
    if (!items) throw new Error('the conflicts are still loading');
    if (!args.all_shown && !args.ids?.length) throw new Error('give ids, or all_shown');
    const picked = args.all_shown ? rows : args.ids!.map((id) => {
      const c = items.find((x) => x.id === id);
      if (!c) throw new Error(`no open conflict ${id}`);
      return c;
    });
    if (!picked.length) throw new Error('no conflict shown with these filters');
    if (args.choice === 'other' && (picked.length !== 1 || !args.value?.trim())) throw new Error('choice other: one conflict and a value');
    const choice = CHOICES[args.choice];
    return picked.map((c) => ({ c, decision: { id: c.id, choice, ...(choice === 'other' ? { value: args.value!.trim() } : {}) } as ConflictDecision }));
  };

  return {
    id: 'import_conflicts',
    getContext: () => {
      const { filters, items, rows } = deps.live();
      return {
        source,
        ...(deps.tables.length > 1 ? { imports: deps.tables.map((x) => ({ source: x.source, open: x.open })) } : {}),
        filters,
        ...(items ? { open: items.length, shown: rows.length, first_rows: rows.slice(0, MAX_ROWS).map(rowOf) } : { loading: true }),
      };
    },
    actions: [
      pageAction({
        name: 'filter_import_conflicts',
        label: t`Filter the import conflicts`,
        description: 'Filters the conflicts of the directory import. The filters given replace all the current ones. ' +
          'Returns the number of rows shown and the first ones.',
        kind: 'read',
        params: z.object({
          ...(deps.tables.length > 1 ? { source: z.enum(deps.tables.map((x) => x.source) as [string, ...string[]]).optional() } : {}),
          kind: z.enum(Object.keys(FAMILY_LABELS) as [string, ...string[]]).optional().describe('RH (HR), Identifiant (identifiers), Lien (links)'),
          field: z.string().max(60).optional().describe('Column (e.g. Corps_grade) or its label'),
          search: z.string().max(100).optional().describe('Words searched in the name, the lab, the values'),
        }),
        run: async (args) => {
          const a = args as { source?: string; kind?: string; field?: string; search?: string };
          const before = deps.live().filters;
          const table = a.source ? deps.tables.find((x) => x.source === a.source)?.id : undefined;
          if (table && table !== deps.table) {
            // Another import: its list loads first, the filters are given again once it is shown.
            deps.setTable(table);
            deps.setFilters({ family: '', field: '', query: '' });
            return { output: { source: a.source, loading: true, note: 'call filter_import_conflicts again for the filters' } };
          }
          const items = deps.live().items ?? [];
          const next: ImportConflictFilters = {
            family: (a.kind ?? '') as ConflictFamily | '', field: a.field ? fieldOf(a.field, items) : '', query: a.search ?? '',
          };
          deps.setFilters(next);
          flashHighlight(IMPORT_TARGET);
          const shown = await afterFilters(deps.live, next);
          return {
            output: { shown: shown.rows.length, first_rows: shown.rows.slice(0, MAX_ROWS).map(rowOf) },
            change: t`conflicts filtered: ${shown.rows.length}`,
            undo: () => deps.setFilters(before),
          };
        },
      }),
      pageAction({
        name: 'resolve_import_conflicts',
        label: t`Settle import conflicts`,
        description: `Settles conflicts of the import, as « Keep », « Take ${source} » or another value: by ids, or ` +
          `every row shown (all_shown). At most ${MAX_ITEMS} conflicts per call: narrow with filter_import_conflicts.`,
        kind: 'write',
        params: choiceParams,
        check: (args) => { decisionsOf(args); },
        preview: (args) => {
          const picked = decisionsOf(args);
          return {
            items: picked.map(({ c, decision }) => {
              const after = decision.choice === 'import' ? c.imported : decision.choice === 'other' ? decision.value ?? '' : c.current;
              return `${c.person} — ${fieldLabel(c.field)} : ${decision.choice === 'current' ? t`keep ${c.current || '∅'}` : `${c.current || '∅'} → ${after || '∅'}`}`;
            }),
          };
        },
        run: async (args) => {
          const picked = decisionsOf(args);
          await deps.resolve(picked.map((p) => p.decision));
          return { output: { settled: picked.length } };
        },
      }),
    ],
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Source conflicts

export interface SourceConflictsSectionDeps {
  items: FieldConflict[];
  identifiers: IdentifierConflict[];
  imports: FieldImport[];
  /** Settles a correction with the assistant as origin; throws on failure. */
  resolve: (c: FieldConflict, action: FieldConflictAction, value?: string) => Promise<void>;
  settleIdentifier: (c: IdentifierConflict, action: 'keep' | 'accept') => Promise<void>;
  /** Opens the inline confirmation of « Cancel this import's values ». */
  confirmUndo: (imp: FieldImport) => void;
}

/** The date of birth stays out of the model; the grade is shown. */
const correctionValue = (field: string, value: string | null) => (field === 'birth_date' ? (value ? HIDDEN : null) : value);

export function buildSourceConflictsSection(deps: SourceConflictsSectionDeps): PageSection {
  const fieldName = (f: string) => (MERGED_FIELD_LABELS[f] ? i18n._(MERGED_FIELD_LABELS[f]) : f);
  const pick = <T extends { name: string; uid: string }>(list: T[], person: string, what: string): T[] => {
    const found = findByName(list, person, (x) => [x.name, x.uid]);
    if (!found.length) throw new Error(`no ${what} for « ${person} »`);
    return found;
  };
  const correctionOf = (args: { person: string; field?: string }) => {
    let found = pick(deps.items, args.person, 'source conflict');
    if (args.field) found = found.filter((c) => c.field === args.field);
    if (found.length !== 1) {
      throw new Error(found.length ? `several conflicts: ${found.map((c) => `${c.name} (${c.field})`).join(', ')} — give the field or ask which one` : 'no conflict on this field');
    }
    return found[0];
  };
  const identifierOf = (args: { person: string; scheme?: string; value?: string }) => {
    let found = pick(deps.identifiers, args.person, 'identifier set aside');
    if (args.scheme) found = found.filter((c) => c.scheme === args.scheme);
    const value = args.value?.trim();
    if (value) found = found.filter((c) => c.value === value);
    if (found.length !== 1) {
      throw new Error(found.length ? `several identifiers: ${found.map((c) => `${c.scheme} ${c.value}`).join(', ')} — give the scheme or the value` : 'no identifier set aside matches');
    }
    return found[0];
  };

  const resolveParams = z.object({
    person: z.string().min(2).max(100),
    field: z.enum(['birth_date', 'corps_grade']).optional(),
    action: z.enum(['keep', 'drop', 'correct'])
      .describe('keep = keep the correction; drop = back to the sources (the most trusted one wins); correct = another value'),
    value: z.string().max(60).optional().describe('With correct: the grade code (corps_grade only)'),
  });
  const settleParams = z.object({
    person: z.string().min(2).max(100),
    scheme: z.enum(['orcid', 'idref', 'idhal', 'idhal_i', 'scopus', 'openalex']).optional(),
    value: z.string().max(100).optional(),
    action: z.enum(['keep', 'accept']).describe('keep = it stays set aside; accept = the rejection is lifted, the value kept'),
  });
  const checkResolve = (args: z.infer<typeof resolveParams>) => {
    const c = correctionOf(args);
    if (args.action === 'correct') {
      if (c.field === 'birth_date') throw new Error('a date of birth is typed by the user in the page, not through the assistant');
      if (!args.value?.trim()) throw new Error('correct: give the grade code');
    }
    return c;
  };

  return {
    id: 'source_conflicts',
    getContext: () => ({
      corrections: deps.items.slice(0, MAX_ROWS * 2).map((c) => ({
        person: c.name, labs: c.labs, field: c.field, correction: correctionValue(c.field, c.value),
        sources: c.conflicts.map((d) => ({ source: d.source, value: correctionValue(c.field, d.value), since: d.observedAt.slice(0, 10) })),
      })),
      ...(deps.items.length > MAX_ROWS * 2 ? { corrections_total: deps.items.length } : {}),
      identifiers_set_aside: deps.identifiers.slice(0, MAX_ROWS * 2).map((c) => ({
        person: c.name, scheme: c.scheme, value: c.value, case: c.kind, sources: c.sources.map((x) => x.source),
      })),
      imports: deps.imports.slice(0, MAX_ROWS).map((x) => ({
        id: x.id, label: x.label || x.source, date: x.createdAt.slice(0, 10), values: x.values, records: x.persons,
        ...(x.undoneAt ? { cancelled: x.undoneAt.slice(0, 10) } : {}),
      })),
    }),
    actions: [
      pageAction({
        name: 'resolve_source_conflict',
        label: t`Settle a source conflict`,
        description: 'Settles a manual correction that a source contradicts, as the buttons of its card: keep the ' +
          'correction, back to the sources, or another grade.',
        kind: 'write',
        params: resolveParams,
        check: (args) => { checkResolve(args); },
        preview: (args) => {
          const c = checkResolve(args);
          const before = correctionValue(c.field, c.value) ?? '∅';
          const after = args.action === 'keep' ? t`correction kept` : args.action === 'drop' ? t`value of the sources` : args.value!.trim();
          return { changes: [{ field: `${c.name} — ${fieldName(c.field)}`, before, after }] };
        },
        run: async (args) => {
          const c = checkResolve(args);
          await deps.resolve(c, args.action, args.action === 'correct' ? args.value!.trim() : undefined);
          return { output: { settled: { person: c.name, field: c.field, action: args.action } } };
        },
      }),
      pageAction({
        name: 'settle_identifier_conflict',
        label: t`Settle an identifier set aside`,
        description: 'For an identifier set aside but brought again by a source (or still shown): keep it set aside, ' +
          'or accept it in the record.',
        kind: 'write',
        params: settleParams,
        check: (args) => { identifierOf(args); },
        preview: (args) => {
          const c = identifierOf(args);
          return {
            changes: [{
              field: `${c.name} — ${c.scheme}`, before: c.value,
              after: args.action === 'keep' ? t`kept set aside` : t`accepted in the record`,
            }],
          };
        },
        run: async (args) => {
          const c = identifierOf(args);
          await deps.settleIdentifier(c, args.action);
          return { output: { settled: { person: c.name, scheme: c.scheme, value: c.value, action: args.action } } };
        },
      }),
      pageAction({
        name: 'prepare_undo_import',
        label: t`Cancel an import's values`,
        description: 'Opens the confirmation of « Cancel this import\'s values » (dates of birth and grades it brought; ' +
          'the records take the other sources again). The user confirms in the page.',
        kind: 'prepare',
        params: z.object({ import_id: z.string().max(20) }),
        run: ({ import_id }) => {
          const imp = deps.imports.find((x) => x.id === import_id);
          if (!imp) throw new Error(`no recent import ${import_id}`);
          if (imp.undoneAt || !imp.values) throw new Error('this import brings no value any more');
          deps.confirmUndo(imp);
          flashHighlight(`[data-agent-target="field-import-${imp.id}"]`);
          return { output: { confirming: { id: imp.id, values: imp.values, records: imp.persons } } };
        },
      }),
    ],
  };
}
