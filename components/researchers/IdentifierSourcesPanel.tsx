import React from 'react';
import { createPortal } from 'react-dom';
import { BadgeCheck, History, X } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import { DirectoryApi } from '../../lib/directoryApi';
import { SOURCE_LABELS } from '../../lib/fieldConflicts';
import { isSovisuplusAuthor, sovisuplusMarks, type SovisuplusMark } from '../../lib/identifierMarks';
import type { IdentifierSourceDetail } from '../../types';

const SCHEME_LABELS: Record<string, string> = {
  orcid: 'ORCID', idref: 'IdRef', idhal: 'IdHAL', idhal_i: 'IdHAL_i', scopus: 'Scopus', openalex: 'OpenAlex',
};
const ALIGN_LABELS: Record<string, string> = { orcid: 'ORCID', idref: 'IdRef', hal: 'HAL', openalex: 'OpenAlex', scopus: 'Scopus' };

/** Modal frame of the identifier sources: closes on Escape and on a click outside. */
const SourcesDialog: React.FC<{ onClose: () => void; children: React.ReactNode }> = ({ onClose, children }) => {
  const { t } = useLingui();
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-ink/40 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={t`Sources of the identifiers`} onClick={(e) => e.stopPropagation()}
        className="glass-card-strong w-full max-w-xl max-h-[80vh] p-5 flex flex-col gap-3 bg-white/95 dark:bg-[#33312c] text-[12px]">
        <div className="flex items-start justify-between gap-3">
          <h4 className="font-disp font-semibold text-[15px] text-ink dark:text-[#f5f2ea]"><Trans>Sources of the identifiers</Trans></h4>
          <button type="button" onClick={onClose} title={t`Close`} aria-label={t`Close`} className="p-1.5 rounded-lg text-muted-light dark:text-[#8f897c] hover:bg-ink/5 dark:hover:bg-white/10"><X className="w-4 h-4" /></button>
        </div>
        <div className="flex flex-col gap-3 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
};

/**
 * Sources of the identifiers of a record (lot 4 b of druid-internal `docs/plan-maj-chercheurs.md`): for each value,
 * primary or secondary, who brought it (alignment, import, record, job…) and when, and the values a person set aside
 * (« Rejeté » — also written when a value is removed from the record — or « Identité mêlée »), which the alignments
 * no longer propose nor write back. Read on demand.
 */
