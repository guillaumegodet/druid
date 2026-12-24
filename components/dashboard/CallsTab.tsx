// « Calls for proposals » tab of the dashboard (docs/domaines/appels-financement.md; formerly the
// « European calls » tab): the calls of the funding programmes (Horizon Europe topics first)
// matched to the researchers of the structure by the engines of crisalid-agents (imported by scripts/import_calls.ts),
// in two views — by call, by researcher — with the opinion of the users on each pair, filtered by funder category,
// programme and subset (cluster, axis…). The server already limits the matches to the scope of the user; the structure
// shown narrows them to its own directory records.
import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronRight, ExternalLink, Lightbulb, RefreshCw, Search } from 'lucide-react';
import { Trans, Plural, useLingui } from '@lingui/react/macro';
import { i18n } from '@lingui/core';
import type { Researcher } from '../../types';
import type { DashboardPublication } from './types';
import { apiErrorText } from '../../lib/apiErrors';
import {
  callsWithMatches, matchesByResearcher, withMyFeedback, uidsOf, subsetsOf, programmesOfCategory, inPerimeter,
  type Call, type CallMatch, type CallWithMatches, type FeedbackVerdict, type ProgrammeView,
} from '../../lib/calls/aggregate';
import type { FunderCategory } from '../../lib/calls/programmes';
import { MANUAL_SOURCE } from '../../lib/calls/manual';
import { FUNDER_CATEGORY_LABELS } from './fundersAggregates';
import { CallCandidates } from './CallCandidates';
import { canUseEstablishmentTools, hasCapability } from '../../lib/auth';
import { openChat } from '../ChatWidget';
import { CallMeta, MatchCard, localized, publicationLinksOf, today, type PublicationLinks } from './CallMatchCard';
import { fmtDate } from '../../lib/format';
import { usePageSection } from '../../hooks/usePageAgent';
import { sendCallFeedback } from '../../lib/calls/feedback';
import type { AuditOrigin } from '../../lib/auditOrigin';
import { buildCallOpinionsSection } from './dashboardWriteSections';
import { choiceOption, textOption, toggleOption, useDashboardControls } from './dashboardControls';

type View = 'calls' | 'researchers' | 'candidates' | 'project';

const SELECT_CLASS = 'px-3 py-1.5 rounded-full text-[13px] bg-white/70 dark:bg-white/10 border border-white/80 dark:border-white/15 text-foreground max-w-[16rem]';

