import React, { useMemo, useState } from 'react';
import { ShieldCheck, X, LogOut, RefreshCw } from 'lucide-react';
import type { MembershipListEntry, Researcher } from '../../types';
import { formatFuzzyDate, isFuzzyDatePast, normalizeFuzzyDate, todayIso } from '../../lib/dates';
import { apiErrorText } from '../../lib/apiErrors';
import { Trans, useLingui } from '@lingui/react/macro';

interface MembershipConfirmPanelProps {
  researcher: Researcher;
  /** Who confirms (application account), shown and sent with the confirmation. */
  by: string;
  /** Writes the entries (POST people/confirmations); throws to keep the panel open with the error. */
  onWrite: (entries: MembershipListEntry[]) => Promise<void>;
  onClose: () => void;
  /** Opens on « Declare a departure » rather than on the confirmation. */
  initialMode?: 'confirm' | 'depart';
}

const tab = (on: boolean) => `flex-1 inline-flex items-center justify-center gap-1.5 h-9 rounded-full text-[13px] font-semibold transition-colors ${
  on ? 'bg-ink text-white dark:bg-accent dark:text-ink' : 'text-muted-foreground hover:bg-ink/5 dark:hover:bg-white/10'}`;

/**
 * « Confirm the membership » and « Declare a departure » of a record (decision 0017): what a person states about one
 * membership. The presence follows from the dates; nothing here imposes it.
 * - Confirm: today's date, a source, the user; can also remove a confirmation given by mistake.
 * - Declare a departure: the membership end, required (a past date ⇒ left, within 3 months ⇒ leaving).
 * Used by the record (ResearcherDetail) and meant for the follow-up screens of the lab correspondents.
 */
