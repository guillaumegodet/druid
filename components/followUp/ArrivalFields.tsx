import React from 'react';
import { Trans, useLingui } from '@lingui/react/macro';
import { MEMBERSHIP_TYPES, type MembershipType } from '../../types';
import { MEMBERSHIP_LABELS } from '../../lib/researcherLabels';
import { isAnswered, typedDate, type ArrivalDraft } from '../../lib/followUpActions';
import type { UnknownField } from '../../lib/followUpQuality';
import { Input } from '../ui/input';
import { NativeSelect } from '../ui/native-select';

interface Props {
  draft: ArrivalDraft;
  onChange: (draft: ArrivalDraft) => void;
  /** Fields asked, in order (lib/followUpActions.ts arrivalGapsOf). */
  fields: UnknownField[];
  /** Teams of the lab (empty: no team field). */
  teams: string[];
  disabled?: boolean;
}

/**
 * The values a new arrival asks for (« Mon suivi », docs/domaines/taches-doublons.md): membership type, arrival date
 * (the month since 2020, the year before) and team, each answerable « unknown » (the lab does not know: not asked
 * again). Used by the « new arrival to complete » task and by « Attach » of an LDAP arrival.
 */
export const ArrivalFields: React.FC<Props> = ({ draft, onChange, fields, teams, disabled }) => {
  const { t } = useLingui();
  const unknown = (f: UnknownField) => draft.unknown.includes(f);
  const toggleUnknown = (f: UnknownField) =>
    onChange({ ...draft, unknown: unknown(f) ? draft.unknown.filter((x) => x !== f) : [...draft.unknown, f] });
  const unknownBox = (f: UnknownField) => (
    <label className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground cursor-pointer">
      <input type="checkbox" checked={unknown(f)} onChange={() => toggleUnknown(f)} disabled={disabled} />
      <Trans>Unknown</Trans>
    </label>
  );
  const missing = (f: UnknownField) => !isAnswered(draft, f, teams);
  const row = (f: UnknownField, label: React.ReactNode, input: React.ReactNode, hint?: React.ReactNode) => (
    <div key={f} className="flex flex-col gap-1">
      <span className="text-[12px] font-semibold text-foreground">{label}</span>
      <div className="flex flex-wrap items-center gap-3">{input}{unknownBox(f)}</div>
      {hint && <span className="text-[12px] text-muted-foreground">{hint}</span>}
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      {fields.map((f) => {
        if (f === 'membership_type') {
          return row(f, <Trans>Membership type</Trans>,
            <NativeSelect value={draft.membershipType} disabled={disabled || unknown(f)} aria-invalid={missing(f)}
              onChange={(e) => onChange({ ...draft, membershipType: e.target.value as MembershipType | '' })} className="h-9 w-56">
              <option value="">{t`— Choose —`}</option>
              {MEMBERSHIP_TYPES.map((m) => <option key={m} value={m}>{t(MEMBERSHIP_LABELS[m])}</option>)}
            </NativeSelect>);
        }
        if (f === 'arrival_date') {
          const value = typedDate(draft.arrivalDate);
          return row(f, <Trans>Arrival date</Trans>,
            <Input value={draft.arrivalDate} disabled={disabled || unknown(f)} placeholder={t`YYYY-MM or YYYY-MM-DD`}
              onChange={(e) => onChange({ ...draft, arrivalDate: e.target.value })} className="h-9 w-48" aria-invalid={missing(f)} />,
            !unknown(f) && draft.arrivalDate && missing(f)
              ? (value ? <Trans>The month is needed for an arrival since 2020.</Trans> : <Trans>Not a date.</Trans>)
              : <Trans>The month is enough; the year alone before 2020.</Trans>);
        }
        return row(f, <Trans>Team</Trans>,
          <NativeSelect value={draft.team} disabled={disabled || unknown(f)} aria-invalid={missing(f)}
            onChange={(e) => onChange({ ...draft, team: e.target.value })} className="h-9 w-56">
            <option value="">{t`— Choose —`}</option>
            {teams.map((team) => <option key={team} value={team}>{team}</option>)}
          </NativeSelect>);
      })}
    </div>
  );
};
