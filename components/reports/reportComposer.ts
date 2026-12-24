/**
 * @file reportComposer.ts
 * @description A report described by the assistant turned into its definition: blocks, period and filters given by name,
 * checked against what the instance and the corpus have. A name that is not found, or found several times, throws an
 * English message for the model: nothing is invented and nothing is half done.
 */
import { z } from 'zod';
import { findByName, normalizeName, resolveNames } from '../../lib/globalPageActions';
import type { ChartParamDef, ChartParams } from '../dashboard/chartMeta';
import type { FilterOptions, PubFilters } from '../dashboard/publicationFilters';
import { newBlockId, REPORT_LIMITS, type ReportBlock, type ReportPeriod } from '../dashboard/report/definition';

interface Choice { id: string; label: string }
export interface ReportChoices {
  /** `missing`: what the data of the structure lack to draw the chart. */
  charts: (Choice & { tab: string; missing: string[] })[];
  keyFigures: Choice[];
  tables: Choice[];
}

/** The one choice named by the model, by id or by label. */
export function choiceNamed<T extends Choice>(choices: T[], wanted: string, what: string): T {
  const byId = choices.find((c) => c.id === wanted.trim());
  if (byId) return byId;
  const found = findByName(choices, wanted, (c) => [c.label]);
  if (found.length === 1) return found[0];
  const words = normalizeName(wanted).split(' ').filter((w) => w.length > 3);
  const near = found.length ? found : choices.filter((c) => words.some((w) => normalizeName(`${c.id} ${c.label}`).includes(w)));
  const sample = (near.length ? near : choices).slice(0, 12).map((c) => `${c.id} (${c.label})`).join('; ');
  throw new Error(`${found.length ? 'several' : 'no'} ${what} match « ${wanted} »: ${sample}`);
}

// ── Blocks ───────────────────────────────────────────────────────────────────

export const blockSpec = z.object({
  type: z.enum(['section', 'text', 'chart', 'key_figures', 'table', 'ai_text']),
  content: z.string().trim().min(1).max(6000).describe(
    'section: its title; text: the final text in Markdown, not a placeholder; ai_text: executive (summary) or domains (analysis by theme); ' +
    'table: publications; key_figures: overview, impact, funding or journals; chart: id or name, such as publications-par-annee, ' +
    'types-publications, acces-ouvert, domaines, top-sous-domaines, top-mots-cles, top-revues, top-pays, carte-monde, top-partenaires, ' +
    'collab-typologie, distribution-fwci, quartiles-scimago, sdg-repartition, funders-top, equipes-repartition, chercheurs-classement'),
  title: z.string().max(REPORT_LIMITS.maxString).optional().describe('chart only: title replacing its usual name'),
  note: z.string().max(2000).optional().describe('chart only: note printed under it'),
});
export type BlockSpec = z.infer<typeof blockSpec>;

function buildBlock(spec: BlockSpec, choices: ReportChoices): ReportBlock {
  const id = newBlockId();
  // Models often repeat the type before the choice: « chart: top-revues ».
  const choice = spec.content.replace(/^(chart|table|key_figures|ai_text)\s*:\s*/i, '');
  switch (spec.type) {
    case 'section':
      if (spec.content.length > REPORT_LIMITS.maxString) throw new Error('a section title has at most 300 characters');
      return { id, kind: 'section', title: spec.content };
    case 'text': return { id, kind: 'text', markdown: spec.content };
    case 'key_figures': return { id, kind: 'kpis', setId: choiceNamed(choices.keyFigures, choice, 'key figures').id };
    case 'table': return { id, kind: 'table', tableId: choiceNamed(choices.tables, choice, 'tables').id };
    case 'ai_text':
      if (choice !== 'executive' && choice !== 'domains') throw new Error('ai_text: the content is executive or domains');
      return { id, kind: 'ai', task: choice };
    case 'chart': {
      const chart = choiceNamed(choices.charts, choice, 'charts');
      if (chart.missing.length) throw new Error(`the chart « ${chart.label} » cannot be drawn for this report: it lacks ${chart.missing.join(', ')}`);
      return { id, kind: 'chart', chartId: chart.id, ...(spec.title ? { title: spec.title } : {}), ...(spec.note ? { note: spec.note } : {}) };
    }
  }
}

/** Blocks of the specs, all or none: one error lists every block refused. */
export function buildBlocks(specs: BlockSpec[], choices: ReportChoices): ReportBlock[] {
  const errors: string[] = [];
  const blocks = specs.flatMap((spec, i) => {
    try {
      return [buildBlock(spec, choices)];
    } catch (e) {
      errors.push(`block ${i + 1}: ${(e as Error).message}`);
      return [];
    }
  });
  if (errors.length) throw new Error(`nothing added — ${errors.join(' | ')}`);
  return blocks;
}

