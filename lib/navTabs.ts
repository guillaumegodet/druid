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

/** Tabs of « À traiter » (components/researchers/TodoPage.tsx). */
export type TodoTab = 'taches' | 'conflits' | 'sources' | 'valeurs' | 'fusions';
export const TODO_TABS: readonly TodoTab[] = ['taches', 'conflits', 'sources', 'valeurs', 'fusions'];
