import React, { useMemo, useState } from 'react';
import { ShieldCheck, X, Upload, AlertTriangle, CheckCircle2, HelpCircle, LogOut } from 'lucide-react';
import { Researcher, Presence } from '../../types';
import {
  computeReliableListDiff,
  parseReliableList,
  type ListFact,
  type ListIssue,
  type ReliableListDiff,
} from '../../lib/reliableList';
import { formatFuzzyDate, todayIso } from '../../lib/dates';
import { PRESENCE_LABELS } from '../../lib/researcherLabels';
import { Trans, Plural, useLingui } from '@lingui/react/macro';

interface ReliableListReviewProps {
  researchers: Researcher[];
  /** Writes the facts of the list; `clearEmploymentEnd` = persons whose past employment end is to be cleared. */
  onApply: (diff: ReliableListDiff, clearEmploymentEnd: ReadonlySet<string>) => void;
  onClose: () => void;
  applying?: boolean;
}

const card = 'rounded-card bg-white/60 dark:bg-white/5 backdrop-blur-xl border border-white/70 dark:border-white/10 shadow-soft overflow-hidden';
const greenHead = 'px-4 py-2 bg-[rgba(46,160,102,.12)] dark:bg-[rgba(46,160,102,.14)] text-[12px] font-semibold text-[#1f7a4d] dark:text-[#5fd39a] flex items-center gap-1.5 border-b border-ink/5 dark:border-white/5';
const amberBox = 'rounded-card border border-[rgba(224,158,42,.45)] bg-[rgba(224,158,42,.1)] dark:bg-[rgba(224,158,42,.08)] overflow-hidden';
const amberHead = 'px-4 py-2 bg-[rgba(224,158,42,.18)] dark:bg-[rgba(224,158,42,.14)] text-[12px] font-semibold flex items-center gap-1.5 border-b border-[rgba(224,158,42,.35)] text-[#9a6a12] dark:text-[#f0c266]';
const row = 'px-4 py-2 flex items-center justify-between gap-3 text-[13px] hover:bg-accent/10 transition-colors';

/**
 * Import workshop for a **reliable list** (a lab's member list, an HR extract), decision 0017:
 * the list states facts about the memberships of one lab, it imposes no presence.
 * 1. paste or load the list, give its source and date, optionally the lab it is about;
 * 2. match (uid → email → name) and review what is written: confirmations, membership ends, lines to look at;
 * 3. apply (POST people/confirmations).
 */
