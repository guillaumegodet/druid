import React, { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { DashboardDataset } from './types';
import { YearRange } from './overviewAggregates';
import {
  aggregateImpact,
  IMPACT_RESEARCHER_TOP,
  impactRowsByGrouping,
  type ImpactGrouping,
  topPublicationRows,
  TopTableKind,
} from './impactAggregates';
import { PubFilters } from './publicationFilters';
import { ImpactKpiCards } from './ImpactKpiCards';
import { QuartileChart } from './charts/QuartileChart';
import { TopByYearChart } from './charts/TopByYearChart';
import { FwciHistogramChart } from './charts/FwciHistogramChart';
import { FwciMeanByGroupChart, TopByGroupChart } from './charts/ImpactGroupCharts';
import { numberLocale } from '../../lib/i18n';
import { Trans, Plural, useLingui } from '@lingui/react/macro';
import { saveCsv } from '../../lib/download';
import { subTabClass } from './subTabClass';
import { Pager, paginate } from './Pager';
import { DoiTitle } from './DoiTitle';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { SectionLabel } from '../ui/section-label';
import { choiceOption, tableControl, useDashboardControls } from './dashboardControls';

const TEAM_UNKNOWN = 'Non identifié';
// Local name kept: it is the placeholder of a translated message.
const RESEARCHER_TOP = IMPACT_RESEARCHER_TOP;
const PAGE_SIZE = 25;

type Grouping = ImpactGrouping;

/** « Impact par équipe ou chercheur » (formerly « Impact par regroupement » in the Streamlit). */
const ImpactGroupingSection: React.FC<{
  dataset: DashboardDataset;
  range: YearRange;
  onOpenList?: (filters: PubFilters) => void;
}> = ({ dataset, range, onOpenList }) => {
  const { t } = useLingui();
  const { publications, authors, teamLabel } = dataset;

  const groupings = useMemo(() => {
    const list: { key: Grouping; label: string }[] = [];
    if (publications.some((p) => p.sousStructures.length > 0)) {
      list.push({ key: 'sousStructure', label: t`By sub-structure` });
    }
    if (publications.some((p) => p.teams.some((tm) => tm && tm !== TEAM_UNKNOWN))) {
      list.push({ key: 'team', label: t`By ${teamLabel}` });
    }
    list.push({ key: 'researcher', label: t`By researcher` });
    return list;
  }, [publications, teamLabel, t]);

  const [grouping, setGrouping] = useState<Grouping>(groupings[0]?.key ?? 'researcher');
  // `groupings` may lose the current entry (e.g. no publication with a sub-structure left
  // after a range change) without `grouping` (frozen at mount) realigning — the active button
  // vanished from the UI while `rows` was still computed on the stale key, showing
  // « pas de données » although another grouping would have some (review lot 9c).
  useEffect(() => {
    if (groupings.length && !groupings.some((g) => g.key === grouping)) setGrouping(groupings[0].key);
  }, [groupings, grouping]);

  useDashboardControls(() => [
    choiceOption('impact_grouping', t`Impact by team or researcher`, grouping, groupings, setGrouping),
  ]);

  const rows = useMemo(
    () => impactRowsByGrouping(publications, authors, range, grouping),
    [publications, range, grouping, authors],
  );

  const suffix = grouping === 'sousStructure' ? 'sous-structure' : grouping === 'team' ? 'equipe' : 'chercheur';

  // The « par chercheur » grouping exposes no reliable id → no list link.
  const onGroup =
    onOpenList && grouping !== 'researcher'
      ? (group: string) => onOpenList(grouping === 'team' ? { team: group } : { sousStructure: group })
      : undefined;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3 px-1">
        <SectionLabel as="h3"><Trans>Impact by team or researcher</Trans></SectionLabel>
        <div className="flex items-center gap-1.5">
          {groupings.map(({ key, label }) => (
            <button key={key} type="button" className={subTabClass(grouping === key)} onClick={() => setGrouping(key)}>
              {label}
            </button>
          ))}
        </div>
        {grouping === 'researcher' && (
          <span className="text-[11px] text-muted-foreground">
            <Trans>Top {RESEARCHER_TOP} by mean FWCI</Trans>
          </span>
        )}
      </div>
      {rows.length === 0 ? (
        <Card className="p-6 text-sm text-muted-foreground">
          <Trans>No FWCI data for this grouping over the period.</Trans>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <FwciMeanByGroupChart rows={rows} exportName={`impact-fwci-${suffix}`} onSelect={onGroup} />
          <TopByGroupChart
            rows={rows}
            exportName={`impact-top-${suffix}`}
            onSelect={
              onGroup
                ? (group, tranche) =>
                    onOpenList!(
                      grouping === 'team'
                        ? { team: group, [tranche]: true }
                        : { sousStructure: group, [tranche]: true },
                    )
                : undefined
            }
          />
        </div>
      )}
    </div>
  );
};

