import React, { useEffect, useRef, useState } from 'react';
import { Users, Building2, Layers, UserSearch, Wrench, ChevronDown, BarChart3, Sparkles, FileText, Lock, Menu, X, Compass } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import { ViewState } from '../types';
import { canUseEstablishmentTools, canSeeFollowUp, isSuperAdmin, hasCapability, isLockedByPlan } from '../lib/auth';
import { fmtNumber } from '../lib/format';
import { AccountMenuButton, AccountPanel } from './AccountMenu';
import { versionDetails, versionLabel } from '../lib/buildInfo';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu';
import { cardVariants } from './ui/card';

// 2026 redesign (variant 1A « barre supérieure soft glass »): this component now
// renders the horizontal navigation bar. The `Sidebar` name is kept
// so as not to change the App/MainLayout wiring.
interface SidebarProps {
  currentView: ViewState;
  onChangeView: (view: ViewState) => void;
  isOpen: boolean;
  onClose: () => void;
  isDarkMode: boolean;
  toggleTheme: () => void;
  /** Actions waiting in « Mon suivi » (lib/followUpView.ts badgeCount); null or 0: no badge. */
  followUpBadge?: number | null;
}

interface NavPillProps {
  active: boolean;
  onClick: () => void;
  icon?: React.ReactNode;
  label: string;
  badge?: number | null;
}

/** Count next to a label of the bar (« Mon suivi »); nothing at zero. */
const NavBadge: React.FC<{ n?: number | null }> = ({ n }) => (n
  ? <span className="px-1.5 py-0.5 rounded-full bg-[rgba(231,111,154,.2)] text-destructive text-[11px] font-bold tabular-nums">{fmtNumber(n)}</span>
  : null);

// Pills of the top bar (from 1280 px wide, tighter below 1536 px); the icon is only shown in the
// menu of narrower screens (MenuItem).
const NavPill: React.FC<NavPillProps> = ({ active, onClick, label, badge }) => (
  <button
    onClick={onClick}
    aria-current={active ? 'page' : undefined}
    className={`flex items-center gap-2 px-3 2xl:px-4 py-2 rounded-full font-disp text-sm whitespace-nowrap transition-all ${
      active
        ? 'bg-ink text-white font-semibold dark:bg-accent dark:text-ink'
        : 'text-[#3d3a33] dark:text-[#c9c4b6] font-medium hover:bg-white/70 dark:hover:bg-white/10'
    }`}
  >
    <span>{label}</span>
    <NavBadge n={badge} />
  </button>
);

