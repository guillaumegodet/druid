import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import { adminTabsFor, hasCapability, type AdminTab } from '../../lib/auth';
import { getPageAgentState } from '../../lib/pageAgent';
import { waitUntil } from '../../lib/pageKits/wait';
import { usePageAgent } from '../../hooks/usePageAgent';
import { buildAdminAgent } from './adminAgent';
import { ViewState, type Researcher } from '../../types';
import { EtlConsolePage } from '../etl/EtlConsolePage';
import { RightsPage } from '../rights/RightsPage';
import { MediaSourcesAdmin } from '../dashboard/MediaSourcesAdmin';
import { HelpButton } from '../HelpButton';
import { ADMIN_TAB_HELP } from '../../lib/helpLinks';
import { numberLocale } from '../../lib/i18n';
import { GraphActionsPanel } from './GraphActionsPanel';
import { InboundActionsPanel } from './InboundActionsPanel';
import { InstitutionsAdmin } from './InstitutionsAdmin';
import { EstablishmentAdmin } from './EstablishmentAdmin';
import { CallsProgrammesAdmin } from './CallsProgrammesAdmin';
import { ManualCallsAdmin } from './ManualCallsAdmin';
import { SourcePrioritiesAdmin } from './SourcePrioritiesAdmin';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';


/** Last generation of a cdb file (GET /api/sovisu-export-status); null = file absent. */
type CdbFileStatus = { updatedAt: string; count: number } | null;
type SovisuExportStatus = { structures: CdbFileStatus; people: CdbFileStatus };

/** Actions of the assistant each tab adds once its data is read (PageSection.id). */
const TAB_SECTION: Record<AdminTab, string> = {
  establishment: 'establishment', console: 'etl_console', rights: 'rights', media: 'media_sources',
  institutions: 'institutions', calls: 'manual_calls', sources: 'source_order',
};

