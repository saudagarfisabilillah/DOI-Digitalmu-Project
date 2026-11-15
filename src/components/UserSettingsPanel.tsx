import React, { useEffect, useState } from 'react';
import {
  BellOff,
  BellRing,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileText,
  Globe,
  ListTodo,
  MessageSquare,
  Moon,
  RotateCcw,
  Send,
  ShieldAlert,
  Sun,
  X,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { extractReadableError } from '../lib/http';
import type { NotificationEventKey } from '../types/portal';

interface UserSettingsPanelProps {
  open: boolean;
  onClose: () => void;
}

const EVENT_ROWS: Array<{
  key: NotificationEventKey;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'taskAssignments', icon: ListTodo },
  { key: 'deadlineReminders', icon: Clock },
  { key: 'taskReports', icon: ClipboardCheck },
  { key: 'teamEvents', icon: Calendar },
  { key: 'documents', icon: FileText },
  { key: 'chatMessages', icon: MessageSquare },
];

export const UserSettingsPanel: React.FC<UserSettingsPanelProps> = ({ open, onClose }) => {
  const {
    memberProfile,
    privateInfo,
    theme,
    toggleTheme,
    language,
    setLanguage,
    pushPermission,
    pushMasterEnabled,
    notificationPrefs,
    enablePushAlerts,
    setPushMasterEnabled,
    updateNotificationPrefs,
    resetNotificationPrefs,
    sendTestPushNotification,
    pushToast,
    t,
  } = usePortal();

  const [testingPush, setTestingPush] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const s = t.settings;
  const enabledCount = EVENT_ROWS.filter((row) => notificationPrefs[row.key]).length;
  const allEnabled = enabledCount === EVENT_ROWS.length;
  const noneEnabled = enabledCount === 0;

  const runPrefUpdate = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      pushToast(s.title, extractReadableError(err), 'error');
    }
  };

  const handleToggleAll = (enabled: boolean) => {
    void runPrefUpdate(() =>
      updateNotificationPrefs({
        taskAssignments: enabled,
        deadlineReminders: enabled,
        taskReports: enabled,
        teamEvents: enabled,
        documents: enabled,
        chatMessages: enabled,
      })
    );
  };

  const handleTestPush = async () => {
    setTestingPush(true);
    try {
      await sendTestPushNotification();
    } catch (err) {
      pushToast(s.sendTestBtn, extractReadableError(err), 'error');
    } finally {
      setTestingPush(false);
    }
  };

  const renderPermissionState = () => {
    if (pushPermission === 'granted') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>{s.permGranted}</span>
        </span>
      );
    }
    if (pushPermission === 'denied') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400">
          <ShieldAlert className="w-3.5 h-3.5" />
          <span>{s.permDenied}</span>
        </span>
      );
    }
    if (pushPermission === 'unsupported') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
          <BellOff className="w-3.5 h-3.5" />
          <span>{s.permUnsupported}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
        <BellRing className="w-3.5 h-3.5" />
        <span>{s.permDefault}</span>
      </span>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={s.title}>
      <div className="fixed inset-0 bg-black/50" onClick={onClose} />

      <aside className="relative z-10 w-full max-w-lg h-full bg-white dark:bg-[#111827] border-l border-slate-200 dark:border-slate-800 flex flex-col shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              {s.title}
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{s.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Member Identity Summary (Unboxed) */}
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-3 min-w-0">
              {memberProfile?.photoURL ? (
                <img
                  src={memberProfile.photoURL}
                  alt={memberProfile.displayName}
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-lg object-cover bg-slate-200 dark:bg-slate-800 shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-lg bg-blue-600/15 text-blue-600 dark:text-blue-400 flex items-center justify-center text-xs font-semibold shrink-0">
                  {memberProfile?.displayName?.slice(0, 2).toUpperCase() || 'DD'}
                </div>
              )}
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {memberProfile?.displayName}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {memberProfile?.division} · {memberProfile?.jobTitle}
                  {privateInfo?.email ? ` · ${privateInfo.email}` : ''}
                </div>
              </div>
            </div>
          </div>

          {/* Browser Permission & Test Action */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#090E1A] p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                {s.browserStatusLabel}
              </span>
              {renderPermissionState()}
            </div>

            {pushPermission === 'denied' && (
              <p className="text-xs text-red-600 dark:text-red-400">{s.permDeniedHint}</p>
            )}

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {(pushPermission === 'default' || pushPermission === 'denied') && (
                <button
                  type="button"
                  onClick={() => void runPrefUpdate(() => enablePushAlerts())}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                >
                  <BellRing className="w-3.5 h-3.5" />
                  <span>{s.requestPermBtn}</span>
                </button>
              )}

              <button
                type="button"
                disabled={testingPush}
                onClick={() => void handleTestPush()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{s.sendTestBtn}</span>
              </button>
            </div>
          </div>

          {/* Master Push Switch */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {s.masterTitle}
              </div>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{s.masterDesc}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={pushMasterEnabled}
              aria-label={s.masterTitle}
              onClick={() => void runPrefUpdate(() => setPushMasterEnabled(!pushMasterEnabled))}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                pushMasterEnabled
                  ? 'bg-blue-600 dark:bg-blue-500'
                  : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  pushMasterEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Event-Specific Notification Toggles */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                  {s.eventsHeading}
                </h3>
                <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                  · {enabledCount}/{EVENT_ROWS.length} {s.activeSummary}
                </span>
              </div>

              <div className="flex items-center gap-2 text-xs">
                {!allEnabled && (
                  <button
                    type="button"
                    onClick={() => handleToggleAll(true)}
                    className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer"
                  >
                    {s.enableAll}
                  </button>
                )}
                {!noneEnabled && (
                  <button
                    type="button"
                    onClick={() => handleToggleAll(false)}
                    className="text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:underline cursor-pointer"
                  >
                    {s.muteAll}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void runPrefUpdate(() => resetNotificationPrefs())}
                  className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
                  title={s.resetDefault}
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{s.resetDefault}</span>
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
              {EVENT_ROWS.map(({ key, icon: Icon }) => {
                const meta = s.events[key];
                const checked = notificationPrefs[key];
                const dimmed = !pushMasterEnabled;

                return (
                  <div
                    key={key}
                    className={`p-4 flex items-center justify-between gap-4 transition-opacity ${
                      dimmed ? 'opacity-60' : 'opacity-100'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <Icon className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {meta.label}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {meta.desc}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      aria-label={meta.label}
                      onClick={() => void runPrefUpdate(() => updateNotificationPrefs({ [key]: !checked }))}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                        checked
                          ? 'bg-emerald-600 dark:bg-emerald-500'
                          : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                          checked ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Workspace Appearance & Language Preferences */}
          <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              {s.workspaceHeading}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                  {theme === 'dark' ? (
                    <Moon className="w-4 h-4 text-blue-500" />
                  ) : (
                    <Sun className="w-4 h-4 text-amber-500" />
                  )}
                  <span>{s.themeLabel}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void runPrefUpdate(() => toggleTheme())}
                  className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {theme === 'dark' ? 'Dark' : 'Light'}
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                  <Globe className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  <span>{s.languageLabel}</span>
                </div>
                <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-[#090E1A]">
                  <button
                    type="button"
                    onClick={() => void runPrefUpdate(() => setLanguage('id'))}
                    className={`px-2 py-0.5 rounded text-xs font-medium cursor-pointer ${
                      language === 'id'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    ID
                  </button>
                  <button
                    type="button"
                    onClick={() => void runPrefUpdate(() => setLanguage('en'))}
                    className={`px-2 py-0.5 rounded text-xs font-medium cursor-pointer ${
                      language === 'en'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    EN
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-slate-50/60 dark:bg-[#0D1322]">
          <span className="text-xs text-slate-500 dark:text-slate-400">{s.cloudSyncNote}</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium cursor-pointer"
          >
            {t.common.close}
          </button>
        </div>
      </aside>
    </div>
  );
};