/** Entry of the menu of narrow screens (< 1280 px): icon + label, full width. */
const MenuItem: React.FC<NavPillProps> = ({ active, onClick, icon, label, badge }) => (
  <button
    onClick={onClick}
    aria-current={active ? 'page' : undefined}
    className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl font-disp text-[15px] text-left transition-colors ${
      active
        ? 'bg-ink text-white font-semibold dark:bg-accent dark:text-ink'
        : 'text-foreground font-medium hover:bg-accent/15'
    }`}
  >
    {icon}
    <span>{label}</span>
    <NavBadge n={badge} />
  </button>
);

interface AlignToolsDropdownProps {
            isUnified: boolean;
  isLdapCandidates: boolean;
  onNavigate: (view: ViewState) => void;
}

/** « Outils d'alignement » dropdown menu (merged IdRef + LDAP entries). */
const AlignToolsDropdown: React.FC<AlignToolsDropdownProps> = ({ isUnified, isLdapCandidates, onNavigate }) => {
  const isActive = isUnified || isLdapCandidates;
  // The current page's item stays inked; the highlighted one (mouse or arrows) takes the accent
  const itemCls = (active: boolean) =>
    `px-4 py-3 font-disp ${active ? 'bg-ink text-white data-highlighted:bg-ink dark:bg-accent dark:text-ink dark:data-highlighted:bg-accent' : ''}`;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={`group flex items-center gap-2 px-4 py-2 rounded-full font-disp text-sm whitespace-nowrap transition-all ${
          isActive
            ? 'bg-ink text-white font-semibold dark:bg-accent dark:text-ink'
            : 'text-[#3d3a33] dark:text-[#c9c4b6] font-medium hover:bg-white/70 dark:hover:bg-white/10'
        }`}
      >
        <span><Trans>Alignment tools</Trans></span>
        <ChevronDown className="w-3.5 h-3.5 transition-transform group-data-popup-open:rotate-180" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56">
        <DropdownMenuItem onClick={() => onNavigate(ViewState.UNIFIED_ALIGN)} className={itemCls(isUnified)} aria-current={isUnified ? 'page' : undefined}>
          <Sparkles className="w-4 h-4" /> <Trans>Identifier alignment</Trans>
        </DropdownMenuItem>
        {/* Instances without a directory (Centrale, Cloudflare): no LDAP alignment. */}
        {hasCapability('HAS_LDAP') && (
          <DropdownMenuItem onClick={() => onNavigate(ViewState.LDAP_ALIGN)} className={itemCls(isLdapCandidates)} aria-current={isLdapCandidates ? 'page' : undefined}>
            <UserSearch className="w-4 h-4" /> <Trans>LDAP alignment</Trans>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export const Sidebar: React.FC<SidebarProps> = ({ currentView, onChangeView, isOpen, onClose, isDarkMode, toggleTheme, followUpBadge }) => {
  const { t } = useLingui();
  const isResearchers = currentView === ViewState.RESEARCHERS_LIST || currentView === ViewState.RESEARCHER_DETAIL;
  const isStructures = currentView === ViewState.STRUCTURES_LIST || currentView === ViewState.STRUCTURE_DETAIL;
  const isGroups = currentView === ViewState.GROUPS_LIST;
  const isDashboard = currentView === ViewState.DASHBOARD;
  const isReports = currentView === ViewState.REPORTS;
  const isUnified = currentView === ViewState.UNIFIED_ALIGN;
  const isLdapCandidates = currentView === ViewState.LDAP_ALIGN;
  const isAdmin = currentView === ViewState.ADMIN;

  // Menu of narrow screens (< 1280 px, where the pill bar no longer fits): closed on a click
  // outside, on Escape and after a navigation.
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => { if (headerRef.current && !headerRef.current.contains(e.target as Node)) setMenuOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [menuOpen]);

  const handleNavClick = (view: ViewState) => {
    onChangeView(view);
    setMenuOpen(false);
    onClose();
  };

  // Entries visible to the current user. Structures: hidden for lab-level rights (director/manager),
  // who only get « Personnel » + « Tableau de bord ». Groups: super admin. Administration is in the
  // « My account » menu (AccountMenu).
  // « Mon suivi » first, for the correspondents of a lab and the institution rights (D1 of the plan).
  const entries: { view: ViewState; active: boolean; label: string; icon: React.ReactNode; badge?: number | null }[] = [
    ...(canSeeFollowUp() ? [{ view: ViewState.FOLLOW_UP, active: currentView === ViewState.FOLLOW_UP, label: t`My follow-up`, icon: <Compass className="w-5 h-5" />, badge: followUpBadge }] : []),
    { view: ViewState.RESEARCHERS_LIST, active: isResearchers, label: t`People`, icon: <Users className="w-5 h-5" /> },
    ...(canUseEstablishmentTools() ? [{ view: ViewState.STRUCTURES_LIST, active: isStructures, label: t`Structures`, icon: <Building2 className="w-5 h-5" /> }] : []),
    ...(isSuperAdmin() ? [{ view: ViewState.GROUPS_LIST, active: isGroups, label: t`Groups`, icon: <Layers className="w-5 h-5" /> }] : []),
    { view: ViewState.DASHBOARD, active: isDashboard, label: t`Dashboard`, icon: <BarChart3 className="w-5 h-5" /> },
    { view: ViewState.REPORTS, active: isReports, label: t`My reports`, icon: isLockedByPlan('reports') ? <Lock className="w-5 h-5" /> : <FileText className="w-5 h-5" /> },
  ];
  // Alignment tools: institution-wide synchronizations (LDAP, IdRef…), not views to restrict per lab —
  // reserved to institution-level rights (admins, central services), see lib/auth.canUseEstablishmentTools.
  const alignTools = canUseEstablishmentTools()
    ? [
      { view: ViewState.UNIFIED_ALIGN, active: isUnified, label: t`Identifier alignment`, icon: <Sparkles className="w-5 h-5" /> },
      // Instances without a directory (Centrale, Cloudflare): no LDAP alignment.
      ...(hasCapability('HAS_LDAP') ? [{ view: ViewState.LDAP_ALIGN, active: isLdapCandidates, label: t`LDAP alignment`, icon: <UserSearch className="w-5 h-5" /> }] : []),
    ]
    : [];
  const roundBtn = 'w-10 h-10 rounded-full bg-white/70 dark:bg-white/10 border border-white/70 dark:border-white/10 flex items-center justify-center text-[#4b473e] dark:text-[#c9c4b6] hover:bg-white dark:hover:bg-white/15 transition-colors';

  return (
    <header ref={headerRef} className="relative z-30 shrink-0 px-4 md:px-7 pt-5 pb-2">
      <div className="flex items-center justify-between gap-3">
        {/* Logo */}
        <div className="flex items-center gap-3 shrink-0">
          <img src="/druid-logo.png" alt={t`Druid logo`} className="w-[38px] h-[38px] object-contain" />
          <div className="leading-none">
            <div className="font-disp font-bold text-[19px] text-foreground tracking-tight">Druid</div>
            {/* Release in use (lib/buildInfo.ts): what a user quotes when reporting a problem. */}
            <div className="mt-0.5 text-[10.5px] font-medium text-muted-foreground tabular-nums" title={versionDetails()}>
              {versionLabel()}
            </div>
          </div>
        </div>

        {/* Pill navigation (wide screens: 1280 px and more, measured on the French labels of a super admin; « Mon suivi » added about 100 px to the 1180 px measured before it) */}
        <nav className="hidden min-[1280px]:flex items-center gap-1 bg-white/70 dark:bg-white/5 backdrop-blur-xl border border-white/70 dark:border-white/10 p-1.5 rounded-full shadow-pixel-sm">
          {entries.map((e) => <NavPill key={e.view} active={e.active} onClick={() => handleNavClick(e.view)} label={e.label} badge={e.badge} />)}
          {alignTools.length > 0 && <AlignToolsDropdown isUnified={isUnified} isLdapCandidates={isLdapCandidates} onNavigate={handleNavClick} />}
        </nav>

        {/* Right area: « My account » menu (wide screens) or the menu button (narrow screens) */}
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="hidden min-[1280px]:block">
            <AccountMenuButton isAdminActive={isAdmin} onOpenAdmin={() => handleNavClick(ViewState.ADMIN)} isDarkMode={isDarkMode} toggleTheme={toggleTheme} />
          </div>

          <button
            onClick={() => setMenuOpen((o) => !o)}
            aria-expanded={menuOpen}
            aria-controls="druid-nav-menu"
            title={menuOpen ? t`Close the menu` : t`Menu`}
            aria-label={menuOpen ? t`Close the menu` : t`Menu`}
            className={`min-[1280px]:hidden ${roundBtn} ${menuOpen ? '!bg-ink !text-white dark:!bg-accent dark:!text-ink' : ''}`}
          >
            {menuOpen ? <X className="w-[18px] h-[18px]" /> : <Menu className="w-[18px] h-[18px]" />}
          </button>
        </div>
      </div>

      {/* Menu of narrow screens: the sections, the alignment tools, then the « My account » section. */}
      {menuOpen && (
        <nav id="druid-nav-menu" className={cardVariants({ variant: 'strong', className: 'min-[1280px]:hidden absolute left-4 right-4 md:left-auto md:right-7 md:w-96 top-full mt-1 max-h-[calc(100vh-6rem)] overflow-auto rounded-3xl shadow-soft-lg p-2 z-50' })}>
          {entries.map((e) => <MenuItem key={e.view} active={e.active} onClick={() => handleNavClick(e.view)} label={e.label} icon={e.icon} badge={e.badge} />)}
          {alignTools.length > 0 && (
            <>
              <div className="flex items-center gap-2 px-4 pt-3 pb-1 text-[11px] font-bold uppercase tracking-[.09em] text-muted-foreground">
                <Wrench className="w-3.5 h-3.5" /> <Trans>Alignment tools</Trans>
              </div>
              {alignTools.map((e) => <MenuItem key={e.view} active={e.active} onClick={() => handleNavClick(e.view)} label={e.label} icon={e.icon} />)}
            </>
          )}
          <div className="mt-2 pt-1 border-t border-ink/5 dark:border-white/10">
            <AccountPanel
              isAdminActive={isAdmin}
              onOpenAdmin={() => handleNavClick(ViewState.ADMIN)}
              isDarkMode={isDarkMode}
              toggleTheme={toggleTheme}
              onDone={() => setMenuOpen(false)}
            />
          </div>
        </nav>
      )}
    </header>
  );
};
