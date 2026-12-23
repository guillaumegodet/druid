/**
 * @file listActions.ts
 * @description Actions of the assistant (lib/pageAgent.ts) shared by the lists and the tabs of the screens: sorting a
 * list by one of its columns and opening a tab. They only change the display and can be undone from the banner.
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { flashHighlight, pageAction, type PageAction } from '../pageAgent';
import { keyOfValue } from './values';

export interface SortState<K extends string> {
  key: K;
  direction: 'asc' | 'desc';
}

export interface SortActionOptions<K extends string> {
  name: string;
  label: string;
  /** What is sorted, for the model (English): « the list of the research staff ». */
  what: string;
  /** Sort keys of the screen by name given to the model (`{ name: 'displayName' }`). */
  keys: Record<string, K>;
  current: () => SortState<K> | null;
  set: (sort: SortState<K> | null) => void;
  /** Element outlined after the sort. */
  highlight?: string;
}

/** Sorts a list by one of its columns, ascending by default. */
export function sortAction<K extends string>(o: SortActionOptions<K>): PageAction {
  const names = Object.keys(o.keys) as [string, ...string[]];
  return pageAction({
    name: o.name,
    label: o.label,
    description: `Sorts ${o.what} by ${names.join(', ')}.`,
    kind: 'read',
    params: z.object({ by: z.enum(names), direction: z.enum(['asc', 'desc']).optional() }),
    run: ({ by, direction }) => {
      const before = o.current();
      o.set({ key: o.keys[by], direction: direction ?? 'asc' });
      if (o.highlight) flashHighlight(o.highlight);
      return { output: { sorted_by: by, direction: direction ?? 'asc' }, change: t`list sorted`, undo: () => o.set(before) };
    },
  });
}

/** The sort of a list in the vocabulary of the model, for the context. */
export function describeSort<K extends string>(keys: Record<string, K>, sort: SortState<K> | null) {
  return sort ? { by: keyOfValue(keys, sort.key), direction: sort.direction } : undefined;
}

export interface TabActionOptions<K extends string> {
  name: string;
  label: string;
  /** What the tabs belong to, for the model (English): « the dashboard ». */
  what: string;
  /** Tabs the user can open, with their label in the interface language. */
  tabs: { key: K; label: string }[];
  current: () => K;
  open: (key: K) => void;
  highlight?: string;
}

/** Opens a tab among those shown; null when there is none to open. */
export function tabAction<K extends string>(o: TabActionOptions<K>): PageAction | null {
  if (!o.tabs.length) return null;
  const keys = o.tabs.map((x) => x.key) as [K, ...K[]];
  return pageAction({
    name: o.name,
    label: o.label,
    description: `Opens a tab of ${o.what}. Tabs: ${o.tabs.map((x) => `${x.key} (${x.label})`).join(', ')}.`,
    kind: 'read',
    params: z.object({ tab: z.enum(keys) }),
    run: ({ tab }) => {
      const before = o.current();
      o.open(tab as K);
      if (o.highlight) flashHighlight(o.highlight);
      const label = o.tabs.find((x) => x.key === tab)?.label ?? tab;
      return { output: { tab }, change: t`tab « ${label} » opened`, undo: () => o.open(before) };
    },
  });
}
