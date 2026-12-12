import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronLeft, ChevronRight, ListChecks, X } from 'lucide-react';
import { Plural, Trans, useLingui } from '@lingui/react/macro';
import { msg } from '@lingui/core/macro';
import type { MessageDescriptor } from '@lingui/core';
import { MEMBERSHIP_TYPES, type MembershipType } from '../../types';
import { MEMBERSHIP_LABELS } from '../../lib/researcherLabels';
import type { IndicatorSummary, MissingItem, ProposalGroup, ProposalSummary, UnknownField } from '../../lib/followUpQuality';
import { entryOf, type EntryDraft } from '../../lib/followUpActions';
import { DirectoryApi } from '../../lib/directoryApi';
import { apiErrorText } from '../../lib/apiErrors';
import { formatFuzzyDate } from '../../lib/dates';
import { fmtNumber } from '../../lib/format';
import { PixelBtn } from '../researchers/alignAtoms';

/** Rows saved at once in the table entry. */
const PAGE_SIZE = 8;

const GROUP_LABELS: Record<ProposalGroup, MessageDescriptor> = {
  tenured: msg`Tenured staff of the university, the CNRS or Inserm`,
  phd_student: msg`PhD students`,
  partner: msg`Staff of partner structures, temporary lecturers, hosted teachers`,
  employment_start: msg`Arrival date taken from the start of employment`,
};

const FIELD_LABELS: Record<UnknownField, MessageDescriptor> = {
  membership_type: msg`Membership type`,
  arrival_date: msg`Arrival date`,
  team: msg`Team`,
};

interface Props {
  lab: string;
  field: UnknownField;
  indicator: IndicatorSummary;
  /** Teams of the lab (the team field). */
  teams: string[];
  onClose: () => void;
  /** After a write: the indicators and the directory reloaded. */
  onWritten: () => void;
}

/**
 * « Complete » an indicator of « Mon suivi » (docs/domaines/taches-doublons.md, « Compléter un indicateur »): the
 * values Druid proposes, confirmed by group (a group opened to untick its exceptions), then the table entry of what
 * is left, one column, the latest arrivals first, « Unknown » per row, saved by page.
 */
