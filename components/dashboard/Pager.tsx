// Pagination of the dashboard tables: the rows of the current page, and the Previous / Next footer.
import React from 'react';
import { Trans } from '@lingui/react/macro';

/** The rows of `page` (brought back to the last page when the rows shrink) and the number of pages, at least 1. */
export function paginate<T>(rows: readonly T[], page: number, pageSize: number): { pageCount: number; currentPage: number; pageRows: T[] } {
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  return { pageCount, currentPage, pageRows: rows.slice(currentPage * pageSize, (currentPage + 1) * pageSize) };
}

/** Previous / Next footer of a table; nothing when the table holds a single page. */
export const Pager: React.FC<{ page: number; pageCount: number; onPage: (page: number) => void }> = ({ page, pageCount, onPage }) =>
  pageCount > 1 ? (
    <div className="flex items-center justify-between px-5 py-3 border-t border-ink/5 dark:border-white/5 text-sm text-muted dark:text-[#c3beb0]">
      <button type="button" className="btn-pill px-3 py-1 text-[13px] disabled:opacity-40" disabled={page === 0} onClick={() => onPage(page - 1)}>
        ← <Trans>Previous</Trans>
      </button>
      <span>
        <Trans>Page {page + 1} / {pageCount}</Trans>
      </span>
      <button type="button" className="btn-pill px-3 py-1 text-[13px] disabled:opacity-40" disabled={page >= pageCount - 1} onClick={() => onPage(page + 1)}>
        <Trans>Next</Trans> →
      </button>
    </div>
  ) : null;