const CallRow: React.FC<{
  call: CallWithMatches; programme?: ProgrammeView; showProgramme: boolean; byUid: Map<string, Researcher>; onOpenResearcher?: (r: Researcher) => void;
  onFeedback: (pairId: string, verdict: FeedbackVerdict) => void; busy: boolean; links: PublicationLinks;
}> = ({ call, programme, showProgramme, byUid, onOpenResearcher, onFeedback, busy, links }) => {
  const [open, setOpen] = useState(false);
  const { t } = useLingui();
  const strong = call.matches.filter((m) => m.overall === 'strong').length;
  return (
    <div className="rounded-2xl bg-white/70 dark:bg-white/10 border border-white/80 dark:border-white/15 shadow-soft">
      <button type="button" onClick={() => setOpen(!open)} className="w-full text-left px-4 py-3 flex items-start gap-3">
        <span className="mt-0.5 shrink-0 text-foreground-secondary">{open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}</span>
        <span className="flex-1 min-w-0">
          <span className="block text-[14px] font-semibold text-foreground">{localized(call.title, call.titleFr)}</span>
          <CallMeta call={call} programme={programme} showProgramme={showProgramme} />
        </span>
        <span className="shrink-0 flex flex-col items-end gap-1 text-[12px]">
          <span className={`font-semibold tabular-nums ${call.nextDeadline ? 'text-foreground' : 'text-muted-foreground'}`}>
            {call.nextDeadline ? t`Deadline ${fmtDate(call.nextDeadline)}` : call.deadlines.length ? t`Closed` : t`No deadline`}
          </span>
          <span className="text-foreground-secondary tabular-nums">
            <Plural value={call.matches.length} _0="No researcher" one="# researcher" other="# researchers" />
            {strong > 0 && <> · <Plural value={strong} one="# strong" other="# strong" /></>}
          </span>
        </span>
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-3">
          {call.summary && <p className="text-[13px] text-foreground-secondary leading-relaxed">{localized(call.summary, call.summaryFr)}</p>}
          <div className="flex flex-wrap gap-3 text-[12px] text-foreground-secondary">
            {call.taxonomy.call && <span><Trans>Call</Trans> {call.taxonomy.call}</span>}
            {call.openingDate && <span><Trans>Opening</Trans> {fmtDate(call.openingDate)}</span>}
            {call.deadlines.length > 0 && <span><Trans>Deadlines</Trans> {call.deadlines.map((d) => fmtDate(d)).join(', ')}</span>}
            {call.url && (
              <a href={call.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-foreground hover:underline">
                <ExternalLink className="w-3.5 h-3.5" /> {programme?.funderId === 'eu' ? <Trans>Funding & Tenders portal</Trans> : <Trans>Page of the call</Trans>}
              </a>
            )}
          </div>
          {call.matches.length === 0 ? (
            <p className="text-[13px] text-muted-foreground"><Trans>No researcher of this structure was retained for this call.</Trans></p>
          ) : (
            <div className="space-y-2">
              {call.matches.map((m) => (
                <MatchCard key={m.pairId} match={m} researcher={byUid.get(m.uid)} onOpenResearcher={onOpenResearcher} onFeedback={onFeedback} busy={busy} links={links} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const ViewSwitch: React.FC<{ view: View; onChange: (v: View) => void; views: { key: View; label: string }[] }> = ({ view, onChange, views }) => (
  <div className="flex items-center gap-1 p-1 rounded-full bg-white/70 dark:bg-white/10 border border-white/80 dark:border-white/15 shadow-soft w-fit">
    {views.map(({ key: k, label }) => (
      <button
        key={k}
        type="button"
        onClick={() => onChange(k)}
        className={`px-4 py-1.5 rounded-full text-[13px] font-semibold transition-colors ${
          view === k ? 'bg-foreground text-background' : 'text-foreground-secondary hover:text-foreground'
        }`}
      >
        {label}
      </button>
    ))}
  </div>
);

/**
 * « My project » view (docs/domaines/appels-financement.md): the researcher describes a project, the assistant (mode
 * « My project » of the ChatWidget, /api/calls/project-chat) finds the open calls that fit it and the conversation goes on
 * there (follow-up questions on a call, another wording).
 */
const ProjectView: React.FC = () => {
  const { t } = useLingui();
  const [text, setText] = useState('');
  const submit = () => { if (text.trim()) openChat('calls', text.trim()); };
  return (
    <div className="rounded-2xl bg-white/70 dark:bg-white/10 border border-white/80 dark:border-white/15 shadow-soft p-4 space-y-3 max-w-3xl">
      <p className="text-[13px] text-foreground-secondary leading-relaxed">
        <Trans>
          Describe a project in a few sentences — objectives, methods, field of application — in French or in English. The assistant
          compares it with the texts of the open calls of every programme followed (Europe, ANR, calls added by hand…) and presents those
          that fit, with their deadline and a link to their page. It never decides on eligibility: check the conditions on the page of the call.
        </Trans>
      </p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } }}
        rows={6}
        placeholder={t`E.g. We study how coastal towns can adapt to erosion and sea-level rise, combining shoreline monitoring by drones, hydrodynamic models and interviews with local stakeholders…`}
        className="w-full rounded-xl bg-white dark:bg-white/10 border border-ink/10 dark:border-white/15 px-3 py-2 text-[13px] text-foreground outline-hidden focus:border-accent-strong"
      />
      <button
        type="button"
        onClick={submit}
        disabled={!text.trim()}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-[13px] font-semibold bg-foreground text-background disabled:opacity-40"
      >
        <Lightbulb className="w-4 h-4" /> <Trans>Find calls for this project</Trans>
      </button>
    </div>
  );
};

/**
 * Kind of subset of the selected programmes (their `subsetLabel`: cluster, scheme, mission, destination, axis, panel, domain),
 * '' when they differ: names the subset filter.
 */
const subsetKindOf = (programmes: ProgrammeView[], selected: Set<string>): string => {
  const kinds = new Set(programmes.filter((p) => selected.size === 0 || selected.has(p.programmeId)).map((p) => p.subsetLabel).filter(Boolean));
  return kinds.size === 1 ? [...kinds][0] : '';
};

export const CallsTab: React.FC<{
  /** Directory records of the structure shown; null = no directory for this structure (every match of the scope). */
  researchers: Researcher[] | null;
  structureLabel: string;
  /** druid-biblio slug of the structure shown (acronym), matched against the perimeter of the engines. */
  slug: string;
  /** Structures enclosing the one shown (its lab, pole, the institution of the instance), nearest first: a structure
   * is inside the perimeter of a run on one of them. */
  enclosing?: readonly { slug: string; label: string }[];
  /** Publications of the dashboard: give the publications named by the batch their DOI link (title match). */
  publications?: DashboardPublication[];
  onOpenResearcher?: (r: Researcher) => void;
}> = ({ researchers, structureLabel, slug, enclosing, publications, onOpenResearcher }) => {
  const { t } = useLingui();
  const [view, setView] = useState<View>('calls');
  const [calls, setCalls] = useState<Call[] | null>(null);
  const [programmes, setProgrammes] = useState<ProgrammeView[]>([]);
  const [perimeters, setPerimeters] = useState<string[]>([]);
  const [matches, setMatches] = useState<CallMatch[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<FunderCategory | ''>('');
  const [programmeId, setProgrammeId] = useState<string>('');
  const [subset, setSubset] = useState<string>('');
  const [query, setQuery] = useState('');
  const [includePast, setIncludePast] = useState(false);
  const [onlyMatched, setOnlyMatched] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const get = (url: string) => fetch(url, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))));
    Promise.all([get('/api/calls/calls'), get('/api/calls/programmes'), get('/api/calls/matches')])
      .then(([cl, pr, mt]) => {
        if (cancelled) return;
        setCalls(cl.items ?? []);
        setPerimeters(Array.isArray(cl.perimeters) ? cl.perimeters : []);
        setProgrammes(pr.items ?? []);
        setMatches(mt.items ?? []);
      })
      .catch((e) => { if (!cancelled) setError(apiErrorText(e)); });
    return () => { cancelled = true; };
  }, []);

  const uids = useMemo(() => (researchers ? uidsOf(researchers) : null), [researchers]);
  const links = useMemo(() => publicationLinksOf(publications), [publications]);
  const byUid = useMemo(() => new Map((researchers ?? []).filter((r) => r.uid).map((r) => [r.uid!, r])), [researchers]);
  const programmeOf = useMemo(() => new Map(programmes.map((p) => [p.programmeId, p])), [programmes]);
  // Only the programmes that have calls are offered; the categories, those of these programmes.
  const programmesWithCalls = useMemo(() => {
    const ids = new Set((calls ?? []).map((c) => c.programmeId));
    return programmes.filter((p) => ids.has(p.programmeId));
  }, [programmes, calls]);
  const categories = useMemo(() => [...new Set(programmesWithCalls.map((p) => p.category))], [programmesWithCalls]);
  const programmeOptions = useMemo(() => programmesOfCategory(programmesWithCalls, category), [programmesWithCalls, category]);
  // Programmes kept by the filters: the one selected, else every programme of the category, else all.
  const programmeIds = useMemo(() => new Set(programmeId ? [programmeId] : programmeOptions.map((p) => p.programmeId)), [programmeId, programmeOptions]);
  const subsets = useMemo(() => subsetsOf(calls ?? [], programmeIds), [calls, programmeIds]);
  // Labels written here so that the macro extracts them (a `t` passed as an argument is not the macro); the context
  // keeps them apart from the clusters and groups of the directory.
  const subsetLabels = ({
    cluster: { all: t({ message: 'All clusters', context: 'funding calls' }), one: t({ message: 'Cluster', context: 'funding calls' }) },
    scheme: { all: t({ message: 'All schemes', context: 'funding calls' }), one: t({ message: 'Scheme', context: 'funding calls' }) },
    mission: { all: t({ message: 'All missions', context: 'funding calls' }), one: t({ message: 'Mission', context: 'funding calls' }) },
    destination: { all: t({ message: 'All destinations', context: 'funding calls' }), one: t({ message: 'Destination', context: 'funding calls' }) },
    axis: { all: t({ message: 'All axes', context: 'funding calls' }), one: t({ message: 'Axis', context: 'funding calls' }) },
    panel: { all: t({ message: 'All panels', context: 'funding calls' }), one: t({ message: 'Panel', context: 'funding calls' }) },
    domain: { all: t({ message: 'All domains', context: 'funding calls' }), one: t({ message: 'Domain', context: 'funding calls' }) },
  } as Record<string, { all: string; one: string }>)[subsetKindOf(programmes, programmeIds)]
    ?? { all: t({ message: 'All subsets', context: 'funding calls' }), one: t({ message: 'Subset', context: 'funding calls' }) };
  const showProgramme = programmesWithCalls.length > 1 && !programmeId;

  const filters = useMemo(() => ({ uids, today: today(), includePast, programmeIds, subset }), [uids, includePast, programmeIds, subset]);

  const callRows = useMemo(() => {
    if (!calls) return [];
    const q = query.trim().toLowerCase();
    return callsWithMatches(calls, matches, filters)
      // A call added by hand is shown before any matching ran on its programme: it was added for this institution.
      .filter((c) => !onlyMatched || c.matches.length > 0 || programmeOf.get(c.programmeId)?.source === MANUAL_SOURCE)
      .filter((c) => !q || c.title.toLowerCase().includes(q) || (c.titleFr ?? '').toLowerCase().includes(q) || c.callId.toLowerCase().includes(q)
        || Object.values(c.taxonomy).some((v) => v.toLowerCase().includes(q)));
  }, [calls, matches, filters, onlyMatched, query, programmeOf]);

  const researcherRows = useMemo(() => {
    if (!calls) return [];
    const q = query.trim().toLowerCase();
    return matchesByResearcher(calls, matches, filters)
      .filter((r) => !q || (byUid.get(r.uid)?.displayName || r.personName).toLowerCase().includes(q));
  }, [calls, matches, filters, query, byUid]);

  const matchedUids = useMemo(() => new Set(matches.filter((m) => !uids || uids.has(m.uid)).map((m) => m.uid)), [matches, uids]);
  // Outside the perimeter of the engines: the matches shown say nothing about the coverage of this structure.
  const outsidePerimeter = !!researchers && !inPerimeter(perimeters, { slug, label: structureLabel }, enclosing);

  const views: { key: View; label: string }[] = [
    { key: 'calls', label: t`Calls` },
    { key: 'researchers', label: t`Researchers` },
    // Candidates by career stage (lot 5): institution right only (D5).
    ...(canUseEstablishmentTools() ? [{ key: 'candidates' as const, label: t`Candidates` }] : []),
    // « My project » assistant (lot 7): an embedding service and a language model on the server.
    ...(hasCapability('HAS_CALLS_CHAT') ? [{ key: 'project' as const, label: t`My project` }] : []),
  ];
  const inLists = view === 'calls' || view === 'researchers';
  useDashboardControls(() => (error || !calls ? [] : [
    choiceOption('calls_view', t`Calls view`, view, views, setView),
    ...(inLists ? [
      textOption('calls_search', view === 'calls' ? t`Search a call…` : t`Search a researcher…`, query, setQuery),
      categories.length > 1 && choiceOption('calls_funder', t`Funder`, category, [
        { key: '', label: t`All funders` },
        ...categories.map((c) => ({ key: c, label: FUNDER_CATEGORY_LABELS[c] ? i18n._(FUNDER_CATEGORY_LABELS[c]) : c })),
      ], (c) => { setCategory(c); setProgrammeId(''); setSubset(''); }),
      programmeOptions.length > 1 && choiceOption('calls_programme', t`Programme`, programmeId, [
        { key: '', label: t`All programmes` }, ...programmeOptions.map((p) => ({ key: p.programmeId, label: p.name })),
      ], (p) => { setProgrammeId(p); setSubset(''); }),
      subsets.length > 1 && choiceOption('calls_subset', subsetLabels.one, subset, [
        { key: '', label: subsetLabels.all }, ...subsets.map((s) => ({ key: s, label: s })),
      ], setSubset),
      toggleOption('calls_include_closed', t`Include closed calls`, includePast, setIncludePast),
      view === 'calls' && toggleOption('calls_matched_only', t`Calls with researchers only`, onlyMatched, setOnlyMatched),
    ] : []),
  ]));

  const onFeedback = async (pairId: string, verdict: FeedbackVerdict, origin?: AuditOrigin) => {
    setBusy(true);
    try {
      await sendCallFeedback(pairId, verdict, origin);
      setMatches((prev) => prev.map((m) => (m.pairId === pairId ? withMyFeedback(m, verdict) : m)));
    } catch (e) {
      // The assistant reports the failure in the chat.
      if (origin) throw e;
      setError(apiErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  usePageSection(hasCapability('HAS_PAGE_CHAT') && calls && !error && (view === 'calls' || view === 'researchers') ? buildCallOpinionsSection({
    calls: callRows, busy, save: (pairId, verdict) => onFeedback(pairId, verdict, 'assistant'),
  }) : null);

  if (error) {
    return (
      <div className="flex items-center gap-2 px-4 py-3 rounded-2xl bg-red-50 dark:bg-red-900/20 text-red-800 dark:text-red-200 text-[13px]">
        <AlertCircle className="w-4 h-4" /> {error}
      </div>
    );
  }
  if (!calls) {
    return (
      <div className="flex-1 flex items-center justify-center py-12">
        <div className="flex items-center gap-3 px-5 py-3 rounded-full bg-white/80 dark:bg-white/10 border border-white/80 dark:border-white/15 shadow-soft text-[13px] font-semibold text-foreground">
          <RefreshCw className="w-4 h-4 animate-spin" /> <Trans>Loading the calls for proposals…</Trans>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-[13px] text-foreground-secondary leading-relaxed">
        <Trans>
          Calls of the funding programmes matched automatically to the researchers of {structureLabel} from the publications known to
          the CRISalid graph (partial coverage). Your opinion on each match helps improve the matching.
        </Trans>
        {' '}
        <span className="tabular-nums">
          <Plural value={matchedUids.size} _0="No researcher retained yet." one="# researcher retained on at least one call." other="# researchers retained on at least one call." />
        </span>
      </p>
      {perimeters.length > 0 && (
        <p className={`text-[13px] rounded-2xl px-4 py-2 ${outsidePerimeter ? 'bg-amber-50 dark:bg-amber-900/20 text-amber-900 dark:text-amber-100' : 'bg-white/60 dark:bg-white/5 text-foreground-secondary'}`}>
          <Trans>Matching computed on the publications of: {perimeters.join(', ')}.</Trans>
          {outsidePerimeter && (
            <> <Trans>{structureLabel} is outside this perimeter: only its researchers who co-signed publications of that perimeter can appear here, which says nothing about its own coverage.</Trans></>
          )}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <ViewSwitch view={view} onChange={setView} views={views} />
        {(view === 'calls' || view === 'researchers') && (<>
        <label className="relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={view === 'calls' ? t`Search a call…` : t`Search a researcher…`}
            className="pl-9 pr-3 py-1.5 rounded-full text-[13px] bg-white/70 dark:bg-white/10 border border-white/80 dark:border-white/15 text-foreground w-56"
          />
        </label>
        {categories.length > 1 && (
          <select
            value={category}
            onChange={(e) => { setCategory(e.target.value as FunderCategory | ''); setProgrammeId(''); setSubset(''); }}
            className={SELECT_CLASS}
            aria-label={t`Funder`}
          >
            <option value="">{t`All funders`}</option>
            {categories.map((c) => <option key={c} value={c}>{FUNDER_CATEGORY_LABELS[c] ? i18n._(FUNDER_CATEGORY_LABELS[c]) : c}</option>)}
          </select>
        )}
        {programmeOptions.length > 1 && (
          <select
            value={programmeId}
            onChange={(e) => { setProgrammeId(e.target.value); setSubset(''); }}
            className={SELECT_CLASS}
            aria-label={t`Programme`}
          >
            <option value="">{t`All programmes`}</option>
            {programmeOptions.map((p) => <option key={p.programmeId} value={p.programmeId}>{p.name}</option>)}
          </select>
        )}
        {subsets.length > 1 && (
          <select
            value={subset}
            onChange={(e) => setSubset(e.target.value)}
            className={SELECT_CLASS}
            aria-label={subsetLabels.one}
          >
            <option value="">{subsetLabels.all}</option>
            {subsets.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        )}
        <label className="inline-flex items-center gap-1.5 text-[13px] text-foreground-secondary">
          <input type="checkbox" checked={includePast} onChange={(e) => setIncludePast(e.target.checked)} /> <Trans>Include closed calls</Trans>
        </label>
        {view === 'calls' && (
          <label className="inline-flex items-center gap-1.5 text-[13px] text-foreground-secondary">
            <input type="checkbox" checked={onlyMatched} onChange={(e) => setOnlyMatched(e.target.checked)} /> <Trans>Calls with researchers only</Trans>
          </label>
        )}
        </>)}
      </div>

      {view === 'project' ? (
        <ProjectView />
      ) : view === 'candidates' ? (
        <CallCandidates researchers={researchers} onOpenResearcher={onOpenResearcher} />
      ) : view === 'calls' ? (
        callRows.length === 0 ? (
          <p className="text-[13px] text-muted-foreground"><Trans>No call matches these filters.</Trans></p>
        ) : (
          <div className="space-y-2">
            {callRows.map((c) => (
              <CallRow key={c.callId} call={c} programme={programmeOf.get(c.programmeId)} showProgramme={showProgramme} byUid={byUid} onOpenResearcher={onOpenResearcher} onFeedback={onFeedback} busy={busy} links={links} />
            ))}
          </div>
        )
      ) : researcherRows.length === 0 ? (
        <p className="text-[13px] text-muted-foreground"><Trans>No researcher matches these filters.</Trans></p>
      ) : (
        <div className="space-y-3">
          {researcherRows.map((r) => {
            const record = byUid.get(r.uid);
            return (
              <div key={r.uid} className="rounded-2xl bg-white/70 dark:bg-white/10 border border-white/80 dark:border-white/15 shadow-soft p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {record && onOpenResearcher ? (
                    <button type="button" onClick={() => onOpenResearcher(record)} className="font-semibold text-[15px] text-foreground hover:underline">{record.displayName}</button>
                  ) : (
                    <span className="font-semibold text-[15px] text-foreground">{r.personName}</span>
                  )}
                  <span className="text-[12px] text-foreground-secondary tabular-nums"><Plural value={r.matches.length} one="# call" other="# calls" /></span>
                </div>
                <div className="space-y-2">
                  {r.matches.map((m) => (
                    <div key={m.pairId} className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[13px]">
                        <span className="font-semibold text-foreground">{localized(m.call.title, m.call.titleFr)}</span>
                        <span className="text-foreground-secondary">{m.call.callId}</span>
                        {showProgramme && programmeOf.get(m.call.programmeId) && <span className="text-foreground-secondary">{programmeOf.get(m.call.programmeId)!.name}</span>}
                        {m.call.deadlines.length > 0 && <span className="text-foreground-secondary tabular-nums">{m.call.deadlines.map((d) => fmtDate(d)).join(', ')}</span>}
                      </div>
                      <MatchCard match={m} researcher={record} onFeedback={onFeedback} busy={busy} showName={false} links={links} />
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
