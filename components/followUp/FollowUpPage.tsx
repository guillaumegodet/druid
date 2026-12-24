import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, CircleCheck, Compass, RefreshCw, ShieldCheck } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { HelpButton } from '../HelpButton';
import { VIEW_HELP } from '../../lib/helpLinks';
import { ViewState, type Structure } from '../../types';
import { useCompactHeader } from '../../hooks/useCompactHeader';
import type { FollowUpState } from '../../hooks/useFollowUp';
import { FOLLOW_UP_CARDS } from '../../lib/followUp';
import type { FollowUpFamily } from '../../lib/followUpFamilies';
import type { FollowUpLabSummary } from '../../lib/followUpSummary';
import type { IndicatorSummary, LabQuality, QualityIndicator, UnknownField } from '../../lib/followUpQuality';
import { COMPLETABLE_INDICATORS, proposedTotal, teamsOfLab } from '../../lib/followUpActions';
import { QualityCampaign } from './QualityCampaign';
import { ConfirmListModal } from './ConfirmListModal';
import { DirectoryApi } from '../../lib/directoryApi';
import { fmtDate, fmtDateTime, fmtNumber, ratioPct, SHORT_DATE_TIME } from '../../lib/format';
import {
  FOLLOW_UP_LAB_URL_KEY, audiencesOf, cardsOf, columnTotal, columnsOf, labTotal, labsByTotal, membershipsOf,
  readUrlKey, settledTotal, writeUrlKey, type FollowUpColumn,
} from '../../lib/followUpView';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { cn } from '../../lib/utils';
import { hasCapability } from '../../lib/auth';
import { usePageAgent, usePageSection } from '../../hooks/usePageAgent';
import { buildFollowUpAgent, buildMembershipsSection, buildQualitySection, type QualityRow } from './followUpAgent';

interface Props {
  state: FollowUpState;
  /** Institution right: every lab with staff, chosen in a list (no chips). */
  institutionWide: boolean;
  /** Handler of the « Start » button of a card for the lab chosen (null = every lab); undefined when the viewer
   * cannot open the screen of that family yet (the direct links come with the next lot). */
  openerOf: (family: FollowUpFamily) => ((lab: string | null) => void) | undefined;
  /** Structures: the teams of a lab (« Complete » the team). */
  structures?: Structure[];
  /** After a write from « Complete » or « Confirm my list »: reload of the directory. Absent: neither is offered. A
   * read-only instance offers both, to show them (their writes are refused, lib/readOnly.ts). */
  onDirectoryChanged?: () => void;
}

const COLUMN_LABELS: Record<FollowUpColumn, MessageDescriptor> = {
  arrivals: msg`Arrivals`,
  departures: msg`Departures`,
  doctors: msg`PhD students`,
  records: msg`Records`,
  identifiers: msg`Identifiers`,
};

const INDICATOR_LABELS: Record<QualityIndicator, MessageDescriptor> = {
  membership_type: msg`Membership type`,
  arrival_date: msg`Arrival date`,
  team: msg`Team`,
  employer: msg`Employer`,
  orcid: msg`ORCID`,
  idhal: msg`IdHAL`,
  idref: msg`IdRef`,
};
const INDICATORS_BY_AUDIENCE: Record<'management' | 'identifiers', QualityIndicator[]> = {
  management: ['membership_type', 'arrival_date', 'team', 'employer'],
  identifiers: ['orcid', 'idhal', 'idref'],
};

/** Chips up to this many labs; a list beyond (the institution-wide view). */
const MAX_CHIPS = 12;

/**
 * « Mon suivi » (docs/domaines/taches-doublons.md, « La synthèse de Mon suivi »): what waits for the labs the viewer
 * follows, by family of actions (one card each), with the cases settled over 30 days, the confirmation of the
 * memberships and, for one lab, the quality of its directory. A guide to the existing screens, not a new one.
 */
