import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { Trans } from '@lingui/react/macro';
import { FOLLOW_UP_CARDS } from '../../lib/followUp';
import type { FollowUpFamily } from '../../lib/followUpFamilies';
import { fmtNumber } from '../../lib/format';

/**
 * « ← Mon suivi · LAB · 4 departures to confirm »: shown above a screen opened from a card of « Mon suivi », with what
 * is left of that card (`remaining`, null when the screen cannot count it).
 */
export const FollowUpBanner: React.FC<{ family: FollowUpFamily; lab: string | null; remaining: number | null; onBack: () => void }> = ({ family, lab, remaining, onBack }) => {
  const card = FOLLOW_UP_CARDS[family];
  const what = remaining === null ? card.title(2) : `${fmtNumber(remaining)} ${card.title(remaining)}`;
  return (
    <div className="mx-4 md:mx-7 mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl bg-accent/15 border border-accent/30 px-4 py-2 text-[13px] text-ink dark:text-[#f5f2ea]">
      <button onClick={onBack} className="inline-flex items-center gap-1.5 font-semibold hover:underline">
        <ArrowLeft className="w-4 h-4" /> <Trans>My follow-up</Trans>
      </button>
      {lab && <><span className="text-muted dark:text-[#8f897c]">·</span><span className="font-semibold">{lab}</span></>}
      <span className="text-muted dark:text-[#8f897c]">·</span>
      <span>{remaining === 0 ? <Trans>nothing left: well done</Trans> : what}</span>
    </div>
  );
};
