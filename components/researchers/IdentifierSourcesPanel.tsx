import React from 'react';
import { BadgeCheck, History, X } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import { DirectoryApi } from '../../lib/directoryApi';
import { mixedIdentityLabel, setAsideLabel, sourceName as fieldSourceName } from '../../lib/fieldConflicts';
import { isSovisuplusAuthor, sovisuplusMarks, type SovisuplusMark } from '../../lib/identifierMarks';
import type { IdentifierSourceDetail } from '../../types';
import { Dialog, DialogContent } from '../ui/dialog';
import { Button } from '../ui/button';
import { Tooltip } from '../ui/tooltip';

const SCHEME_LABELS: Record<string, string> = {
  orcid: 'ORCID', idref: 'IdRef', idhal: 'IdHAL', idhal_i: 'IdHAL_i', scopus: 'Scopus', openalex: 'OpenAlex',
};
const ALIGN_LABELS: Record<string, string> = { orcid: 'ORCID', idref: 'IdRef', hal: 'HAL', openalex: 'OpenAlex', scopus: 'Scopus' };

/** Modal frame of the identifier sources: closes on Escape and on a click outside. */
const SourcesDialog: React.FC<{ onClose: () => void; children: React.ReactNode }> = ({ onClose, children }) => {
  const { t } = useLingui();
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-xl max-h-[80vh] p-5 flex flex-col gap-3 text-[12px]" aria-label={t`Sources of the identifiers`}>
        <div className="flex items-start justify-between gap-3">
          <h4 className="font-disp font-semibold text-[15px] text-foreground"><Trans>Sources of the identifiers</Trans></h4>
          <Tooltip label={t`Close`}><Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={t`Close`}><X className="size-4" /></Button></Tooltip>
        </div>
        <div className="flex flex-col gap-3 overflow-y-auto">{children}</div>
      </DialogContent>
    </Dialog>
  );
};

/**
 * Sources of the identifiers of a record (docs/decisions/0010-provenance-par-champ.md): for each value,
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
    return fieldSourceName(i18n, code);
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
      <Button size="xs" onClick={toggle} aria-expanded={open} className="h-7 text-[11px]" title={t`Where each identifier comes from`}>
        <History className="w-3 h-3" /> <Trans>Sources</Trans>
      </Button>
      {/* Portal + modal: an absolute pop-up anchored in the 300px identifiers column overflowed it, was clipped by the
          record's scroll container, stacked under the next cards (the glass card's backdrop-filter) and inherited the
          uppercase letter-spacing of the section label. */}
      {open && (
        <SourcesDialog onClose={() => setOpen(false)}>
          {error && <p className="text-destructive">{error}</p>}
          {!data && !error && <p className="text-foreground-secondary"><Trans>Loading…</Trans></p>}
          {data && Object.keys(data).length === 0 && <p className="text-foreground-secondary"><Trans>No identifier recorded yet.</Trans></p>}
          {data && Object.entries(data).map(([scheme, values]) => (
            <div key={scheme}>
              <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground mb-1">{SCHEME_LABELS[scheme] ?? scheme}</div>
              <ul className="space-y-1.5">
                {values.map((v) => {
                  const by = isSovisuplusAuthor(v.setAside?.by) ? t`the researcher in SoVisu+` : v.setAside?.by;
                  const setAside = setAsideLabel(i18n, by, v.setAside?.at);
                  const mixed = mixedIdentityLabel(i18n, by, v.setAside?.at);
                  return (
                    <li key={v.value} className="break-words">
                      <span className={`font-mono ${v.shown ? 'text-foreground' : 'text-muted-foreground line-through'}`}>{v.value}</span>
                      {v.shown && <span className="ml-1 text-foreground-secondary">{v.primary ? t`primary` : t`secondary`}</span>}
                      {v.sources.length > 0 && (
                        <span className="ml-1 text-foreground-secondary">
                          · {v.sources.map((s) => `${sourceName(s.source)} ${s.at.slice(0, 10)}${s.by && !isSovisuplusAuthor(s.by) ? ` (${s.by})` : ''}`).join(', ')}
                        </span>
                      )}
                      {v.setAside && (
                        <div className="text-[11px] italic text-warning">
                          {v.setAside.decision === 'Rejeté'
                            ? <Trans>{setAside}: no longer proposed nor written back</Trans>
                            : mixed}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </SourcesDialog>
      )}
    </>
  );
};

/**
 * Marks of the identifiers changed in SoVisu+ (docs/domaines/graphe-crisalid.md),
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
      mark.kind === 'removed' ? 'bg-warning/15 text-warning' : 'bg-[rgba(122,154,36,.15)] text-[#5d761b] dark:text-[#b9d36a]'}`}>
      {mark.kind === 'authenticated' && <BadgeCheck className="w-3 h-3" />}{label}
    </span>
  );
};
