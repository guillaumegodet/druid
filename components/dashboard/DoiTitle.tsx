// Title of a publication in the dashboard tables: a link to its DOI when it has one, « — » when it has no title.
import React from 'react';
import { doiUrl } from '../../lib/doi';

export const DoiTitle: React.FC<{ title: string | null | undefined; doi: string | null | undefined }> = ({ title, doi }) =>
  doi ? (
    <a href={doiUrl(doi) ?? undefined} target="_blank" rel="noreferrer" className="hover:underline">
      {title ?? doi}
    </a>
  ) : (
    <>{title ?? '—'}</>
  );
