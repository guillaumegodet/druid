import React from 'react';
import { ExternalLink } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import type { OffReferenceSummary } from '../../lib/offReference';

interface Props {
  summary: OffReferenceSummary;
}

/** Link to the researcher list filtered on the value (new tab: the « To process » page stays open). */
const listHref = (params: Record<string, string>): string =>
  `?${new URLSearchParams({ page: 'RESEARCHERS_LIST', ...params }).toString()}`;

const Section: React.FC<{ title: React.ReactNode; intro: React.ReactNode; children: React.ReactNode }> = ({ title, intro, children }) => (
  <section className="rounded-3xl bg-white/70 dark:bg-white/5 border border-white/80 dark:border-white/10 p-5">
    <h2 className="font-disp text-lg font-bold text-ink dark:text-[#f5f2ea]">{title}</h2>
    <p className="text-[13px] text-muted dark:text-[#8f897c] mt-1 mb-3">{intro}</p>
    {children}
  </section>
);

const ValueLink: React.FC<{ href: string; children: React.ReactNode }> = ({ href, children }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-ink dark:text-[#f5f2ea] hover:underline">
    {children} <ExternalLink className="w-3 h-3 opacity-60" />
  </a>
);

const thCls = 'text-left font-semibold text-muted dark:text-[#8f897c] py-1.5 pr-4';
const tdCls = 'py-1.5 pr-4 border-t border-ink/5 dark:border-white/5';

/**
 * « Off-reference values » tab of « To process » (lot 6 of the value consolidation, lib/offReference.ts): grades
 * outside the typology and team labels naming no team declared under their lab, with the number of records and a
 * link to the list filtered on each value. Labs without any declared team are listed apart: their teams are to be
 * declared first (Structures), then the records follow.
 */
export const OffReferencePage: React.FC<Props> = ({ summary }) => {
  const { t } = useLingui();
  const { grades, teams, labsWithoutTeams } = summary;
  return (
    <div className="flex-1 overflow-auto px-4 md:px-7 pb-6 space-y-4" data-page-scroll>
      {grades.length === 0 && teams.length === 0 && labsWithoutTeams.length === 0 && (
        <p className="text-[14px] text-muted dark:text-[#8f897c]"><Trans>Every grade and team label of the list is in the reference.</Trans></p>
      )}
      {grades.length > 0 && (
        <Section
          title={<Trans>Grades outside the typology</Trans>}
          intro={<Trans>Values that are not a code of the grade typology: correct the records, or ask for the code to be added to the typology.</Trans>}
        >
          <table className="w-full text-[13px]">
            <thead><tr><th className={thCls}><Trans>Grade</Trans></th><th className={thCls}><Trans>Records</Trans></th></tr></thead>
            <tbody>
              {grades.map((g) => (
                <tr key={g.value}>
                  <td className={tdCls}><ValueLink href={listHref({ grade: g.value })}>{g.value}</ValueLink></td>
                  <td className={tdCls}>{g.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}
      {teams.length > 0 && (
        <Section
          title={<Trans>Unknown team labels</Trans>}
          intro={<Trans>Labels naming no team declared under the lab (team numbers, former teams, services): declare the team, or correct the records.</Trans>}
        >
          <table className="w-full text-[13px]">
            <thead><tr><th className={thCls}><Trans>Lab</Trans></th><th className={thCls}><Trans>Label</Trans></th><th className={thCls}><Trans>Records</Trans></th></tr></thead>
            <tbody>
              {teams.map((x) => (
                <tr key={`${x.lab}|${x.label}`}>
                  <td className={tdCls}>{x.lab || '—'}</td>
                  <td className={tdCls}><ValueLink href={listHref({ lab: x.lab, team: x.label })}>{x.label}</ValueLink></td>
                  <td className={tdCls}>{x.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}
      {labsWithoutTeams.length > 0 && (
        <Section
          title={<Trans>Labs without declared teams</Trans>}
          intro={<Trans>These labs have team labels on their records but no team declared in Structures: declare their teams first.</Trans>}
        >
          <table className="w-full text-[13px]">
            <thead><tr><th className={thCls}><Trans>Lab</Trans></th><th className={thCls}><Trans>Labels</Trans></th><th className={thCls}><Trans>Records</Trans></th></tr></thead>
            <tbody>
              {labsWithoutTeams.map((x) => (
                <tr key={x.lab}>
                  <td className={tdCls}>{x.lab ? <ValueLink href={listHref({ lab: x.lab })}>{x.lab}</ValueLink> : t`No lab`}</td>
                  <td className={tdCls}>{x.labels}</td>
                  <td className={tdCls}>{x.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}
    </div>
  );
};
