import React from 'react';
import { useLingui } from '@lingui/react/macro';
import { Badge } from '../ui/badge';

/** Identifier badges of a researcher (ORCID, HAL, IdRef, Scopus), the value in the tooltip. */
export const ResearcherIcons: React.FC<{ identifiers: any }> = ({ identifiers }) => {
  const hasOrcid = !!identifiers.orcid;
  const hasHal = !!identifiers.halId;
  const hasIdref = !!identifiers.idref;
  const hasScopus = !!identifiers.scopusId;
  const { t } = useLingui();

  if (!hasOrcid && !hasHal && !hasIdref && !hasScopus) {
    return <span className="text-[12.5px] text-muted-foreground italic">{t`No identifier`}</span>;
  }

  return (
    <div className="flex gap-1.5 items-center flex-wrap">
      {/* ORCID */}
      {hasOrcid && (
        <Badge title={`ORCID: ${identifiers.orcid}`} variant="orcid" size="sm" className="cursor-help">
          iD
        </Badge>
      )}

      {/* IdHAL */}
      {hasHal && (
        <Badge title={`HAL: ${identifiers.halId}`} variant="hal" size="sm" className="cursor-help">
          HAL
        </Badge>
      )}

      {/* IdRef */}
      {hasIdref && (
        <Badge title={`IdRef: ${identifiers.idref}`} variant="idref" size="sm" className="cursor-help">
          IdRef
        </Badge>
      )}

      {/* Scopus */}
      {hasScopus && (
        <Badge title={`Scopus: ${identifiers.scopusId}`} variant="scopus" size="sm" className="cursor-help">
          Sc
        </Badge>
      )}
    </div>
  );
};
