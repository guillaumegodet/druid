import React from 'react';
import { useCompactHeader } from '../../hooks/useCompactHeader';
import { UserSearch, RotateCw, UserPlus } from 'lucide-react';
import type { LdapCandidatesDiff, LdapDiff, LdapResolved } from '../../lib/gristService';
import { Trans, useLingui } from '@lingui/react/macro';
import { msg } from '@lingui/core/macro';
import type { MessageDescriptor } from '@lingui/core';
import { LdapCandidatesPage, LdapCandProgress } from './LdapCandidatesPage';
import { LdapVerifyPanel, LdapRunProgress } from './LdapVerifyPanel';
import { LdapMovesPanel } from './LdapMovesPanel';
import type { LdapDeparture } from '../../lib/ldapMoves';
import { Button } from '../ui/button';
import { HelpButton } from '../HelpButton';
import { VIEW_HELP } from '../../lib/helpLinks';
import { ViewState, Researcher, Structure } from '../../types';
import { Spinner } from '../ui/spinner';
import { hasCapability } from '../../lib/auth';
import { usePageAgent } from '../../hooks/usePageAgent';
import { buildLdapAlignAgent, type LdapAlignMode } from './ldapAlignAgent';

/**
 * Two-tab LDAP alignment (docs/domaines/ldap.md), same template as
 * the other alignment tools:
 * - « Rechercher manquants »: records without uid ↔ LDAP staff (LdapCandidatesPage) + LDAP uids
 * without Annuaire record (informative, creation planned in phase 2);
 * - « Vérifier les existants »: LDAP-authoritative fields to update + orphans
 *    (LdapVerifyPanel, ex-modale « Revue de synchronisation LDAP »);
 * - « Arrivées et départs »: staff accounts created / left since a date (LdapMovesPanel, live
 *    LDAP search, no run).
 * Two distinct runs behind the two tabs (/api/sync-ldap-candidates-trigger and
 * /api/sync-ldap-trigger), each with its own progress.
 */

const MODE_LABEL: Record<LdapAlignMode, MessageDescriptor> = { search: msg`Find missing`, verify: msg`Check existing ones`, moves: msg`Arrivals and departures` };

interface Props {
  mode: LdapAlignMode;
  onModeChange: (m: LdapAlignMode) => void;
  candDiff: LdapCandidatesDiff | null;
  candProgress: LdapCandProgress | null;
  candApplying: boolean;
  onRerunCandidates: () => void;
  onApplyCandidates: (entries: LdapResolved[]) => void;
  onMerge?: (rowIds: [number, number]) => void;
  ldapDiff: LdapDiff | null;
  ldapProgress: LdapRunProgress | null;
  ldapApplying: boolean;
  onRerunLdap: () => void;
  onApplyLdap: (ids: string[]) => void;
  /** Writes of the assistant (audited as its own; they throw on failure): the uids of records, the LDAP values. */
  onAssistantLink?: (entries: LdapResolved[]) => Promise<{ updated: number; skipped: number }>;
  onAssistantUpdate?: (ids: string[]) => Promise<number>;
  /** The LDAP sync can be run (server jobs). */
  canSync?: boolean;
  researchers: Researcher[];
  structures: Structure[];
  onCreateFromLdap?: (uid: string) => void;
  /** « Attach » of an LDAP arrival (record created with its membership confirmed): reload of the directory. */
  onAttachedFromLdap?: () => void;
  onOpenResearcher: (researcher: Researcher) => void;
  onMarkDeparted?: (departure: LdapDeparture, accountLabel: string) => Promise<void>;
  /** « Arrivals and departures » of one lab only (opened from a card of « Mon suivi »). */
  movesLab?: string | null;
}

