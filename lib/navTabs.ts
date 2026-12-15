// Keys of the tabs that live in the URL (?tab=) and in the help links (lib/helpLinks.ts). They sit in
// lib/ so that lib/helpLinks.ts does not import the components that render the tabs.

/** Leaf views of the « Tableau de bord »; families and labels: components/dashboard/dashboardNav.ts. Also keys of
 * the report catalog (report/reportCatalog.ts) and of the `druid_tabs_hidden` setting of the config.yaml. */
export type DashboardTab =
  | 'overview'
  | 'collaborations'
  | 'impact'
  | 'books'
  | 'teams'
  | 'phd'
  | 'staff'
  | 'researchers'
  | 'network'
  | 'journals'
  | 'apc'
  | 'funders'
  | 'themes'
  | 'sdg'
  | 'benchmark'
  | 'charte'
  | 'list'
  | 'news'
  | 'sources'
  | 'calls';

/** Views of « À traiter » (components/researchers/TodoPage.tsx): three tabs, and the merge log opened by a link. */
export type TodoTab = 'taches' | 'conflits' | 'valeurs' | 'fusions';
export const TODO_TABS: readonly TodoTab[] = ['taches', 'conflits', 'valeurs', 'fusions'];

/** View of a `tab` value of the URL, former values included: `doublons` (tab dropped on 2026-11-28) opens the tasks,
 * `sources` (source conflicts, now in the « Conflicts » tab) the conflicts; null for an unknown value. */
export const todoTabOf = (value: string | null | undefined): TodoTab | null => {
  if (value === 'doublons') return 'taches';
  if (value === 'sources') return 'conflits';
  return (TODO_TABS as readonly string[]).includes(String(value)) ? value as TodoTab : null;
};