const formatStatusDate = (iso: string) =>
  new Date(iso).toLocaleString(numberLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * @component AdminPage
 * @description « Administration » section (navigation bar entry):
 * ETL console (admin role), rights management (super admin), media sources
 * (super admin or media administrator) and employing institutions (institution right). Gathers tools formerly
 * scattered across the dashboard tabs (console, rights) and the media
 * monitoring (sources). The current tab and the console's structure are in
 * the URL (?tab=console|rights|media&struct=<slug>) to remain shareable.
 */
export const AdminPage: React.FC<{
  /** Requested tab (URL or internal link); falls back to the first accessible one. */
  initialTab?: AdminTab | null;
  /** Structure to preselect in the ETL console. */
  struct?: string | null;
  /** Opens a structure's dashboard (from the console). */
  onOpenDashboard?: (slug: string) => void;
  /** Outgoing flow to SoVisu+: regenerates structures.csv then people.csv for cdb (former entries of the
   *  Synchroniser menus of Personnel and Structures — docs/domaines/ldap.md).
   *  Absent on an instance without the HAS_SOVISU_EXPORT capability. */
  onSyncToSovisu?: () => void;
  syncingSovisu?: boolean;
  /** The same export for the assistant: resolves to the counts, throws on failure. */
  exportToSovisu?: () => Promise<{ structures: number; people: number; skipped: number }>;
  /** Opens a directory record by uid (follow-up of the removals sent to the CRISalid graph). */
  onOpenResearcherUid?: (uid: string) => void;
  /** Loaded directory (Institutions tab: records per employing institution). */
  researchers?: Researcher[];
}> = ({ initialTab, struct, onOpenDashboard, onSyncToSovisu, syncingSovisu = false, exportToSovisu, onOpenResearcherUid, researchers }) => {
  const { t } = useLingui();
  const tabs = useMemo(adminTabsFor, []);
  const [tab, setTab] = useState<AdminTab>(initialTab && tabs.includes(initialTab) ? initialTab : tabs[0] ?? 'console');

  useEffect(() => {
    if (initialTab && tabs.includes(initialTab)) setTab(initialTab);
  }, [initialTab, tabs]);

  // Freshness of the two cdb files, re-read after each synchronisation (syncingSovisu back to false).
  const [exportStatus, setExportStatus] = useState<SovisuExportStatus | null>(null);
  useEffect(() => {
    if (!onSyncToSovisu || syncingSovisu) return;
    let cancelled = false;
    fetch('/api/sovisu-export-status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (!cancelled) setExportStatus(data); })
      .catch(() => { if (!cancelled) setExportStatus(null); });
    return () => { cancelled = true; };
  }, [onSyncToSovisu, syncingSovisu]);

  // Shareable URL: ?page=ADMIN&tab=… (+ ?struct= set by the console itself).
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    p.set('page', ViewState.ADMIN);
    p.delete('id');
    p.set('tab', tab);
    if (tab !== 'console') p.delete('struct');
    window.history.replaceState(null, '', `${window.location.pathname}?${p.toString()}`);
  }, [tab]);

  const labels: Record<AdminTab, string> = {
    establishment: t`My institution`,
    console: t`ETL console`,
    rights: t`Access rights`,
    media: t`Media sources`,
    institutions: t`Institutions`,
    calls: t`Calls for proposals`,
    sources: t`Record sources`,
  };
  // Assistant: the tabs and the export; each tab adds the actions of its own.
  usePageAgent(hasCapability('HAS_PAGE_CHAT') && tabs.length ? buildAdminAgent({
    tab, setTab,
    tabs: tabs.map((key) => ({ key, label: labels[key] })),
    ready: (key) => waitUntil(() => getPageAgentState().sections.some((s) => s.id === TAB_SECTION[key]), 5000),
    sovisu: exportToSovisu && {
      running: syncingSovisu,
      last: exportStatus && { structures: exportStatus.structures?.updatedAt ?? null, people: exportStatus.people?.updatedAt ?? null },
      records: researchers?.length ?? 0,
      run: exportToSovisu,
    },
  }) : null);
  const tabBtn = (active: boolean) =>
    `pill px-4 py-1.5 text-[13px] transition-colors cursor-pointer ${
      active
        ? 'bg-ink text-white dark:bg-accent dark:text-ink shadow-nav-active'
        : 'bg-white/60 dark:bg-white/10 text-foreground hover:bg-white dark:hover:bg-white/15'
    }`;

  if (tabs.length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-sm font-semibold text-muted-foreground">
        <Trans>Section reserved for administrators.</Trans>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col gap-4 p-6 overflow-y-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <h2 className="font-disp font-bold text-xl text-foreground leading-tight">
            <Trans>Administration</Trans>
          </h2>
          {ADMIN_TAB_HELP[tab] && <HelpButton path={ADMIN_TAB_HELP[tab]!} />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
            <TabsList className="flex flex-wrap items-center gap-2">
              {tabs.map((k) => (
                <TabsTrigger key={k} value={k} className={tabBtn(tab === k)}>
                  {labels[k]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          {onSyncToSovisu && (
            <button type="button" onClick={onSyncToSovisu} disabled={syncingSovisu}
              title={t`Regenerates structures.csv (from the Directory) then people.csv for cdb / SoVisu+ — outbound flow, nothing written to the Directory`}
              className="ml-2 pill px-4 py-1.5 text-[13px] inline-flex items-center gap-2 bg-white/60 dark:bg-white/10 text-foreground hover:bg-white dark:hover:bg-white/15 border border-warning/40 transition-colors disabled:opacity-50">
              <RefreshCw className={`w-4 h-4 text-warning ${syncingSovisu ? 'animate-spin' : ''}`} />
              <Trans>Synchronise with SoVisu+</Trans>
            </button>
          )}
        </div>
      </div>
      {onSyncToSovisu && exportStatus && (
        <p className="-mt-2 text-right text-[11px] text-muted-foreground">
          <Trans>Last export to SoVisu+:</Trans>{' '}
          {exportStatus.structures
            ? t`structures.csv — ${exportStatus.structures.count} structures, ${formatStatusDate(exportStatus.structures.updatedAt)}`
            : t`structures.csv — never generated`}
          {' · '}
          {exportStatus.people
            ? t`people.csv — ${exportStatus.people.count} people, ${formatStatusDate(exportStatus.people.updatedAt)}`
            : t`people.csv — never generated`}
        </p>
      )}
      {onSyncToSovisu && !syncingSovisu && <GraphActionsPanel onOpenResearcher={onOpenResearcherUid} />}
      {onSyncToSovisu && !syncingSovisu && <InboundActionsPanel onOpenResearcher={onOpenResearcherUid} />}

      {tab === 'establishment' && <EstablishmentAdmin />}
      {tab === 'console' && (
        <EtlConsolePage struct={struct ?? null} onOpenDashboard={onOpenDashboard} />
      )}
      {tab === 'rights' && <RightsPage researchers={researchers} />}
      {tab === 'media' && (
        <div className="max-w-5xl">
          <MediaSourcesAdmin />
        </div>
      )}
      {tab === 'institutions' && (
        <div className="max-w-5xl">
          <InstitutionsAdmin researchers={researchers} />
        </div>
      )}
      {tab === 'sources' && (
        <div className="max-w-6xl">
          <SourcePrioritiesAdmin />
        </div>
      )}
      {tab === 'calls' && (
        <div className="max-w-6xl space-y-8">
          <CallsProgrammesAdmin />
          <ManualCallsAdmin />
        </div>
      )}
    </div>
  );
};
