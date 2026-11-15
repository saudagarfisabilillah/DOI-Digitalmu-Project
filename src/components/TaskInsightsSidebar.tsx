import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Sparkles, X } from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { extractReadableError, parseApiJson } from '../lib/http';
import type { MemberProfile, ProjectTask } from '../types/portal';

type LoadLevel = 'overloaded' | 'balanced' | 'light';

interface MemberInsight {
  uid: string;
  loadLevel: LoadLevel;
  summary: string;
}

interface TaskInsightsResponse {
  overallSummary: string;
  rebalanceAdvice: string;
  memberInsights: MemberInsight[];
  generatedAt: string;
}

interface MemberWorkloadStat {
  member: MemberProfile;
  todoCount: number;
  inProgressCount: number;
  reviewCount: number;
  completedCount: number;
  activeCount: number;
  urgentOrHighCount: number;
  overdueCount: number;
  blockedCount: number;
  avgProgress: number;
  topPendingTitles: string[];
}

interface TaskInsightsSidebarProps {
  tasks: ProjectTask[];
  members: MemberProfile[];
  todayStr: string;
  activeSearchQuery: string;
  onFilterByMember: (memberName: string) => void;
  onClose: () => void;
}

const INSIGHTS_CACHE_KEY = 'doi_task_insights_cache_v1';
const memoryCache = new Map<string, TaskInsightsResponse>();
const inFlightRequests = new Map<string, Promise<TaskInsightsResponse>>();