export const LdapAlignPage: React.FC<Props> = ({ mode, onModeChange, candDiff, candProgress, candApplying, onRerunCandidates, onApplyCandidates, onMerge, ldapDiff, ldapProgress, ldapApplying, onRerunLdap, onApplyLdap, onAssistantLink, onAssistantUpdate, canSync = false, researchers, structures, onCreateFromLdap, onAttachedFromLdap, onOpenResearcher, onMarkDeparted, movesLab = null }) => {
  const { t } = useLingui();
  const running = mode === 'search' ? !!candProgress?.running : mode === 'verify' ? !!ldapProgress?.running : false;
  usePageAgent(hasCapability('HAS_PAGE_CHAT') ? buildLdapAlignAgent({
    mode, setMode: running ? undefined : onModeChange,
    candidates: candDiff, candidatesRunning: !!candProgress?.running || candApplying,
    updates: ldapDiff, syncRunning: !!ldapProgress?.running || ldapApplying,
    link: onAssistantLink, merge: onMerge, update: onAssistantUpdate,
    runCandidates: onRerunCandidates, runSync: canSync ? onRerunLdap : undefined,
  }) : null);
  const ldapWithoutRecord = ldapDiff?.ldapWithoutRecord ?? [];

  const ldapWithoutRecordSection = (
    <section>
      <div className="flex items-center gap-2 pb-2 mb-2 border-b border-ink/5 dark:border-white/5 text-muted-foreground">
        <UserPlus className="w-4 h-4" />
        <h3 className="font-disp text-base font-bold tracking-tight text-foreground"><Trans>LDAP uid without Directory record ({ldapWithoutRecord.length})</Trans></h3>
      </div>
      <p className="text-[12.5px] text-muted-foreground mb-2">
        {ldapDiff
          ? <Trans>LDAP people without a Directory record — automatic creation planned for Phase 2 (requires extending the LDAP extraction to name/first name/email). List from the last LDAP sync (“Check existing ones” tab).</Trans>
          : <Trans>List available after an LDAP sync (“Check existing ones” tab).</Trans>}
      </p>
      {ldapWithoutRecord.length > 0 && (
        <div className="flex flex-wrap gap-1.5 max-h-32 overflow-auto">
          {ldapWithoutRecord.map((uid) => (
            <span key={uid} className="px-2.5 py-0.5 rounded-full bg-white/40 dark:bg-white/5 border border-ink/5 dark:border-white/10 font-mono text-[11px] text-muted-foreground">{uid}</span>
          ))}
        </div>
      )}
    </section>
  );

  const { compact, onScrollCapture } = useCompactHeader();
  return (
    <div className="flex flex-col h-full" onScrollCapture={onScrollCapture}>
      <header className="page-header px-4 md:px-7 pt-6 pb-2" data-compact={compact || undefined}>
        <div className="page-header-top flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <UserSearch className="page-header-icon w-7 h-7 text-ink dark:text-accent" />
            <div>
              <h1 className="font-disp text-3xl md:text-[38px] font-bold tracking-tight text-foreground leading-none"><Trans>LDAP alignment</Trans></h1>
              <p className="page-header-sub text-[15px] text-muted-foreground mt-1.5">
                {mode === 'search'
                  ? <Trans>Link records without a uid to LDAP staff</Trans>
                  : mode === 'verify'
                    ? <Trans>Carry over to the Directory the LDAP-authoritative fields that changed (status, employment, name…)</Trans>
                    : <Trans>Spot the staff who arrived or left since a date</Trans>}
              </p>
            </div>
            <HelpButton path={VIEW_HELP[ViewState.LDAP_ALIGN]} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(['search', 'verify', 'moves'] as LdapAlignMode[]).map((m) => (
            <button key={m} onClick={() => onModeChange(m)} disabled={running}
              className={`inline-flex items-center h-10 px-4 rounded-full font-disp text-[13px] font-semibold transition-colors disabled:opacity-50 ${mode === m ? 'bg-accent border border-accent-strong text-ink' : 'bg-white/70 dark:bg-white/10 border border-white/80 dark:border-white/15 text-muted-foreground hover:bg-white dark:hover:bg-white/15'}`}>
              {t(MODE_LABEL[m])}
            </button>
          ))}
          <div className="flex-1" />
          {mode === 'verify' && (
            <Button onClick={onRerunLdap} disabled={running} variant="primary"
              title={t`Re-reads LDAP (~93,000 accounts, in the background) then recomputes the comparison with the Directory`}>
              {running ? <Spinner /> : <RotateCw className="w-4 h-4" />}
              {running ? (ldapProgress?.phase === 'fields' ? t`Storing the LDAP values in the records…` : t`Syncing… ${ldapProgress?.done ?? 0}/${ldapProgress?.total ?? '?'}`) : t`Re-run the LDAP sync`}
            </Button>
          )}
        </div>
      </header>

      {mode === 'search' ? (
        <div className="flex-1 min-h-0" data-agent-target="ldap-align">
          <LdapCandidatesPage embedded diff={candDiff} progress={candProgress} applying={candApplying} onRerun={onRerunCandidates} onApply={onApplyCandidates} onMerge={onMerge} footer={ldapWithoutRecordSection} />
        </div>
      ) : mode === 'moves' ? (
        <div className="flex-1 min-h-0">
          <LdapMovesPanel researchers={researchers} structures={structures} onCreate={onCreateFromLdap} onAttached={onAttachedFromLdap} onOpenResearcher={onOpenResearcher} onMarkDeparted={onMarkDeparted} lab={movesLab} />
        </div>
      ) : (
        <div className="flex-1 min-h-0" data-agent-target="ldap-align">
          <LdapVerifyPanel diff={ldapDiff} progress={ldapProgress} applying={ldapApplying} onApply={onApplyLdap} />
        </div>
      )}
    </div>
  );
};
