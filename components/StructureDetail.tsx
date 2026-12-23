import React, { useState } from 'react';
import { ArrowLeft, Save, ExternalLink, RefreshCw, BarChart3 } from 'lucide-react';
import { Structure, ViewState } from '../types';
import { Trans, useLingui } from '@lingui/react/macro';
import { msg } from '@lingui/core/macro';
import type { MessageDescriptor } from '@lingui/core';

// Sub-components
import { IdentificationTab } from './structures/IdentificationTab';
import { IdentifiersTab } from './structures/IdentifiersTab';
import { ClassificationTab } from './structures/ClassificationTab';
import { GovernanceTab } from './structures/GovernanceTab';
import { indexByLocalId, parentFromInclusions } from '../lib/structureHierarchy';
import { LifecycleTab } from './structures/LifecycleTab';
import { HelpButton } from './HelpButton';
import { VIEW_HELP } from '../lib/helpLinks';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { Tooltip } from './ui/tooltip';
import { Button, buttonVariants } from './ui/button';
import { Card } from './ui/card';
import { usePageAgent } from '../hooks/usePageAgent';
import { hasCapability } from '../lib/auth';
import type { AuditOrigin } from '../lib/auditOrigin';
import { buildStructureDetailAgent } from './structures/structureDetailAgent';

interface StructureDetailProps {
  structure: Structure;
  /** All structures (for the selector of participations in other research structures) */
  allStructures?: Structure[];
  onBack: () => void;
  /** Saves; resolves false when it failed. `origin`: the assistant. */
  onSave?: (updated: Structure, origin?: AuditOrigin) => Promise<boolean> | void;
  isSaving?: boolean;
  /** druid-biblio slug if this structure has a bibliometric dashboard */
  dashboardSlug?: string | null;
  /** Opens the « Tableau de bord » section preselected on this slug */
  onOpenDashboard?: (slug: string) => void;
  /** « Nouvelle structure » page: editable level, « Créer » button, no dashboard. */
  isNew?: boolean;
}

enum Tab {
  GENERAL = 'general',
  IDENTIFIERS = 'identifiers',
  CLASSIFICATION = 'classification',
  GOVERNANCE = 'governance',
  LIFECYCLE = 'lifecycle',
}

const TAB_LABELS: Record<Tab, MessageDescriptor> = {
  [Tab.GENERAL]: msg`Identification`,
  [Tab.IDENTIFIERS]: msg`Identifiers & links`,
  [Tab.CLASSIFICATION]: msg`Missions & topics`,
  [Tab.GOVERNANCE]: msg`Memberships`,
  // Ported from docker/druid-demo (lot 3) on 2026-09-18 — not connected to Grist, see
  // LifecycleTab.tsx.
  [Tab.LIFECYCLE]: msg`Lifecycle and lineage`,
};