function readCache(sig: string): TaskInsightsResponse | null {
  const mem = memoryCache.get(sig);
  if (mem) return mem;
  try {
    const raw = sessionStorage.getItem(INSIGHTS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, TaskInsightsResponse>;
    if (parsed[sig]) {
      memoryCache.set(sig, parsed[sig]);
      return parsed[sig];
    }
  } catch {
    // Ignore storage read error
  }
  return null;
}

function writeCache(sig: string, data: TaskInsightsResponse): void {
  memoryCache.set(sig, data);
  try {
    const raw = sessionStorage.getItem(INSIGHTS_CACHE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, TaskInsightsResponse>) : {};
    const keys = Object.keys(parsed);
    if (keys.length >= 6) {
      delete parsed[keys[0]];
    }
    parsed[sig] = data;
    sessionStorage.setItem(INSIGHTS_CACHE_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore storage quota error
  }
}

function loadLevelColorClass(level: LoadLevel): string {
  switch (level) {
    case 'overloaded':
      return 'text-red-600 dark:text-red-400';
    case 'balanced':
      return 'text-blue-600 dark:text-blue-400';
    default:
      return 'text-emerald-600 dark:text-emerald-400';
  }
}

function loadBarClass(level: LoadLevel): string {
  switch (level) {
    case 'overloaded':
      return 'bg-red-500';
    case 'balanced':
      return 'bg-blue-600';
    default:
      return 'bg-emerald-500';
  }
}

export const TaskInsightsSidebar: React.FC<TaskInsightsSidebarProps> = ({
  tasks,
  members,
  todayStr,
  activeSearchQuery,
  onFilterByMember,
  onClose,
}) => {
  const { language, t } = usePortal();

  const activeMembers = useMemo(
    () => members.filter((m) => m.status === 'active'),
    [members]
  );

  const { memberStats, projectTotals, signature } = useMemo(() => {
    const totals = {
      total: tasks.length,
      todo: 0,
      inProgress: 0,
      review: 0,
      completed: 0,
      blocked: 0,
      overdue: 0,
    };

    tasks.forEach((item) => {
      if (item.status === 'todo') totals.todo += 1;
      else if (item.status === 'in_progress') totals.inProgress += 1;
      else if (item.status === 'review') totals.review += 1;
      else if (item.status === 'completed') totals.completed += 1;
      if (item.hasBlocker && item.status !== 'completed') totals.blocked += 1;
      if (item.status !== 'completed' && item.dueDate < todayStr) totals.overdue += 1;
    });

    const stats: MemberWorkloadStat[] = activeMembers
      .map((member) => {
        const assigned = tasks.filter((item) => item.assigneeUid === member.uid);
        const todoCount = assigned.filter((item) => item.status === 'todo').length;
        const inProgressCount = assigned.filter((item) => item.status === 'in_progress').length;
        const reviewCount = assigned.filter((item) => item.status === 'review').length;
        const completedCount = assigned.filter((item) => item.status === 'completed').length;
        const active = assigned.filter((item) => item.status !== 'completed');
        const urgentOrHighCount = active.filter(
          (item) => item.priority === 'urgent' || item.priority === 'high'
        ).length;
        const overdueCount = active.filter((item) => item.dueDate < todayStr).length;
        const blockedCount = active.filter((item) => item.hasBlocker).length;
        const avgProgress =
          assigned.length > 0
            ? Math.round(assigned.reduce((sum, item) => sum + item.progress, 0) / assigned.length)
            : 0;

        return {
          member,
          todoCount,
          inProgressCount,
          reviewCount,
          completedCount,
          activeCount: active.length,
          urgentOrHighCount,
          overdueCount,
          blockedCount,
          avgProgress,
          topPendingTitles: active.slice(0, 4).map((item) => item.title),
        };
      })
      .sort((a, b) => b.activeCount - a.activeCount || b.overdueCount - a.overdueCount);

    const taskFingerprint = tasks
      .slice(0, 50)
      .map(
        (item) =>
          `${item.id}:${item.status}:${item.priority}:${item.assigneeUid}:${item.hasBlocker ? 1 : 0}:${item.progress}`
      )
      .join(',');
    const memberFingerprint = activeMembers.map((m) => m.uid).join(',');
    const sig = `${language}|${todayStr}|${memberFingerprint}|${taskFingerprint}`;

    return { memberStats: stats, projectTotals: totals, signature: sig };
  }, [tasks, activeMembers, todayStr, language]);

  const [insights, setInsights] = useState<TaskInsightsResponse | null>(() => readCache(signature));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchInsights = useCallback(
    async (forceRefresh = false) => {
      if (memberStats.length === 0) return;

      if (!forceRefresh) {
        const cached = readCache(signature);
        if (cached) {
          if (mountedRef.current) {
            setInsights(cached);
            setError(null);
          }
          return;
        }
      }

      if (mountedRef.current) {
        setLoading(true);
        setError(null);
      }

      try {
        let reqPromise = !forceRefresh ? inFlightRequests.get(signature) : undefined;
        if (!reqPromise) {
          reqPromise = fetch('/api/v1/ai/task-insights', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              language,
              today: todayStr,
              projectTotals,
              members: memberStats.map((s) => ({
                uid: s.member.uid,
                displayName: s.member.displayName,
                division: s.member.division,
                jobTitle: s.member.jobTitle,
                todoCount: s.todoCount,
                inProgressCount: s.inProgressCount,
                reviewCount: s.reviewCount,
                completedCount: s.completedCount,
                activeCount: s.activeCount,
                urgentOrHighCount: s.urgentOrHighCount,
                overdueCount: s.overdueCount,
                blockedCount: s.blockedCount,
                avgProgress: s.avgProgress,
                topPendingTitles: s.topPendingTitles,
              })),
            }),
          }).then(async (res) => {
            const data = await parseApiJson<Partial<TaskInsightsResponse>>(res);
            const clean: TaskInsightsResponse = {
              overallSummary: data.overallSummary || '',
              rebalanceAdvice: data.rebalanceAdvice || '',
              memberInsights: Array.isArray(data.memberInsights) ? data.memberInsights : [],
              generatedAt: data.generatedAt || new Date().toISOString(),
            };
            writeCache(signature, clean);
            return clean;
          });

          inFlightRequests.set(signature, reqPromise);
          void reqPromise.finally(() => {
            if (inFlightRequests.get(signature) === reqPromise) {
              inFlightRequests.delete(signature);
            }
          });
        }

        const result = await reqPromise;
        if (mountedRef.current) {
          setInsights(result);
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(extractReadableError(err, 'Unknown error'));
        }
      } finally {
        if (mountedRef.current) {
          setLoading(false);
        }
      }
    },
    [signature, memberStats, projectTotals, language, todayStr]
  );

  // Automatic workload analysis whenever tasks or team statuses change
  useEffect(() => {
    if (memberStats.length === 0) return;
    const cached = readCache(signature);
    if (cached) {
      setInsights(cached);
      return;
    }
    const timer = window.setTimeout(() => {
      void fetchInsights(false);
    }, 500);
    return () => window.clearTimeout(timer);
  }, [signature, memberStats.length, fetchInsights]);

  const insightByUid = useMemo(() => {
    const map = new Map<string, MemberInsight>();
    insights?.memberInsights.forEach((item) => map.set(item.uid, item));
    return map;
  }, [insights]);

  const maxActiveTasks = Math.max(1, ...memberStats.map((s) => s.activeCount));

  return (
    <aside
      aria-label={t.tasks.insights.title}
      className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden"
    >
      {/* Sidebar Header */}
      <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.tasks.insights.title}
            </h2>
            <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
              {t.tasks.insights.subtitle}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={loading || memberStats.length === 0}
            onClick={() => void fetchInsights(true)}
            title={t.tasks.insights.refresh}
            aria-label={t.tasks.insights.refresh}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-600 dark:text-blue-400' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Live Project Status Quick Strip */}
      <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#090E1A]/60 flex items-center justify-between gap-2 text-[11px] font-mono-tabular text-slate-600 dark:text-slate-400">
        <span>
          {projectTotals.todo + projectTotals.inProgress + projectTotals.review}{' '}
          {t.tasks.insights.activeShort}
        </span>
        <span aria-hidden="true">·</span>
        <span className="text-emerald-600 dark:text-emerald-400">
          {projectTotals.completed} {t.tasks.insights.doneShort}
        </span>
        <span aria-hidden="true">·</span>
        <span className={projectTotals.overdue > 0 ? 'text-red-600 dark:text-red-400 font-medium' : ''}>
          {projectTotals.overdue} {t.tasks.insights.overdueShort}
        </span>
      </div>

      {/* Error Message */}
      {error && (
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-red-50 dark:bg-red-950/20 text-xs text-red-700 dark:text-red-300">
          {t.tasks.insights.errorPrefix}: {error}
        </div>
      )}

      {/* Body */}
      {memberStats.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
          {t.tasks.insights.noMembers}
        </div>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {/* AI Automatic Overall Workload Summary */}
          <div className="p-4 space-y-2.5">
            {loading && !insights ? (
              <div className="space-y-2">
                <div className="h-3 w-36 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
                <div className="h-3.5 w-full rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
                <div className="h-3.5 w-5/6 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
                <div className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                  {t.tasks.insights.analyzing}
                </div>
              </div>
            ) : insights ? (
              <>
                <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                  {insights.overallSummary}
                </p>
                {insights.rebalanceAdvice && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80">
                    <div className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                      {t.tasks.insights.rebalanceHeading}
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {insights.rebalanceAdvice}
                    </p>
                  </div>
                )}
              </>
            ) : null}
          </div>

          {/* Per-Member Live Workload Breakdown */}
          <div>
            <div className="px-4 py-2.5 bg-slate-50/70 dark:bg-[#090E1A]/60 flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                {t.tasks.insights.memberWorkloadHeading}
              </h3>
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                {activeSearchQuery ? (
                  <button
                    type="button"
                    onClick={() => onFilterByMember('')}
                    className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    {t.tasks.insights.clearMemberFilter}
                  </button>
                ) : (
                  t.tasks.insights.filterMemberHint
                )}
              </span>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
              {memberStats.map((stat) => {
                const ai = insightByUid.get(stat.member.uid);
                const fallbackLevel: LoadLevel =
                  stat.activeCount >= 4 || stat.overdueCount > 0 || stat.urgentOrHighCount >= 2
                    ? 'overloaded'
                    : stat.activeCount === 0
                    ? 'light'
                    : 'balanced';
                const level = ai?.loadLevel ?? fallbackLevel;
                const isSelected =
                  activeSearchQuery.trim().toLowerCase() ===
                  stat.member.displayName.trim().toLowerCase();
                const loadPct = Math.round((stat.activeCount / maxActiveTasks) * 100);

                return (
                  <button
                    key={stat.member.uid}
                    type="button"
                    onClick={() =>
                      onFilterByMember(isSelected ? '' : stat.member.displayName)
                    }
                    className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50/80 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {stat.member.displayName}
                      </span>
                      <span className={`text-[11px] font-semibold shrink-0 ${loadLevelColorClass(level)}`}>
                        {t.tasks.insights.loadLevels[level]}
                      </span>
                    </div>

                    <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="truncate">{stat.member.division}</span>
                      <span className="font-mono-tabular shrink-0">
                        {stat.activeCount} {t.tasks.insights.activeShort} · {stat.completedCount}{' '}
                        {t.tasks.insights.doneShort}
                        {stat.blockedCount > 0 && (
                          <span className="text-amber-600 dark:text-amber-400">
                            {' '}
                            · {stat.blockedCount} {t.tasks.insights.blockedShort}
                          </span>
                        )}
                      </span>
                    </div>

                    {/* Active Workload Relative Bar */}
                    <div className="mt-2 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${loadBarClass(level)}`}
                        style={{ width: `${Math.max(stat.activeCount > 0 ? 12 : 0, loadPct)}%` }}
                      />
                    </div>

                    {ai?.summary && (
                      <p className="mt-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                        {ai.summary}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
