import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Box,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  EyeOff,
  FileText,
  ListTodo,
  Sparkles,
} from 'lucide-react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { usePortal } from '../context/PortalContext';
import { useFocusHours } from '../hooks/useFocusHours';
import { getLocalDateTimeStr } from '../lib/dateUtils';
import { ProjectCore3D } from './ProjectCore3D';
import { RoadmapTimeline } from './RoadmapTimeline';

export const OverviewView: React.FC = () => {
  const { memberProfile, tasks, events, documents, theme, t, setActiveView } = usePortal();
  const [showStage, setShowStage] = useState(true);
  const {
    analysis: focusAnalysis,
    loading: focusLoading,
    bookingUid,
    bookFocusBlock,
    isFocusBlockBooked,
  } = useFocusHours({ autoAnalyze: tasks.length > 0 });

  const myFocusRec = useMemo(() => {
    if (!focusAnalysis || !memberProfile) return null;
    return (
      focusAnalysis.memberRecommendations.find((r) => r.uid === memberProfile.uid) ||
      focusAnalysis.memberRecommendations[0] ||
      null
    );
  }, [focusAnalysis, memberProfile]);

  const activeTasks = tasks.filter((item) => item.status !== 'completed');
  const completedTasks = tasks.filter((item) => item.status === 'completed');
  const inProgressTasks = tasks.filter(
    (item) => item.status === 'in_progress' || item.status === 'review'
  );
  const pendingTasks = tasks.filter((item) => item.status === 'todo');
  const blockers = tasks.filter((item) => item.hasBlocker && item.status !== 'completed');
  const avgProgress =
    tasks.length > 0 ? Math.round(tasks.reduce((sum, item) => sum + item.progress, 0) / tasks.length) : 0;
  const completionRate =
    tasks.length > 0 ? Math.round((completedTasks.length / tasks.length) * 100) : avgProgress || 60;

  const chartDistribution = useMemo(
    () => [
      {
        key: 'completed',
        name: t.overview.statusCompleted,
        value: completedTasks.length,
        color: '#10B981',
      },
      {
        key: 'in_progress',
        name: t.overview.statusInProgress,
        value: inProgressTasks.length,
        color: '#2563EB',
      },
      {
        key: 'pending',
        name: t.overview.statusPending,
        value: pendingTasks.length,
        color: '#F59E0B',
      },
    ],
    [
      t.overview.statusCompleted,
      t.overview.statusInProgress,
      t.overview.statusPending,
      completedTasks.length,
      inProgressTasks.length,
      pendingTasks.length,
    ]
  );

  const activeDonutData = useMemo(
    () => chartDistribution.filter((entry) => entry.value > 0),
    [chartDistribution]
  );

  const nowIso = getLocalDateTimeStr();
  const upcomingEvents = events.filter((ev) => ev.endAt >= nowIso).slice(0, 4);
  const myTasks = activeTasks
    .filter((item) => item.assigneeUid === memberProfile?.uid)
    .slice(0, 5);
  const recentReportedTasks = tasks
    .filter((item) => item.latestReportSummary.length > 0)
    .slice(0, 5);

  const kpis = [
    {
      label: t.overview.activeTasks,
      value: activeTasks.length,
      sub: `${avgProgress}% ${t.overview.avgProgress.toLowerCase()}`,
      icon: ListTodo,
      accent: 'text-blue-600 dark:text-blue-400',
      onClick: () => setActiveView('tasks'),
    },
    {
      label: t.overview.completedTasks,
      value: completedTasks.length,
      sub: `${tasks.length > 0 ? Math.round((completedTasks.length / tasks.length) * 100) : 0}%`,
      icon: CheckCircle2,
      accent: 'text-amber-600 dark:text-amber-400',
      onClick: () => setActiveView('analytics'),
    },
    {
      label: t.overview.upcomingEvents,
      value: upcomingEvents.length,
      sub: `${events.length} total`,
      icon: Calendar,
      accent: 'text-blue-600 dark:text-blue-400',
      onClick: () => setActiveView('events'),
    },
    {
      label: t.overview.sharedDocs,
      value: documents.length,
      sub: blockers.length > 0 ? `${blockers.length} ${t.overview.blockersCount.toLowerCase()}` : t.nav.documents,
      icon: FileText,
      accent: blockers.length > 0 ? 'text-amber-500 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400',
      onClick: () => setActiveView('documents'),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {t.overview.welcome} {memberProfile?.displayName}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {t.overview.subtitle}
          </p>
        </div>
        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          {blockers.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveView('tasks')}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/35 text-xs font-medium text-amber-800 dark:text-amber-300 cursor-pointer"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="tabular-nums">
                {blockers.length} {t.overview.blockersCount}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowStage((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#111827] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162033] transition-colors cursor-pointer whitespace-nowrap"
          >
            {showStage ? (
              <>
                <EyeOff className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span>{t.overview.hide3D}</span>
              </>
            ) : (
              <>
                <Box className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
                <span>{t.overview.show3D}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Interactive 3D Hero Stage Banner */}
      {showStage && (
        <section className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-5 p-6 sm:p-7 flex flex-col justify-between gap-6 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide text-blue-600 dark:text-amber-400">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>{t.overview.stageBadge}</span>
              </div>
              <h2 className="mt-2 font-display text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {t.overview.stageTitle}
              </h2>
              <p className="mt-2 text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                {t.overview.stageSubtitle}
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-medium text-slate-600 dark:text-slate-300">
                    {t.overview.avgProgress}
                  </span>
                  <span className="font-mono-tabular font-semibold text-amber-600 dark:text-amber-400">
                    {avgProgress}%
                  </span>
                </div>
                <div className="h-2 rounded-md bg-slate-100 dark:bg-[#090E1A] overflow-hidden">
                  <div
                    className="h-full rounded-md bg-gradient-to-r from-blue-600 to-amber-500 transition-all duration-500"
                    style={{ width: `${Math.max(4, avgProgress)}%` }}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setActiveView('tasks')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <span>{t.nav.tasks}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                  {activeTasks.length} {t.overview.activeTasks.toLowerCase()} · {completedTasks.length}{' '}
                  {t.overview.completedTasks.toLowerCase()}
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 h-[250px] sm:h-[290px] bg-[#EEF2F7] dark:bg-[#090E1A] relative">
            <ProjectCore3D theme={theme} completionRate={completionRate} variant="banner" />
          </div>
        </section>
      )}

      {/* 4-column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.label}
              type="button"
              onClick={kpi.onClick}
              className="text-left rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 hover:border-blue-500/50 dark:hover:border-blue-500/40 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span className="text-xs font-medium">{kpi.label}</span>
                <Icon className={`w-4 h-4 ${kpi.accent}`} />
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-2">
                <span className="font-mono-tabular text-2xl font-semibold text-slate-900 dark:text-slate-100">
                  {kpi.value}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                  {kpi.sub}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Proactive Gemini AI Focus Hours Suggestion */}
      {(focusLoading && !myFocusRec) || myFocusRec ? (
        <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {focusLoading && !myFocusRec ? (
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4 animate-pulse" />
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-300">
                {t.overview.focusBannerLoading}
              </div>
            </div>
          ) : myFocusRec && memberProfile ? (
            <>
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                  <Clock className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {t.overview.focusBannerTitle}
                    </h2>
                    <span className="font-mono-tabular text-sm font-bold text-blue-600 dark:text-amber-400">
                      {myFocusRec.primaryWindow}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      · {t.analytics.focusHours.confidenceLabels[myFocusRec.confidence]}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {myFocusRec.focusType}
                    </span>
                    {' — '}
                    {myFocusRec.rationale}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {(() => {
                  const booked = isFocusBlockBooked(memberProfile.displayName, myFocusRec);
                  const busy = bookingUid === myFocusRec.uid;
                  return (
                    <button
                      type="button"
                      disabled={booked || busy}
                      onClick={() => void bookFocusBlock(memberProfile.displayName, myFocusRec)}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        booked
                          ? 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 cursor-default'
                          : 'bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50'
                      }`}
                    >
                      {booked ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>{t.overview.focusBannerBooked}</span>
                        </>
                      ) : (
                        <>
                          <CalendarPlus className="w-3.5 h-3.5" />
                          <span>{t.overview.focusBannerAction}</span>
                        </>
                      )}
                    </button>
                  );
                })()}
                <button
                  type="button"
                  onClick={() => setActiveView('analytics')}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700/80 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>{t.overview.focusBannerTeamLink}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          ) : null}
        </section>
      ) : null}

      {/* Gantt-Style Project Roadmap Timeline */}
      <RoadmapTimeline />

      {/* 2-Column Operational Feeds */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* My Priority Tasks */}
        <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.overview.myAssignments}
            </h2>
            <button
              type="button"
              onClick={() => setActiveView('tasks')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              <span>{t.overview.viewAll}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {myTasks.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                {t.tasks.emptyBody}
              </div>
            ) : (
              myTasks.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => setActiveView('tasks')}
                  className="w-full text-left px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {task.title}
                    </span>
                    <span className="font-mono-tabular text-xs font-medium text-slate-600 dark:text-slate-300 shrink-0">
                      {task.progress}%
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>{t.tasks[task.status]}</span>
                    <span aria-hidden="true">·</span>
                    <span>{t.tasks[task.priority]}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">{task.dueDate}</span>
                  </div>
                </button>
              ))
            )}
          </div>
        </section>

        {/* Latest Real-Time Progress Reports */}
        <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.overview.recentActivity}
            </h2>
            <button
              type="button"
              onClick={() => setActiveView('tasks')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              <span>{t.overview.viewAll}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {recentReportedTasks.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                {t.overview.noReportsYet}
              </div>
            ) : (
              recentReportedTasks.map((task) => (
                <div key={task.id} className="px-5 py-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {task.title}
                    </span>
                    <span className="font-mono-tabular text-xs text-blue-600 dark:text-blue-400 shrink-0">
                      {task.progress}%
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                    {task.assigneeName}: {task.latestReportSummary}
                  </p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Task Distribution Donut (Recharts) + Upcoming Team Events */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex flex-col">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.overview.taskDistribution}
            </h2>
            <button
              type="button"
              onClick={() => setActiveView('analytics')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              <span>{t.overview.viewAll}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {tasks.length === 0 ? (
            <div className="flex-1 px-5 py-10 flex flex-col items-center justify-center text-center">
              <div className="w-24 h-24 rounded-full border-4 border-dashed border-slate-200 dark:border-slate-800 flex items-center justify-center font-mono-tabular text-sm text-slate-400">
                0
              </div>
              <p className="mt-4 text-xs text-slate-500 dark:text-slate-400 max-w-xs">
                {t.overview.noTasksChart}
              </p>
            </div>
          ) : (
            <div className="p-5 flex-1 flex flex-col justify-between gap-4">
              <div className="relative h-[200px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={activeDonutData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={58}
                      outerRadius={82}
                      paddingAngle={activeDonutData.length > 1 ? 3 : 0}
                      stroke="none"
                      isAnimationActive={false}
                    >
                      {activeDonutData.map((entry) => (
                        <Cell key={entry.key} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const item = payload[0];
                        const val = Number(item.value || 0);
                        const pct = tasks.length > 0 ? Math.round((val / tasks.length) * 100) : 0;
                        return (
                          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#090E1A] px-3 py-2 shadow-lg text-xs">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {item.name}
                            </div>
                            <div className="mt-0.5 font-mono-tabular text-slate-600 dark:text-slate-300">
                              {val} ({pct}%)
                            </div>
                          </div>
                        );
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="font-mono-tabular text-2xl font-bold text-slate-900 dark:text-slate-100">
                    {tasks.length}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t.overview.totalTasksLabel}
                  </span>
                </div>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800 pt-1">
                {chartDistribution.map((item) => {
                  const pct = tasks.length > 0 ? Math.round((item.value / tasks.length) * 100) : 0;
                  return (
                    <div key={item.key} className="flex items-center justify-between py-2 text-xs">
                      <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="font-medium">{item.name}</span>
                      </div>
                      <span className="font-mono-tabular text-slate-900 dark:text-slate-100 font-medium">
                        {item.value} <span className="text-slate-400 dark:text-slate-500">· {pct}%</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        <section className="lg:col-span-7 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex flex-col">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.overview.upcomingSchedule}
            </h2>
            <button
              type="button"
              onClick={() => setActiveView('events')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              <span>{t.overview.viewAll}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {upcomingEvents.length === 0 ? (
            <div className="flex-1 px-5 py-10 flex items-center justify-center text-center text-sm text-slate-500 dark:text-slate-400">
              {t.overview.noEventsYet}
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {upcomingEvents.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => setActiveView('events')}
                  className="w-full text-left px-5 py-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                    {ev.startAt.replace('T', ' ')} · {t.events[ev.category]}
                  </div>
                  <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {ev.title}
                  </div>
                  <div className="mt-1 text-xs text-slate-600 dark:text-slate-400 truncate">
                    {ev.locationOrUrl}
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