export const StructureDetail: React.FC<StructureDetailProps> = ({ structure, allStructures = [], onBack, onSave, isSaving = false, dashboardSlug, onOpenDashboard, isNew = false }) => {
  const { t } = useLingui();
  const [activeTab, setActiveTab] = useState<Tab>(Tab.GENERAL);
  const [localStructure, setLocalStructure] = useState<Structure>({ ...structure });

  const handleSave = () => {
    if (onSave) {
      void onSave(localStructure);
    }
  };

  const updateField = (field: keyof Structure, value: any) => {
    setLocalStructure(prev => {
      const next = { ...prev, [field]: value };
      // The hierarchical parent follows the inclusions (lib/structureHierarchy.ts); the
      // previous value stays as fallback while no inclusion resolves.
      if (field === 'inclusions' || field === 'level') {
        next.parentStructure = parentFromInclusions(next, indexByLocalId(allStructures)) || prev.parentStructure;
      }
      return next;
    });
  };

  // The record as seen by the assistant (« This page » mode); not connected on a read-only instance (no onSave).
  usePageAgent(onSave && hasCapability('HAS_PAGE_CHAT') ? buildStructureDetailAgent({
    structure: localStructure,
    loaded: structure,
    isNew,
    allStructures,
    tab: activeTab,
    tabs: Object.values(Tab).map((key) => ({ key, label: t(TAB_LABELS[key]) })),
    setTab: (tab) => setActiveTab(tab as Tab),
    update: (field, value) => updateField(field, value),
    identifiersInForm: isNew || !hasCapability('HAS_STRUCTURE_IDS'),
    save: async () => (await onSave(localStructure, 'assistant')) !== false,
    openDashboard: !isNew && dashboardSlug && onOpenDashboard ? () => onOpenDashboard(dashboardSlug) : undefined,
  }) : null);

  const renderTabContent = () => {
    switch (activeTab) {
      case Tab.GENERAL:
        return <IdentificationTab structure={localStructure} onUpdateField={updateField} isNew={isNew} onOpenMemberships={() => setActiveTab(Tab.GOVERNANCE)} />;
      case Tab.IDENTIFIERS:
        return <IdentifiersTab structure={localStructure} onUpdateField={updateField} isNew={isNew} />;
      case Tab.CLASSIFICATION:
        return <ClassificationTab structure={localStructure} onUpdateField={updateField} />;
      case Tab.GOVERNANCE:
        return <GovernanceTab structure={localStructure} allStructures={allStructures} onUpdateField={updateField} />;
      case Tab.LIFECYCLE:
        return <LifecycleTab structure={localStructure} onUpdateField={updateField} />;
      default:
        return null;
    }
  };

  return (
    <div className="flex flex-col h-full relative">
      <header className="px-4 md:px-7 pt-5 pb-2 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Tooltip label={t`Back to the list`}><button onClick={onBack} disabled={isSaving} aria-label={t`Back to the list`} className="w-11 h-11 shrink-0 rounded-full bg-white/80 dark:bg-white/10 border border-white/90 dark:border-white/15 flex items-center justify-center text-foreground hover:bg-white dark:hover:bg-white/15 transition-colors disabled:opacity-50">
            <ArrowLeft className="w-5 h-5" />
          </button></Tooltip>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="font-disp text-2xl md:text-3xl font-bold tracking-tight text-foreground">{localStructure.acronym || (isNew ? t`New structure` : '')}</h2>
              <span className="inline-flex items-center h-7 px-3 rounded-full bg-accent/25 dark:bg-accent/15 text-ink dark:text-accent text-xs font-bold">{localStructure.type || '—'}</span>
            </div>
            <p className="text-[14px] text-muted-foreground mt-0.5 truncate">
               {localStructure.officialName}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
            <HelpButton path={VIEW_HELP[ViewState.STRUCTURE_DETAIL]} pill />
            {!isNew && dashboardSlug && onOpenDashboard && (
              <Button size="lg"
                onClick={() => onOpenDashboard(dashboardSlug)}
                title={t`Open this structure's bibliometric dashboard`}>
                <BarChart3 className="w-4 h-4" />
                <span className="hidden sm:inline"><Trans>Dashboard</Trans></span>
              </Button>
            )}
            {localStructure.website && (
              <a
                href={localStructure.website}
                target="_blank"
                rel="noreferrer"
                className={buttonVariants({ size: 'lg' })}
              >
                <ExternalLink className="w-4 h-4" />
                <span className="hidden sm:inline"><Trans>Website</Trans></span>
              </a>
            )}
            {onSave && (
              <Button variant="primary" size="lg" data-agent-target="structure-save"
                onClick={handleSave}
                disabled={isSaving}>
                 {isSaving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                 {isSaving ? t({ message: `Saving…`, context: "in progress" }) : isNew ? t`Create` : t`Save`}
              </Button>
            )}
        </div>
      </header>

      <div className="px-4 md:px-7 py-4 flex-1 overflow-auto">
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as Tab)}>
          <TabsList className="inline-flex max-w-full items-center gap-1 p-1.5 rounded-full bg-white/70 dark:bg-white/5 backdrop-blur-xl border border-white/70 dark:border-white/10 shadow-soft mb-5 overflow-x-auto">
            {Object.values(Tab).map((tab) => (
              <TabsTrigger
                key={tab}
                value={tab}
                className={`px-5 py-2 rounded-full font-disp font-semibold text-sm whitespace-nowrap transition-colors ${
                  activeTab === tab
                  ? 'bg-ink text-white dark:bg-accent dark:text-ink shadow-nav-active'
                  : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {t(TAB_LABELS[tab])}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value={activeTab} render={<Card data-agent-target="structure-form" />} className="min-h-[500px] p-6 md:p-9">
            {renderTabContent()}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
};
