// Classes of the sub-tab and view switch buttons of the dashboard (pill, accent when active).

export const subTabClass = (active: boolean): string =>
  `pill px-3 py-1 text-xs transition-colors cursor-pointer ${
    active
      ? 'bg-accent text-ink shadow-nav-active'
      : 'bg-white/50 dark:bg-white/5 text-foreground-secondary hover:bg-white dark:hover:bg-white/10'
  }`;
