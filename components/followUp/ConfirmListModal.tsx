import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, LogOut, ShieldCheck, X } from 'lucide-react';
import { Plural, Trans, useLingui } from '@lingui/react/macro';
import type { UnconfirmedItem } from '../../lib/followUpQuality';
import { MEMBERSHIP_TYPES, type MembershipType } from '../../types';
import { MEMBERSHIP_LABELS } from '../../lib/researcherLabels';
import { DirectoryApi } from '../../lib/directoryApi';
import { apiErrorText } from '../../lib/apiErrors';
import { formatFuzzyDate, normalizeFuzzyDate, todayIso } from '../../lib/dates';
import { fmtDate, fmtNumber } from '../../lib/format';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog';
import { Tooltip } from '../ui/tooltip';
import { Input } from '../ui/input';
import { hasCapability } from '../../lib/auth';
import type { AuditOrigin } from '../../lib/auditOrigin';
import { usePageSection } from '../../hooks/usePageAgent';
import { buildConfirmListSection, type ConfirmListView } from './followUpAgent';

interface Props {
  lab: string;
  onClose: () => void;
  /** Called after each write (confirmation or departure), to count again. */
  onWritten: () => void;
}

const PAGE_SIZE = 25;

/**
 * « Confirm my list » (lot 8 of « Mon suivi »): the current memberships of one lab that no reliable list confirmed, or
 * confirmed more than 18 months ago. The lab ticks the people who still belong to it and confirms them in one write
 * (POST people/confirmations); a person who has left is declared with the membership end, required. The presence is
 * never entered: it still follows from the sources and the dates. Rendered through a portal (opened from a glass card,
 * whose backdrop-filter would contain a `fixed` overlay).
 */