export const FollowUpPage: React.FC<Props> = ({ state, institutionWide, openerOf, structures = [], onDirectoryChanged }) => {
  const { t } = useLingui();
  const { compact, onScrollCapture } = useCompactHeader();
  const { summary, loading, error, reload } = state;
  // The lab chosen lives in the URL: back from a screen a card opened (« ← Mon suivi »), the page shows it again.
  const [chosen, setChosen] = useState<string | null>(() => readUrlKey(FOLLOW_UP_LAB_URL_KEY) || null);
  const setLab = (value: string | null) => { setChosen(value); writeUrlKey(FOLLOW_UP_LAB_URL_KEY, value ?? ''); };
  const labs = summary?.labs ?? [];
  // A lab of the URL the viewer does not follow (shared link, rights changed): every lab.
  const lab = chosen && labs.some((l) => l.lab === chosen) ? chosen : null;
  const selected = useMemo(() => (lab ? labs.filter((l) => l.lab === lab) : labs), [labs, lab]);
  const total = selected.reduce((n, l) => n + labTotal(l), 0);
  const audiences = audiencesOf(selected);
  // A single lab (chosen, or the only one followed): its quality indicators.
  const qualityLab = selected.length === 1 ? selected[0] : null;
  const settled = fmtNumber(settledTotal(selected));
  const alignedAt = summary?.alignmentAt ? fmtDateTime(summary.alignmentAt, SHORT_DATE_TIME) : '';
  const arrivalsSince = summary?.arrivalsSince ? fmtDate(summary.arrivalsSince) : '';
  const labCount = labs.length;
  const live = { lab };
  const liveRef = useRef(live);
  liveRef.current = live;
  usePageAgent(hasCapability('HAS_PAGE_CHAT') && summary && labs.length ? buildFollowUpAgent({
    labs, lab, setLab, openerOf, reload,
    cardsOf: (l) => cardsOf(summary, l ? labs.filter((x) => x.lab === l) : labs).flatMap((b) => b.cards),
    settled: settledTotal(selected),
    live: () => liveRef.current,
  }) : null, { loading });

  return (
    <div className="flex flex-col h-full" onScrollCapture={onScrollCapture}>
      <header className="page-header px-4 md:px-7 pt-6 pb-2" data-compact={compact || undefined}>
        <div className="page-header-top flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <Compass className="page-header-icon w-7 h-7 text-[#3b6eb2] dark:text-[#8cb8f0]" />
            <div>
              <h1 className="font-disp text-3xl md:text-[38px] font-bold tracking-tight text-foreground leading-none"><Trans>My follow-up</Trans></h1>
              <p className="page-header-sub text-[15px] text-muted-foreground mt-1.5">
                {institutionWide
                  ? <Trans>What waits for the labs, for the lab management and for the identifiers</Trans>
                  : labs.length === 1 ? <Trans>What waits for your lab</Trans> : <Trans>What waits for your {labCount} labs</Trans>}
              </p>
            </div>
            <HelpButton path={VIEW_HELP[ViewState.FOLLOW_UP]} />
          </div>
          <Button size="lg" onClick={() => reload()} disabled={loading} title={t`Count again`}>
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> <Trans>Refresh</Trans>
          </Button>
        </div>
        {summary && (
          <p className="text-[13px] text-muted-foreground mb-3">
            <Trans>{settled} cases settled over the last 30 days</Trans>
            {alignedAt && <> · <Trans>alignment counted on {alignedAt}</Trans></>}
            {summary.arrivalsAt && arrivalsSince && <> · <Trans>university accounts created since {arrivalsSince}</Trans></>}
          </p>
        )}
        {labs.length > 1 && <LabPicker labs={labs} lab={lab} onChange={setLab} institutionWide={institutionWide} />}
      </header>

      <div className="flex-1 overflow-auto px-4 md:px-7 pb-8 flex flex-col gap-6" data-page-scroll data-agent-target="follow-up">
        {error && <Card className="p-4 text-sm text-destructive">{error}</Card>}
        {!summary && loading && <Card className="p-6 text-sm text-muted-foreground"><Trans>Counting what waits for your labs…</Trans></Card>}
        {summary && labs.length === 0 && (
          <Card className="p-6 text-sm text-muted-foreground">
            <Trans>No lab is entrusted to you yet. An administrator names the correspondents of each lab in Administration › Access rights.</Trans>
          </Card>
        )}
        {summary && labs.length > 0 && total === 0 && (
          <Card className="p-5 flex items-center gap-3 text-foreground">
            <CircleCheck className="w-6 h-6 text-success" />
            {lab ? <Trans>Everything is up to date for {lab}.</Trans> : <Trans>Everything is up to date for your labs.</Trans>}
          </Card>
        )}
        {summary && audiences.includes('identifiers') && summary.alignmentAt === null && (
          <Card className="p-4 text-sm text-muted-foreground"><Trans>The alignment cases could not be counted: the identifier cards are not shown.</Trans></Card>
        )}
        {summary && cardsOf(summary, selected).map(({ audience, cards }) => (
          <section key={audience} className="flex flex-col gap-3">
            <h2 className="text-[12px] font-bold uppercase tracking-[.09em] text-muted-foreground">
              {audience === 'management' ? <Trans>Who is in the lab</Trans> : <Trans>The researchers' identifiers</Trans>}
            </h2>
            <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {cards.map(({ family, count }) => (
                <ActionCard key={family} family={family} count={count} onStart={openerOf(family)} lab={lab} />
              ))}
            </div>
          </section>
        ))}
        {summary && audiences.includes('management') && (
          <MembershipsGauge labs={selected.filter((l) => l.roles.includes('management'))}
            confirmLab={onDirectoryChanged && qualityLab?.roles.includes('management') ? qualityLab.lab : null}
            onWritten={() => { reload(); onDirectoryChanged?.(); }} />
        )}
        {summary && qualityLab && <QualityBlock lab={qualityLab} structures={structures} onDirectoryChanged={onDirectoryChanged} />}
        {summary && selected.length > 1 && <LabTable labs={selected} onPick={setLab} />}
      </div>
    </div>
  );
};

/** Chips of the labs followed (with their totals), or a list for the institution-wide view. */
const LabPicker: React.FC<{ labs: FollowUpLabSummary[]; lab: string | null; onChange: (lab: string | null) => void; institutionWide: boolean }> = ({ labs, lab, onChange, institutionWide }) => {
  const { t } = useLingui();
  const all = labs.reduce((n, l) => n + labTotal(l), 0);
  if (institutionWide || labs.length > MAX_CHIPS) {
    return (
      <select value={lab ?? ''} onChange={(e) => onChange(e.target.value || null)} aria-label={t`Lab`}
        className="h-10 px-3 rounded-full bg-white/70 dark:bg-white/10 border border-white/80 dark:border-white/15 text-sm text-foreground">
        <option value="">{t`All the labs`}</option>
        {[...labs].sort((a, b) => a.lab.localeCompare(b.lab)).map((l) => (
          <option key={l.lab} value={l.lab}>{l.lab} · {fmtNumber(labTotal(l))}</option>
        ))}
      </select>
    );
  }
  const chip = (active: boolean) =>
    `inline-flex items-center gap-2 h-9 px-3.5 rounded-full font-disp text-[13px] font-semibold transition-colors ${active ? 'bg-accent border border-accent-strong text-ink' : 'bg-white/70 dark:bg-white/10 border border-white/80 dark:border-white/15 text-muted-foreground hover:bg-white dark:hover:bg-white/15'}`;
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t`Labs`}>
      <button className={chip(lab === null)} onClick={() => onChange(null)} aria-pressed={lab === null}>{t`All my labs`} · {fmtNumber(all)}</button>
      {labs.map((l) => (
        <button key={l.lab} className={chip(lab === l.lab)} onClick={() => onChange(l.lab)} aria-pressed={lab === l.lab} title={l.name ?? undefined}>
          {l.lab} · {fmtNumber(labTotal(l))}
        </button>
      ))}
    </div>
  );
};

