// Countries of a publication, shared by the « Pays » sub-tab (countryAggregates.ts) and the filters of the
// publication list (publicationFilters.ts). A leaf module: countryAggregates.ts depends on the KPI modules.

import type { DashboardPublication } from './types';

/** Countries of a publication: `countries` plus the countries of its partner institutions. */
export function publicationCountries(p: DashboardPublication): string[] {
  const out = new Set(p.countries.filter(Boolean));
  for (const o of p.partnerInstitutions) if (o.cc) out.add(o.cc);
  return [...out];
}

/** Is `cc` a country of the publication (the « Pays » filter)? */
export const hasCountry = (p: DashboardPublication, cc: string): boolean =>
  p.countries.includes(cc) || p.partnerInstitutions.some((o) => o.cc === cc);