export const QualityCampaign: React.FC<Props> = ({ lab, field, indicator, teams, onClose, onWritten }) => {
  const { t, i18n } = useLingui();
  const [proposals, setProposals] = useState<ProposalSummary[]>(indicator.proposals ?? []);
  const [missing, setMissing] = useState<MissingItem[] | null>(null);
  const [page, setPage] = useState(0);
  const [drafts, setDrafts] = useState<Record<number, EntryDraft>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadMissing = () => DirectoryApi.followUpMissing(lab, field)
    .then((items) => { setMissing(items); setPage((p) => Math.min(p, Math.max(0, Math.ceil(items.length / PAGE_SIZE) - 1))); })
    .catch((e) => setError(apiErrorText(e)));
  useEffect(() => { void loadMissing(); /* eslint-disable-next-line react-hooks/exhaustive-deps -- per lab and field */ }, [lab, field]);
  // Quality reloaded by the parent after a write: the groups left.
  useEffect(() => { setProposals(indicator.proposals ?? []); }, [indicator]);

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      setNotice(await fn());
      onWritten();
      await loadMissing();
    } catch (e) {
      setError(apiErrorText(e) || t`Action failed`);
    } finally {
      setBusy(false);
    }
  };

  const valueLabel = (value: string | null) =>
    (value && MEMBERSHIP_TYPES.includes(value as MembershipType) ? i18n._(MEMBERSHIP_LABELS[value as MembershipType]) : value ? formatFuzzyDate(value) : '');

  const confirmGroup = (g: ProposalSummary, membershipIds: number[]) => run(async () => {
    const { updated, skipped } = await DirectoryApi.confirmFollowUpProposals({ field: field as 'membership_type' | 'arrival_date', group: g.group, membershipIds });
    return skipped ? t`${updated} confirmed, ${skipped} skipped (value changed meanwhile).` : t`${updated} confirmed.`;
  });

  const rows = missing ?? [];
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const shown = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const entries = shown.map((x) => ({ x, entry: entryOf(field, drafts[x.membershipId], teams) }));
  const invalid = entries.some((e) => e.entry === 'invalid');
  const toSave = entries.filter((e): e is { x: MissingItem; entry: Exclude<typeof e.entry, null | 'invalid'> } => !!e.entry && e.entry !== 'invalid');
  const savePage = () => run(async () => {
    for (const { x, entry } of toSave) await DirectoryApi.completeMembership({ membershipId: x.membershipId, ...entry });
    setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([id]) => !toSave.some((s) => String(s.x.membershipId) === id))));
    return t`${toSave.length} saved.`;
  });
  const setDraft = (id: number, patch: Partial<EntryDraft>) =>
    setDrafts((d) => ({ ...d, [id]: { ...(d[id] ?? { value: '', unknown: false }), ...patch } }));

  const fieldLabel = i18n._(FIELD_LABELS[field]);
  const withProposals = field !== 'team' && proposals.length > 0;
  // Portal: the modal is opened from inside a glass card, whose backdrop-filter makes it the containing block of
  // `fixed` descendants — rendered in place, the overlay only covered the card and the dialog was clipped.
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-hero bg-cream-100 dark:bg-[#201e1a] shadow-soft-lg border border-white/50 dark:border-white/10 overflow-hidden">
        <header className="flex items-center justify-between px-6 py-4 border-b border-ink/5 dark:border-white/5">
          <div className="flex items-center gap-3">
            <ListChecks className="w-5 h-5 text-ink dark:text-accent" />
            <div>
              <h2 className="font-disp text-lg font-bold tracking-tight text-ink dark:text-[#f5f2ea]">{lab} · {fieldLabel}</h2>
              <p className="text-[12px] text-muted-light dark:text-[#8f897c]"><Trans>Current members of the lab without this value. « Unknown » is an answer: the value is no longer asked for.</Trans></p>
            </div>
          </div>
          <button onClick={onClose} disabled={busy} className="p-2 rounded-full hover:bg-ink/5 dark:hover:bg-white/10 text-muted dark:text-[#8f897c]" aria-label={t`Close`}><X className="w-5 h-5" /></button>
        </header>

        <div className="flex-1 overflow-auto px-6 py-4 flex flex-col gap-5">
          {error && <p className="text-[12px] text-[#b4412c] dark:text-[#ff9b85]">{error}</p>}
          {notice && <p className="text-[12px] text-[#1f7a4d] dark:text-[#5fd39a]">{notice}</p>}

          {withProposals && (
            <section className="flex flex-col gap-2">
              <h3 className="text-[12px] font-bold uppercase tracking-[.09em] text-muted-lighter dark:text-[#8f897c]"><Trans>Druid's proposals, by group</Trans></h3>
              <p className="text-[12.5px] text-muted dark:text-[#8f897c]"><Trans>Confirm a group in one click; open it to untick the exceptions, which are then completed in the table below.</Trans></p>
              {proposals.map((g) => (
                <ProposalGroupRow key={`${g.group}|${g.value ?? ''}`} group={g} label={i18n._(GROUP_LABELS[g.group])} valueLabel={valueLabel(g.value)}
                  busy={busy} onConfirm={(ids) => confirmGroup(g, ids)} formatValue={valueLabel} />
              ))}
            </section>
          )}

          <section className="flex flex-col gap-2">
            <h3 className="text-[12px] font-bold uppercase tracking-[.09em] text-muted-lighter dark:text-[#8f897c]"><Trans>To fill in</Trans></h3>
            {missing === null && !error && <p className="text-sm text-muted">{t`Loading…`}</p>}
            {missing && rows.length === 0 && <p className="text-[13px] text-muted"><Trans>Nothing left to fill in for this lab.</Trans></p>}
            {rows.length > 0 && (
              <>
                <p className="text-[12.5px] text-muted dark:text-[#8f897c]">
                  <Plural value={rows.length} one="# membership, the latest arrivals first. A row left blank is skipped." other="# memberships, the latest arrivals first. A row left blank is skipped." />
                  {field === 'arrival_date' && <> <Trans>The month is enough; the year alone before 2020.</Trans></>}
                </p>
                <table className="w-full text-[13px] table-fixed">
                  <colgroup><col className="w-[24%]" /><col /><col className="w-[15rem]" /><col className="w-[5.5rem]" /></colgroup>
                  <thead className="text-[11px] uppercase tracking-wide text-muted-lighter dark:text-[#8f897c]">
                    <tr>
                      <th className="text-left px-2 py-1.5"><Trans>Name</Trans></th>
                      <th className="text-left px-2 py-1.5"><Trans>Known</Trans></th>
                      <th className="text-left px-2 py-1.5">{fieldLabel}</th>
                      <th className="text-center px-2 py-1.5"><Trans>Unknown</Trans></th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map(({ x, entry }) => {
                      const d = drafts[x.membershipId] ?? { value: '', unknown: false };
                      const known = [x.employmentType, x.startDate && t`arrived ${formatFuzzyDate(x.startDate)}`, field !== 'team' && x.team].filter(Boolean).join(' · ');
                      return (
                        <tr key={x.membershipId} className="border-t border-ink/5 dark:border-white/5 align-top">
                          <td className="px-2 py-2.5 font-semibold text-ink dark:text-[#f5f2ea] break-words">{x.name}</td>
                          <td className="px-2 py-2.5 text-[12px] text-muted dark:text-[#8f897c] break-words">{known || '—'}</td>
                          <td className="px-2 py-1.5">
                            <EntryInput field={field} value={d.value} disabled={busy || d.unknown} invalid={entry === 'invalid'} teams={teams}
                              onChange={(value) => setDraft(x.membershipId, { value })} />
                            {x.proposal && !d.value && !d.unknown && (
                              <button className="block mt-1 text-[11.5px] text-muted hover:underline dark:text-[#8f897c]" disabled={busy}
                                onClick={() => setDraft(x.membershipId, { value: x.proposal! })}>
                                <Trans>Druid proposes: {valueLabel(x.proposal)}</Trans>
                              </button>
                            )}
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <input type="checkbox" className="mt-2.5 w-4 h-4" checked={d.unknown} disabled={busy} aria-label={t`Unknown`}
                              onChange={(e) => setDraft(x.membershipId, { unknown: e.target.checked })} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </>
            )}
          </section>
        </div>

        {rows.length > 0 && (
          <footer className="flex flex-wrap items-center justify-between gap-2 px-6 py-3 border-t border-ink/5 dark:border-white/5">
            <div className="flex items-center gap-2 text-[12px] text-muted dark:text-[#8f897c]">
              <button disabled={busy || page === 0} onClick={() => setPage(page - 1)} aria-label={t`Previous page`} className="p-1 rounded-full hover:bg-ink/5 disabled:opacity-40"><ChevronLeft className="w-4 h-4" /></button>
              <span className="tabular-nums">{fmtNumber(page + 1)} / {fmtNumber(pages)}</span>
              <button disabled={busy || page >= pages - 1} onClick={() => setPage(page + 1)} aria-label={t`Next page`} className="p-1 rounded-full hover:bg-ink/5 disabled:opacity-40"><ChevronRight className="w-4 h-4" /></button>
            </div>
            <div className="flex items-center gap-2">
              {invalid && <span className="text-[12px] text-[#b4412c] dark:text-[#ff9b85]"><Trans>A value is not valid: correct it or empty it.</Trans></span>}
              <PixelBtn disabled={busy || invalid || !toSave.length} onClick={savePage} tone="bg-[#1f7a4d] text-white hover:bg-[#186540]">
                <Check className="w-4 h-4" /> <Trans>Save this page</Trans>
              </PixelBtn>
            </div>
          </footer>
        )}
      </div>
    </div>,
    document.body,
  );
};

/** One group of proposals: the confirmation of every membership, or of those left ticked once the group is opened. */
const ProposalGroupRow: React.FC<{
  group: ProposalSummary;
  label: string;
  valueLabel: string;
  busy: boolean;
  onConfirm: (membershipIds: number[]) => void;
  formatValue: (value: string) => string;
}> = ({ group, label, valueLabel, busy, onConfirm, formatValue }) => {
  const [open, setOpen] = useState(false);
  const [unticked, setUnticked] = useState<Set<number>>(new Set());
  useEffect(() => { setUnticked(new Set()); }, [group]);
  const ids = group.items.map((i) => i.membershipId).filter((id) => !unticked.has(id));
  const count = fmtNumber(ids.length);
  return (
    <div className="rounded-card border border-ink/5 dark:border-white/10 bg-white/50 dark:bg-white/[.03] px-3 py-2">
      <div className="flex flex-wrap items-center gap-3">
        <span className="tabular-nums font-bold text-ink dark:text-[#f5f2ea] w-12 text-right">{fmtNumber(group.count)}</span>
        <span className="flex-1 min-w-[12rem] text-[13px] text-ink dark:text-[#e7e2d6]">{label}{valueLabel && <> → <strong>{valueLabel}</strong></>}</span>
        <button className="text-[12px] text-muted hover:underline dark:text-[#8f897c]" onClick={() => setOpen(!open)}>
          {open ? <Trans>Hide the list</Trans> : <Trans>See the list</Trans>}
        </button>
        <PixelBtn disabled={busy || !ids.length} onClick={() => onConfirm(ids)} tone="bg-[#1f7a4d] text-white hover:bg-[#186540]">
          <Trans>Confirm the {count}</Trans>
        </PixelBtn>
      </div>
      {open && (
        <ul className="mt-2 max-h-56 overflow-auto grid sm:grid-cols-2 gap-x-4 gap-y-0.5 text-[12.5px]">
          {group.items.map((i) => (
            <li key={i.membershipId}>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={!unticked.has(i.membershipId)} disabled={busy}
                  onChange={() => setUnticked((u) => { const n = new Set(u); if (n.has(i.membershipId)) n.delete(i.membershipId); else n.add(i.membershipId); return n; })} />
                <span>{i.name}</span>
                {!group.value && <span className="text-muted dark:text-[#8f897c]">· {formatValue(i.value)}</span>}
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const EntryInput: React.FC<{ field: UnknownField; value: string; disabled: boolean; invalid: boolean; teams: string[]; onChange: (value: string) => void }> =
  ({ field, value, disabled, invalid, teams, onChange }) => {
    const { t, i18n } = useLingui();
    if (field === 'arrival_date') {
      return <input type="text" value={value} disabled={disabled} aria-invalid={invalid} placeholder={t`YYYY-MM or YYYY-MM-DD`}
        onChange={(e) => onChange(e.target.value)} className="input-soft !h-8 w-40" />;
    }
    const options = field === 'membership_type'
      ? MEMBERSHIP_TYPES.map((m) => ({ value: m, label: i18n._(MEMBERSHIP_LABELS[m]) }))
      : teams.map((team) => ({ value: team, label: team }));
    return (
      <select value={value} disabled={disabled} aria-invalid={invalid} onChange={(e) => onChange(e.target.value)} className="input-soft !h-8 !w-56">
        <option value="">{t`— Choose —`}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    );
  };
