import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  BellRing,
  Calendar,
  FileText,
  KeyRound,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Settings,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { extractReadableError } from '../lib/http';
import type { WorkspaceView } from '../types/portal';
import { LanguageSwitcher } from './LanguageSwitcher';
import { OfflineIndicator, PWAInstallButton } from './PWAControls';
import { GlobalSearchBar } from './GlobalSearchBar';
import { UserSettingsPanel } from './UserSettingsPanel';

export const WorkspaceShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    memberProfile,
    firebaseUser,
    activeView,
    setActiveView,
    navigateToSearchResult,
    theme,
    toggleTheme,
    pushPermission,
    enablePushAlerts,
    notifications,
    tasks,
    markNotificationRead,
    markAllNotificationsRead,
    pushToast,
    toasts,
    dismissToast,
    logout,
    t,
  } = usePortal();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const unreadCount = firebaseUser
    ? notifications.filter((n) => !n.readBy.includes(firebaseUser.uid)).length
    : 0;
  const activeTaskCount = tasks.filter((item) => item.status !== 'completed').length;

  const navItems: Array<{ id: WorkspaceView; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: t.nav.overview, icon: LayoutDashboard },
    { id: 'tasks', label: t.nav.tasks, icon: ListTodo },
    { id: 'events', label: t.nav.events, icon: Calendar },
    { id: 'analytics', label: t.nav.analytics, icon: BarChart3 },
    { id: 'documents', label: t.nav.documents, icon: FileText },
    { id: 'chat', label: t.nav.chat, icon: MessageSquare },
    { id: 'integrations', label: t.nav.integrations, icon: KeyRound },
    { id: 'team', label: t.nav.team, icon: Users },
  ];

  const handleSelectNav = (view: WorkspaceView) => {
    setActiveView(view);
    setMobileNavOpen(false);
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      {/* Brand Wordmark */}
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <img src="/icon.svg" alt="DOI Digitalmu" className="w-7 h-7 rounded-md shrink-0" />
          <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap truncate">
            {t.brand}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
          aria-label={t.common.close}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectNav(item.id)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#162033] hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-amber-300' : ''}`} />
              <span className="truncate flex-1 text-left">{item.label}</span>
              {item.id === 'tasks' && activeTaskCount > 0 && (
                <span
                  className={`font-mono-tabular text-xs ${
                    active ? 'text-blue-100' : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {activeTaskCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Preferences & Member Card */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5 shrink-0">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void toggleTheme()}
            className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700/80 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162033] transition-colors cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            )}
            <span className="truncate">{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSettingsOpen(true);
              setMobileNavOpen(false);
            }}
            className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700/80 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162033] transition-colors cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
            <span className="truncate">{t.settings.openButton}</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 px-2 py-1.5">
          <div className="flex items-center gap-2.5 min-w-0">
            {memberProfile?.photoURL ? (
              <img
                src={memberProfile.photoURL}
                alt={memberProfile.displayName}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-lg object-cover shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-lg bg-blue-600/15 text-blue-600 dark:text-blue-400 flex items-center justify-center text-xs font-semibold shrink-0">
                {memberProfile?.displayName?.slice(0, 2).toUpperCase() || 'DD'}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                {memberProfile?.displayName}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {memberProfile?.division} · {memberProfile?.role === 'admin' ? 'Lead' : 'Member'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer shrink-0"
            title={t.signOut}
            aria-label={t.signOut}
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  const currentNav = navItems.find((item) => item.id === activeView);

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#090E1A] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[260px] shrink-0 bg-white dark:bg-[#111827] border-r border-slate-200 dark:border-slate-800 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/60" onClick={() => setMobileNavOpen(false)} />
          <aside className="relative w-[260px] max-w-[85vw] bg-white dark:bg-[#111827] border-r border-slate-200 dark:border-slate-800 h-full z-10">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb Left — Actions Right */}
        <header className="h-16 px-4 sm:px-8 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#111827]/95 sticky top-0 z-30 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
              aria-label="Menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-500 dark:text-slate-400 whitespace-nowrap">
                {t.brand}
              </span>
              <span className="hidden sm:inline text-slate-400 dark:text-slate-600" aria-hidden="true">
                /
              </span>
              <span className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
                {currentNav?.label}
              </span>
            </div>
          </div>

          <GlobalSearchBar />

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton />

            {pushPermission === 'granted' ? (
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:bg-slate-100 dark:hover:bg-[#162033] cursor-pointer whitespace-nowrap"
                title={t.settings.title}
              >
                <BellRing className="w-3.5 h-3.5" />
                <span>{t.topbar.pushActive}</span>
              </button>
            ) : (
              pushPermission !== 'unsupported' && (
                <button
                  type="button"
                  onClick={() =>
                    void enablePushAlerts().catch((err) =>
                      pushToast(t.topbar.enablePush, extractReadableError(err), 'error')
                    )
                  }
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162033] cursor-pointer whitespace-nowrap"
                >
                  <BellRing className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
                  <span>{t.topbar.enablePush}</span>
                </button>
              )
            )}

            <LanguageSwitcher />

            {/* Notification Popover Trigger */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162033] cursor-pointer"
                aria-label={t.topbar.notifications}
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-md bg-amber-500 text-slate-950 font-mono-tabular text-[10px] font-bold flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setNotifOpen(false)} />
                  <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xl z-50 overflow-hidden">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                      <span className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {t.topbar.notifications}
                      </span>
                      <div className="flex items-center gap-3">
                        {unreadCount > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              void markAllNotificationsRead().catch((err) =>
                                pushToast(t.topbar.notifications, extractReadableError(err), 'error')
                              )
                            }
                            className="text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            {t.topbar.markAllRead}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            setSettingsOpen(true);
                          }}
                          className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          title={t.settings.title}
                          aria-label={t.settings.title}
                        >
                          <Settings className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
                      {notifications.length === 0 ? (
                        <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                          {t.topbar.noNotifications}
                        </div>
                      ) : (
                        notifications.slice(0, 15).map((n) => {
                          const isRead = firebaseUser ? n.readBy.includes(firebaseUser.uid) : true;
                          return (
                            <button
                              key={n.id}
                              type="button"
                              onClick={() => {
                                void markNotificationRead(n).catch(() => undefined);
                                if (n.targetId) {
                                  navigateToSearchResult({ view: n.targetView, itemId: n.targetId });
                                } else {
                                  setActiveView(n.targetView);
                                }
                                setNotifOpen(false);
                              }}
                              className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer ${
                                !isRead ? 'bg-blue-600/5 dark:bg-blue-500/10' : ''
                              }`}
                            >
                              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                {n.title}
                              </div>
                              <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                                {n.body}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Live Notification Toast Stack */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 space-y-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
          {toasts.map((toast) => {
            const borderClass =
              toast.kind === 'warning'
                ? 'border-amber-500/70 dark:border-amber-500/60'
                : toast.kind === 'error'
                ? 'border-red-500/70 dark:border-red-500/60'
                : toast.kind === 'success'
                ? 'border-emerald-500/60 dark:border-emerald-500/50'
                : 'border-slate-200 dark:border-slate-700';

            return (
              <div
                key={toast.id}
                role={toast.kind === 'warning' || toast.kind === 'error' ? 'alert' : 'status'}
                className={`pointer-events-auto rounded-xl bg-white dark:bg-[#111827] border ${borderClass} shadow-lg p-3.5 flex items-start justify-between gap-3`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {toast.kind === 'warning' && (
                    <AlertTriangle className="w-4 h-4 text-amber-500 dark:text-amber-400 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {toast.title}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                      {toast.body}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
                  aria-label={t.common.close}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <OfflineIndicator />
      <UserSettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
};
