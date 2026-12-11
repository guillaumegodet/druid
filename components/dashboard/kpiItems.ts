// Key figures of the dashboard as plain values (label, value, hint), shared by
// the KPI cards of the tabs and by the `kpis` blocks of the reports
// (docs/domaines/rapports.md): the PDF prints them as a grid, the preview
// renders them as cards. Icons and colors stay in the card components.

import { i18n, type MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { numberLocale } from '../../lib/i18n';
import { aggregateImpact, type ImpactKpis } from './impactAggregates';
import { aggregateOverview, CONFERENCE_LABEL, type OverviewKpis, type YearRange } from './overviewAggregates';
import { partnerImpactItems, partnerKpiItems, type PartnerKpiContext } from './partnerKpis';
import { fundingKpiItems, journalsKpiItems } from './themeKpis';
import { countryImpactSetItems, countryKpiSetItems } from './countryKpis';
import type { PairsResponse } from './pairsApi';
import { pairsKpiItems } from './pairsKpis';
import type { PubFilters } from './publicationFilters';
import type { DashboardDataset } from './types';
import { fmtNumber } from '../../lib/format';

export interface KpiItem {
  /** Stable key (icon and color of the card). */
  key: string;
  label: string;
  value: string;
  hint?: string;
  /** Filter of the publication list opened by a click on the card. */
  filter?: PubFilters;
}


export function overviewKpiItems(kpis: OverviewKpis): KpiItem[] {
  const intlHint =
    kpis.intlPct != null
      ? (kpis.intlUnknown > 0 ? i18n._(msg`${kpis.intlPct}% (excluding undetermined)`) : `${kpis.intlPct} %`)
      : undefined;
  return [
    { key: 'publications', label: i18n._(msg`Publications`), value: fmtNumber(kpis.total) },
    {
      key: 'international',
      label: i18n._(msg({ message: `International`, context: "feminine plural" })),
      value: fmtNumber(kpis.intl),
      hint: intlHint,
      filter: { international: true },
    },
    {
      key: 'foreign',
      label: i18n._(msg`In a foreign language`),
      value: fmtNumber(kpis.foreign),
      hint: kpis.foreignPct != null ? `${kpis.foreignPct} %` : undefined,
    },
    {
      key: 'apc',
      label: i18n._(msg`Publications with APC`),
      value: fmtNumber(kpis.apcCount),
      hint: kpis.apcTotalEur > 0 ? `${fmtNumber(Math.round(kpis.apcTotalEur))} EUR` : undefined,
      filter: { hasApc: true },
    },
    {
      key: 'french',
      label: i18n._(msg`In French`),
      value: fmtNumber(kpis.french),
      hint: kpis.frenchPct != null ? `${kpis.frenchPct} %` : undefined,
      filter: { language: 'fr' },
    },
    {
      key: 'citations',
      label: i18n._(msg`Total citations`),
      value: fmtNumber(kpis.citations),
      hint: kpis.citationsPerPub != null
        ? i18n._(msg`${kpis.citationsPerPub.toLocaleString(numberLocale())} / publication`)
        : undefined,
    },
    {
      key: 'conferences',
      label: i18n._(msg`Conference papers`),
      value: fmtNumber(kpis.conf),
      hint: kpis.confPct != null ? `${kpis.confPct} %` : undefined,
      filter: { pubType: CONFERENCE_LABEL },
    },
    {
      key: 'phd',
      label: i18n._(msg`Involving PhD students`),
      value: kpis.phdKnown ? fmtNumber(kpis.phd) : '—',
      hint: kpis.phdKnown ? undefined : i18n._(msg`staff not matched`),
      filter: kpis.phdKnown ? { hasPhd: true } : undefined,
    },
  ];
}

export function impactKpiItems(kpis: ImpactKpis): KpiItem[] {
  return [
    {
      key: 'fwci-known',
      label: i18n._(msg`Known FWCI`),
      value: fmtNumber(kpis.nbFwci),
      hint: kpis.pctFwci != null ? i18n._(msg`${kpis.pctFwci}% of the corpus`) : undefined,
    },
    {
      key: 'top10',
      label: i18n._(msg`Top 10% most cited`),
      value: fmtNumber(kpis.nbTop10),
      hint: kpis.pctTop10 != null ? `${kpis.pctTop10} %` : undefined,
    },
    {
      key: 'top1',
      label: i18n._(msg`Top 1% most cited`),
      value: fmtNumber(kpis.nbTop1),
      hint: kpis.pctTop1 != null ? `${kpis.pctTop1} %` : undefined,
    },
    {
      key: 'fwci-mean',
      label: i18n._(msg`Mean FWCI`),
      value: kpis.fwciMean != null ? kpis.fwciMean.toFixed(2) : '—',
      hint: i18n._(msg`World reference = 1.00`),
    },
  ];
}

/** Context of a key-figure set: PartnerKpiContext, plus the remote payload of the sets that have one. */
interface KpiContext extends PartnerKpiContext {
  /** Payload of the set's remote source (REMOTE_KPI_SETS of chartMeta.ts), e.g. a /pairs response. */
  remote?: unknown;
}

interface KpiSet {
  label: MessageDescriptor;
  /**
   * `dataset` = restricted corpus of the block; `ctx` = the whole corpus of its structure and the
   * block filters, for the sets comparing both (partner rank, impact reference).
   */
  items: (dataset: DashboardDataset, range: YearRange, ctx?: KpiContext) => KpiItem[];
}

const noContext: PartnerKpiContext = { source: null, filters: {} };

/** Key-figure rows available to report `kpis` blocks. ⚠️ Keys = KPI_SET_IDS (embedIds.ts). */
export const KPI_SETS: Record<string, KpiSet> = {
  overview: {
    label: msg`Key figures — overview`,
    items: (dataset, range) => overviewKpiItems(aggregateOverview(dataset.publications, range).kpis),
  },
  impact: {
    label: msg`Key figures — impact`,
    items: (dataset, range) => impactKpiItems(aggregateImpact(dataset.publications, range).kpis),
  },
  partner: {
    label: msg`Key figures — collaboration`,
    items: (dataset, range, ctx) => partnerKpiItems(dataset, range, ctx ?? noContext),
  },
  'partner-impact': {
    label: msg`Key figures — impact of the collaboration`,
    items: (dataset, range, ctx) => partnerImpactItems(dataset, range, ctx ?? noContext),
  },
  funding: {
    label: msg`Key figures — funding`,
    items: (dataset, range, ctx) => fundingKpiItems(dataset, range, ctx ?? noContext),
  },
  journals: {
    label: msg`Key figures — journals`,
    items: (dataset, range) => journalsKpiItems(dataset, range),
  },
  // Collaboration with a country: the country comes from the block filters (countryKpis.ts).
  country: {
    label: msg`Key figures — collaboration with a country`,
    items: (dataset, range, ctx) => countryKpiSetItems(dataset, range, ctx ?? noContext),
  },
  'country-impact': {
    label: msg`Key figures — impact of the collaboration with a country`,
    items: (dataset, range, ctx) => countryImpactSetItems(dataset, range, ctx ?? noContext),
  },
  // Researcher pairs: read from the /pairs response (remote source, REMOTE_KPI_SETS), not from the dataset.
  pairs: {
    label: msg`Key figures — researcher pairs`,
    items: (_dataset, _range, ctx) => (ctx?.remote ? pairsKpiItems(ctx.remote as PairsResponse) : []),
  },
};