export const ReliableListReview: React.FC<ReliableListReviewProps> = ({
  researchers, onApply, onClose, applying = false,
}) => {
  const { t } = useLingui();
  const [raw, setRaw] = useState('');
  const [source, setSource] = useState('');
  const [date, setDate] = useState(todayIso());
  const [lab, setLab] = useState('');
  const [defaultStatus, setDefaultStatus] = useState<Presence>(Presence.PRESENT);
  const [diff, setDiff] = useState<ReliableListDiff | null>(null);
  const [clearEnd, setClearEnd] = useState<Set<string>>(new Set());

  const rows = useMemo(() => parseReliableList(raw), [raw]);
  const labs = useMemo(
    () => [...new Set(researchers.flatMap((r) => r.affiliations.map((a) => a.structureName)).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [researchers],
  );

  const handleFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => setRaw(String(reader.result || ''));
    reader.readAsText(file);
  };

  const analyze = () => {
    setClearEnd(new Set());
    setDiff(computeReliableListDiff(researchers, rows, { source: source.trim() || t`Verified list`, date, lab, defaultStatus }));
  };

  const ISSUE_TEXT: Record<ListIssue, string> = {
    several_memberships: t`several labs: choose the lab of the list`,
    not_in_lab: t`no membership in this lab`,
    membership_ended: t`membership ended: correct its end on the record`,
    departure_without_date: t`leaving without a date: give the end of membership`,
    invalid_date: t`the end date is not a date`,
  };

  const confirms = diff?.facts.filter((f) => f.action === 'confirm') ?? [];
  const ends = diff?.facts.filter((f) => f.action === 'end') ?? [];
  const issues = diff?.facts.filter((f) => f.issue) ?? [];
  const already = diff?.facts.filter((f) => f.alreadyEnded) ?? [];
  const writes = confirms.length + ends.length;

  const toggleClear = (id: string) => setClearEnd((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const presenceChange = (f: ListFact) => (f.currentPresence && f.currentPresence !== f.listPresence
    ? <span className="text-muted-faint">{t(PRESENCE_LABELS[f.currentPresence])} → {t(PRESENCE_LABELS[f.listPresence])}</span>
    : null);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-hero bg-cream-100 dark:bg-[#201e1a] shadow-soft-lg border border-white/50 dark:border-white/10 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-ink/5 dark:border-white/5">
          <h3 className="flex items-center gap-2 font-disp text-xl font-bold tracking-tight text-ink dark:text-[#f5f2ea]">
            <ShieldCheck className="w-5 h-5 text-[#2ea066] dark:text-[#5fd39a]" /> <Trans>Import a reliable list</Trans>
          </h3>
          <button onClick={onClose} className="w-9 h-9 rounded-full bg-white/70 dark:bg-white/10 border border-white/80 dark:border-white/15 flex items-center justify-center text-ink dark:text-[#f5f2ea] hover:bg-white dark:hover:bg-white/15 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-auto space-y-5">
          {/* Step 1 — input */}
          <div className="grid md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="section-label"><Trans>List (paste: name, email, uid, status, end date)</Trans></label>
              <textarea
                value={raw}
                onChange={(e) => { setRaw(e.target.value); setDiff(null); }}
                rows={6}
                placeholder={t`name,email,uid,status,end date\nDUPONT Jean,jean.dupont@x.fr,jdupont,,\n…`}
                className="w-full box-border rounded-xl bg-white dark:bg-white/10 border border-ink/10 dark:border-white/15 p-3 text-[12px] font-mono text-ink dark:text-[#f5f2ea] outline-hidden focus:border-accent-strong focus:ring-2 focus:ring-accent/40 transition-colors"
              />
              <label className="inline-flex items-center gap-2 text-[12.5px] font-semibold text-ink dark:text-accent cursor-pointer hover:underline">
                <Upload className="w-3.5 h-3.5" /> <Trans>…or load a CSV</Trans>
                <input
                  type="file"
                  accept=".csv,.txt,text/csv"
                  className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) { handleFile(f); setDiff(null); } }}
                />
              </label>
              <p className="text-[12px] text-muted-faint"><Plural value={rows.length} one="# line detected" other="# lines detected" /></p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="section-label"><Trans>Source (traceability)</Trans></label>
                <input value={source} onChange={(e) => setSource(e.target.value)} placeholder={t`Centrale list 2026-06`} className="input-soft mt-1" />
              </div>
              <div>
                <label className="section-label"><Trans>Date of the list</Trans></label>
                <input type="date" value={date} onChange={(e) => { setDate(e.target.value); setDiff(null); }} className="input-soft mt-1" />
                <p className="text-[11.5px] text-muted-faint mt-1"><Trans>Date of the confirmations, and end of membership of the people who left when their line gives none.</Trans></p>
              </div>
              <div>
                <label className="section-label"><Trans>Lab of the list</Trans></label>
                <select value={lab} onChange={(e) => { setLab(e.target.value); setDiff(null); }} className="input-soft mt-1">
                  <option value="">{t`Not specified`}</option>
                  {labs.map((l) => <option key={l} value={l}>{l}</option>)}
                </select>
                <p className="text-[11.5px] text-muted-faint mt-1"><Trans>A list confirms the membership of its lab only. Without a lab, a person with several running memberships is left aside.</Trans></p>
              </div>
              <div>
                <label className="section-label"><Trans>Default presence</Trans></label>
                <select value={defaultStatus} onChange={(e) => { setDefaultStatus(e.target.value as Presence); setDiff(null); }} className="input-soft mt-1">
                  {Object.values(Presence).map((s) => <option key={s} value={s}>{t(PRESENCE_LABELS[s])}</option>)}
                </select>
                <p className="text-[11.5px] text-muted-faint mt-1"><Trans>Used when the line gives no status. Present: the membership is confirmed. Left: it ends. Leaving: it ends on the date of the line, which is required.</Trans></p>
              </div>
            </div>
          </div>

          {!diff && (
            <button
              onClick={analyze}
              disabled={rows.length === 0 || !date}
              className="w-full inline-flex items-center justify-center h-11 rounded-full font-disp font-semibold text-sm bg-ink text-white hover:bg-black dark:bg-accent dark:text-ink dark:hover:bg-accent-strong shadow-soft transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Trans>Analyse matching</Trans>
            </button>
          )}

          {/* Step 2 — review */}
          {diff && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2 text-[12px] font-semibold">
                <span className="inline-flex items-center h-7 px-3 rounded-full bg-[rgba(46,160,102,.16)] text-[#1f7a4d] dark:bg-[rgba(46,160,102,.22)] dark:text-[#5fd39a]"><Plural value={confirms.length} one="# to confirm" other="# to confirm" /></span>
                <span className="inline-flex items-center h-7 px-3 rounded-full bg-[rgba(59,91,219,.14)] text-[#2f4bb8] dark:bg-[rgba(59,91,219,.22)] dark:text-[#9db0f5]"><Plural value={ends.length} one="# membership end" other="# membership ends" /></span>
                <span className="inline-flex items-center h-7 px-3 rounded-full bg-[rgba(224,158,42,.18)] text-[#9a6a12] dark:bg-[rgba(224,158,42,.22)] dark:text-[#f0c266]"><Plural value={issues.length + diff.ambiguous.length} one="# to look at" other="# to look at" /></span>
                <span className="inline-flex items-center h-7 px-3 rounded-full bg-cream-300/70 dark:bg-white/10 text-muted dark:text-[#8f897c]"><Plural value={diff.unmatched.length} one="# not found" other="# not found" /></span>
              </div>

              {confirms.length > 0 && (
                <div className={card}>
                  <div className={greenHead}><CheckCircle2 className="w-3.5 h-3.5" /> <Trans>Memberships that will be confirmed</Trans></div>
                  <div className="max-h-48 overflow-auto divide-y divide-ink/5 dark:divide-white/5">
                    {confirms.map((f) => (
                      <div key={f.researcherId} className={row}>
                        <span className="font-disp font-semibold text-ink dark:text-[#f5f2ea]">{f.displayName} <span className="text-[12px] font-normal text-muted-faint">{f.lab}</span></span>
                        <span className="flex flex-wrap items-center justify-end gap-2 text-[12px]">
                          {f.endDate && <span className="font-semibold text-[#9a6a12] dark:text-[#f0c266]"><Trans>leaving on {formatFuzzyDate(f.endDate)}</Trans></span>}
                          {f.employmentEndPast && (
                            <label className="inline-flex items-center gap-1.5 font-semibold text-[#9a6a12] dark:text-[#f0c266] cursor-pointer" title={t`The list says present while the employment ended: tick to clear that end (new information). Otherwise the record stays Left.`}>
                              <input type="checkbox" checked={clearEnd.has(f.researcherId)} onChange={() => toggleClear(f.researcherId)} className="accent-[#1c1b19] dark:accent-[#f4d24a]" />
                              <Trans>clear the employment end ({formatFuzzyDate(f.employmentEndPast)})</Trans>
                            </label>
                          )}
                          {presenceChange(f)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {ends.length > 0 && (
                <div className={card}>
                  <div className={greenHead}><LogOut className="w-3.5 h-3.5" /> <Trans>Memberships that will end</Trans></div>
                  <div className="max-h-40 overflow-auto divide-y divide-ink/5 dark:divide-white/5">
                    {ends.map((f) => (
                      <div key={f.researcherId} className={row}>
                        <span className="font-disp font-semibold text-ink dark:text-[#f5f2ea]">{f.displayName} <span className="text-[12px] font-normal text-muted-faint">{f.lab}</span></span>
                        <span className="flex items-center gap-2 text-[12px]">
                          <span className="font-semibold text-ink dark:text-[#f5f2ea]"><Trans>end on {formatFuzzyDate(f.endDate)}</Trans></span>
                          {presenceChange(f)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(issues.length > 0 || diff.ambiguous.length > 0) && (
                <div className={amberBox}>
                  <div className={amberHead}><AlertTriangle className="w-3.5 h-3.5" /> <Trans>Not applied — to look at by hand</Trans></div>
                  <div className="max-h-40 overflow-auto divide-y divide-[rgba(224,158,42,.2)]">
                    {issues.map((f) => (
                      <div key={f.researcherId} className="px-4 py-2 text-[13px] flex justify-between gap-3">
                        <span className="font-semibold text-ink dark:text-[#f5f2ea]">{f.displayName}</span>
                        <span className="text-[12px] text-muted-faint text-right">{ISSUE_TEXT[f.issue!]}</span>
                      </div>
                    ))}
                    {diff.ambiguous.map((a, i) => (
                      <div key={`a${i}`} className="px-4 py-2 text-[13px] flex justify-between gap-3">
                        <span className="font-semibold text-ink dark:text-[#f5f2ea]">{a.row.name || a.row.raw}</span>
                        <span className="text-[12px] text-muted-faint"><Plural value={a.candidateIds.length} one="homonyms: # candidate" other="homonyms: # candidates" /></span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {already.length > 0 && (
                <p className="text-[12px] text-muted-faint"><Plural value={already.length} one="# person on the list as left has already left the lab: nothing to write." other="# people on the list as left have already left the lab: nothing to write." /></p>
              )}

              {diff.unmatched.length > 0 && (
                <details className="rounded-card bg-white/40 dark:bg-white/5 border border-ink/5 dark:border-white/10 overflow-hidden">
                  <summary className="px-4 py-2 text-[12px] font-semibold text-muted dark:text-[#8f897c] flex items-center gap-1.5 cursor-pointer hover:bg-accent/10 transition-colors">
                    <HelpCircle className="w-3.5 h-3.5" /> <Trans>Not found ({diff.unmatched.length})</Trans>
                  </summary>
                  <div className="max-h-32 overflow-auto px-4 py-2 text-[12px] font-mono text-muted-light dark:text-[#8f897c]">
                    {diff.unmatched.map((u, i) => <div key={i}>{u.name || u.email || u.uid || u.raw}</div>)}
                  </div>
                </details>
              )}

              <div className="flex gap-2">
                <button
                  onClick={() => setDiff(null)}
                  className="inline-flex items-center justify-center h-11 px-5 rounded-full font-disp font-semibold text-sm bg-white/75 dark:bg-white/10 border border-white/80 dark:border-white/15 text-ink dark:text-[#f5f2ea] hover:bg-white dark:hover:bg-white/15 shadow-soft transition-colors"
                >
                  <Trans>Edit</Trans>
                </button>
                <button
                  onClick={() => onApply(diff, clearEnd)}
                  disabled={applying || writes === 0}
                  className="flex-1 inline-flex items-center justify-center h-11 rounded-full font-disp font-semibold text-sm bg-ink text-white hover:bg-black dark:bg-accent dark:text-ink dark:hover:bg-accent-strong shadow-soft transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {applying ? t`Applying…` : <Plural value={writes} one="Write # membership" other="Write # memberships" />}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
