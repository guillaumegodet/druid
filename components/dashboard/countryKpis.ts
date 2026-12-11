// Key figures of the « Pays » sub-tab (docs/domaines/tableau-de-bord.md), from
// aggregateCountryFocus. Same labels as the partner collaboration (partnerKpis.ts) where they mean
// the same thing.

import { i18n } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { numberLocale } from '../../lib/i18n';
import { aggregateCountryFocus, type CountryFocus } from './countryAggregates';
import type { KpiItem } from './kpiItems';
import type { YearRange } from './overviewAggregates';
import { impactComparisonItems, LARGE_COLLAB_AUTHORS, type PartnerKpiContext } from './partnerKpis';
import type { PubFilters } from './publicationFilters';
import { restrictDataset } from './report/restrictDataset';
import type { DashboardDataset } from './types';
import { fmtNumber, pctLabel, ratioPct } from '../../lib/format';


/** Volume, weight, rank, trend, bilateral share, people and labs of the collaboration with a country. */
export function countryKpiItems(f: CountryFocus, listFilters: PubFilters = { country: f.cc }): KpiItem[] {
  const items: KpiItem[] = [
    { key: 'copubs', label: i18n._(msg`Co-publications`), value: fmtNumber(f.total), filter: listFilters },
  ];
  if (f.shareOfInternational != null) {
    items.push({
      key: 'intl-share',
      label: i18n._(msg`Share of the international co-publications`),
      value: `${f.shareOfInternational.toLocaleString(numberLocale())} %`,
      hint: `${fmtNumber(f.total)} / ${fmtNumber(f.international)}`,
    });
  }
  if (f.rank) {
    items.push({
      key: 'rank',
      label: i18n._(msg`Rank among the partner countries`),
      value: `${f.rank.rank}`,
      hint: i18n._(msg`of ${fmtNumber(f.rank.of)} countries`),
    });
  }
  const trend = f.trend;
  if (trend && trend.change != null) {
    const span = (x: { start: number; end: number }) => (x.start === x.end ? String(x.start) : `${x.start}–${x.end}`);
    items.push({
      key: 'trend',
      label: i18n._(msg`Trend`),
      value: `${trend.change > 0 ? '+' : ''}${trend.change} %`,
      hint: `${span(trend.first)} : ${fmtNumber(trend.a)} → ${span(trend.second)} : ${fmtNumber(trend.b)}`,
    });
  }
  if (f.total > 0) {
    items.push({
      key: 'bilateral',
      label: i18n._(msg`Bilateral co-publications`),
      value: pctLabel(ratioPct(f.bilateral, f.total)),
      hint: i18n._(msg`${fmtNumber(f.bilateral)} without another foreign country`),
    });
  }
  items.push({ key: 'researchers', label: i18n._(msg`Researchers involved`), value: fmtNumber(f.researchers.count) });
  if (f.units.kind) {
    items.push({
      key: 'labs',
      label: f.units.kind === 'labs' ? i18n._(msg`Labs involved`) : i18n._(msg`Teams involved`),
      value: fmtNumber(f.units.count),
      hint: f.units.without ? i18n._(msg`${fmtNumber(f.units.without)} publications without identified lab`) : undefined,
    });
  }
  if (f.total > 0) {
    items.push({ key: 'open', label: i18n._(msg`Open access`), value: pctLabel(ratioPct(f.openAccess, f.total)), hint: `${fmtNumber(f.openAccess)} / ${fmtNumber(f.total)}` });
    items.push({
      key: 'large',
      label: i18n._(msg`Large collaborations`),
      value: pctLabel(ratioPct(f.large, f.total)),
      hint: i18n._(msg`${fmtNumber(f.large)} publications with more than ${LARGE_COLLAB_AUTHORS} authors`),
    });
  }
  return items;
}

/** Impact of the co-publications vs the other international co-publications of the same subfields. */
export const countryImpactItems = (f: CountryFocus): KpiItem[] => impactComparisonItems(f.impact);

/**
 * Country focus of a report block or an /embed chart (docs/domaines/tableau-de-bord.md): the
 * country comes from the `country` filter; rank, share of the international co-publications and
 * impact reference need the corpus WITHOUT that filter (`source`, the block scope with no filter),
 * restricted by the other filters. `maxAuthors` becomes the « exclude large collaborations » option.
 * Null without a country filter.
 */
export function countryFocusOfScope(
  dataset: DashboardDataset,
  range: YearRange,
  filters: PubFilters | undefined,
  source?: DashboardDataset | null,
  groupAffiliates = false,
): CountryFocus | null {
  const cc = filters?.country;
  if (!cc) return null;
  const { country: _country, maxAuthors, ...others } = filters;
  const whole = restrictDataset(source ?? dataset, { filters: others });
  return aggregateCountryFocus(whole, range, cc, { maxAuthors, groupAffiliates });
}

/** `country` key-figure set of the reports (KPI_SETS). */
export function countryKpiSetItems(dataset: DashboardDataset, range: YearRange, ctx: PartnerKpiContext): KpiItem[] {
  const f = countryFocusOfScope(dataset, range, ctx.filters, ctx.source);
  return f ? countryKpiItems(f) : [];
}

/** `country-impact` key-figure set of the reports (KPI_SETS). */
export function countryImpactSetItems(dataset: DashboardDataset, range: YearRange, ctx: PartnerKpiContext): KpiItem[] {
  const f = countryFocusOfScope(dataset, range, ctx.filters, ctx.source);
  return f ? countryImpactItems(f) : [];
}