/** Settings of a block from the model's values: unknown key or value out of bounds refused. */
export function blockSettings(defs: ChartParamDef[], current: ChartParams | undefined, wanted: Record<string, string | number>): ChartParams {
  const next = { ...current };
  for (const [key, raw] of Object.entries(wanted)) {
    const def = defs.find((d) => d.key === key);
    if (!def) throw new Error(`no setting « ${key} » on this block; it has: ${defs.map((d) => d.key).join(', ') || 'none'}`);
    if (def.values) {
      if (!def.values.includes(String(raw))) throw new Error(`${key}: one of ${def.values.join(', ')}`);
      next[key] = String(raw);
    } else if (def.pattern) {
      if (!new RegExp(def.pattern).test(String(raw))) throw new Error(`${key}: « ${raw} » does not have the expected form`);
      next[key] = String(raw);
    } else {
      const n = Number(raw);
      if (!Number.isInteger(n) || n < (def.min ?? -Infinity) || n > (def.max ?? Infinity)) throw new Error(`${key}: a whole number between ${def.min ?? '…'} and ${def.max ?? '…'}`);
      next[key] = n;
    }
  }
  return next;
}

// ── Structure, period, filters ───────────────────────────────────────────────

const year = z.number().int().min(1900).max(2100);
export const scopeParams = {
  structure: z.string().max(100).optional().describe('Acronym of a structure or name of a group with a dashboard'),
  from: year.optional().describe('Fixed period: first year'),
  to: year.optional().describe('Fixed period: last year'),
  last_years: z.number().int().min(1).max(50).optional().describe('Sliding period: number of complete years; never with from/to'),
  include_current_year: z.boolean().optional().describe('With last_years only'),
  corpus: z.enum(['affiliation', 'effectifs']).optional().describe('affiliation: every publication of the structure; effectifs: those of its staff only'),
};

/** Dashboard named by the model. */
export function slugNamed(slugs: string[], wanted: string): string {
  const choices = slugs.map((slug) => ({ id: slug, label: slug.replace(/^groupe-/, '') }));
  return choiceNamed(choices, wanted.trim().toLowerCase(), 'structures with a dashboard').id;
}

/** Period asked for, or nothing when none is. */
export function periodAsked(a: { from?: number; to?: number; last_years?: number; include_current_year?: boolean }): ReportPeriod | undefined {
  if (a.last_years) {
    if (a.from || a.to) throw new Error('give either last_years or from/to, not both');
    return { kind: 'relative', lastYears: a.last_years, includeCurrent: a.include_current_year ?? false };
  }
  if (a.from == null && a.to == null) return undefined;
  if (a.from == null || a.to == null) throw new Error('a fixed period needs from and to');
  if (a.from > a.to) throw new Error('the first year is after the last one');
  return { kind: 'fixed', start: a.from, end: a.to };
}

const NAMED = {
  team: { key: 'team', values: (o: FilterOptions) => o.teams },
  lab: { key: 'sousStructure', values: (o: FilterOptions) => o.sousStructures },
  journal: { key: 'journal', values: (o: FilterOptions) => o.journals },
  document_type: { key: 'pubType', values: (o: FilterOptions) => o.pubTypes },
  collaboration: { key: 'collabType', values: (o: FilterOptions) => o.collabTypes },
  domain: { key: 'domain', values: (o: FilterOptions) => o.domains },
  subfield: { key: 'subfield', values: (o: FilterOptions) => o.subfields },
} as const;
const named = z.string().min(1).max(200).optional();
export const reportFilters = z.object({
  search: named, team: named, lab: named, journal: named, document_type: named, collaboration: named, domain: named, subfield: named,
  country: named.describe('Partner country'),
  open_access: z.enum(['diamond', 'gold', 'green', 'hybrid', 'bronze', 'closed']).optional(),
  quartile: z.enum(['Q1', 'Q2', 'Q3', 'Q4']).optional(),
  sdg: z.number().int().min(1).max(17).optional().describe('Sustainable Development Goal'),
  international: z.boolean().optional(),
});

/** Filters of a report from the names given by the model, found in the corpus. */
export function filtersNamed(options: FilterOptions, a: z.infer<typeof reportFilters>): PubFilters {
  const filters: PubFilters = {
    ...(a.search ? { q: a.search } : {}),
    ...(a.open_access ? { oaStatus: a.open_access } : {}),
    ...(a.quartile ? { quartile: a.quartile } : {}),
    ...(a.sdg ? { sdg: a.sdg } : {}),
    ...(a.international ? { international: true } : {}),
  };
  for (const name of Object.keys(NAMED) as (keyof typeof NAMED)[]) {
    const wanted = a[name];
    if (wanted) filters[NAMED[name].key] = resolveNames(NAMED[name].values(options), [wanted], `${name} values`)[0];
  }
  if (a.country) filters.country = choiceNamed(options.countries.map((c) => ({ id: c.cc, label: c.label })), a.country, 'countries').id;
  return filters;
}
