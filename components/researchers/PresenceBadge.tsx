import React from 'react';
import { ShieldCheck, ShieldAlert, KeyRound } from 'lucide-react';
import { Presence, type LdapAccountState } from '../../lib/presence';
import { useLingui } from '@lingui/react/macro';
import { LDAP_ACCOUNT_LABELS, PRESENCE_LABELS } from '../../lib/researcherLabels';
import { isConfirmationStale, latestConfirmation } from '../../lib/confirmation';
import type { Affiliation } from '../../types';
import { hasCapability } from '../../lib/auth';

interface PresenceBadgeProps {
  presence?: Presence;
  /** Institution LDAP account — small marker, on the instances that read an LDAP. */
  ldapAccount?: LdapAccountState;
  /** Memberships of the record: their latest confirmation by a reliable list adds a « confirmed » decorator. */
  affiliations?: Affiliation[];
}

const PresenceChip: React.FC<{ presence?: Presence }> = ({ presence }) => {
  const { t } = useLingui();
  switch (presence) {
    case Presence.PRESENT:
      return <span className="status-pill-internal">● {t(PRESENCE_LABELS[presence])}</span>;
    case Presence.DEPART:
      return <span className="status-pill-leaving">● {t(PRESENCE_LABELS[presence])}</span>;
    case Presence.PARTI:
      return (
        <span className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-xs font-semibold bg-ink/10 text-muted dark:bg-white/10 dark:text-[#8f897c]">
          ● {t(PRESENCE_LABELS[presence])}
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-xs font-semibold bg-ink/5 text-muted-faint dark:bg-white/5 dark:text-[#8f897c]">
          {t`No status`}
        </span>
      );
  }
};

/** LDAP account marker: key icon, struck through tone when closing; nothing without an account. */
export const LdapAccountMark: React.FC<{ state?: LdapAccountState; onDark?: boolean }> = ({ state, onDark = false }) => {
  const { t } = useLingui();
  if (!state || state === 'none' || !hasCapability('HAS_LDAP')) return null;
  const tone = onDark
    ? 'bg-white/20 text-white border border-white/30'
    : state === 'closing'
      ? 'bg-[rgba(214,69,69,.12)] text-[#b23b3b] dark:text-[#f08c8c]'
      : 'bg-white border border-ink/10 text-muted dark:bg-white/5 dark:border-white/10 dark:text-[#c9c3b5]';
  return (
    <span title={t(LDAP_ACCOUNT_LABELS[state])} className={`inline-flex items-center gap-1 h-7 px-2 rounded-full text-[11px] font-semibold ${tone}`}>
      <KeyRound className="w-3 h-3" />{state === 'closing' ? t`closing` : 'LDAP'}
    </span>
  );
};

/**
 * « confirmed » decorator: a reliable list confirmed a membership of the record (lib/confirmation.ts) — list, date and
 * author in the tooltip; « to confirm again » past 18 months. Says nothing about the presence, which the sources give.
 */
export const ConfirmationMark: React.FC<{ affiliations?: Affiliation[]; now?: Date }> = ({ affiliations, now = new Date() }) => {
  const { t } = useLingui();
  const confirmation = latestConfirmation(affiliations);
  if (!confirmation) return null;
  const stale = isConfirmationStale(confirmation, now);
  const { date, source, by } = confirmation;
  const tooltip = [
    t`Membership confirmed on ${date}`,
    source ? t`Source: ${source}` : null,
    by ? t`By ${by}` : null,
    stale ? t`⚠ Confirmation more than 18 months old — to confirm again` : null,
  ].filter(Boolean).join('\n');
  const tone = stale
    ? 'bg-[rgba(224,158,42,.18)] text-[#9a6a12] dark:bg-[rgba(224,158,42,.22)] dark:text-[#f0c266]'
    : 'bg-white border border-[rgba(46,160,102,.4)] text-[#1f7a4d] dark:bg-white/5 dark:border-[rgba(95,211,154,.35)] dark:text-[#5fd39a]';
  return (
    <span title={tooltip} className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-xs font-semibold ${tone}`}>
      {stale ? <ShieldAlert className="w-3 h-3" /> : <ShieldCheck className="w-3 h-3" />}
      {stale ? t`To confirm again` : t`Confirmed`}
    </span>
  );
};

export const PresenceBadge: React.FC<PresenceBadgeProps> = ({ presence, ldapAccount, affiliations }) => (
  <span className="inline-flex flex-wrap items-center gap-1.5">
    <PresenceChip presence={presence} />
    <LdapAccountMark state={ldapAccount} />
    <ConfirmationMark affiliations={affiliations} />
  </span>
);
