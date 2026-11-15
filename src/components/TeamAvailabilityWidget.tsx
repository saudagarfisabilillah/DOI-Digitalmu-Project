import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Flame,
  Gauge,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { getLocalDateStr } from '../lib/dateUtils';
import { extractReadableError } from '../lib/http';
import type { Division, MemberProfile, ProjectTask } from '../types/portal';

type AvailabilityState = 'available' | 'balanced' | 'burnout_risk' | 'suspended';
type SortMode = 'highest_load' | 'most_available';
type FilterMode = 'all' | 'available' | 'balanced' | 'burnout_risk';

interface MemberLoadSnapshot {
  member: MemberProfile;
  activeTasks: ProjectTask[];
  todoCount: number;
  inProgressCount: number;
  reviewCount: number;
  completedCount: number;
  urgentOrHighCount: number;
  overdueCount: number;
  blockedCount: number;
  avgProgress: number;
  loadScore: number;
  capacityPercent: number;
  availability: AvailabilityState;
}

const DIVISIONS: Division[] = ['Engineering', 'Design', 'Product', 'Marketing', 'Operations'];

const PRIORITY_WEIGHT: Record<ProjectTask['priority'], number> = {
  low: 0.75,
  medium: 1.0,
  high: 1.5,
  urgent: 2.0,
};

function isTaskOverdue(task: ProjectTask, todayIso: string): boolean {
  if (task.status === 'completed' || !task.dueDate) return false;
  return task.dueDate.slice(0, 10) < todayIso;
}

