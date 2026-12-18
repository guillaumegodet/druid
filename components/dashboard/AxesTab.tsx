import React, { useMemo, useState } from 'react';
import { shareByCategory } from './phase4Aggregates';
import { RefreshCw } from 'lucide-react';
import { DashboardDataset, DashboardPublication } from './types';
import { YearRange } from './overviewAggregates';
import { AXE_OTHER, aggregateAxes } from './phase4Aggregates';
import { axeOfPub, PubFilters } from './publicationFilters';
import { TeamDonutChart, StackedAreaChart, StackedBarHChart, RankBarChart } from './charts/TeamCharts';
import { useVizTheme } from './EChartCard';
import type { VizTheme } from './palette';
import { Trans, useLingui } from '@lingui/react/macro';
import { useAxisReviews } from './axisReviewsHook';
import { AxisReviewTable } from './AxisReviewTable';
import { effectiveAxisOf } from '../../lib/publications/axisReviews';
import { canWrite } from '../../lib/auth';

/**
 * Stable color per axis (config order), gray for « Autre / Non classé » and for an axis that
 * no longer matches the config (stale review, renamed axis) — without this fallback,
 * indexOf returned -1 and t.series[-1] (undefined) rendered the segment without color (review lot 9c).
 * Shared with the chart registry.
 */
export const axisColorOf = (t: VizTheme, axes: string[]) => (axe: string): string => {
  if (axe === AXE_OTHER) return '#8c8677';
  const idx = axes.indexOf(axe);
  return idx >= 0 ? t.series[idx % t.series.length] : '#8c8677';
};

