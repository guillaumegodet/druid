import React, { useState } from 'react';
import { RefreshCw, Trash2, X } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Researcher } from '../../types';

interface DeleteRecordModalProps {
  researcher: Researcher;
  /** Deletes the record; the modal stays open (and shows the error) when it throws. */
  onConfirm: (note: string) => Promise<void>;
  onClose: () => void;
}

/**
 * Confirmation of « Delete the record »: the person and all its memberships go, each one logged in the merge log
 * first (« To process › Merges », where « Restore » brings it back). For records that should not exist (a duplicate
 * created by an import, a stray row); a departure is a validation, not a deletion.
 */
export const DeleteRecordModal: React.FC<DeleteRecordModalProps> = ({ researcher, onConfirm, onClose }) => {
  const { t } = useLingui();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const labs = [...new Set((researcher.affiliations || []).map((a) => a.structureName).filter(Boolean))];
  const name = `${researcher.lastName || ''} ${researcher.firstName || ''}`.trim() || '—';

  const confirm = async () => {
    try {
      setBusy(true);
      setError('');
      await onConfirm(note.trim());
    } catch (e: any) {
      setError(String(e?.message || e));
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={() => !busy && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md rounded-hero bg-cream-100 dark:bg-[#201e1a] shadow-soft-lg border border-white/50 dark:border-white/10 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-ink/5 dark:border-white/5">
          <h3 className="font-disp text-lg font-bold text-ink dark:text-[#f5f2ea] flex items-center gap-2">
            <Trash2 className="w-5 h-5 text-[#b23b3b] dark:text-[#f08c8c]" /> <Trans>Delete the record</Trans>
          </h3>
          <button onClick={onClose} disabled={busy} className="w-9 h-9 rounded-full flex items-center justify-center text-muted hover:bg-ink/5 dark:text-[#8f897c] dark:hover:bg-white/10 transition-colors"><X className="w-5 h-5" /></button>
        </div>

        <div className="px-6 py-5 space-y-4 text-sm">
          <p className="font-semibold text-ink dark:text-[#f5f2ea]">
            {name} {researcher.uid && <span className="font-mono font-normal text-muted dark:text-[#8f897c]">{researcher.uid}</span>}
          </p>
          <p className="text-muted dark:text-[#8f897c]">
            {labs.length > 0
              ? <Trans>The record and all its memberships ({labs.join(', ')}) are removed from the directory, with its identifiers and links.</Trans>
              : <Trans>The record is removed from the directory, with its identifiers and links.</Trans>}
          </p>
          <p className="text-muted dark:text-[#8f897c]">
            <Trans>Each membership is kept in the merge log (To process › Merges): « Restore » brings the record back, without the history of its values by source.</Trans>
          </p>
          <p className="text-muted dark:text-[#8f897c]">
            <Trans>A person who left is not deleted: validate the record as departed instead. A duplicate is merged.</Trans>
          </p>
          <label className="block">
            <span className="block text-xs text-muted-lighter dark:text-[#8f897c] mb-1"><Trans>Reason (kept in the merge log)</Trans></span>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t`E.g. record created by mistake by an import`}
              className="input-soft"
              maxLength={2000}
            />
          </label>
          {error && <p className="text-[12.5px] font-semibold text-[#b23b3b] dark:text-[#f08c8c]">{error}</p>}
        </div>

        <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-ink/5 dark:border-white/5">
          <button onClick={onClose} disabled={busy} className="btn-pill h-10 disabled:opacity-50">
            <Trans>Cancel</Trans>
          </button>
          <button
            onClick={confirm}
            disabled={busy}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-full font-disp font-semibold text-sm bg-[#b23b3b] text-white hover:bg-[#9a3030] dark:bg-[#c24b4b] dark:hover:bg-[#d25a5a] transition-colors disabled:opacity-50"
          >
            {busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />} <Trans>Delete</Trans>
          </button>
        </div>
      </div>
    </div>
  );
};
