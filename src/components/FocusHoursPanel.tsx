import React from 'react';
import { CalendarPlus, Check, Clock, RefreshCw, Sparkles } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { usePortal } from '../context/PortalContext';
import { useFocusHours } from '../hooks/useFocusHours';
import type { Division } from '../types/portal';

interface FocusHoursPanelProps {
  divisionFilter: 'all' | Division;
}

export const FocusHoursPanel: React.FC<FocusHoursPanelProps> = ({ divisionFilter }) => {
  const { members, memberProfile, t } = usePortal();
  const {
    analysis,
    loading,
    error,
    bookingUid,
    telemetryByUid,
    hourlyDistribution,
    totalHistoricalCompletions,
    refresh,
    bookFocusBlock,
    isFocusBlockBooked,
  } = useFocusHours({ autoAnalyze: true });

  const memberMap = React.useMemo(() => {
    const map = new Map(members.map((m) => [m.uid, m]));
    return map;
  }, [members]);

  const visibleRecommendations = React.useMemo(() => {
    if (!analysis) return [];
    return analysis.memberRecommendations.filter((rec) => {
      const m = memberMap.get(rec.uid);
      if (!m) return false;
      if (divisionFilter !== 'all' && m.division !== divisionFilter) return false;
      return true;
    });
  }, [analysis, memberMap, divisionFilter]);

  const quietStart = analysis?.teamQuietWindow.startHour ?? 9;
  const quietEnd = analysis?.teamQuietWindow.endHour ?? 11;

  const hasChartActivity = hourlyDistribution.some((b) => b.completions > 0 || b.activity > 0);

  return (
    <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden">
      {/* Header */}
      <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.analytics.focusHours.title}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {t.analytics.focusHours.subtitle}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={refresh}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#090E1A] hover:bg-slate-50 dark:hover:bg-slate-800/70 disabled:opacity-60 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-blue-600 dark:text-blue-400 ${loading ? 'animate-spin' : ''}`} />
          <span>{loading ? t.analytics.focusHours.analyzing : t.analytics.focusHours.refresh}</span>
        </button>
      </div>

      {/* Error State */}
      {error && (
        <div className="px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-red-50 dark:bg-red-950/20 text-xs text-red-700 dark:text-red-300">
          {t.analytics.focusHours.errorPrefix}: {error}
        </div>
      )}

      {/* Body */}
      {loading && !analysis ? (
        <div className="p-6 space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 h-36 rounded-lg bg-slate-100 dark:bg-slate-800/50 animate-pulse" />
            <div className="lg:col-span-7 h-36 rounded-lg bg-slate-100 dark:bg-slate-800/50 animate-pulse" />
          </div>
          <div className="space-y-3">
            {[1, 2, 3].map((idx) => (
              <div key={idx} className="h-16 rounded-lg bg-slate-100 dark:bg-slate-800/40 animate-pulse" />
            ))}
          </div>
        </div>
      ) : !analysis ? (
        <div className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
          {t.analytics.focusHours.noMembers}
        </div>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {/* Top Split: Team Quiet Window + 24h Historical Completion Chart */}
          <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-5 flex flex-col justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#090E1A]/70 p-5">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.analytics.focusHours.teamQuietWindow}</span>
                </div>
                <div className="mt-2 font-mono-tabular text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  {analysis.teamQuietWindow.label}
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {analysis.teamQuietWindow.rationale}
                </p>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {analysis.teamSummary}
                </p>
              </div>
            </div>

            <div className="lg:col-span-7 flex flex-col justify-between">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {t.analytics.focusHours.hourlyChartTitle}
                </h3>
                <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                  {totalHistoricalCompletions} {t.analytics.focusHours.completionsLabel.toLowerCase()}
                </span>
              </div>

              {!hasChartActivity ? (
                <div className="flex-1 min-h-[175px] rounded-lg border border-dashed border-slate-200 dark:border-slate-800 flex items-center justify-center px-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  {t.analytics.focusHours.hourlyChartEmpty}
                </div>
              ) : (
                <div className="h-[185px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={hourlyDistribution} margin={{ top: 8, right: 6, left: -24, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148,163,184,0.18)" />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 10, fill: '#64748B' }}
                        tickLine={false}
                        axisLine={false}
                        interval={2}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 10, fill: '#64748B' }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: 'rgba(37,99,235,0.08)' }}
                        content={({ active, payload }) => {
                          if (!active || !payload || payload.length === 0) return null;
                          const pt = payload[0].payload as (typeof hourlyDistribution)[number];
                          return (
                            <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#090E1A] px-3 py-2 shadow-lg text-xs">
                              <div className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">
                                {pt.label}
                              </div>
                              <div className="mt-1 font-mono-tabular text-blue-600 dark:text-blue-400">
                                {t.analytics.focusHours.completionsLabel}: {pt.completions}
                              </div>
                              <div className="font-mono-tabular text-slate-500 dark:text-slate-400">
                                {t.analytics.focusHours.activityLabel}: {pt.activity}
                              </div>
                            </div>
                          );
                        }}
                      />
                      <Bar dataKey="completions" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                        {hourlyDistribution.map((entry) => {
                          const inQuietWindow = entry.hour >= quietStart && entry.hour < quietEnd;
                          return (
                            <Cell
                              key={entry.hour}
                              fill={inQuietWindow ? '#F59E0B' : '#2563EB'}
                            />
                          );
                        })}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Per-Member Optimal Focus Windows */}
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {visibleRecommendations.map((rec) => {
              const member = memberMap.get(rec.uid);
              const stats = telemetryByUid.get(rec.uid);
              if (!member) return null;

              const isMe = member.uid === memberProfile?.uid;
              const isBooked = isFocusBlockBooked(member.displayName, rec);
              const isBooking = bookingUid === rec.uid;

              return (
                <div
                  key={rec.uid}
                  className="px-6 py-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                        {member.displayName}
                      </span>
                      {isMe && (
                        <span className="text-xs font-medium text-blue-600 dark:text-blue-400">
                          ({t.tasks.myTasksOnly})
                        </span>
                      )}
                      <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {member.division} · {member.jobTitle}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                        ·
                      </span>
                      <span
                        className={`text-xs font-medium ${
                          rec.confidence === 'high'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : rec.confidence === 'medium'
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {t.analytics.focusHours.confidenceLabels[rec.confidence]}
                      </span>
                    </div>

                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      <span className="font-medium text-slate-800 dark:text-slate-200">{rec.focusType}</span>
                      {' — '}
                      {rec.rationale}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono-tabular">
                      <span>
                        {t.analytics.focusHours.peakHour}: {rec.peakHourLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {t.analytics.focusHours.secondaryWindow}: {rec.secondaryWindow}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {t.analytics.focusHours.completedSample}: {stats?.completedCount ?? 0}
                      </span>
                      {stats?.avgTurnaroundHours !== null && stats?.avgTurnaroundHours !== undefined && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {t.analytics.focusHours.avgTurnaround}: {stats.avgTurnaroundHours}h
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    <div className="text-left xl:text-right">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {t.analytics.focusHours.primaryWindow}
                      </div>
                      <div className="font-mono-tabular text-sm font-semibold text-blue-600 dark:text-amber-400">
                        {rec.primaryWindow}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isBooking || isBooked}
                      onClick={() => void bookFocusBlock(member.displayName, rec)}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isBooked
                          ? 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 cursor-default'
                          : 'border border-blue-600/30 bg-blue-600/10 hover:bg-blue-600 text-blue-600 dark:text-blue-400 hover:text-white dark:hover:text-white disabled:opacity-50'
                      }`}
                    >
                      {isBooked ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>{t.analytics.focusHours.booked}</span>
                        </>
                      ) : (
                        <>
                          <CalendarPlus className="w-3.5 h-3.5" />
                          <span>{t.analytics.focusHours.bookFocus}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
