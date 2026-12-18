import React, { useMemo, useRef } from 'react';
import { ChevronDown } from 'lucide-react';
import { useLingui } from '@lingui/react/macro';
import { byCountryName, searchCountryOptions, type CountryOption } from './countryAggregates';
import type { CountryName } from './types';
import { fmtNumber } from '../../lib/format';
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxTrigger } from '../ui/combobox';
import { fieldClass } from '../ui/fieldStyles';
import { cn } from '../../lib/utils';

/**
 * Partner country selector of the « Pays » sub-tab: the countries in alphabetical order, with a
 * search field (accents ignored, French or English name) — a plain <select> sorted by volume made
 * the 150-odd countries hard to browse. Drawn by the shared Combobox (keyboard, focus, portal).
 */
export const CountryPicker: React.FC<{
  options: CountryOption[];
  value: string;
  /** Label of the current country when it is not among the options (no co-publication over the period). */
  valueLabel?: string;
  /** Shown while no country is chosen (`value` empty). */
  placeholder?: string;
  disabled?: boolean;
  countryNames: Record<string, CountryName>;
  onChange: (cc: string) => void;
}> = ({ options, value, valueLabel, placeholder, disabled, countryNames, onChange }) => {
  const { t, i18n } = useLingui();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const sorted = useMemo(() => byCountryName(options, i18n.locale), [options, i18n.locale]);
  const byCc = useMemo(() => new Map(sorted.map((o) => [o.cc, o])), [sorted]);
  const codes = useMemo(() => sorted.map((o) => o.cc), [sorted]);
  const current = byCc.get(value);

  return (
    <Combobox
      items={codes}
      value={current ? value : null}
      onValueChange={(cc: string | null) => { if (cc) onChange(cc); }}
      itemToStringLabel={(cc: string) => byCc.get(cc)?.label ?? cc}
      // French or English name, or the ISO code, accents ignored (countryAggregates.searchCountryOptions)
      filter={(cc: string, query: string) => {
        const o = byCc.get(cc);
        return !!o && searchCountryOptions([o], query, countryNames).length > 0;
      }}
      disabled={disabled}
    >
      <ComboboxTrigger ref={triggerRef} className={cn(fieldClass, 'w-auto py-1.5 pl-3 pr-2 text-sm cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-default')}>
        {current ? `${current.label} (${fmtNumber(current.count)})` : value ? `${valueLabel ?? value} (0)` : placeholder}
        <ChevronDown className="w-4 h-4 opacity-60" />
      </ComboboxTrigger>
      <ComboboxContent anchor={triggerRef}>
        <ComboboxInput placeholder={t`Search for a country…`} aria-label={t`Search for a country`} />
        <ComboboxEmpty>{t`No partner country matches.`}</ComboboxEmpty>
        <ComboboxList>
          {(cc: string) => {
            const o = byCc.get(cc)!;
            return (
              <ComboboxItem key={cc} value={cc} className="font-normal text-sm">
                <span className="flex-1">{o.label}</span>
                <span className="text-xs text-muted-foreground shrink-0">{fmtNumber(o.count)}</span>
              </ComboboxItem>
            );
          }}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
};
