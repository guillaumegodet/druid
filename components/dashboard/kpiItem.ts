// One key figure of the dashboard as plain values, built by kpiItems.ts and the *Kpis.ts modules of the tabs.
// Its own module so that those modules do not import kpiItems.ts, which imports them.

import type { PubFilters } from './publicationFilters';

export interface KpiItem {
  /** Stable key (icon and color of the card). */
  key: string;
  label: string;
  value: string;
  hint?: string;
  /** Filter of the publication list opened by a click on the card. */
  filter?: PubFilters;
}