export const IdentifierSourcesButton: React.FC<{ recordId?: number }> = ({ recordId }) => {
  const { t, i18n } = useLingui();
  const [open, setOpen] = React.useState(false);
  const [data, setData] = React.useState<Record<string, IdentifierSourceDetail[]> | null>(null);
  const [error, setError] = React.useState('');
  if (!recordId) return null;
  const sourceName = (code: string) => {
    if (code.startsWith('align:')) { const name = ALIGN_LABELS[code.slice(6)] ?? code.slice(6); return t`Alignment ${name}`; }
    if (code === 'job') return t`Automatic job`;
    if (code === 'sovisuplus:auth') return t`SoVisu+, authenticated by the researcher`;
    if (code === 'sovisuplus') return t`SoVisu+, typed by library staff`;
    return SOURCE_LABELS[code] ? i18n._(SOURCE_LABELS[code]) : code;
  };
  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (!next) return;
    setError('');
    try { setData((await DirectoryApi.identifierSources(recordId)).identifiers); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  return (
    <>
      <button type="button" onClick={toggle} aria-expanded={open} className="btn-pill h-7 text-[11px]" title={t`Where each identifier comes from`}>
        <History className="w-3 h-3" /> <Trans>Sources</Trans>
      </button>
      {/* Portal + modal: an absolute pop-up anchored in the 300px identifiers column overflowed it, was clipped by the
          record's scroll container, stacked under the next cards (the glass card's backdrop-filter) and inherited the
          uppercase letter-spacing of the section label. */}
      {open && createPortal(
        <SourcesDialog onClose={() => setOpen(false)}>
          {error && <p className="text-[#b23b3b] dark:text-[#f08c8c]">{error}</p>}
          {!data && !error && <p className="text-muted dark:text-[#c3beb0]"><Trans>Loading…</Trans></p>}
          {data && Object.keys(data).length === 0 && <p className="text-muted dark:text-[#c3beb0]"><Trans>No identifier recorded yet.</Trans></p>}
          {data && Object.entries(data).map(([scheme, values]) => (
            <div key={scheme}>
              <div className="text-[11px] font-bold uppercase tracking-wide text-muted-lighter dark:text-[#8f897c] mb-1">{SCHEME_LABELS[scheme] ?? scheme}</div>
              <ul className="space-y-1.5">
                {values.map((v) => {
                  const by = isSovisuplusAuthor(v.setAside?.by) ? t`the researcher in SoVisu+` : v.setAside?.by ?? '';
                  const on = v.setAside?.at ? v.setAside.at.slice(0, 10) : '';
                  return (
                    <li key={v.value} className="break-words">
                      <span className={`font-mono ${v.shown ? 'text-ink dark:text-[#f5f2ea]' : 'text-muted dark:text-[#8f897c] line-through'}`}>{v.value}</span>
                      {v.shown && <span className="ml-1 text-muted dark:text-[#c3beb0]">{v.primary ? t`primary` : t`secondary`}</span>}
                      {v.sources.length > 0 && (
                        <span className="ml-1 text-muted dark:text-[#c3beb0]">
                          · {v.sources.map((s) => `${sourceName(s.source)} ${s.at.slice(0, 10)}${s.by && !isSovisuplusAuthor(s.by) ? ` (${s.by})` : ''}`).join(', ')}
                        </span>
                      )}
                      {v.setAside && (
                        <div className="text-[11px] italic text-amber-800 dark:text-amber-300">
                          {v.setAside.decision === 'Rejeté'
                            ? <Trans>set aside by {by} on {on}: no longer proposed nor written back</Trans>
                            : <Trans>mixed identity, reported by {by} on {on}</Trans>}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </SourcesDialog>,
        document.body,
      )}
    </>
  );
};

/**
 * Marks of the identifiers changed in SoVisu+ (lot 6 of druid-internal docs/plan-retour-identifiants-sovisuplus.md),
 * read once with the record (PostgreSQL only: `recordId` is undefined otherwise).
 */
export const useSovisuplusMarks = (recordId?: number): Record<string, SovisuplusMark> => {
  const [marks, setMarks] = React.useState<Record<string, SovisuplusMark>>({});
  React.useEffect(() => {
    if (!recordId) { setMarks({}); return undefined; }
    let cancelled = false;
    DirectoryApi.identifierSources(recordId)
      .then((r) => { if (!cancelled) setMarks(sovisuplusMarks(r.identifiers)); })
      .catch(() => { if (!cancelled) setMarks({}); });
    return () => { cancelled = true; };
  }, [recordId]);
  return marks;
};

/** Pill next to an identifier the researcher or library staff chose in SoVisu+: change it knowingly. */
export const SovisuplusPill: React.FC<{ mark?: SovisuplusMark }> = ({ mark }) => {
  const { t } = useLingui();
  if (!mark) return null;
  const on = mark.at.slice(0, 10);
  const value = mark.value;
  const title = mark.kind === 'authenticated'
    ? t`Authenticated by the researcher in SoVisu+ on ${on}: the researcher proved this identifier is theirs.`
    : mark.kind === 'added'
      ? t`Typed in SoVisu+ by library staff on ${on}.`
      : t`${value} removed by the researcher in SoVisu+ on ${on}: set aside, no longer proposed by the alignments.`;
  const label = mark.kind === 'authenticated' ? t`authenticated in SoVisu+` : mark.kind === 'added' ? t`from SoVisu+` : t`removed in SoVisu+`;
  return (
    <span title={title} className={`ml-1.5 inline-flex items-center gap-0.5 rounded-full px-1.5 py-px text-[10px] font-semibold ${
      mark.kind === 'removed' ? 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300' : 'bg-[rgba(122,154,36,.15)] text-[#5d761b] dark:text-[#b9d36a]'}`}>
      {mark.kind === 'authenticated' && <BadgeCheck className="w-3 h-3" />}{label}
    </span>
  );
};
