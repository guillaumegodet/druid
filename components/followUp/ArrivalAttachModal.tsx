import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { UserCheck, X } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Structure } from '../../types';
import type { LdapArrival } from '../../lib/ldapMoves';
import { blankResearcher, fetchLdapPerson, prefillFromLdap } from '../../lib/ldapPerson';
import { completionOf, membershipTypeOfCategory, teamsOfLab, type ArrivalDraft } from '../../lib/followUpActions';
import type { UnknownField } from '../../lib/followUpQuality';
import { DirectoryApi } from '../../lib/directoryApi';
import { GristService } from '../../lib/gristService';
import { apiErrorText } from '../../lib/apiErrors';
import { todayIso } from '../../lib/dates';
import { PixelBtn } from '../researchers/alignAtoms';
import { ArrivalFields } from './ArrivalFields';

interface Props {
  arrival: LdapArrival;
  /** Labs the arrival can be attached to (its LDAP labs within the user's scope), the first one chosen. */
  labs: string[];
  structures: Structure[];
  onClose: () => void;
  /** After the record was created: reload of the directory. */
  onAttached: () => void;
}

/**
 * « Attach the arrival » (« Mon suivi », docs/domaines/taches-doublons.md): an LDAP account created without a record
 * becomes a record of the lab in one gesture. The record is filled from LDAP (the same values as « Create »), its
 * membership carries the lab, the arrival date (proposed: the account creation, unless pre-created), the membership type (proposed by the
 * LDAP category) and the team, and is confirmed at once: the lab said so. A value the lab does not know is answered
 * « unknown » and not asked again.
 */
export const ArrivalAttachModal: React.FC<Props> = ({ arrival, labs, structures, onClose, onAttached }) => {
  const { t } = useLingui();
  const [lab, setLab] = useState(labs[0] || '');
  const teams = useMemo(() => teamsOfLab(structures, lab), [structures, lab]);
  const fields: UnknownField[] = teams.length ? ['membership_type', 'arrival_date', 'team'] : ['membership_type', 'arrival_date'];
  const [draft, setDraft] = useState<ArrivalDraft>(() => ({
    membershipType: membershipTypeOfCategory(arrival.categorie),
    // A pre-created account (arrival to come) was created before the arrival: no date proposed.
    arrivalDate: arrival.upcoming ? '' : arrival.createdAt || '',
    team: '',
    unknown: [],
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const completion = lab ? completionOf(draft, fields, teams) : null;

  const attach = async () => {
    if (!completion) return;
    setBusy(true);
    setError('');
    try {
      const person = await fetchLdapPerson(arrival.uid);
      const employers = await GristService.fetchInstitutions().then((xs) => xs.map((x) => x.name)).catch(() => [] as string[]);
      const { researcher } = prefillFromLdap(blankResearcher(arrival.uid), person, structures, employers);
      const { recordId } = await DirectoryApi.createPerson({
        ...researcher,
        affiliations: [{
          structureName: lab, team: completion.team || '', startDate: completion.arrivalDate || '',
          membershipType: completion.membershipType, isPrimary: true,
        }],
      });
      await GristService.confirmMemberships([{ recordId, confirmation: { date: todayIso(), source: t`Arrival attached by the lab (Druid)` } }]);
      if (completion.unknown?.length) await DirectoryApi.completeMembership({ membershipId: recordId, unknown: completion.unknown });
      onAttached();
      onClose();
    } catch (e) {
      setError(apiErrorText(e));
      setBusy(false);
    }
  };

  const name = `${arrival.lastName.toUpperCase()} ${arrival.firstName}`.trim();
  // Portal: opened from the LDAP panel, inside glass cards whose backdrop-filter would contain a `fixed` overlay.
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={busy ? undefined : onClose}>
      <div className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-hero bg-cream-100 dark:bg-[#201e1a] shadow-soft-lg border border-white/50 dark:border-white/10 overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-center justify-between px-6 py-4 border-b border-ink/5 dark:border-white/5">
          <div>
            <h3 className="font-disp text-lg font-bold text-ink dark:text-[#f5f2ea] flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-[#1f7a4d] dark:text-[#5fd39a]" /> <Trans>Attach the arrival</Trans>
            </h3>
            <p className="text-[12px] text-muted dark:text-[#8f897c]">{name} · <span className="font-mono">{arrival.uid}</span>{arrival.categorie ? ` · ${arrival.categorie}` : ''}</p>
          </div>
          <button onClick={onClose} disabled={busy} aria-label={t`Close`}
            className="w-9 h-9 rounded-full flex items-center justify-center text-muted hover:bg-ink/5 dark:text-[#8f897c] dark:hover:bg-white/10 transition-colors"><X className="w-5 h-5" /></button>
        </header>
        <div className="flex-1 min-h-0 overflow-auto px-6 py-5 space-y-4">
          <p className="text-[12.5px] text-muted-light dark:text-[#8f897c]">
            <Trans>The record is created from LDAP and its membership is confirmed by the lab. Arrival date proposed: the creation of the account (none for a pre-created account); membership type proposed by the LDAP category.</Trans>
          </p>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-ink dark:text-[#f5f2ea]"><Trans>Lab</Trans></span>
            <select className="input-soft" value={lab} disabled={busy || labs.length < 2}
              onChange={(e) => { setLab(e.target.value); setDraft((d) => ({ ...d, team: '', unknown: d.unknown.filter((f) => f !== 'team') })); }}>
              {labs.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </label>
          <ArrivalFields draft={draft} onChange={setDraft} fields={fields} teams={teams} disabled={busy} />
          {error && <p className="text-[12px] text-[#b4412c] dark:text-[#ff9b85]">{error}</p>}
        </div>
        <footer className="flex justify-end gap-2 px-6 py-4 border-t border-ink/5 dark:border-white/5">
          <PixelBtn disabled={busy} onClick={onClose}><Trans>Cancel</Trans></PixelBtn>
          <PixelBtn disabled={busy || !completion} onClick={attach} tone="bg-[#1f7a4d] text-white hover:bg-[#186540]">
            <UserCheck className="w-4 h-4" /> <Trans>Attach</Trans>
          </PixelBtn>
        </footer>
      </div>
    </div>,
    document.body,
  );
};