/** « Axes stratégiques » tab — port of the Streamlit _tab_axes, with the curation by axis reviews. */
export const AxesTab: React.FC<{
  dataset: DashboardDataset;
  range: YearRange;
  onOpenList?: (filters: PubFilters) => void;
}> = ({ dataset, range, onOpenList }) => {
  const t = useVizTheme();
  const { t: tr } = useLingui();
  const axes = useMemo(() => dataset.strategicAxes.map((a) => a.name), [dataset.strategicAxes]);
  const hasAxes = axes.length > 0 && dataset.publications.some((p) => p.chosenAxe);
  const [teamMode, setTeamMode] = useState<'count' | 'share'>('count');
  // Axis reviews (docs/domaines/tableau-de-bord.md): the curation of the automatic classification; a review takes
  // precedence over the ETL.
  const reviews = useAxisReviews(dataset.slug, hasAxes);
  const byEmbeddings = useMemo(() => dataset.publications.some((p) => p.axeMethod && p.axeMethod !== 'keywords'), [dataset.publications]);

  // Effective axis: review, otherwise ETL classification (1st axis if multiple).
  const axeOf = useMemo(() => {
    const reviewIndex = reviews.index;
    return (p: DashboardPublication): string => {
      const base = axeOfPub(p);
      const review = reviewIndex.size ? reviews.reviewOf(p) : undefined;
      return review ? effectiveAxisOf(review, base, AXE_OTHER) : base;
    };
  }, [reviews]);

  const agg = useMemo(
    () => aggregateAxes(dataset.publications, range, axes, axeOf),
    [dataset.publications, range, axes, axeOf],
  );

  if (!hasAxes) {
    return (
      <div className="glass-card p-6 text-sm text-muted-light dark:text-[#8f897c]">
        <Trans>
          No strategic axis defined for this structure: fill in<code className="font-mono text-xs mx-1">strategic_axes</code>(names + keywords) in its druid-biblio configuration then rerun the ETL.
        </Trans>
      </div>
    );
  }

  const colorOf = axisColorOf(t, axes);
  const seriesColors = agg.axeNames.map(colorOf);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted dark:text-[#c3beb0] px-1">
        {byEmbeddings ? (
          <Trans>
            Axis assigned automatically from the title and abstract of each publication, compared with the description of the axes; the language model then decides between the closest axes and « unclassified » (theoretical or methodological work stays unclassified on purpose). The decisions taken in the curation below take precedence over the classification and apply at once to the charts.
          </Trans>
        ) : (
          <Trans>
            Axis assigned from OpenAlex topics and the keywords defined in the configuration (≥ 2 matches with a clear lead). The decisions taken in the curation below take precedence over the classification and apply at once to the charts.
          </Trans>
        )}
      </p>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <div className="lg:col-span-2">
          <TeamDonutChart
            title={tr`Breakdown by strategic axis`}
            exportName="axes-repartition"
            data={agg.byAxe.map((a) => ({ name: a.key, value: a.count, color: colorOf(a.key) }))}
            onSelect={onOpenList ? (axe) => onOpenList({ axe }) : undefined}
          />
        </div>
        <div className="lg:col-span-3">
          <RankBarChart
            title={tr`Publications by axis`}
            exportName="axes-barres"
            data={agg.byAxe.map((a) => ({ label: a.key, count: a.count, teams: [] }))}
            colorSlot={0}
            height={Math.max(260, agg.byAxe.length * 34 + 80)}
            onItemClick={onOpenList ? (axe) => onOpenList({ axe }) : undefined}
          />
        </div>
      </div>

      <StackedAreaChart
        title={tr`Yearly evolution by strategic axis`}
        exportName="axes-evolution"
        data={agg.byYear}
        colors={seriesColors}
        onSelect={onOpenList ? (axe, year) => onOpenList({ axe, year }) : undefined}
      />
      <StackedBarHChart
        title={tr`Publication types by strategic axis`}
        exportName="axes-types"
        data={agg.byType}
        colors={seriesColors}
        height={Math.max(320, agg.byType.categories.length * 30 + 90)}
        onSelect={onOpenList ? (axe, type) => onOpenList(type ? { axe, pubType: type } : { axe }) : undefined}
      />

      {/* ── Axes by team: how each team spreads over the axes (and its share of unclassified, theoretical work) ── */}
      {agg.byTeam.categories.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-end gap-1 px-1">
            {([['count', tr`Publications`], ['share', tr`Share (%)`]] as const).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTeamMode(k)}
                className={`px-3 py-1 rounded-full text-[12px] font-semibold border transition-colors ${
                  teamMode === k
                    ? 'bg-ink text-white border-ink dark:bg-[#f5f2ea] dark:text-[#1c1a14] dark:border-[#f5f2ea]'
                    : 'bg-white/60 dark:bg-white/10 border-ink/10 dark:border-white/15 text-muted dark:text-[#c3beb0] hover:text-ink dark:hover:text-[#f5f2ea]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <StackedBarHChart
            title={teamMode === 'share' ? tr`Strategic axes by team (share of each team's publications)` : tr`Strategic axes by team`}
            exportName="axes-equipes"
            data={teamMode === 'share' ? shareByCategory(agg.byTeam) : agg.byTeam}
            colors={seriesColors}
            height={Math.max(260, agg.byTeam.categories.length * 34 + 90)}
            onSelect={onOpenList ? (team, axe) => onOpenList(team ? { axe, team } : { axe }) : undefined}
          />
        </div>
      )}

      {/* ── Keywords per axis ── */}
      <div className="glass-card p-5 flex flex-col gap-2">
        <h3 className="font-disp font-semibold text-[15px] text-ink dark:text-[#f5f2ea]">
          <Trans>Keywords by strategic axis</Trans>
        </h3>
        {dataset.strategicAxes.map((axe) => (
          <details key={axe.name} className="text-sm">
            <summary className="cursor-pointer font-semibold text-ink dark:text-[#f5f2ea] py-1">
              <span
                className="inline-block w-2.5 h-2.5 rounded-full mr-2 align-middle"
                style={{ backgroundColor: colorOf(axe.name) }}
              />
              {axe.name}
              {axe.keywords.length === 0 && (
                <span className="text-muted-light dark:text-[#8f897c] font-normal"> <Trans>(no keyword defined)</Trans></span>
              )}
            </summary>
            {axe.keywords.length > 0 && (
              <div className="flex flex-wrap gap-1.5 py-2 pl-5">
                {axe.keywords.map((kw) => (
                  <span
                    key={kw}
                    className="px-2 py-0.5 rounded-sm text-xs text-ink dark:text-[#f5f2ea]"
                    style={{
                      backgroundColor: `${colorOf(axe.name)}22`,
                      borderLeft: `3px solid ${colorOf(axe.name)}`,
                    }}
                  >
                    {kw}
                  </span>
                ))}
              </div>
            )}
          </details>
        ))}
      </div>

      {/* ── Curation: axis reviews ── */}
      {reviews.supported ? (
        reviews.error ? (
          <div className="glass-card p-5 text-sm text-muted dark:text-[#c3beb0]">
            <Trans>Curation unavailable ({reviews.error}) — the classifications shown are those of the ETL.</Trans>
          </div>
        ) : (
          <AxisReviewTable
            publications={dataset.publications}
            range={range}
            axes={axes}
            reviews={reviews}
            axeOf={axeOf}
            canWrite={canWrite()}
          />
        )
      ) : reviews.supported === null ? (
        <div className="glass-card p-5 flex items-center gap-2 text-sm text-muted-light dark:text-[#8f897c]">
          <RefreshCw className="w-4 h-4 animate-spin" /> <Trans>Loading the curation…</Trans>
        </div>
      ) : null}
    </div>
  );
};
