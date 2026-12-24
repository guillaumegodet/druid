/**
 * @file dashboardControls.ts
 * @description What the open dashboard tab offers beyond the tabs themselves: its sub-tabs and display options, its
 * charts and its tables. Each mounted part declares them (useDashboardControls), so that the assistant
 * (dashboardAgent.ts) can list them, change an option or export a chart without knowing every tab. Kept free of any
 * dependency on the assistant: EChartCard also runs in public embeds.
 */
import { useEffect, useRef } from 'react';
import { t } from '@lingui/core/macro';
import type { ChartParams } from './chartMeta';
import type { PubFilters } from './publicationFilters';

/** Image formats and the data table of a chart (« Download » menu of EChartCard). */
export type ChartFormat = 'png' | 'svg' | 'pdf' | 'csv';

/** A choice of the tab (sub-tab, sort, checkbox…), or a free text field when `choices` is null. */
export interface OptionControl {
  kind: 'option';
  id: string;
  label: string;
  value: string;
  choices: { key: string; label: string }[] | null;
  /** Several choices at once: `value` and the argument of `set` are keys joined by « | ». */
  multiple?: boolean;
  set: (key: string) => void;
}

/** What a chart keeps of its tab in a report (ChartState of EChartCard). */
export interface ReportState {
  params?: ChartParams;
  filters?: PubFilters;
}

export interface ChartControl {
  kind: 'chart';
  id: string;
  title: string;
  /** Downloads the chart; number of rows for a data table. Rejects when the export fails. */
  exportAs: (format: ChartFormat) => Promise<number | undefined>;
  /** Public address of the chart alone, when it can be shared. */
  shareUrl: string | null;
  /** Parameters and filters the chart takes along to a report, null when it cannot join one. */
  reportState: ReportState | null;
}

export interface TableControl {
  kind: 'table';
  id: string;
  title: string;
  rows: number;
  exportCsv: () => void;
}

export type DashboardControl = OptionControl | ChartControl | TableControl;
type Declared = DashboardControl | false | null | undefined;

/** Choice among values: sub-tabs, segmented buttons, selects. */
export function choiceOption<T extends string | number>(
  id: string, label: string, value: T, choices: readonly { key: T; label: string }[], set: (value: T) => void,
): OptionControl {
  return {
    kind: 'option', id, label, value: String(value),
    choices: choices.map((c) => ({ key: String(c.key), label: c.label })),
    set: (key) => { const found = choices.find((c) => String(c.key) === key); if (found) set(found.key); },
  };
}

/** Checkbox. */
export function toggleOption(id: string, label: string, value: boolean, set: (value: boolean) => void): OptionControl {
  return {
    kind: 'option', id, label, value: value ? 'yes' : 'no',
    choices: [{ key: 'yes', label: t`yes` }, { key: 'no', label: t`no` }],
    set: (key) => set(key === 'yes'),
  };
}

/** Several choices at once: chips, checkboxes of one group. */
export function multiOption<T extends string>(
  id: string, label: string, values: readonly T[], choices: readonly { key: T; label: string }[], set: (values: T[]) => void,
): OptionControl {
  return {
    kind: 'option', id, label, value: values.join('|'), choices: [...choices], multiple: true,
    set: (keys) => {
      const wanted = keys ? keys.split('|') : [];
      set(wanted.map((k) => choices.find((c) => c.key === k)?.key).filter((k): k is T => k !== undefined));
    },
  };
}

/** Slider: every step is a choice. */
export function rangeOption(
  id: string, label: string, value: number, { min, max, step }: { min: number; max: number; step: number }, set: (value: number) => void,
): OptionControl {
  const steps = Array.from({ length: Math.floor((max - min) / step) + 1 }, (_, i) => min + i * step);
  return choiceOption(id, label, value, steps.map((n) => ({ key: n, label: String(n) })), set);
}

/** Search field. */
export function textOption(id: string, label: string, value: string, set: (value: string) => void): OptionControl {
  return { kind: 'option', id, label, value, choices: null, set };
}

export function tableControl(id: string, title: string, rows: number, exportCsv: () => void): TableControl {
  return { kind: 'table', id, title, rows, exportCsv };
}

const parts = new Set<() => Declared[]>();

/** Adds a part; returns the function that removes it. */
export function registerDashboardControls(read: () => Declared[]): () => void {
  parts.add(read);
  return () => { parts.delete(read); };
}

/** Declares the controls of a mounted part; `declare` is only called when the assistant reads them. */
export function useDashboardControls(declare: () => Declared[]): void {
  const ref = useRef(declare);
  ref.current = declare;
  useEffect(() => registerDashboardControls(() => ref.current()), []);
}

/** Controls of every mounted part (the same chart may be mounted twice: the first one is kept). */
export function readDashboardControls(): DashboardControl[] {
  const seen = new Set<string>();
  return [...parts].flatMap((read) => read()).filter((c): c is DashboardControl => {
    if (!c || seen.has(`${c.kind}:${c.id}`)) return false;
    seen.add(`${c.kind}:${c.id}`);
    return true;
  });
}