export const MembershipConfirmPanel: React.FC<MembershipConfirmPanelProps> = ({ researcher, by, onWrite, onClose, initialMode = 'confirm' }) => {
  const { t } = useLingui();
  const today = todayIso();
  const rows = useMemo(() => researcher.affiliations
    .map((a, i) => ({ a, i, recordId: a.gristRowId ?? (i === 0 ? researcher.gristRowId : undefined) }))
    .filter((x): x is typeof x & { recordId: number } => !!x.recordId), [researcher]);
  const running = rows.filter((x) => !isFuzzyDatePast(x.a.endDate ?? '', today));
  const [recordId, setRecordId] = useState<number | undefined>((running[0] ?? rows[0])?.recordId);
  const [mode, setMode] = useState<'confirm' | 'depart'>(initialMode);
  const [source, setSource] = useState(t`Manual confirmation (Druid)`);
  const [endDate, setEndDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const current = rows.find((x) => x.recordId === recordId)?.a;
  const end = normalizeFuzzyDate(endDate.trim());
  const canDepart = !!end;

  const write = async (entry: Omit<MembershipListEntry, 'recordId'>) => {
    if (!recordId) return;
    setBusy(true); setError('');
    try {
      await onWrite([{ recordId, ...entry }]);
      onClose();
    } catch (err) {
      setError(apiErrorText(err) || t`Error writing the membership`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-hero bg-cream-100 dark:bg-[#201e1a] shadow-soft-lg border border-white/50 dark:border-white/10 overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-ink/5 dark:border-white/5">
          <h3 className="font-disp text-lg font-bold text-foreground flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-success" /> <Trans>Membership</Trans>
          </h3>
          <button onClick={onClose} className="w-9 h-9 rounded-full flex items-center justify-center text-muted-foreground hover:bg-ink/5 dark:hover:bg-white/10 transition-colors"><X className="w-5 h-5" /></button>
        </div>

        <div className="px-6 py-5 space-y-4">
          <p className="text-sm text-muted-foreground">{researcher.lastName} {researcher.firstName}</p>

          {rows.length > 1 && (
            <label className="block">
              <span className="block text-xs text-muted-foreground mb-1"><Trans>Lab</Trans></span>
              <select value={recordId} onChange={(e) => setRecordId(Number(e.target.value))} className="input-soft">
                {rows.map((x) => (
                  <option key={x.recordId} value={x.recordId}>
                    {x.a.structureName}{x.a.endDate ? ` — ${t`until ${formatFuzzyDate(x.a.endDate)}`}` : ''}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="flex gap-1 p-1 rounded-full bg-white/60 dark:bg-white/5 border border-border">
            <button className={tab(mode === 'confirm')} onClick={() => setMode('confirm')}><ShieldCheck className="w-4 h-4" /> <Trans>Confirm</Trans></button>
            <button className={tab(mode === 'depart')} onClick={() => setMode('depart')}><LogOut className="w-4 h-4" /> <Trans>Declare a departure</Trans></button>
          </div>

          {mode === 'confirm' ? (
            <>
              <p className="text-xs text-muted-foreground">
                <Trans>Confirms that the person belongs to this lab today (a list, a check with the lab). The presence does not change: it follows from the dates.</Trans>
              </p>
              <label className="block">
                <span className="block text-xs text-muted-foreground mb-1"><Trans>Source</Trans></span>
                <input type="text" value={source} onChange={(e) => setSource(e.target.value)} placeholder={t`E.g. 2026 lab survey, HR list…`} className="input-soft" />
              </label>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-white/60 dark:bg-white/5 border border-border px-3 py-2">
                  <div className="text-[11px] uppercase tracking-[.06em] text-muted-foreground"><Trans>Date (auto)</Trans></div>
                  <div className="font-semibold text-foreground">{today}</div>
                </div>
                <div className="rounded-xl bg-white/60 dark:bg-white/5 border border-border px-3 py-2">
                  <div className="text-[11px] uppercase tracking-[.06em] text-muted-foreground"><Trans>Confirmed by (auto)</Trans></div>
                  <div className="font-semibold text-foreground truncate" title={by}>{by || '—'}</div>
                </div>
              </div>
              {current?.confirmation?.date && (
                <p className="text-xs text-muted-foreground">
                  {current.confirmation.by
                    ? t`Already confirmed on ${current.confirmation.date} by ${current.confirmation.by}.`
                    : t`Already confirmed on ${current.confirmation.date}.`}
                </p>
              )}
            </>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                <Trans>Writes the end of the membership: a past date makes the person Left from this lab, a date within 3 months makes them Leaving. A departure from the institution (end of contract, retirement) is the employment end, on the General tab.</Trans>
              </p>
              <label className="block">
                <span className="block text-xs text-muted-foreground mb-1"><Trans>End of membership (YYYY, YYYY-MM or YYYY-MM-DD)</Trans></span>
                <input type="text" value={endDate} onChange={(e) => setEndDate(e.target.value)} placeholder={today} className="input-soft" />
              </label>
              {endDate.trim() && !end && <p className="text-xs font-semibold text-destructive"><Trans>This is not a date.</Trans></p>}
              {current?.endDate && <p className="text-xs text-muted-foreground"><Trans>Current end: {formatFuzzyDate(current.endDate)}.</Trans></p>}
            </>
          )}

          {error && <p className="text-xs font-semibold text-destructive">{error}</p>}
        </div>

        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-ink/5 dark:border-white/5">
          {mode === 'confirm' && current?.confirmation ? (
            <button
              onClick={() => write({ confirmation: null })}
              disabled={busy}
              className="inline-flex items-center justify-center h-10 px-4 rounded-full font-disp font-semibold text-sm bg-[rgba(214,69,69,.14)] text-destructive hover:bg-[rgba(214,69,69,.22)] transition-colors disabled:opacity-50"
            >
              <Trans>Remove the confirmation</Trans>
            </button>
          ) : <span />}
          <div className="flex gap-2.5">
            <button onClick={onClose} className="btn-pill h-10"><Trans>Cancel</Trans></button>
            {mode === 'confirm' ? (
              <button
                onClick={() => write({ confirmation: { date: today, source: source.trim() || undefined, by: by || undefined } })}
                disabled={busy || !recordId}
                className="btn-pill-dark h-10 disabled:opacity-50"
              >
                {busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                {current?.confirmation ? t`Confirm again` : t`Confirm`}
              </button>
            ) : (
              <button onClick={() => write({ endDate: end! })} disabled={busy || !recordId || !canDepart} className="btn-pill-dark h-10 disabled:opacity-50">
                {busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
                <Trans>Declare the departure</Trans>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