export const ConfirmListModal: React.FC<Props> = ({ lab, onClose, onWritten }) => {
  const { t, i18n } = useLingui();
  const [items, setItems] = useState<UnconfirmedItem[] | null>(null);
  const [view, setView] = useState<ConfirmListView>('never');
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [departing, setDeparting] = useState<number | null>(null);
  const [endDate, setEndDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let live = true;
    DirectoryApi.followUpUnconfirmed(lab)
      .then((list) => {
        if (!live) return;
        setItems(list);
        if (!list.some((x) => !x.confirmedOn) && list.length) setView('stale');
      })
      .catch((e) => { if (live) setError(apiErrorText(e)); });
    return () => { live = false; };
  }, [lab]);

  const never = useMemo(() => (items ?? []).filter((x) => !x.confirmedOn), [items]);
  const stale = useMemo(() => (items ?? []).filter((x) => !!x.confirmedOn), [items]);
  const rows = view === 'never' ? never : stale;
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const shown = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  useEffect(() => { if (page > pages - 1) setPage(pages - 1); }, [page, pages]);
  const allShownPicked = shown.length > 0 && shown.every((x) => picked.has(x.membershipId));

  const toggle = (id: number, on: boolean) => setPicked((p) => {
    const next = new Set(p);
    if (on) next.add(id); else next.delete(id);
    return next;
  });
  const togglePage = (on: boolean) => setPicked((p) => {
    const next = new Set(p);
    for (const x of shown) if (on) next.add(x.membershipId); else next.delete(x.membershipId);
    return next;
  });
  const drop = (ids: number[]) => {
    const gone = new Set(ids);
    setItems((list) => (list ?? []).filter((x) => !gone.has(x.membershipId)));
    setPicked((p) => new Set([...p].filter((id) => !gone.has(id))));
  };

  /** With an origin (the assistant), the error is thrown again for the chat. */
  const run = async (write: () => Promise<string>, origin?: AuditOrigin) => {
    setBusy(true); setError(''); setNotice('');
    try {
      setNotice(await write());
      onWritten();
    } catch (e) {
      setError(apiErrorText(e));
      if (origin) throw new Error(apiErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  const confirmIds = async (ids: number[], origin?: AuditOrigin): Promise<number> => {
    let updated = 0;
    await run(async () => {
      const confirmation = { date: todayIso(), source: t`Confirmed by the lab (Druid)` };
      updated = await DirectoryApi.confirmMemberships(ids.map((recordId) => ({ recordId, confirmation })), origin);
      drop(ids);
      return t`${fmtNumber(updated)} confirmed.`;
    }, origin);
    return updated;
  };
  const confirmPicked = () => confirmIds(rows.map((x) => x.membershipId).filter((id) => picked.has(id)));

  const end = normalizeFuzzyDate(endDate.trim());
  const declareDeparture = (x: UnconfirmedItem, date = end, origin?: AuditOrigin) => run(async () => {
    if (!date) throw new Error(t`Enter the departure date: YYYY, YYYY-MM or YYYY-MM-DD.`);
    await DirectoryApi.confirmMemberships([{ recordId: x.membershipId, endDate: date }], origin);
    drop([x.membershipId]);
    setDeparting(null); setEndDate('');
    return t`Departure of ${x.name} recorded.`;
  }, origin);

  const live = { items, error };
  const liveRef = useRef(live);
  liveRef.current = live;
  usePageSection(hasCapability('HAS_PAGE_CHAT') ? buildConfirmListSection({
    lab, items, view, page, pageSize: PAGE_SIZE, busy,
    show: (v, p) => { setView(v); setPage(p); },
    confirm: (list) => confirmIds(list.map((x) => x.membershipId), 'assistant'),
    depart: (x, date) => declareDeparture(x, date, 'assistant'),
    live: () => liveRef.current,
  }) : null);

  const tab = (on: boolean) => `inline-flex items-center gap-2 h-9 px-3.5 rounded-full font-disp text-[13px] font-semibold transition-colors ${on
    ? 'bg-accent border border-accent-strong text-ink' : 'bg-white/70 dark:bg-white/10 border border-white/80 dark:border-white/15 text-muted-foreground hover:bg-white dark:hover:bg-white/15'}`;
  const pickedCount = rows.filter((x) => picked.has(x.membershipId)).length;
  const [neverCount, staleCount] = [fmtNumber(never.length), fmtNumber(stale.length)];

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }} dismissible={false}>
      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col">
        <header className="flex items-center justify-between px-6 py-4 border-b border-ink/5 dark:border-white/5">
          <div className="flex items-center gap-3">
            <ShieldCheck className="w-5 h-5 text-success" />
            <div>
              <DialogTitle><Trans>{lab} · Memberships to confirm</Trans></DialogTitle>
              <p className="text-[12px] text-muted-foreground">
                <Trans>Tick the people who still belong to the lab and confirm them. The confirmation bounds the headcount of the bibliometric reports; it never changes the presence. Someone has left: declare the departure, with its date.</Trans>
              </p>
            </div>
          </div>
          <button onClick={onClose} disabled={busy} className="p-2 rounded-full hover:bg-ink/5 dark:hover:bg-white/10 text-muted-foreground" aria-label={t`Close`}><X className="w-5 h-5" /></button>
        </header>

        <div className="flex-1 min-h-0 overflow-auto px-6 py-4 flex flex-col gap-4" data-agent-target="confirm-list">
          {error && <p className="text-[12px] text-destructive">{error}</p>}
          {notice && <p className="text-[12px] text-success">{notice}</p>}
          {items === null && !error && <p className="text-sm text-muted-foreground">{t`Loading…`}</p>}
          {items && items.length === 0 && <p className="text-[13px] text-muted-foreground"><Trans>Every current membership of the lab is confirmed.</Trans></p>}
          {items && items.length > 0 && (
            <>
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t`Memberships to confirm`}>
                <button className={tab(view === 'never')} aria-pressed={view === 'never'} onClick={() => { setView('never'); setPage(0); }}>
                  <Trans>Never confirmed · {neverCount}</Trans>
                </button>
                <button className={tab(view === 'stale')} aria-pressed={view === 'stale'} onClick={() => { setView('stale'); setPage(0); }}>
                  <Trans>To confirm again · {staleCount}</Trans>
                </button>
              </div>
              {rows.length === 0 ? (
                <p className="text-[13px] text-muted-foreground"><Trans>Nothing in this list.</Trans></p>
              ) : (
                <table className="w-full text-[13px] table-fixed">
                  <colgroup><col className="w-10" /><col className="w-[26%]" /><col /><col className="w-[18rem]" /></colgroup>
                  <thead className="text-[11px] uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-2 py-1.5 text-left">
                        <input type="checkbox" className="w-4 h-4" checked={allShownPicked} disabled={busy} aria-label={t`Tick the whole page`}
                          onChange={(e) => togglePage(e.target.checked)} />
                      </th>
                      <th className="text-left px-2 py-1.5"><Trans>Name</Trans></th>
                      <th className="text-left px-2 py-1.5"><Trans>Known</Trans></th>
                      <th className="text-left px-2 py-1.5"><Trans>Departure</Trans></th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((x) => {
                      const confirmedOn = x.confirmedOn ? fmtDate(x.confirmedOn) : '';
                      const type = MEMBERSHIP_TYPES.includes(x.membershipType as MembershipType) ? i18n._(MEMBERSHIP_LABELS[x.membershipType as MembershipType]) : '';
                      const known = [x.employmentType, type, x.startDate && t`arrived ${formatFuzzyDate(x.startDate)}`, x.team,
                        confirmedOn && t`confirmed on ${confirmedOn}`].filter(Boolean).join(' · ');
                      return (
                        <tr key={x.membershipId} className="border-t border-ink/5 dark:border-white/5 align-top">
                          <td className="px-2 py-2.5">
                            <input type="checkbox" className="w-4 h-4" checked={picked.has(x.membershipId)} disabled={busy} aria-label={t`Confirm ${x.name}`}
                              onChange={(e) => toggle(x.membershipId, e.target.checked)} />
                          </td>
                          <td className="px-2 py-2.5 font-semibold text-foreground break-words">{x.name}</td>
                          <td className="px-2 py-2.5 text-[12px] text-muted-foreground break-words" title={x.confirmedSource || undefined}>{known || '—'}</td>
                          <td className="px-2 py-1.5">
                            {departing === x.membershipId ? (
                              <div className="flex flex-col gap-1.5">
                                <Input autoFocus value={endDate} onChange={(e) => setEndDate(e.target.value)} disabled={busy}
                                  placeholder={t`YYYY, YYYY-MM or YYYY-MM-DD`} aria-label={t`End of membership`} aria-invalid={!!endDate && !end}
                                  className="h-9 w-full" />
                                <div className="flex items-center gap-1.5">
                                  <Button disabled={busy || !end} onClick={() => declareDeparture(x)} variant="primary">
                                    <Trans>Record</Trans>
                                  </Button>
                                  <button className="text-[12px] text-muted-foreground hover:underline" disabled={busy}
                                    onClick={() => { setDeparting(null); setEndDate(''); }}><Trans>Cancel</Trans></button>
                                </div>
                              </div>
                            ) : (
                              <button className="inline-flex items-center gap-1.5 mt-1 text-[12px] font-semibold text-muted-foreground hover:text-foreground hover:underline"
                                disabled={busy} onClick={() => { setDeparting(x.membershipId); setEndDate(''); toggle(x.membershipId, false); }}>
                                <LogOut className="w-3.5 h-3.5" /> <Trans>Declare a departure</Trans>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </>
          )}
        </div>

        {rows.length > 0 && (
          <footer className="flex flex-wrap items-center justify-between gap-2 px-6 py-3 border-t border-ink/5 dark:border-white/5">
            <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
              <Tooltip label={t`Previous page`}><button disabled={busy || page === 0} onClick={() => setPage(page - 1)} aria-label={t`Previous page`} className="p-1 rounded-full hover:bg-ink/5 disabled:opacity-40"><ChevronLeft className="w-4 h-4" /></button></Tooltip>
              <span className="tabular-nums">{fmtNumber(page + 1)} / {fmtNumber(pages)}</span>
              <button disabled={busy || page >= pages - 1} onClick={() => setPage(page + 1)} aria-label={t`Next page`} className="p-1 rounded-full hover:bg-ink/5 disabled:opacity-40"><ChevronRight className="w-4 h-4" /></button>
              <span><Plural value={rows.length} one="# membership" other="# memberships" /></span>
            </div>
            <Button disabled={busy || pickedCount === 0} onClick={confirmPicked} variant="success">
              <ShieldCheck className="w-4 h-4" /> <Plural value={pickedCount} _0="Confirm the ticked rows" one="Confirm the ticked row" other="Confirm the # ticked rows" />
            </Button>
          </footer>
        )}
      </DialogContent>
    </Dialog>
  );
};
