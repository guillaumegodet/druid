// Definition of a new report from a template and its parameters: shared by the « New report » dialog and by the
// assistant, which names the parameters (and may describe blocks) instead of choosing them in the form.

import { i18n } from '@lingui/core';
import { t } from '@lingui/core/macro';
import { countryLabel } from '../dashboard/labels';
import { buildPartnerCatalog } from '../dashboard/collabAggregates';
import { datasetFeatures, scopeFeatures } from '../dashboard/chartMeta';
import { countryOptions } from '../dashboard/countryAggregates';
import { FUNDER_CATEGORIES, FUNDER_CATEGORY_LABELS } from '../dashboard/fundersAggregates';
import type { ReportDefinition } from '../dashboard/report/definition';
import type { ReportsBackend, ReportSummary } from '../dashboard/report/reportsApi';
import {
  datasetPublishers, DEFAULT_PERIOD, instantiateReportTemplate, REPORT_TEMPLATES, templateById, type TemplateInput,
} from '../dashboard/report/templates';
import type { DashboardDataset } from '../dashboard/types';
import { loadDashboardDataset } from '../dashboard/useDashboardData';
import { reportChoices } from './reportChoices';
import { buildBlocks, choiceNamed, periodAsked, slugNamed } from './reportComposer';
import type { NewReportArgs } from './reportsAgent';

/** Every year: the choices of a template come from the whole corpus. */
export const ALL_YEARS = { start: -Infinity, end: Infinity };

/** Language of the texts of a new report. */
export const reportLang = (): 'fr' | 'en' => (i18n.locale === 'en' ? 'en' : 'fr');

/** Definition from a template of Druid, or from a report published as a template (`report:<id>`). */
export async function definitionFromTemplate(
  backend: ReportsBackend, templateId: string, input: TemplateInput, env: { dataset: DashboardDataset | null; hiddenTabs: string[] },
): Promise<ReportDefinition> {
  if (templateId.startsWith('report:')) {
    const id = Number(templateId.slice('report:'.length));
    const source = await backend.get(id);
    if (!source.definition) throw new Error(source.definitionError ?? '');
    return instantiateReportTemplate(source.definition, id, input);
  }
  return (templateById(templateId) ?? REPORT_TEMPLATES[0]).build(input, env);
}

/** Templates offered: those of Druid, then those of the institution. */
export const templateChoices = (instance: ReportSummary[]): { id: string; label: string }[] => [
  ...REPORT_TEMPLATES.map((x) => ({ id: x.id, label: i18n._(x.label) })),
  ...instance.map((r) => ({ id: `report:${r.id}`, label: r.name })),
];

/** Definition of the report the assistant asks for; a name that is not found throws, nothing is created. */
export async function buildAskedReport(
  a: NewReportArgs,
  env: { backend: ReportsBackend; slugs: string[]; tabsHidden: Record<string, string[]>; templates: { id: string; label: string }[] },
): Promise<ReportDefinition> {
  const templateId = a.template ? choiceNamed(env.templates, a.template, 'templates').id : a.blocks?.length ? 'blank' : 'structure';
  const params = templateById(templateId)?.params ?? [];
  if (!a.structure && env.slugs.length !== 1) throw new Error('structure is missing: ask the user which one');
  const slug = a.structure ? slugNamed(env.slugs, a.structure) : env.slugs[0];
  const dataset = await loadDashboardDataset(slug);
  if (!dataset) throw new Error(`the data of ${slug} cannot be loaded`);

  // A parameter the template does not take would be ignored without a word.
  const given = { country: a.country, partners: a.partners?.length ? a.partners : undefined, publisher: a.publisher, funderCategory: a.funder_category };
  for (const [key, value] of Object.entries(given)) {
    if (value && !(params as string[]).includes(key)) throw new Error(`the template ${templateId} takes no ${key}`);
  }
  if (params.includes('country') && !a.country) throw new Error('country is missing for this template: ask the user');
  if (params.includes('partners') && !given.partners) throw new Error('partners are missing for this template: ask the user');
  const country = a.country
    ? choiceNamed(countryOptions(dataset.publications, ALL_YEARS, dataset.countryNames).map((c) => ({ id: c.cc, label: countryLabel(c.cc, dataset.countryNames) })), a.country, 'partner countries').id
    : undefined;
  const catalog = given.partners ? buildPartnerCatalog(dataset.publications).map((c) => ({ id: c.key, label: c.name })) : [];
  const partners = (given.partners ?? []).map((name) => choiceNamed(catalog, name, 'partner institutions'));
  const publisher = a.publisher
    ? choiceNamed(datasetPublishers(dataset).map((name) => ({ id: name, label: name })), a.publisher, 'publishers').id
    : undefined;
  const funderCategory = a.funder_category
    ? choiceNamed(FUNDER_CATEGORIES.map((id) => ({ id: id as string, label: i18n._(FUNDER_CATEGORY_LABELS[id]) })), a.funder_category, 'funder categories').id
    : undefined;

  const template = env.templates.find((x) => x.id === templateId)!;
  const what = country ? countryLabel(country, dataset.countryNames) : partners.map((p) => p.label).join(', ') || publisher;
  const name = a.name ?? [templateId === 'blank' ? t`New report` : template.label, dataset.lab, what].filter(Boolean).join(' — ').slice(0, 200);
  const def = await definitionFromTemplate(env.backend, templateId, {
    name, slug, period: periodAsked(a) ?? DEFAULT_PERIOD, perimetre: a.corpus ?? 'affiliation', country,
    partners: partners.map((p) => p.id), publisher, funderCategory, lang: reportLang(),
  }, { dataset, hiddenTabs: env.tabsHidden[slug] ?? [] });
  const blocks = a.blocks?.length ? buildBlocks(a.blocks, reportChoices(scopeFeatures(datasetFeatures(dataset), def.context.filters))) : [];
  return { ...def, ...(a.description === undefined ? {} : { description: a.description }), blocks: [...def.blocks, ...blocks] };
}
