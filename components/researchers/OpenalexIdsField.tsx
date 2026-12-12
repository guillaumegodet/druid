import React from 'react';
import { ExternalLink, X } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import { parseOpenalexIds } from '../../lib/directory/alignments';

/** OpenAlex A-ids of the record: the reviewed list (`OpenAlex_ids`, order kept: the first one is the primary in
 * PostgreSQL), then the author id confirmed by hand (`openalex_author_id`) when it is not in the list. URLs and
 * separators tolerated, deduplicated. */
export const openalexIdsOf = (list?: string | null, authorId?: string | null): { id: string; confirmed: boolean }[] => {
  const confirmed = parseOpenalexIds(authorId)[0];
  const ids = [...new Set([...parseOpenalexIds(list), ...(confirmed ? [confirmed] : [])])];
  return ids.map((id) => ({ id, confirmed: id === confirmed }));
};

interface OpenalexIdsFieldProps {
  /** `identifiers.openalexIds` (pipe-separated list). */
  list?: string | null;
  /** `identifiers.openalexId` (author id confirmed by hand). */
  authorId?: string | null;
  /** Writes both values back to the record form; undefined = read-only (record being created). */
  onChange?: (list: string, authorId: string) => void;
}

/**
 * OpenAlex identifiers of a record. A removed A-id is saved with the record and becomes « Rejeté » for the OpenAlex
 * alignment, which no longer writes it back (lib/directory/pg/commands.ts, writeIdentifiers).
 */
export const OpenalexIdsField: React.FC<OpenalexIdsFieldProps> = ({ list, authorId, onChange }) => {
  const { t } = useLingui();
  const [draft, setDraft] = React.useState('');
  const ids = openalexIdsOf(list, authorId);
  const listIds = parseOpenalexIds(list);
  const confirmed = parseOpenalexIds(authorId)[0] ?? '';
  const typed = parseOpenalexIds(draft);
  const invalid = draft.trim() !== '' && typed.length === 0;

  const remove = (id: string) => onChange?.(listIds.filter((x) => x !== id).join('|'), confirmed === id ? '' : confirmed);
  const add = () => {
    if (!typed.length) return;
    onChange?.([...new Set([...listIds, ...typed])].join('|'), confirmed);
    setDraft('');
  };

  return (
    <>
      <div className="flex items-center justify-between mb-0.5">
        <span className="text-[11px] text-muted-lighter dark:text-[#8f897c]" title={t`A removed A-id is no longer proposed by the OpenAlex alignment`}>OpenAlex</span>
        {ids.length > 0 && (
          <a href={`https://openalex.org/authors/${ids[0].id}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[11px] font-semibold text-primary dark:text-primary-light hover:underline">
            <ExternalLink className="w-3 h-3" /> openalex.org
          </a>
        )}
      </div>
      {ids.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {ids.map(({ id, confirmed: isConfirmed }) => (
            <span key={id} className="inline-flex items-center gap-0.5 rounded-lg bg-cream-100 dark:bg-white/10 px-1.5 py-0.5 text-[12px] font-semibold text-ink dark:text-[#e7e2d6]">
              <a
                href={`https://openalex.org/authors/${id}`}
                target="_blank"
                rel="noopener noreferrer"
                title={isConfirmed ? t`Author ID confirmed by hand (group dashboards)` : undefined}
                className="hover:underline"
              >
                {id}{isConfirmed && <span aria-hidden="true">&nbsp;✓</span>}
              </a>
              {onChange && (
                <button
                  type="button"
                  onClick={() => remove(id)}
                  className="ml-0.5 text-muted-lighter hover:text-red-600 dark:text-[#8f897c] dark:hover:text-red-400"
                  title={t`Remove this OpenAlex ID (saved with the record)`}
                  aria-label={t`Remove ${id}`}
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </span>
          ))}
        </div>
      ) : (
        <span className="text-[12px] text-muted-faint dark:text-[#8f897c]"><Trans>No OpenAlex author ID</Trans></span>
      )}
      {onChange && (
        <div className="flex items-center gap-1.5 mt-1.5">
          <input
            type="text"
            value={draft}
            placeholder={t`Add an A-id, e.g. A5012345678`}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
            aria-invalid={invalid || undefined}
            className={`w-full box-border rounded-lg bg-cream-50/80 dark:bg-white/10 border px-2 py-1 text-[13px] font-semibold text-ink dark:text-[#f5f2ea] outline-none focus:border-accent-strong transition-colors ${invalid ? 'border-red-400' : 'border-ink/10 dark:border-white/15'}`}
          />
          <button
            type="button"
            onClick={add}
            disabled={!typed.length}
            className="flex-shrink-0 rounded-lg px-2 py-1 text-[11px] font-semibold text-primary dark:text-primary-light hover:underline disabled:opacity-40 disabled:no-underline"
          >
            <Trans>Add</Trans>
          </button>
        </div>
      )}
    </>
  );
};