/** One family of actions: the number, the action, why it is there; greyed with « Nothing to do » at zero. */
const ActionCard: React.FC<{ family: FollowUpFamily; count: number; lab: string | null; onStart?: (lab: string | null) => void }> = ({ family, count, lab, onStart }) => {
  const { i18n } = useLingui();
  const card = FOLLOW_UP_CARDS[family];
  const empty = count === 0;
  return (
    <Card className={cn('p-4 flex flex-col gap-2', empty && 'opacity-55')}>
      <div className="flex items-baseline gap-2">
        <span className="font-disp text-3xl font-bold tabular-nums text-foreground">{fmtNumber(count)}</span>
        <span className="font-disp text-[15px] font-semibold text-foreground leading-tight">{card.title(count)}</span>
      </div>
      <p className="text-[13px] text-muted-foreground flex-1">{i18n._(card.hint)}</p>
      <div className="flex justify-end">
        {empty
          ? <span className="text-[13px] text-muted-foreground"><Trans>Nothing to do</Trans></span>
          : onStart && (
            <button onClick={() => onStart(lab)} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-foreground hover:underline">
              <Trans>Get started</Trans> <ArrowRight className="w-4 h-4" />
            </button>
          )}
      </div>
    </Card>
  );
};

/** Confirmation of the current memberships by a reliable list: a gauge, never counted in the badge (D7). */
/** Confirmation of the current memberships; « Confirm my list » (ConfirmListModal) for one lab managed, when writable. */
const MembershipsGauge: React.FC<{ labs: FollowUpLabSummary[]; confirmLab: string | null; onWritten: () => void }> = ({ labs, confirmLab, onWritten }) => {
  const m = membershipsOf(labs);
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); }, [confirmLab]);
  const toConfirm = m.notConfirmed + m.toReconfirm;
  usePageSection(hasCapability('HAS_PAGE_CHAT') && confirmLab && toConfirm > 0
    ? buildMembershipsSection({ lab: confirmLab, counts: m, open: () => setOpen(true) }) : null);
  if (!m.current) return null;
  const confirmed = m.current - m.notConfirmed;
  const [current, notConfirmed, recent, toReconfirm] = [m.current, m.notConfirmed, m.recentNotConfirmed, m.toReconfirm].map((n) => fmtNumber(n));
  return (
    <Card className="p-4 flex flex-col gap-2">
      <h2 className="text-[12px] font-bold uppercase tracking-[.09em] text-muted-foreground"><Trans>Memberships confirmed</Trans></h2>
      <Gauge part={confirmed} whole={m.current} />
      <p className="text-[13px] text-muted-foreground">
        <Trans>{current} current memberships: {notConfirmed} not confirmed by a reliable list, of which {recent} began less than a year ago; {toReconfirm} to confirm again (more than 18 months).</Trans>
      </p>
      {toConfirm > 0 && (confirmLab ? (
        <div>
          <Button size="lg" onClick={() => setOpen(true)}><ShieldCheck className="w-4 h-4" /> <Trans>Confirm my list</Trans></Button>
        </div>
      ) : labs.length > 1 && (
        <p className="text-[12px] text-muted-foreground"><Trans>Choose a lab to confirm its list.</Trans></p>
      ))}
      {open && confirmLab && <ConfirmListModal lab={confirmLab} onClose={() => setOpen(false)} onWritten={onWritten} />}
    </Card>
  );
};