export const TeamAvailabilityWidget: React.FC = () => {
  const {
    members,
    tasks,
    memberProfile,
    isAdmin,
    pushToast,
    updateTaskMeta,
    navigateToSearchResult,
    t,
  } = usePortal();

  const av = t.team.availability;

  const [divisionFilter, setDivisionFilter] = useState<'all' | Division>('all');
  const [statusFilter, setStatusFilter] = useState<FilterMode>('all');
  const [sortMode, setSortMode] = useState<SortMode>('highest_load');
  const [expandedUid, setExpandedUid] = useState<string | null>(null);
  const [reassignTargets, setReassignTargets] = useState<Record<string, string>>({});
  const [reassigningTaskId, setReassigningTaskId] = useState<string | null>(null);

  const todayIso = getLocalDateStr();

  const unassignedActiveCount = useMemo(
    () => tasks.filter((task) => task.status !== 'completed' && !task.assigneeUid).length,
    [tasks]
  );

  const snapshots = useMemo<MemberLoadSnapshot[]>(() => {
    const tasksByAssignee = new Map<string, ProjectTask[]>();
    for (const task of tasks) {
      if (!task.assigneeUid) continue;
      const list = tasksByAssignee.get(task.assigneeUid) || [];
      list.push(task);
      tasksByAssignee.set(task.assigneeUid, list);
    }

    return members.map((member) => {
      const assigned = tasksByAssignee.get(member.uid) || [];
      const activeTasks = assigned.filter((task) => task.status !== 'completed');
      const completedCount = assigned.length - activeTasks.length;

      let todoCount = 0;
      let inProgressCount = 0;
      let reviewCount = 0;
      let urgentOrHighCount = 0;
      let overdueCount = 0;
      let blockedCount = 0;
      let weightedLoad = 0;
      let progressSum = 0;

      for (const task of activeTasks) {
        if (task.status === 'todo') todoCount += 1;
        else if (task.status === 'in_progress') inProgressCount += 1;
        else if (task.status === 'review') reviewCount += 1;

        if (task.priority === 'urgent' || task.priority === 'high') {
          urgentOrHighCount += 1;
        }
        const overdue = isTaskOverdue(task, todayIso);
        if (overdue) overdueCount += 1;
        if (task.hasBlocker) blockedCount += 1;

        progressSum += task.progress;
        weightedLoad +=
          PRIORITY_WEIGHT[task.priority] +
          (overdue ? 1.0 : 0) +
          (task.hasBlocker ? 0.75 : 0);
      }

      // Healthy baseline = 5.0 weighted load points (~4-5 standard tasks)
      const capacityPercent = Math.min(130, Math.round((weightedLoad / 5.0) * 100));
      const avgProgress =
        activeTasks.length > 0 ? Math.round(progressSum / activeTasks.length) : 0;

      let availability: AvailabilityState;
      if (member.status === 'suspended') {
        availability = 'suspended';
      } else if (
        capacityPercent >= 85 ||
        activeTasks.length >= 5 ||
        overdueCount >= 2 ||
        (activeTasks.length >= 3 && (urgentOrHighCount >= 2 || blockedCount >= 1))
      ) {
        availability = 'burnout_risk';
      } else if (
        capacityPercent >= 50 ||
        activeTasks.length >= 3 ||
        overdueCount === 1 ||
        blockedCount === 1
      ) {
        availability = 'balanced';
      } else {
        availability = 'available';
      }

      // Sort active tasks so overdue/blocked/urgent appear first when inspected
      const prioritizedActiveTasks = [...activeTasks].sort((a, b) => {
        const aOverdue = isTaskOverdue(a, todayIso) ? 1 : 0;
        const bOverdue = isTaskOverdue(b, todayIso) ? 1 : 0;
        if (aOverdue !== bOverdue) return bOverdue - aOverdue;
        if (a.hasBlocker !== b.hasBlocker) return a.hasBlocker ? -1 : 1;
        return PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
      });

      return {
        member,
        activeTasks: prioritizedActiveTasks,
        todoCount,
        inProgressCount,
        reviewCount,
        completedCount,
        urgentOrHighCount,
        overdueCount,
        blockedCount,
        avgProgress,
        loadScore: weightedLoad,
        capacityPercent,
        availability,
      };
    });
  }, [members, tasks, todayIso]);

  const activeTeamSnapshots = useMemo(
    () => snapshots.filter((s) => s.member.status === 'active'),
    [snapshots]
  );

  const summaryCounts = useMemo(() => {
    let available = 0;
    let balanced = 0;
    let burnout = 0;
    for (const snap of activeTeamSnapshots) {
      if (snap.availability === 'available') available += 1;
      else if (snap.availability === 'balanced') balanced += 1;
      else if (snap.availability === 'burnout_risk') burnout += 1;
    }
    return { available, balanced, burnout };
  }, [activeTeamSnapshots]);

  const topAvailableCandidates = useMemo(
    () =>
      [...activeTeamSnapshots]
        .filter((s) => s.availability === 'available' || s.availability === 'balanced')
        .sort((a, b) => a.capacityPercent - b.capacityPercent || a.activeTasks.length - b.activeTasks.length),
    [activeTeamSnapshots]
  );

  const burnoutMembers = useMemo(
    () =>
      activeTeamSnapshots
        .filter((s) => s.availability === 'burnout_risk')
        .sort((a, b) => b.capacityPercent - a.capacityPercent),
    [activeTeamSnapshots]
  );

  const filteredSnapshots = useMemo(() => {
    return snapshots
      .filter((snap) => {
        if (divisionFilter !== 'all' && snap.member.division !== divisionFilter) {
          return false;
        }
        if (statusFilter !== 'all' && snap.availability !== statusFilter) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortMode === 'highest_load') {
          if (a.availability === 'suspended' && b.availability !== 'suspended') return 1;
          if (b.availability === 'suspended' && a.availability !== 'suspended') return -1;
          return (
            b.capacityPercent - a.capacityPercent ||
            b.activeTasks.length - a.activeTasks.length ||
            a.member.displayName.localeCompare(b.member.displayName)
          );
        }
        if (a.availability === 'suspended' && b.availability !== 'suspended') return 1;
        if (b.availability === 'suspended' && a.availability !== 'suspended') return -1;
        return (
          a.capacityPercent - b.capacityPercent ||
          a.activeTasks.length - b.activeTasks.length ||
          a.member.displayName.localeCompare(b.member.displayName)
        );
      });
  }, [snapshots, divisionFilter, statusFilter, sortMode]);

  const handleReassign = async (task: ProjectTask) => {
    const targetUid = reassignTargets[task.id];
    if (!targetUid || targetUid === task.assigneeUid) return;
    const targetMember = members.find((m) => m.uid === targetUid && m.status === 'active');
    if (!targetMember) return;
    setReassigningTaskId(task.id);
    try {
      await updateTaskMeta(task.id, {
        assigneeUid: targetMember.uid,
        assigneeName: targetMember.displayName,
      });
      setReassignTargets((prev) => {
        const next = { ...prev };
        delete next[task.id];
        return next;
      });
    } catch (err) {
      pushToast(av.title, extractReadableError(err), 'error');
    } finally {
      setReassigningTaskId(null);
    }
  };

  const renderAvailabilityLabel = (state: AvailabilityState) => {
    switch (state) {
      case 'available':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            <UserCheck className="w-3.5 h-3.5" />
            <span>{av.statusAvailable}</span>
          </span>
        );
      case 'balanced':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
            <Gauge className="w-3.5 h-3.5" />
            <span>{av.statusBalanced}</span>
          </span>
        );
      case 'burnout_risk':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400">
            <Flame className="w-3.5 h-3.5" />
            <span>{av.statusBurnout}</span>
          </span>
        );
      case 'suspended':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>{av.statusSuspended}</span>
          </span>
        );
    }
  };

  const barTone = (state: AvailabilityState) => {
    if (state === 'burnout_risk') return 'bg-red-600 dark:bg-red-500';
    if (state === 'balanced') return 'bg-amber-500 dark:bg-amber-400';
    if (state === 'available') return 'bg-emerald-600 dark:bg-emerald-500';
    return 'bg-slate-400 dark:bg-slate-600';
  };

  return (
    <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            {av.title}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">{av.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label={av.allDivisions}
            value={divisionFilter}
            onChange={(e) => setDivisionFilter(e.target.value as 'all' | Division)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <option value="all">{av.allDivisions}</option>
            {DIVISIONS.map((div) => (
              <option key={div} value={div}>
                {div}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#090E1A] p-0.5">
            <button
              type="button"
              onClick={() => setSortMode('highest_load')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                sortMode === 'highest_load'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {av.sortHighestLoad}
            </button>
            <button
              type="button"
              onClick={() => setSortMode('most_available')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                sortMode === 'most_available'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {av.sortMostAvailable}
            </button>
          </div>
        </div>
      </div>

      {/* Capacity Strip & Filter Tabs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter((prev) => (prev === 'available' ? 'all' : 'available'))}
          className={`text-left rounded-lg border p-3.5 transition-colors cursor-pointer ${
            statusFilter === 'available'
              ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/20'
              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <span>{av.availableCount}</span>
            <UserCheck className="w-4 h-4" />
          </div>
          <div className="mt-1.5 font-mono-tabular text-2xl font-semibold text-slate-900 dark:text-slate-100">
            {summaryCounts.available}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter((prev) => (prev === 'balanced' ? 'all' : 'balanced'))}
          className={`text-left rounded-lg border p-3.5 transition-colors cursor-pointer ${
            statusFilter === 'balanced'
              ? 'border-amber-500 bg-amber-50/60 dark:bg-amber-950/20'
              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-amber-700 dark:text-amber-400">
            <span>{av.balancedCount}</span>
            <Gauge className="w-4 h-4" />
          </div>
          <div className="mt-1.5 font-mono-tabular text-2xl font-semibold text-slate-900 dark:text-slate-100">
            {summaryCounts.balanced}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter((prev) => (prev === 'burnout_risk' ? 'all' : 'burnout_risk'))}
          className={`text-left rounded-lg border p-3.5 transition-colors cursor-pointer ${
            statusFilter === 'burnout_risk'
              ? 'border-red-500 bg-red-50/60 dark:bg-red-950/20'
              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-red-700 dark:text-red-400">
            <span>{av.burnoutCount}</span>
            <Flame className="w-4 h-4" />
          </div>
          <div className="mt-1.5 font-mono-tabular text-2xl font-semibold text-slate-900 dark:text-slate-100">
            {summaryCounts.burnout}
          </div>
        </button>
      </div>

      {/* Filter Tabs + Actionable Guidance */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1 border-t border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: av.filterAll },
              { id: 'available', label: av.filterAvailable },
              { id: 'balanced', label: av.filterBalanced },
              { id: 'burnout_risk', label: av.filterBurnout },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                statusFilter === tab.id
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-start md:items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          {burnoutMembers.length > 0 ? (
            <>
              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5 md:mt-0" />
              <span>
                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                  {av.recommendationRelief}:
                </strong>{' '}
                {burnoutMembers.map((b) => b.member.displayName).join(', ')}
                {topAvailableCandidates.length > 0 && (
                  <>
                    {' '}
                    · {av.recommendationAssign}{' '}
                    <strong className="font-semibold text-emerald-700 dark:text-emerald-400">
                      {topAvailableCandidates
                        .slice(0, 2)
                        .map((c) => c.member.displayName)
                        .join(', ')}
                    </strong>
                  </>
                )}
              </span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5 md:mt-0" />
              <span>
                {av.recommendationHealthy}
                {unassignedActiveCount > 0 && (
                  <span className="font-mono-tabular">
                    {' '}
                    · {unassignedActiveCount} {av.unassignedNotice}
                  </span>
                )}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Member Load Grid */}
      {filteredSnapshots.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          {av.emptyState}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredSnapshots.map((snap) => {
            const isExpanded = expandedUid === snap.member.uid;
            const barWidth = Math.min(100, snap.capacityPercent);

            return (
              <div
                key={snap.member.uid}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0D1322] p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-3">
                  {/* Top Row: Member Info & Status */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {snap.member.photoURL ? (
                        <img
                          src={snap.member.photoURL}
                          alt={snap.member.displayName}
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-lg object-cover bg-slate-200 dark:bg-slate-800 shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-lg bg-blue-600/15 text-blue-600 dark:text-blue-400 flex items-center justify-center text-xs font-semibold shrink-0">
                          {snap.member.displayName.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="font-medium text-sm text-slate-900 dark:text-slate-100 truncate">
                          {snap.member.displayName}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {snap.member.division} · {snap.member.jobTitle}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0">{renderAvailabilityLabel(snap.availability)}</div>
                  </div>

                  {/* Capacity Bar */}
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="text-slate-500 dark:text-slate-400">{av.capacityLabel}</span>
                      <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">
                        {snap.capacityPercent}%
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${barTone(snap.availability)}`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  </div>

                  {/* Unboxed Load Metrics */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300 font-mono-tabular">
                    <span>
                      <strong className="text-slate-900 dark:text-slate-100">
                        {snap.activeTasks.length}
                      </strong>{' '}
                      {av.activeTasks}
                    </span>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <span
                      className={
                        snap.urgentOrHighCount > 0
                          ? 'text-amber-700 dark:text-amber-400 font-medium'
                          : ''
                      }
                    >
                      {snap.urgentOrHighCount} {av.urgentHigh}
                    </span>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <span
                      className={
                        snap.overdueCount > 0 ? 'text-red-600 dark:text-red-400 font-semibold' : ''
                      }
                    >
                      {snap.overdueCount} {av.overdue}
                    </span>
                    {snap.blockedCount > 0 && (
                      <>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <span className="text-red-600 dark:text-red-400 font-semibold">
                          {snap.blockedCount} {av.blocked}
                        </span>
                      </>
                    )}
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {snap.completedCount} {av.completed}
                    </span>
                  </div>
                </div>

                {/* Footer Action: Inspect Active Tasks / Empty Message */}
                {snap.activeTasks.length === 0 ? (
                  <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800/80 text-xs text-slate-500 dark:text-slate-400">
                    {av.noActiveTasks}
                  </div>
                ) : (
                  <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
                    <button
                      type="button"
                      onClick={() => setExpandedUid(isExpanded ? null : snap.member.uid)}
                      className="w-full flex items-center justify-between text-xs font-medium text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 cursor-pointer"
                    >
                      <span>
                        {isExpanded ? av.hideTasks : av.inspectTasks} ({snap.activeTasks.length})
                      </span>
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>

                    {isExpanded && (
                      <div className="mt-3 space-y-2.5">
                        {snap.activeTasks.map((task) => {
                          const canReassign =
                            isAdmin || task.creatorUid === memberProfile?.uid;
                          const overdue = isTaskOverdue(task, todayIso);
                          const selectableTargets = activeTeamSnapshots.filter(
                            (candidate) => candidate.member.uid !== snap.member.uid
                          );
                          const chosenTarget = reassignTargets[task.id] || '';

                          return (
                            <div
                              key={task.id}
                              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-2.5 space-y-2"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    navigateToSearchResult({ view: 'tasks', itemId: task.id })
                                  }
                                  className="text-left text-xs font-medium text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer line-clamp-1 flex-1"
                                  title={av.openTask}
                                >
                                  {task.title}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    navigateToSearchResult({ view: 'tasks', itemId: task.id })
                                  }
                                  aria-label={av.openTask}
                                  className="text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer shrink-0"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                                <span
                                  className={
                                    task.priority === 'urgent' || task.priority === 'high'
                                      ? 'text-amber-600 dark:text-amber-400 font-semibold uppercase'
                                      : 'uppercase'
                                  }
                                >
                                  {task.priority}
                                </span>
                                <span>·</span>
                                <span>{task.progress}%</span>
                                {task.dueDate && (
                                  <>
                                    <span>·</span>
                                    <span
                                      className={
                                        overdue
                                          ? 'text-red-600 dark:text-red-400 font-semibold'
                                          : ''
                                      }
                                    >
                                      {av.duePrefix} {task.dueDate.slice(0, 10)}
                                    </span>
                                  </>
                                )}
                                {task.hasBlocker && (
                                  <>
                                    <span>·</span>
                                    <span className="text-red-600 dark:text-red-400 font-semibold">
                                      {av.blocked}
                                    </span>
                                  </>
                                )}
                              </div>

                              {canReassign && selectableTargets.length > 0 && (
                                <div className="flex items-center gap-2 pt-1">
                                  <select
                                    aria-label={av.reassignTo}
                                    value={chosenTarget}
                                    onChange={(e) =>
                                      setReassignTargets((prev) => ({
                                        ...prev,
                                        [task.id]: e.target.value,
                                      }))
                                    }
                                    className="flex-1 min-w-0 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#090E1A] text-xs text-slate-700 dark:text-slate-200"
                                  >
                                    <option value="">{av.reassignTo}</option>
                                    {selectableTargets
                                      .slice()
                                      .sort((a, b) => a.capacityPercent - b.capacityPercent)
                                      .map((candidate) => (
                                        <option
                                          key={candidate.member.uid}
                                          value={candidate.member.uid}
                                        >
                                          {candidate.member.displayName} ({candidate.capacityPercent}%)
                                        </option>
                                      ))}
                                  </select>
                                  <button
                                    type="button"
                                    disabled={!chosenTarget || reassigningTaskId === task.id}
                                    onClick={() => void handleReassign(task)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-medium cursor-pointer shrink-0"
                                  >
                                    <ArrowRightLeft className="w-3 h-3" />
                                    <span>
                                      {reassigningTaskId === task.id
                                        ? av.reassigning
                                        : av.reassignBtn}
                                    </span>
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
