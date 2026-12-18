import React from 'react';
import {
  CheckCircle, RefreshCw, FileDown, ClipboardList, Plus, Globe, FileSpreadsheet,
} from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import { Researcher, ViewState } from '../../types';
import { ExportService } from '../../lib/exportService';
import { canUseEstablishmentTools, hasRole, isSuperAdmin } from '../../lib/auth';
import { HelpButton } from '../HelpButton';
import { VIEW_HELP } from '../../lib/helpLinks';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Button, buttonVariants } from '../ui/button';

interface ListHeaderProps {
  count: number;
  /** Reduced banner (page scrolled) — see hooks/useCompactHeader.ts. */
  compact?: boolean;
  loading: boolean;
  onManualSync?: () => void;
  /** « À traiter » section (duplicates + tasks outside Druid) — pill with counter next to
   * « Nouveau »; n = pending duplicates + open tasks. */
  onOpenDuplicates?: () => void;
  duplicatesCount?: number;
  onImportReliableList?: () => void;
  /** Import of a lab website directory (lot 8 d): institution right, writable instance. */
  onImportSite?: () => void;
  onImportFile?: () => void;
  onNewResearcher?: () => void;
  sortedResearchers: Researcher[];
  onOpenAbesExport: () => void;
}

/** Header (title + `Export`/`Synchroniser`/`Nouveau` actions) of the researcher list — extracted from
 * ResearcherList.tsx (lot 3 of the multi-instance architecture plan, refactor sub-lot
 * ResearcherList). */
export const ListHeader: React.FC<ListHeaderProps> = ({
  count, compact, loading, onManualSync, onImportReliableList, onImportSite, onImportFile, onOpenDuplicates, duplicatesCount = 0,
  onNewResearcher, sortedResearchers, onOpenAbesExport,
}) => {
  const { t } = useLingui();
  const canSynchronize = hasRole('admin') && canUseEstablishmentTools();
  // Super admins come from the /NantesUniversite/admin group, which grants no realm role.
  const canCreate = isSuperAdmin() || canSynchronize;

  const exportRows = () =>
    sortedResearchers.map(r => ({
      [t`Name`]: r.displayName,
      [t`Email`]: r.email,
      [t`Status`]: r.status,
      [t`Lab`]: r.affiliations[0]?.structureName || '',
      // D9 of the no-research-duty plan: the column says who is support staff; to leave them out,
      // filter the list first (« Research duty » filter), the export follows the list.
      [t`No research duty`]: r.employment.noResearchDuty ? t`yes` : t`no`,
    }));

  return (
    <header className="page-header px-4 md:px-7 pt-6 pb-2 flex flex-col md:flex-row md:items-end justify-between gap-4" data-compact={compact || undefined}>
      <div>
        <div className="flex items-center gap-3.5 flex-wrap">
          <h2 className="font-disp text-3xl md:text-[38px] font-bold tracking-tight text-foreground">
            <Trans>Research staff</Trans>
          </h2>
          <span className="count-badge">{count}</span>
          <HelpButton path={VIEW_HELP[ViewState.RESEARCHERS_LIST]} />
        </div>
        <p className="page-header-sub text-[15px] text-muted-foreground mt-1">
          <Trans>Management and validation of researcher identities</Trans>
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <DropdownMenu>
          <DropdownMenuTrigger className={buttonVariants({ size: 'lg' })}>
            <FileDown className="w-4 h-4" /> <Trans>Export</Trans>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onClick={() => ExportService.exportToCSV(exportRows(), 'chercheurs_druid')}>CSV</DropdownMenuItem>
            <DropdownMenuItem onClick={() => ExportService.exportToExcel(exportRows(), 'chercheurs_druid')}>Excel (.xlsx)</DropdownMenuItem>
            <DropdownMenuItem onClick={() => ExportService.exportResearchersPDF(sortedResearchers)}>PDF</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onOpenAbesExport} title={t`Identifiers, affiliations and notes missing from IdRef records, for ABES`}>
              <Trans>ABES export (IdRef)</Trans>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {/* Synchronize menu: institution-wide operations (Grist, LDAP, alignments) —
            admin role AND institution right (hidden for a lab director/manager). */}
        {canSynchronize && (
          <DropdownMenu>
            <DropdownMenuTrigger className={buttonVariants({ size: 'lg' })}>
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> <Trans>Synchronise</Trans>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              <DropdownMenuItem onClick={() => onManualSync?.()}>
                <RefreshCw className={`w-4 h-4 text-muted-foreground ${loading ? 'animate-spin' : ''}`} />
                <Trans>Force directory refresh</Trans>
              </DropdownMenuItem>
              {/* Two entries only (docs/domaines/ldap.md): alignments
                  are in « Outils d'alignement », duplicates and tasks in the « À traiter » section (pill
                  below), the SoVisu+ export in Administration. */}
              {onImportReliableList && (
                <DropdownMenuItem onClick={onImportReliableList}>
                  <CheckCircle className="w-4 h-4 text-success" />
                  <Trans>Import a reliable list</Trans>
                </DropdownMenuItem>
              )}
              {onImportFile && (
                <DropdownMenuItem onClick={onImportFile}>
                  <FileSpreadsheet className="w-4 h-4 text-muted-foreground" />
                  <Trans>Import researchers from a file</Trans>
                </DropdownMenuItem>
              )}
              {onImportSite && (
                <DropdownMenuItem onClick={onImportSite}>
                  <Globe className="w-4 h-4 text-muted-foreground" />
                  <Trans>Import a lab website directory</Trans>
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {/* « À traiter » section: the caller passes the handler to super admins only. */}
        {onOpenDuplicates && (
          <Button size="lg" onClick={onOpenDuplicates} title={t`Duplicates to merge or qualify, and tasks to carry out outside Druid (IdRef, ORCID, HAL…)`}>
            <ClipboardList className={`w-4 h-4 ${duplicatesCount > 0 ? 'text-destructive' : 'text-muted-foreground'}`} />
            <Trans>To process</Trans>
            {duplicatesCount > 0 && <span className="ml-1 px-1.5 py-0.5 rounded-full bg-destructive/15 text-destructive text-[11px] font-bold">{duplicatesCount}</span>}
          </Button>
        )}
        {onNewResearcher && canCreate && (
          <Button variant="primary" size="lg" onClick={onNewResearcher}>
            <Plus className="w-4 h-4" /> <Trans>New</Trans>
          </Button>
        )}
      </div>
    </header>
  );
};