const Gauge: React.FC<{ part: number; whole: number; ok?: boolean }> = ({ part, whole, ok }) => {
  const pct = ratioPct(part, whole) ?? 0;
  return (
    <div className="h-2 rounded-full bg-ink/10 dark:bg-white/10 overflow-hidden" role="meter" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full rounded-full ${ok ? 'bg-success' : 'bg-accent-strong'}`} style={{ width: `${pct}%` }} />
    </div>
  );
};

/** Quality of the directory of one lab (lib/followUpQuality.ts): a share filled per indicator, never a backlog (D10).
 * « Complete » (lab management) opens the confirmation by group and the table entry of a membership field. */
const QualityBlock: React.FC<{ lab: FollowUpLabSummary; structures: Structure[]; onDirectoryChanged?: () => void }> = ({ lab, structures, onDirectoryChanged }) => {
  const { t, i18n } = useLingui();
  const [quality, setQuality] = useState<LabQuality | null>(null);
  const [error, setError] = useState('');
  const [completing, setCompleting] = useState<UnknownField | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let live = true;
    if (!version) setQuality(null);
    setError('');
    DirectoryApi.followUpQuality([lab.lab])
      .then((items) => { if (live) setQuality(items[0] ?? null); })
      .catch((e) => { if (live) setError(e instanceof Error ? e.message : String(e)); });
    return () => { live = false; };
  }, [lab.lab, version]);
  useEffect(() => { setCompleting(null); setVersion(0); }, [lab.lab]);
  const canComplete = !!onDirectoryChanged && lab.roles.includes('management');
  const teams = useMemo(() => teamsOfLab(structures, lab.lab), [structures, lab.lab]);
  const labName = lab.lab;
  const indicators = (['management', 'identifiers'] as const).filter((a) => lab.roles.includes(a)).flatMap((a) => INDICATORS_BY_AUDIENCE[a]);
  const completable = canComplete ? COMPLETABLE_INDICATORS.filter((f) => f !== 'team' || teams.length > 0) : [];
  const rows: QualityRow[] | null = quality && indicators.flatMap((key) => {
    const ind = quality.indicators[key];
    return ind ? [{ indicator: key, filled: ind.filled, total: ind.total, missing: missingOf(ind), proposed: proposedTotal(ind.proposals) }] : [];
  });
  const live = { rows, error };
  const liveRef = useRef(live);
  liveRef.current = live;
  usePageSection(hasCapability('HAS_PAGE_CHAT')
    ? buildQualitySection({ lab: lab.lab, rows, completable, open: setCompleting, live: () => liveRef.current }) : null);
  return (
    <Card className="p-4 flex flex-col gap-3">
      <div>
        <h2 className="text-[12px] font-bold uppercase tracking-[.09em] text-muted-foreground"><Trans>Quality of the directory — {labName}</Trans></h2>
        <p className="text-[13px] text-muted-foreground mt-1"><Trans>To complete at your own pace: these gaps are not counted in « My follow-up ».</Trans></p>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {!quality && !error && <p className="text-sm text-muted-foreground">{t`Loading…`}</p>}
      {quality && (
        <div className="flex flex-col gap-2.5">
          {indicators.map((key) => {
            const ind = quality.indicators[key];
            const field = completable.find((f) => f === key);
            return ind ? (
              <IndicatorRow key={key} label={i18n._(INDICATOR_LABELS[key])} ind={ind}
                onComplete={field ? () => setCompleting(field) : undefined} />
            ) : null;
          })}
        </div>
      )}
      {completing && quality?.indicators[completing] && (
        <QualityCampaign key={completing} lab={lab.lab} field={completing} indicator={quality.indicators[completing]!} teams={teams}
          onClose={() => setCompleting(null)}
          onWritten={() => { setVersion((v) => v + 1); onDirectoryChanged?.(); }} />
      )}
    </Card>
  );
};

/** Values still asked for: neither filled nor answered « unknown ». */
const missingOf = (ind: IndicatorSummary) => Math.max(0, ind.total - ind.filled - ind.unknown);

const IndicatorRow: React.FC<{ label: string; ind: IndicatorSummary; onComplete?: () => void }> = ({ label, ind, onComplete }) => {
  const pct = ratioPct(ind.filled, ind.total);
  const missing = missingOf(ind);
  const proposed = proposedTotal(ind.proposals);
  const ok = ind.threshold !== null && !ind.belowThreshold;
  const [missingText, proposedText] = [fmtNumber(missing), fmtNumber(proposed)];
  return (
    <div className="grid grid-cols-[minmax(8rem,12rem)_1fr_auto_auto] items-center gap-3 text-[13px]">
      <span className="font-semibold text-foreground">{label}</span>
      <Gauge part={ind.filled} whole={ind.total} ok={ok} />
      <span className="tabular-nums text-muted-foreground whitespace-nowrap">
        {pct === null ? '—' : `${pct} %`}
        {ok ? <> · <Trans>enough</Trans></> : missing > 0 && <> · <Trans>{missingText} missing</Trans></>}
        {!ok && proposed > 0 && <> · <Trans>Druid proposes {proposedText}</Trans></>}
      </span>
      <span>
        {onComplete && missing > 0 && (
          <Button size="sm" onClick={onComplete}><Trans context="action">Complete</Trans></Button>
        )}
      </span>
    </div>
  );
};

/** Actions per lab and per column (several labs): most actions first; a click on a lab selects it. */
const LabTable: React.FC<{ labs: FollowUpLabSummary[]; onPick: (lab: string) => void }> = ({ labs, onPick }) => {
  const { i18n } = useLingui();
  const columns = columnsOf(labs);
  return (
    <Card className="p-4 overflow-x-auto">
      <h2 className="text-[12px] font-bold uppercase tracking-[.09em] text-muted-foreground mb-2"><Trans>By lab</Trans></h2>
      <table className="w-full text-[13px] tabular-nums">
        <thead>
          <tr className="text-left text-muted-foreground">
            <th className="py-1.5 pr-3 font-semibold"><Trans>Lab</Trans></th>
            {columns.map((c) => <th key={c} className="py-1.5 px-3 font-semibold text-right">{i18n._(COLUMN_LABELS[c])}</th>)}
            <th className="py-1.5 pl-3 font-semibold text-right"><Trans>Total</Trans></th>
          </tr>
        </thead>
        <tbody>
          {labsByTotal(labs).map((l) => (
            <tr key={l.lab} className="border-t border-ink/5 dark:border-white/10">
              <td className="py-1.5 pr-3">
                <button onClick={() => onPick(l.lab)} className="font-semibold text-foreground hover:underline" title={l.name ?? undefined}>{l.lab}</button>
              </td>
              {columns.map((c) => <td key={c} className="py-1.5 px-3 text-right">{fmtNumber(columnTotal(l, c))}</td>)}
              <td className="py-1.5 pl-3 text-right font-semibold">{fmtNumber(labTotal(l))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
};
