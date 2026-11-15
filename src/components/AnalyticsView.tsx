import React, { useMemo, useState } from 'react';
import { Calendar, Download, FileDown } from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { getLocalDateStr, getLocalMonthStr } from '../lib/dateUtils';
import { extractReadableError } from '../lib/http';
import type { Division, ProjectTask } from '../types/portal';
import { FocusHoursPanel } from './FocusHoursPanel';

const DIVISIONS: Division[] = ['Engineering', 'Design', 'Product', 'Marketing', 'Operations'];

function getTaskMonthKey(task: ProjectTask): string {
  if (task.dueDate && task.dueDate.length >= 7) {
    return task.dueDate.slice(0, 7);
  }
  const createdMs = task.createdAt?.toMillis?.();
  if (typeof createdMs === 'number') {
    return getLocalMonthStr(new Date(createdMs));
  }
  return getLocalMonthStr();
}

function formatMonthLabel(monthKey: string, lang: 'id' | 'en'): string {
  const parts = monthKey.split('-').map(Number);
  if (parts.length !== 2 || parts.some(Number.isNaN)) return monthKey;
  const date = new Date(parts[0], parts[1] - 1, 1);
  return new Intl.DateTimeFormat(lang === 'id' ? 'id-ID' : 'en-US', {
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export const AnalyticsView: React.FC = () => {
  const { members, tasks, language, pushToast, t } = usePortal();
  const [divisionFilter, setDivisionFilter] = useState<'all' | Division>('all');
  const [periodFilter, setPeriodFilter] = useState<'all' | string>('all');
  const [exportingPdf, setExportingPdf] = useState(false);

  const currentMonthKey = getLocalMonthStr();

  const availableMonths = useMemo(() => {
    const set = new Set<string>([currentMonthKey]);
    tasks.forEach((item) => {
      const m = getTaskMonthKey(item);
      if (/^\d{4}-\d{2}$/.test(m)) set.add(m);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [tasks, currentMonthKey]);

  const periodTasks = useMemo(() => {
    if (periodFilter === 'all') return tasks;
    return tasks.filter((item) => {
      const dueMonth = item.dueDate ? item.dueDate.slice(0, 7) : '';
      const createdMs = item.createdAt?.toMillis?.();
      const createdMonth = typeof createdMs === 'number' ? getLocalMonthStr(new Date(createdMs)) : '';
      return dueMonth === periodFilter || createdMonth === periodFilter;
    });
  }, [tasks, periodFilter]);

  const filteredTasks = useMemo(() => {
    if (divisionFilter === 'all') return periodTasks;
    return periodTasks.filter((item) => item.category === divisionFilter);
  }, [periodTasks, divisionFilter]);

  const filteredMembers = useMemo(() => {
    if (divisionFilter === 'all') return members;
    return members.filter((m) => m.division === divisionFilter);
  }, [members, divisionFilter]);

  const statusCounts = useMemo(() => {
    const counts = { todo: 0, in_progress: 0, review: 0, completed: 0 };
    filteredTasks.forEach((item) => {
      counts[item.status] += 1;
    });
    return counts;
  }, [filteredTasks]);

  const totalTasks = filteredTasks.length;
  const completionRate = totalTasks > 0 ? Math.round((statusCounts.completed / totalTasks) * 100) : 0;
  const today = getLocalDateStr();
  const onTimeEligible = filteredTasks.filter((item) => item.status === 'completed' || item.dueDate >= today).length;
  const onTimeRate = totalTasks > 0 ? Math.round((onTimeEligible / totalTasks) * 100) : 100;
  const reportedTasks = filteredTasks.filter((item) => item.latestReportSummary.length > 0).length;
  const activeCount = totalTasks - statusCounts.completed;
  const overdueCount = filteredTasks.filter((item) => item.status !== 'completed' && item.dueDate < today).length;

  const divisionStats = useMemo(() => {
    return DIVISIONS.map((div) => {
      const divTasks = periodTasks.filter((item) => item.category === div);
      const done = divTasks.filter((item) => item.status === 'completed').length;
      const avg =
        divTasks.length > 0
          ? Math.round(divTasks.reduce((sum, item) => sum + item.progress, 0) / divTasks.length)
          : 0;
      return { division: div, total: divTasks.length, done, avg };
    });
  }, [periodTasks]);

  const memberMetrics = useMemo(() => {
    return filteredMembers.map((m) => {
      const assigned = periodTasks.filter((item) => item.assigneeUid === m.uid);
      const completed = assigned.filter((item) => item.status === 'completed').length;
      const avgProg =
        assigned.length > 0
          ? Math.round(assigned.reduce((sum, item) => sum + item.progress, 0) / assigned.length)
          : 0;
      const reported = assigned.filter((item) => item.latestReportSummary.length > 0).length;
      const onTime =
        assigned.length > 0
          ? Math.round(
              (assigned.filter((item) => item.status === 'completed' || item.dueDate >= today).length /
                assigned.length) *
                100
            )
          : 100;

      return {
        member: m,
        assignedCount: assigned.length,
        completedCount: completed,
        avgProgress: avgProg,
        reportsCount: reported,
        onTimeRate: onTime,
      };
    });
  }, [filteredMembers, periodTasks, today]);

  const maxDivTasks = Math.max(1, ...divisionStats.map((d) => d.total));

  const buildExportPayload = () => ({
    language,
    t,
    periodLabel:
      periodFilter === 'all'
        ? t.analytics.allPeriods
        : formatMonthLabel(periodFilter, language),
    periodSlug: periodFilter === 'all' ? today : periodFilter,
    divisionLabel: divisionFilter === 'all' ? t.analytics.filterAllDivisions : divisionFilter,
    generatedAtDisplay: new Date().toLocaleString(language === 'id' ? 'id-ID' : 'en-US'),
    kpis: {
      totalTasks,
      completionRate,
      onTimeRate,
      reportedTasks,
      activeCount,
      overdueCount,
    },
    statusCounts,
    divisionStats:
      divisionFilter === 'all'
        ? divisionStats
        : divisionStats.filter((d) => d.division === divisionFilter),
    memberMetrics,
  });

  const handleExportCsv = async () => {
    try {
      const { exportPerformanceCsv } = await import('../lib/analyticsExport');
      exportPerformanceCsv(buildExportPayload());
      pushToast(t.analytics.exportSuccessTitle, t.analytics.exportSuccessCsv, 'success');
    } catch (err) {
      pushToast(t.analytics.exportCsv, extractReadableError(err), 'error');
    }
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      const { exportPerformancePdf } = await import('../lib/analyticsExport');
      exportPerformancePdf(buildExportPayload());
      pushToast(t.analytics.exportSuccessTitle, t.analytics.exportSuccessPdf, 'success');
    } catch (err) {
      pushToast(t.analytics.exportPdf, extractReadableError(err), 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {t.analytics.title}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{t.analytics.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start xl:self-auto">
          {/* Monthly Period Filter */}
          <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
            <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              aria-label={t.analytics.periodLabel}
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value)}
              className="bg-transparent text-sm text-slate-900 dark:text-slate-100 focus:outline-none cursor-pointer"
            >
              <option value="all" className="bg-white dark:bg-[#111827]">{t.analytics.allPeriods}</option>
              {availableMonths.map((monthKey) => (
                <option key={monthKey} value={monthKey} className="bg-white dark:bg-[#111827]">
                  {formatMonthLabel(monthKey, language)}
                  {monthKey === currentMonthKey ? ` (${t.analytics.currentMonth})` : ''}
                </option>
              ))}
            </select>
          </div>

          <select
            aria-label={t.analytics.divisionCol}
            value={divisionFilter}
            onChange={(e) => setDivisionFilter(e.target.value as 'all' | Division)}
            className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-sm text-slate-900 dark:text-slate-100 cursor-pointer"
          >
            <option value="all">{t.analytics.filterAllDivisions}</option>
            {DIVISIONS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={memberMetrics.length === 0 && totalTasks === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800/70 disabled:opacity-50 text-sm font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>{t.analytics.exportCsv}</span>
          </button>

          <button
            type="button"
            onClick={handleExportPdf}
            disabled={exportingPdf || (memberMetrics.length === 0 && totalTasks === 0)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-sm font-medium text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileDown className="w-4 h-4" />
            <span>{exportingPdf ? t.analytics.exportingPdf : t.analytics.exportPdf}</span>
          </button>
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: t.analytics.completionRate, value: `${completionRate}%`, sub: null as string | null, warn: false },
          { label: t.analytics.onTimeRate, value: `${onTimeRate}%`, sub: null as string | null, warn: false },
          { label: t.analytics.totalReports, value: String(reportedTasks), sub: null as string | null, warn: false },
          {
            label: t.analytics.activeWorkload,
            value: String(activeCount),
            sub: `${overdueCount} ${t.analytics.overdueTasks.toLowerCase()}`,
            warn: overdueCount > 0,
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5"
          >
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{kpi.label}</div>
            <div className="mt-2 font-mono-tabular text-2xl font-semibold text-slate-900 dark:text-slate-100">
              {kpi.value}
            </div>
            {kpi.sub && (
              <div
                className={`mt-1 font-mono-tabular text-xs ${
                  kpi.warn ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {kpi.sub}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Visual Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Status Distribution Chart */}
        <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t.analytics.statusDistribution}
          </h2>

          {totalTasks === 0 ? (
            <p className="mt-6 text-sm text-slate-500 dark:text-slate-400">{t.analytics.noData}</p>
          ) : (
            <div className="mt-6 space-y-5">
              {/* Segmented Proportion Bar */}
              <div className="w-full h-4 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                {statusCounts.completed > 0 && (
                  <div
                    className="bg-emerald-600 h-full"
                    style={{ width: `${(statusCounts.completed / totalTasks) * 100}%` }}
                  />
                )}
                {statusCounts.review > 0 && (
                  <div
                    className="bg-amber-500 h-full"
                    style={{ width: `${(statusCounts.review / totalTasks) * 100}%` }}
                  />
                )}
                {statusCounts.in_progress > 0 && (
                  <div
                    className="bg-blue-600 h-full"
                    style={{ width: `${(statusCounts.in_progress / totalTasks) * 100}%` }}
                  />
                )}
                {statusCounts.todo > 0 && (
                  <div
                    className="bg-slate-400 dark:bg-slate-600 h-full"
                    style={{ width: `${(statusCounts.todo / totalTasks) * 100}%` }}
                  />
                )}
              </div>

              <div className="grid grid-cols-2 gap-4 pt-2">
                {[
                  { key: 'completed', label: t.tasks.completed, count: statusCounts.completed, color: 'bg-emerald-600' },
                  { key: 'review', label: t.tasks.review, count: statusCounts.review, color: 'bg-amber-500' },
                  { key: 'in_progress', label: t.tasks.in_progress, count: statusCounts.in_progress, color: 'bg-blue-600' },
                  { key: 'todo', label: t.tasks.todo, count: statusCounts.todo, color: 'bg-slate-400 dark:bg-slate-600' },
                ].map((row) => (
                  <div key={row.key} className="flex items-center justify-between text-sm py-1.5 border-b border-slate-100 dark:border-slate-800/70">
                    <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                      <span className={`w-2.5 h-2.5 rounded-sm ${row.color}`} />
                      <span>{row.label}</span>
                    </div>
                    <span className="font-mono-tabular font-medium text-slate-900 dark:text-slate-100">
                      {row.count}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Division Workload SVG Bar Chart */}
        <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t.analytics.divisionBreakdown}
          </h2>
          <div className="mt-5 space-y-3.5">
            {divisionStats.map((d) => {
              const totalPct = Math.round((d.total / maxDivTasks) * 100);
              const donePct = d.total > 0 ? Math.round((d.done / maxDivTasks) * 100) : 0;
              return (
                <div key={d.division} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-300">{d.division}</span>
                    <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                      {d.done}/{d.total} · {d.avg}%
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 relative overflow-hidden">
                    <div
                      className="absolute inset-y-0 left-0 bg-blue-600/30 dark:bg-blue-500/30 rounded-full"
                      style={{ width: `${totalPct}%` }}
                    />
                    <div
                      className="absolute inset-y-0 left-0 bg-blue-600 rounded-full"
                      style={{ width: `${donePct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* AI Optimal Focus Hours Optimizer */}
      <FocusHoursPanel divisionFilter={divisionFilter} />

      {/* Per-Member Performance Table */}
      <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t.analytics.memberPerformance}
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">{t.analytics.memberCol}</th>
                <th className="py-3 px-4">{t.analytics.divisionCol}</th>
                <th className="py-3 px-4 text-right">{t.analytics.assignedCol}</th>
                <th className="py-3 px-4 text-right">{t.analytics.completedCol}</th>
                <th className="py-3 px-4 text-right">{t.analytics.reportsCol}</th>
                <th className="py-3 px-4 text-right">{t.analytics.onTimeCol}</th>
                <th className="py-3 px-4 text-right">{t.analytics.avgProgressCol}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              {memberMetrics.map((row) => (
                <tr key={row.member.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-3.5 px-4">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {row.member.displayName}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">{row.member.jobTitle}</div>
                  </td>
                  <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300">{row.member.division}</td>
                  <td className="py-3.5 px-4 text-right font-mono-tabular">{row.assignedCount}</td>
                  <td className="py-3.5 px-4 text-right font-mono-tabular text-emerald-600 dark:text-emerald-400">
                    {row.completedCount}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono-tabular">{row.reportsCount}</td>
                  <td className="py-3.5 px-4 text-right font-mono-tabular">{row.onTimeRate}%</td>
                  <td className="py-3.5 px-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <div className="w-16 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div className="h-full bg-blue-600 rounded-full" style={{ width: `${row.avgProgress}%` }} />
                      </div>
                      <span className="font-mono-tabular text-xs w-9 text-right">{row.avgProgress}%</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
