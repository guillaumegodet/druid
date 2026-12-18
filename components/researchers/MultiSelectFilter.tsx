import React, { useMemo, useRef } from 'react';
import { ChevronDown } from 'lucide-react';
import { useLingui } from '@lingui/react/macro';
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxTrigger } from '../ui/combobox';

interface MultiSelectFilterProps {
  label: string;
  /** `hint`: tooltip of the option; `offReference`: value outside the reference, shown in italics (lib/offReference.ts). */
  options: { value: string; label: string; hint?: string; offReference?: boolean }[];
  selected: string[];
  onChange: (values: string[]) => void;
  /** Tooltip of the pill (e.g. what the filter applies to). */
  title?: string;
}

/** Below this many options the search field is not shown (it stays the keyboard target). */
const SEARCH_FROM = 8;

/** Multiple-choice filter as a compact dropdown pill: the label alone when empty, « Label · value » once
 * something is selected. The panel lists the options with a search field (case and accents ignored). */
export const MultiSelectFilter: React.FC<MultiSelectFilterProps> = ({ label, options, selected, onChange, title }) => {
  const { t } = useLingui();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const byValue = useMemo(() => new Map(options.map((o) => [o.value, o])), [options]);
  const values = useMemo(() => options.map((o) => o.value), [options]);
  const labelOf = (v: string) => byValue.get(v)?.label ?? v;

  const active = selected.length > 0;
  const valueLabel = selected.length === 1 ? labelOf(selected[0]) : t`${selected.length} selected`;

  return (
    <Combobox
      multiple
      items={values}
      value={selected}
      onValueChange={(next: string[]) => onChange(next)}
      itemToStringLabel={labelOf}
    >
      <ComboboxTrigger
        ref={triggerRef}
        title={title}
        className={`group inline-flex items-center gap-1.5 h-8 px-3 rounded-full font-disp font-semibold text-[12.5px] transition-colors ${
          active
            ? 'bg-accent border border-accent-strong text-ink'
            : 'bg-white/75 dark:bg-white/10 border border-white/80 dark:border-white/15 text-foreground hover:bg-white dark:hover:bg-white/15'
        }`}
      >
        <span className={active ? 'text-ink/60' : ''}>{label}</span>
        {active && <span className="truncate max-w-[140px]">· {valueLabel}</span>}
        <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform group-data-popup-open:rotate-180 ${active ? 'text-ink/60' : 'text-muted-foreground'}`} />
      </ComboboxTrigger>
      <ComboboxContent anchor={triggerRef} className="w-auto min-w-[220px] max-w-[340px]">
        <ComboboxInput
          placeholder={t`Search…`}
          aria-label={t`Search in ${label}`}
          className={options.length < SEARCH_FROM ? 'sr-only' : ''}
        />
        <ComboboxEmpty>{t`No result.`}</ComboboxEmpty>
        <ComboboxList>
          {(v: string) => {
            const opt = byValue.get(v);
            return (
              <ComboboxItem key={v} value={v} title={opt?.hint}>
                <span className={`truncate ${opt?.offReference ? 'italic font-medium text-muted-foreground' : ''}`}>{labelOf(v)}</span>
              </ComboboxItem>
            );
          }}
        </ComboboxList>
        {active && (
          <button
            type="button"
            onClick={() => onChange([])}
            className="shrink-0 pt-2 pb-1 px-3 border-t border-ink/5 dark:border-white/5 text-left text-[12px] font-semibold text-muted-foreground hover:text-foreground"
          >
            {t`Clear selection`}
          </button>
        )}
      </ComboboxContent>
    </Combobox>
  );
};
