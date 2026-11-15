import React, { useEffect, useState } from 'react';
import { Check, Copy, Key, Play, Plus, ShieldAlert, Trash2, Webhook, X } from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { extractReadableError, isSafeHttpUrl } from '../lib/http';

const WEBHOOK_EVENTS = [
  'task.created',
  'task.updated',
  'report.submitted',
  'event.created',
  'document.uploaded',
  'work_log.logged',
];

export const IntegrationsView: React.FC = () => {
  const {
    isAdmin,
    apiKeys,
    webhooks,
    webhookLogs,
    t,
    pushToast,
    createApiKey,
    toggleApiKey,
    deleteApiKey,
    createWebhook,
    toggleWebhook,
    deleteWebhook,
    testWebhookDispatch,
  } = usePortal();

  const [showKeyModal, setShowKeyModal] = useState(false);
  const [keyName, setKeyName] = useState('');
  const [keyScope, setKeyScope] = useState<'read' | 'read_write'>('read');
  const [creatingKey, setCreatingKey] = useState(false);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  const [showHookModal, setShowHookModal] = useState(false);
  const [hookName, setHookName] = useState('');
  const [hookUrl, setHookUrl] = useState('');
  const [hookEvents, setHookEvents] = useState<string[]>(['task.updated', 'report.submitted']);
  const [creatingHook, setCreatingHook] = useState(false);
  const [testingHookId, setTestingHookId] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowKeyModal(false);
        setShowHookModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (!isAdmin) {
    return (
      <div className="space-y-4">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          {t.integrations.title}
        </h1>
        <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-8 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <p className="text-sm text-slate-600 dark:text-slate-300">{t.integrations.adminOnlyNotice}</p>
        </div>
      </div>
    );
  }

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (keyName.trim().length < 2 || creatingKey) return;
    setCreatingKey(true);
    try {
      const raw = await createApiKey({ name: keyName, scope: keyScope });
      setRevealedKey(raw);
      setKeyName('');
      setShowKeyModal(false);
    } catch (err) {
      pushToast(t.integrations.createKey, extractReadableError(err), 'error');
    } finally {
      setCreatingKey(false);
    }
  };

  const handleCopyKey = async () => {
    if (!revealedKey) return;
    try {
      await navigator.clipboard.writeText(revealedKey);
      setCopiedKey(true);
      window.setTimeout(() => setCopiedKey(false), 2000);
    } catch (err) {
      pushToast(t.integrations.copy, extractReadableError(err), 'error');
    }
  };

  const handleCreateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hookName.trim().length < 2 || hookEvents.length === 0 || creatingHook) return;
    if (!isSafeHttpUrl(hookUrl)) {
      pushToast(
        t.integrations.createWebhook,
        'URL target harus berupa tautan http:// atau https:// yang valid.',
        'error'
      );
      return;
    }
    setCreatingHook(true);
    try {
      await createWebhook({
        name: hookName,
        targetUrl: hookUrl.trim(),
        events: hookEvents,
      });
      setHookName('');
      setHookUrl('');
      setShowHookModal(false);
    } catch (err) {
      pushToast(t.integrations.createWebhook, extractReadableError(err), 'error');
    } finally {
      setCreatingHook(false);
    }
  };

  const toggleEventSubscription = (evt: string) => {
    setHookEvents((prev) =>
      prev.includes(evt) ? prev.filter((item) => item !== evt) : [...prev, evt]
    );
  };

  const handleTestHook = async (hook: (typeof webhooks)[number]) => {
    setTestingHookId(hook.id);
    try {
      await testWebhookDispatch(hook);
    } catch (err) {
      pushToast(t.integrations.testWebhook, extractReadableError(err), 'error');
    } finally {
      setTestingHookId(null);
    }
  };

  const handleSafeAction = async (label: string, action: () => Promise<void>) => {
    try {
      await action();
    } catch (err) {
      pushToast(label, extractReadableError(err), 'error');
    }
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          {t.integrations.title}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{t.integrations.subtitle}</p>
      </div>

      {/* One-time Raw API Key Reveal Banner */}
      {revealedKey && (
        <div className="rounded-xl border border-emerald-300 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/30 p-4 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
              {t.integrations.newKeyBanner}
            </span>
            <button
              type="button"
              onClick={() => setRevealedKey(null)}
              className="text-emerald-700 dark:text-emerald-400 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-1 px-3 py-2 rounded-lg bg-white dark:bg-[#090E1A] border border-emerald-200 dark:border-emerald-900 font-mono-tabular text-xs text-slate-900 dark:text-slate-100 break-all">
              {revealedKey}
            </code>
            <button
              type="button"
              onClick={() => void handleCopyKey()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium shrink-0 cursor-pointer"
            >
              {copiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedKey ? t.integrations.copied : t.integrations.copy}</span>
            </button>
          </div>
        </div>
      )}

      {/* REST API Keys Section */}
      <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Key className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.integrations.apiKeysTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setShowKeyModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t.integrations.createKey}</span>
          </button>
        </div>

        {apiKeys.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            {t.integrations.noKeys}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {apiKeys.map((k) => (
              <div
                key={k.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{k.name}</div>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono-tabular">{k.keyPrefix}••••••</span>
                    <span aria-hidden="true">·</span>
                    <span>{k.scope === 'read_write' ? t.integrations.scopeReadWrite : t.integrations.scopeRead}</span>
                    <span aria-hidden="true">·</span>
                    <span className={k.active ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}>
                      {k.active ? t.team.statusActive : t.integrations.revoke}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSafeAction(t.integrations.apiKeysTitle, () => toggleApiKey(k))}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {k.active ? t.integrations.revoke : t.integrations.activate}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSafeAction(t.integrations.delete, () => deleteApiKey(k.id))}
                    className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                    aria-label={t.integrations.delete}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Outgoing Webhooks Section */}
      <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Webhook className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.integrations.webhooksTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setShowHookModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t.integrations.createWebhook}</span>
          </button>
        </div>

        {webhooks.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            {t.integrations.noWebhooks}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {webhooks.map((hook) => (
              <div
                key={hook.id}
                className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{hook.name}</div>
                  <div className="mt-0.5 text-xs font-mono-tabular text-slate-500 dark:text-slate-400 truncate">
                    {hook.targetUrl}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    <span>{hook.events.join(', ')}</span>
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono-tabular">{hook.secretPreview}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={testingHookId === hook.id}
                    onClick={() => void handleTestHook(hook)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-900 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30 text-xs font-medium cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{testingHookId === hook.id ? t.integrations.testing : t.integrations.testWebhook}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSafeAction(t.integrations.webhooksTitle, () => toggleWebhook(hook))}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {hook.active ? t.integrations.revoke : t.integrations.activate}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSafeAction(t.integrations.delete, () => deleteWebhook(hook.id))}
                    className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                    aria-label={t.integrations.delete}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Delivery Logs + REST Endpoint Reference */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.integrations.deliveryLogs}
            </h2>
          </div>
          {webhookLogs.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              {t.integrations.noLogs}
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-72 overflow-y-auto">
              {webhookLogs.map((log) => (
                <div key={log.id} className="px-5 py-3 text-xs flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {log.webhookName} · {log.event}
                    </div>
                    <div className="mt-0.5 text-slate-500 dark:text-slate-400 truncate">
                      {log.responseSnippet}
                    </div>
                  </div>
                  <div className="font-mono-tabular shrink-0 text-right">
                    <span className={log.success ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
                      HTTP {log.statusCode}
                    </span>
                    <div className="text-slate-400">{log.latencyMs}ms</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t.integrations.apiDocsTitle}
          </h2>
          <div className="mt-3 space-y-2 font-mono-tabular text-xs text-slate-600 dark:text-slate-300">
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#090E1A] border border-slate-200 dark:border-slate-800">
              GET {origin}/api/v1/tasks
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#090E1A] border border-slate-200 dark:border-slate-800">
              POST {origin}/api/v1/tasks
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#090E1A] border border-slate-200 dark:border-slate-800">
              GET {origin}/api/v1/events
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#090E1A] border border-slate-200 dark:border-slate-800">
              GET {origin}/api/v1/documents
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#090E1A] border border-slate-200 dark:border-slate-800">
              GET {origin}/api/v1/analytics
            </div>
            <p className="pt-1 text-slate-500 dark:text-slate-400 font-sans">
              Header: <code className="font-mono-tabular">X-API-Key: doi_live_...</code>
            </p>
          </div>
        </section>
      </div>

      {/* Create API Key Modal */}
      {showKeyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleCreateKey}
            className="w-full max-w-md rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold">{t.integrations.createKey}</h3>
              <button type="button" onClick={() => setShowKeyModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1">{t.integrations.keyName}</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  placeholder="n8n Automation / GitHub Actions"
                  value={keyName}
                  onChange={(e) => setKeyName(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t.integrations.keyScope}</label>
                <select
                  value={keyScope}
                  onChange={(e) => setKeyScope(e.target.value as 'read' | 'read_write')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                >
                  <option value="read">{t.integrations.scopeRead}</option>
                  <option value="read_write">{t.integrations.scopeReadWrite}</option>
                </select>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowKeyModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={creatingKey}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium cursor-pointer"
              >
                {t.integrations.createKey}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Webhook Modal */}
      {showHookModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleCreateWebhook}
            className="w-full max-w-md rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold">{t.integrations.createWebhook}</h3>
              <button type="button" onClick={() => setShowHookModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1">{t.integrations.webhookName}</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  placeholder="Discord Sprint Relay"
                  value={hookName}
                  onChange={(e) => setHookName(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t.integrations.targetUrl}</label>
                <input
                  type="url"
                  required
                  placeholder={`${origin}/api/v1/webhooks/echo-receiver`}
                  value={hookUrl}
                  onChange={(e) => setHookUrl(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-2">{t.integrations.subscribedEvents}</label>
                <div className="space-y-1.5">
                  {WEBHOOK_EVENTS.map((evt) => (
                    <label key={evt} className="flex items-center gap-2 text-xs font-mono-tabular cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hookEvents.includes(evt)}
                        onChange={() => toggleEventSubscription(evt)}
                        className="accent-blue-600"
                      />
                      <span>{evt}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowHookModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={creatingHook || hookEvents.length === 0}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium cursor-pointer"
              >
                {t.integrations.createWebhook}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