/** Top 1% / Top 10% / FWCI ranking table, with CSV export. */
const TopPublicationsTable: React.FC<{ dataset: DashboardDataset; range: YearRange }> = ({
  dataset,
  range,
}) => {
  const { t } = useLingui();
  const [kind, setKind] = useState<TopTableKind>('top1');
  const [page, setPage] = useState(0);

  const rows = useMemo(
    () => topPublicationRows(dataset.publications, dataset.authors, range, kind),
    [dataset, range, kind],
  );
  const { pageCount, currentPage, pageRows } = paginate(rows, page, PAGE_SIZE);

  const kinds: { key: TopTableKind; label: string }[] = [
    { key: 'top1', label: t`Top 1%` },
    { key: 'top10', label: t`Top 10%` },
    { key: 'fwci', label: t`FWCI ranking` },
  ];

  const downloadCsv = () => {
    const header = 'year,title,authors,journal,fwci,citations,teams,doi';
    const lines = rows.map((r) =>
      [r.year, r.title, r.authors, r.journal, r.fwci ?? '', r.citedByCount, r.teams, r.doi ?? ''],
    );
    saveCsv(`impact_${kind}_${range.start}-${range.end}.csv`, [header.split(','), ...lines]);
  };

  useDashboardControls(() => [
    choiceOption('top_publications', t`Most cited publications`, kind, kinds, (k) => { setKind(k); setPage(0); }),
    tableControl('most_cited', t`Most cited publications`, rows.length, downloadCsv),
  ]);

  return (
    <Card className="flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3">
        <div>
          <h3 className="font-disp font-semibold text-[15px] text-foreground">
            <Trans>Most cited publications</Trans>
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            <Plural value={rows.length} one="# publication" other="# publications" /> — <Trans>citations normalised by discipline (FWCI)</Trans>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5">
            {kinds.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                className={subTabClass(kind === key)}
                onClick={() => {
                  setKind(key);
                  setPage(0);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <Button size="lg" onClick={downloadCsv} title={t`Export as CSV`} className="px-3 text-[13px]">
            <Download className="w-4 h-4" /> CSV
          </Button>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-muted-foreground">
          <Trans>No publication in this category for the current selection.</Trans>
        </p>
      ) : (
        <>
          <div className="overflow-x-auto px-2 pb-2">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-2 w-14"><Trans>Year</Trans></th>
                  <th className="px-3 py-2"><Trans>Title</Trans></th>
                  <th className="px-3 py-2 w-56"><Trans>{dataset.lab} authors</Trans></th>
                  <th className="px-3 py-2 w-56"><Trans>Journal</Trans></th>
                  <th className="px-3 py-2 w-20 text-right">FWCI</th>
                  <th className="px-3 py-2 w-20 text-right"><Trans>Citations</Trans></th>
                  <th className="px-3 py-2 w-40"><Trans>Team</Trans></th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((r, i) => (
                  <tr key={`${r.doi ?? r.title}-${i}`} className="border-t border-ink/5 dark:border-white/5 align-top">
                    <td className="px-3 py-2 font-semibold text-foreground">{r.year}</td>
                    <td className="px-3 py-2 text-foreground">
                      <DoiTitle title={r.title} doi={r.doi} />
                    </td>
                    <td className="px-3 py-2 text-foreground-secondary">{r.authors || '—'}</td>
                    <td className="px-3 py-2 text-foreground-secondary">{r.journal ?? '—'}</td>
                    <td className="px-3 py-2 text-right font-semibold text-foreground">
                      {r.fwci != null ? r.fwci.toLocaleString(numberLocale(), { maximumFractionDigits: 2 }) : '—'}
                    </td>
                    <td className="px-3 py-2 text-right text-foreground-secondary">
                      {r.citedByCount.toLocaleString(numberLocale())}
                    </td>
                    <td className="px-3 py-2 text-foreground-secondary">{r.teams || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={currentPage} pageCount={pageCount} onPage={setPage} />
        </>
      )}
    </Card>
  );
};

/** « Impact et citations » tab (ported from the Streamlit + SoVisu+ mockups). */
export const ImpactTab: React.FC<{
  dataset: DashboardDataset;
  range: YearRange;
  onOpenList?: (filters: PubFilters) => void;
}> = ({ dataset, range, onOpenList }) => {
  const agg = useMemo(
    () => aggregateImpact(dataset.publications, range),
    [dataset, range],
  );

  return (
    <div className="flex flex-col gap-4">
      <ImpactKpiCards kpis={agg.kpis} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {agg.quartileKnown > 0 ? (
          <QuartileChart
            data={agg.quartiles}
            onSelect={onOpenList ? (key) => onOpenList({ quartile: key }) : undefined}
          />
        ) : (
          <Card className="p-6 text-sm text-muted-foreground">
            <Trans>No Scimago-ranked journal over the period.</Trans>
          </Card>
        )}
        <TopByYearChart
          data={agg.topByYear}
          onSelect={onOpenList ? (year, tranche) => onOpenList({ year, [tranche]: true }) : undefined}
        />
      </div>
      <FwciHistogramChart data={agg.fwciHistogram} />
      <ImpactGroupingSection dataset={dataset} range={range} onOpenList={onOpenList} />
      <TopPublicationsTable dataset={dataset} range={range} />
    </div>
  );
};
