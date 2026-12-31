import { useEffect, useState, type ReactNode } from 'react';
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Moon,
  Search,
  Settings,
  ShieldAlert,
  Sun,
  Truck,
  Users,
  Waypoints,
  X,
} from 'lucide-react';
import { BRAND } from '../../data/content';
import type { AlertItem, AuthSessionUser } from '../../lib/dashboardApi';

export type DashboardTab =
  | 'overview'
  | 'tracking'
  | 'vehicles'
  | 'employees'
  | 'geofences'
  | 'alerts'
  | 'settings';

const NAV_ITEMS: Array<{
  id: DashboardTab;
  label: string;
  icon: ReactNode;
  roles: Array<'owner' | 'manager'>;
}> = [
  { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" />, roles: ['owner', 'manager'] },
  { id: 'tracking', label: 'Live Tracking', icon: <MapPin className="h-4 w-4" />, roles: ['owner', 'manager'] },
  { id: 'vehicles', label: 'Vehicles', icon: <Truck className="h-4 w-4" />, roles: ['owner', 'manager'] },
  { id: 'employees', label: 'Employees', icon: <Users className="h-4 w-4" />, roles: ['owner', 'manager'] },
  { id: 'geofences', label: 'Geofences', icon: <Waypoints className="h-4 w-4" />, roles: ['owner', 'manager'] },
  { id: 'alerts', label: 'Alerts', icon: <ShieldAlert className="h-4 w-4" />, roles: ['owner', 'manager'] },
  { id: 'settings', label: 'Settings', icon: <Settings className="h-4 w-4" />, roles: ['owner', 'manager'] },
];

export default function DashboardShell({
  user,
  activeTab,
  onSelectTab,
  globalSearch,
  onGlobalSearchChange,
  notifications,
  onLogout,
  children,
}: {
  user: AuthSessionUser;
  activeTab: DashboardTab;
  onSelectTab: (tab: DashboardTab) => void;
  globalSearch: string;
  onGlobalSearchChange: (val: string) => void;
  notifications: AlertItem[];
  onLogout: () => void;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [isDark, setIsDark] = useState(() =>
    typeof window !== 'undefined' ? document.documentElement.classList.contains('dark') : true
  );

  useEffect(() => {
    const sync = () => setIsDark(document.documentElement.classList.contains('dark'));
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  const toggleTheme = () => {
    const next = !isDark;
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem('theme', next ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
    setIsDark(next);
  };

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const openAlertsCount = notifications.filter((n) => !n.acknowledged).length;

  const renderNavLinks = (isMobile = false) => (
    <nav className="flex flex-1 flex-col gap-1 px-3 py-4" aria-label="Dashboard navigation">
      {visibleNav.map((item) => {
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              onSelectTab(item.id);
              if (isMobile) setMobileOpen(false);
            }}
            title={collapsed && !isMobile ? item.label : undefined}
            className={`group flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
              active
                ? 'bg-sky-600 text-white shadow-xs dark:bg-cyan-500 dark:text-slate-950'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
            } ${collapsed && !isMobile ? 'justify-center px-2' : ''}`}
          >
            <span className="shrink-0">{item.icon}</span>
            {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
            {item.id === 'alerts' && openAlertsCount > 0 && (!collapsed || isMobile) && (
              <span
                className={`ml-auto rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                  active
                    ? 'bg-white/25 text-white dark:bg-slate-950/25 dark:text-slate-950'
                    : 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                }`}
              >
                {openAlertsCount}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden shrink-0 flex-col border-r border-slate-200 bg-white transition-all duration-200 dark:border-slate-800 dark:bg-slate-900 lg:flex ${
          collapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
          {!collapsed && (
            <div className="flex items-center gap-2.5 overflow-hidden">
              <img
                src={BRAND.logo}
                alt="Manatec Mobility"
                className="h-7 w-auto rounded bg-slate-900 p-1 object-contain dark:bg-transparent dark:p-0"
              />
              <span className="truncate text-sm font-bold tracking-tight text-slate-900 dark:text-white">
                Manatec FMS
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        {renderNavLinks(false)}

        <div className="border-t border-slate-200 p-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onLogout}
            className={`flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-rose-50 hover:text-rose-700 dark:text-slate-300 dark:hover:bg-rose-500/15 dark:hover:text-rose-300 ${
              collapsed ? 'justify-center px-2' : ''
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Sign out</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Mobile menu">
          <div className="fixed inset-0 bg-slate-950/50" onClick={() => setMobileOpen(false)} />
          <div className="relative flex w-64 max-w-[82vw] flex-col bg-white shadow-2xl dark:bg-slate-900">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <img
                  src={BRAND.logo}
                  alt="Manatec Mobility"
                  className="h-7 w-auto rounded bg-slate-900 p-1 object-contain dark:bg-transparent dark:p-0"
                />
                <span className="text-sm font-bold text-slate-900 dark:text-white">Manatec FMS</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation drawer"
                className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {renderNavLinks(true)}
            <div className="border-t border-slate-200 p-3 dark:border-slate-800">
              <button
                type="button"
                onClick={onLogout}
                className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-500/15"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="cursor-pointer rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                {user.organisationName}
              </p>
              <p className="text-[11px] font-medium text-slate-500 capitalize dark:text-slate-400">
                {user.role} Workspace
              </p>
            </div>
          </div>

          <div className="hidden max-w-sm flex-1 md:block">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={globalSearch}
                onChange={(e) => onGlobalSearchChange(e.target.value)}
                placeholder="Search vehicles, drivers, geofences..."
                aria-label="Search fleet records"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-xs text-slate-900 outline-none transition focus:border-sky-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-cyan-400"
              />
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="cursor-pointer rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {/* Notification Centre */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setProfileOpen(false);
                }}
                aria-label="Notifications"
                className="relative cursor-pointer rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <Bell className="h-4 w-4" />
                {openAlertsCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-rose-500" />
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 bg-white p-3 shadow-xl dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      Recent Alerts ({openAlertsCount} open)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        onSelectTab('alerts');
                      }}
                      className="cursor-pointer text-[11px] font-semibold text-sky-600 hover:underline dark:text-cyan-400"
                    >
                      View all
                    </button>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                      No recent alerts.
                    </p>
                  ) : (
                    <div className="max-h-64 space-y-2 overflow-y-auto">
                      {notifications.slice(0, 5).map((a) => (
                        <div
                          key={a.id}
                          className="rounded-lg bg-slate-50 p-2.5 text-xs dark:bg-slate-800/70"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {a.registration_number}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              {a.acknowledged ? 'Ack' : 'Open'}
                            </span>
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-slate-600 dark:text-slate-300">
                            {a.message}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Profile Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((v) => !v);
                  setNotifOpen(false);
                }}
                className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-left transition hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-sky-600 text-[11px] font-bold text-white uppercase dark:bg-cyan-500 dark:text-slate-950">
                  {(user.fullName || user.email).slice(0, 1)}
                </div>
                <span className="hidden max-w-[120px] truncate text-xs font-medium text-slate-700 dark:text-slate-200 sm:inline">
                  {user.fullName}
                </span>
              </button>

              {profileOpen && (
                <div className="absolute right-0 mt-2 w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-800 dark:bg-slate-900">
                  <div className="border-b border-slate-100 px-2.5 py-2 dark:border-slate-800">
                    <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                      {user.fullName}
                    </p>
                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {user.email}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onSelectTab('settings');
                    }}
                    className="mt-1 flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Settings className="h-3.5 w-3.5" />
                    <span>Profile &amp; Settings</span>
                  </button>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-500/15"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Sign out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
