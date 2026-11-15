import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarRange,
  Check,
  Diamond,
  Filter,
  GanttChartSquare,
  Layers,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { getLocalDateStr } from '../lib/dateUtils';
import { extractReadableError } from '../lib/http';
import type {
  Division,
  RoadmapItem,
  RoadmapItemType,
  RoadmapStatus,
} from '../types/portal';

type HorizonMode = 'month' | 'quarter' | 'all';
type TypeFilter = 'all' | RoadmapItemType;

const DIVISIONS: Division[] = ['Engineering', 'Design', 'Product', 'Marketing', 'Operations'];
const ROADMAP_STATUSES: RoadmapStatus[] = ['planned', 'in_progress', 'at_risk', 'completed'];

function parseYmdLocal(ymd: string): Date {
  const parts = ymd.slice(0, 10).split('-').map(Number);
  if (parts.length === 3 && !parts.some((n) => Number.isNaN(n))) {
    return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
  }
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
}

function addDaysLocal(base: Date, days: number): Date {
  const next = new Date(base.getTime());
  next.setDate(next.getDate() + days);
  return next;
}

function toYmdLocal(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function diffDaysLocal(start: Date, end: Date): number {
  const s = new Date(start.getFullYear(), start.getMonth(), start.getDate(), 12, 0, 0).getTime();
  const e = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 12, 0, 0).getTime();
  return Math.round((e - s) / 86400000);
}

const STATUS_STYLE: Record<
  RoadmapStatus,
  {
    trackBg: string;
    fillBg: string;
    diamondBg: string;
    dotBg: string;
    textAccent: string;
  }
> = {
  planned: {
    trackBg: 'bg-slate-200/90 dark:bg-slate-800 border-slate-300 dark:border-slate-700',
    fillBg: 'bg-slate-500 dark:bg-slate-500',
    diamondBg: 'bg-slate-500 border-white dark:border-[#111827]',
    dotBg: 'bg-slate-400',
    textAccent: 'text-slate-600 dark:text-slate-300',
  },
  in_progress: {
    trackBg: 'bg-blue-100 dark:bg-blue-950/60 border-blue-300 dark:border-blue-800/80',
    fillBg: 'bg-blue-600 dark:bg-blue-500',
    diamondBg: 'bg-blue-600 dark:bg-blue-500 border-white dark:border-[#111827]',
    dotBg: 'bg-blue-600 dark:bg-blue-400',
    textAccent: 'text-blue-700 dark:text-blue-300',
  },
  at_risk: {
    trackBg: 'bg-amber-100 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700/80',
    fillBg: 'bg-amber-500 dark:bg-amber-500',
    diamondBg: 'bg-amber-500 border-white dark:border-[#111827]',
    dotBg: 'bg-amber-500',
    textAccent: 'text-amber-700 dark:text-amber-300',
  },
  completed: {
    trackBg: 'bg-emerald-100 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-800/80',
    fillBg: 'bg-emerald-600 dark:bg-emerald-500',
    diamondBg: 'bg-emerald-600 dark:bg-emerald-500 border-white dark:border-[#111827]',
    dotBg: 'bg-emerald-600 dark:bg-emerald-400',
    textAccent: 'text-emerald-700 dark:text-emerald-300',
  },
};

export const RoadmapTimeline: React.FC = () => {
  const {
    firebaseUser,
    memberProfile,
    isAdmin,
    members,
    tasks,
    roadmapItems,
    createRoadmapItem,
    updateRoadmapItem,
    deleteRoadmapItem,
    setActiveView,
    navigateToSearchResult,
    pushToast,
    language,
    t,
  } = usePortal();

  const [horizon, setHorizon] = useState<HorizonMode>('quarter');
  const [divisionFilter, setDivisionFilter] = useState<'all' | Division>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [showTasksOverlay, setShowTasksOverlay] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<RoadmapItem | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Form fields
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [itemType, setItemType] = useState<RoadmapItemType>('phase');
  const [division, setDivision] = useState<Division>(memberProfile?.division || 'Product');
  const [ownerUid, setOwnerUid] = useState<string>(firebaseUser?.uid || '');
  const [startDate, setStartDate] = useState<string>(() => getLocalDateStr());
  const [endDate, setEndDate] = useState<string>(() => toYmdLocal(addDaysLocal(new Date(), 21)));
  const [progress, setProgress] = useState<number>(25);
  const [status, setStatus] = useState<RoadmapStatus>('in_progress');

  const todayStr = getLocalDateStr();
  const locale = language === 'id' ? 'id-ID' : 'en-US';
  const activeMembers = useMemo(
    () => members.filter((m) => m.status === 'active'),
    [members]
  );

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModalOpen(false);
        setConfirmDeleteId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen]);

  const filteredItems = useMemo(() => {
    return roadmapItems.filter((item) => {
      if (divisionFilter !== 'all' && item.division !== divisionFilter) return false;
      if (typeFilter !== 'all' && item.itemType !== typeFilter) return false;
      return true;
    });
  }, [roadmapItems, divisionFilter, typeFilter]);

  const overlayTasks = useMemo(() => {
    if (!showTasksOverlay) return [];
    return tasks
      .filter((task) => {
        if (task.status === 'completed') return false;
        if (divisionFilter !== 'all' && task.category !== divisionFilter) return false;
        return Boolean(task.dueDate);
      })
      .slice(0, 12);
  }, [showTasksOverlay, tasks, divisionFilter]);

  // Compute timeline [windowStart, windowEnd]
  const timelineRange = useMemo(() => {
    const todayDate = parseYmdLocal(todayStr);

    if (horizon === 'month') {
      const start = addDaysLocal(todayDate, -5);
      const end = addDaysLocal(todayDate, 28);
      return { start, end, totalDays: Math.max(1, diffDaysLocal(start, end) + 1) };
    }

    if (horizon === 'quarter') {
      const start = addDaysLocal(todayDate, -10);
      const end = addDaysLocal(todayDate, 80);
      return { start, end, totalDays: Math.max(1, diffDaysLocal(start, end) + 1) };
    }

    // Full span
    let minDate = addDaysLocal(todayDate, -10);
    let maxDate = addDaysLocal(todayDate, 45);
    filteredItems.forEach((item) => {
      const s = parseYmdLocal(item.startDate);
      const e = parseYmdLocal(item.endDate || item.startDate);
      if (s < minDate) minDate = addDaysLocal(s, -4);
      if (e > maxDate) maxDate = addDaysLocal(e, 7);
    });
    overlayTasks.forEach((task) => {
      const d = parseYmdLocal(task.dueDate);
      if (d < minDate) minDate = addDaysLocal(d, -4);
      if (d > maxDate) maxDate = addDaysLocal(d, 7);
    });

    const totalDays = Math.max(30, Math.min(365, diffDaysLocal(minDate, maxDate) + 1));
    return {
      start: minDate,
      end: addDaysLocal(minDate, totalDays - 1),
      totalDays,
    };
  }, [horizon, todayStr, filteredItems, overlayTasks]);

  const monthSegments = useMemo(() => {
    const segments: Array<{ key: string; label: string; leftPct: number; widthPct: number }> = [];
    const total = timelineRange.totalDays;
    let cursor = new Date(
      timelineRange.start.getFullYear(),
      timelineRange.start.getMonth(),
      timelineRange.start.getDate(),
      12,
      0,
      0
    );

    while (cursor <= timelineRange.end) {
      const year = cursor.getFullYear();
      const month = cursor.getMonth();
      const monthEnd = new Date(year, month + 1, 0, 12, 0, 0);
      const segEnd = monthEnd < timelineRange.end ? monthEnd : timelineRange.end;
      const offsetDays = diffDaysLocal(timelineRange.start, cursor);
      const spanDays = diffDaysLocal(cursor, segEnd) + 1;
      segments.push({
        key: `${year}-${month + 1}`,
        label: cursor.toLocaleDateString(locale, { month: 'short', year: 'numeric' }),
        leftPct: (offsetDays / total) * 100,
        widthPct: (spanDays / total) * 100,
      });
      cursor = new Date(year, month + 1, 1, 12, 0, 0);
    }
    return segments;
  }, [timelineRange, locale]);

  const gridTicks = useMemo(() => {
    const ticks: Array<{ key: string; label: string; leftPct: number }> = [];
    const total = timelineRange.totalDays;
    const stepDays = total <= 40 ? 5 : total <= 110 ? 7 : 14;
    for (let offset = 0; offset < total; offset += stepDays) {
      const date = addDaysLocal(timelineRange.start, offset);
      ticks.push({
        key: `${offset}`,
        label: date.toLocaleDateString(locale, { day: 'numeric', month: 'short' }),
        leftPct: (offset / total) * 100,
      });
    }
    return ticks;
  }, [timelineRange, locale]);

  const todayLeftPct = useMemo(() => {
    const todayDate = parseYmdLocal(todayStr);
    const offset = diffDaysLocal(timelineRange.start, todayDate);
    if (offset < 0 || offset > timelineRange.totalDays) return null;
    return ((offset + 0.5) / timelineRange.totalDays) * 100;
  }, [timelineRange, todayStr]);

  const summaryStats = useMemo(() => {
    const phasesCount = roadmapItems.filter((i) => i.itemType === 'phase').length;
    const milestonesCount = roadmapItems.filter((i) => i.itemType === 'milestone').length;
    const avgProgress =
      roadmapItems.length > 0
        ? Math.round(roadmapItems.reduce((acc, item) => acc + item.progress, 0) / roadmapItems.length)
        : 0;
    return { phasesCount, milestonesCount, avgProgress };
  }, [roadmapItems]);

  const openCreateModal = (type: RoadmapItemType) => {
    const baseDate = parseYmdLocal(todayStr);
    setEditingItem(null);
    setConfirmDeleteId(null);
    setTitle('');
    setDescription('');
    setItemType(type);
    setDivision(divisionFilter !== 'all' ? divisionFilter : memberProfile?.division || 'Product');
    setOwnerUid(firebaseUser?.uid || activeMembers[0]?.uid || '');
    if (type === 'milestone') {
      const target = toYmdLocal(addDaysLocal(baseDate, 14));
      setStartDate(target);
      setEndDate(target);
      setProgress(0);
      setStatus('planned');
    } else {
      setStartDate(todayStr);
      setEndDate(toYmdLocal(addDaysLocal(baseDate, 21)));
      setProgress(20);
      setStatus('in_progress');
    }
    setModalOpen(true);
  };

  const openEditModal = (item: RoadmapItem) => {
    setEditingItem(item);
    setConfirmDeleteId(null);
    setTitle(item.title);
    setDescription(item.description);
    setItemType(item.itemType);
    setDivision(item.division);
    setOwnerUid(item.ownerUid);
    setStartDate(item.startDate);
    setEndDate(item.endDate || item.startDate);
    setProgress(item.progress);
    setStatus(item.status);
    setModalOpen(true);
  };

  const canFullEdit = (item: RoadmapItem | null) => {
    if (!item) return true;
    return isAdmin || item.creatorUid === firebaseUser?.uid;
  };

  const canUpdateProgress = (item: RoadmapItem | null) => {
    if (!item) return true;
    return canFullEdit(item) || item.ownerUid === firebaseUser?.uid;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || title.trim().length < 2) return;
    setSaving(true);
    try {
      const effectiveEnd = itemType === 'milestone' ? startDate : endDate < startDate ? startDate : endDate;
      if (editingItem) {
        await updateRoadmapItem(editingItem, {
          title,
          description,
          itemType,
          division,
          startDate,
          endDate: effectiveEnd,
          progress,
          status,
          ownerUid,
        });
      } else {
        await createRoadmapItem({
          title,
          description,
          itemType,
          division,
          startDate,
          endDate: effectiveEnd,
          progress,
          status,
          ownerUid: ownerUid || firebaseUser?.uid || '',
        });
      }
      setModalOpen(false);
    } catch (err) {
      pushToast(
        language === 'id' ? 'Gagal menyimpan roadmap' : 'Failed to save roadmap item',
        extractReadableError(err),
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleMarkCompleted = async () => {
    if (!editingItem) return;
    setSaving(true);
    try {
      await updateRoadmapItem(editingItem, { status: 'completed', progress: 100 });
      setModalOpen(false);
    } catch (err) {
      pushToast(
        language === 'id' ? 'Gagal memperbarui status' : 'Failed to update status',
        extractReadableError(err),
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (itemId: string) => {
    setSaving(true);
    try {
      await deleteRoadmapItem(itemId);
      setConfirmDeleteId(null);
      setModalOpen(false);
    } catch (err) {
      pushToast(
        language === 'id' ? 'Gagal menghapus item' : 'Failed to delete item',
        extractReadableError(err),
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const plotMinWidthClass =
    timelineRange.totalDays > 120
      ? 'min-w-[1120px]'
      : timelineRange.totalDays > 50
      ? 'min-w-[920px]'
      : 'min-w-[780px]';

  const hasAnyRows = filteredItems.length > 0 || overlayTasks.length > 0;
  const hasFiltersActive = divisionFilter !== 'all' || typeFilter !== 'all';

  return (
    <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden">
      {/* Header & Controls */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <div className="flex items-center gap-2">
              <GanttChartSquare className="w-4 h-4 text-blue-600 dark:text-amber-400 shrink-0" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                {t.overview.roadmap.title}
              </h2>
            </div>
            {roadmapItems.length > 0 && (
              <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                {summaryStats.phasesCount} {t.overview.roadmap.phasesShort} ·{' '}
                {summaryStats.milestonesCount} {t.overview.roadmap.milestonesShort} ·{' '}
                <span className="font-semibold text-blue-600 dark:text-amber-400">
                  {summaryStats.avgProgress}%
                </span>
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            {t.overview.roadmap.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Horizon Segmented Switcher */}
          <div
            role="group"
            aria-label={t.overview.roadmap.title}
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#090E1A] p-0.5"
          >
            {(
              [
                ['month', t.overview.roadmap.zoomMonth],
                ['quarter', t.overview.roadmap.zoomQuarter],
                ['all', t.overview.roadmap.zoomAll],
              ] as Array<[HorizonMode, string]>
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setHorizon(mode)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  horizon === mode
                    ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Division Filter */}
          <div className="relative flex items-center">
            <Filter className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
            <select
              value={divisionFilter}
              onChange={(e) => setDivisionFilter(e.target.value as 'all' | Division)}
              aria-label={t.overview.roadmap.allDivisions}
              className="pl-7 pr-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#090E1A] text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:border-blue-500 cursor-pointer"
            >
              <option value="all">{t.overview.roadmap.allDivisions}</option>
              {DIVISIONS.map((div) => (
                <option key={div} value={div}>
                  {div}
                </option>
              ))}
            </select>
          </div>

          {/* Item Type Filter */}
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}
            aria-label={t.overview.roadmap.filterAll}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#090E1A] text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="all">{t.overview.roadmap.filterAll}</option>
            <option value="phase">{t.overview.roadmap.filterPhases}</option>
            <option value="milestone">{t.overview.roadmap.filterMilestones}</option>
          </select>

          {/* Overlay Project Tasks Toggle */}
          {tasks.some((tk) => tk.status !== 'completed') && (
            <button
              type="button"
              onClick={() => setShowTasksOverlay((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showTasksOverlay
                  ? 'border-blue-500/60 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#090E1A] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50'
              }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>{t.overview.roadmap.showTasksOverlay}</span>
            </button>
          )}

          {/* Create CTAs */}
          <button
            type="button"
            onClick={() => openCreateModal('milestone')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#090E1A] hover:bg-slate-50 dark:hover:bg-slate-800/60 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Diamond className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span>{t.overview.roadmap.addMilestone}</span>
          </button>

          <button
            type="button"
            onClick={() => openCreateModal('phase')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>{t.overview.roadmap.addPhase}</span>
          </button>
        </div>
      </div>

      {/* Legend Strip */}
      <div className="px-5 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#090E1A]/60 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-600 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-4">
          {ROADMAP_STATUSES.map((st) => (
            <span key={st} className="inline-flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-xs ${STATUS_STYLE[st].dotBg}`} />
              <span>{t.overview.roadmap.statusLabels[st]}</span>
            </span>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-2 rounded-xs bg-blue-600/80 inline-block" />
            <span>{t.overview.roadmap.phaseLabel}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rotate-45 bg-amber-500 inline-block" />
            <span>{t.overview.roadmap.milestoneLabel}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-0.5 h-3 bg-amber-500 inline-block" />
            <span>{t.overview.roadmap.todayLabel}</span>
          </span>
        </div>
      </div>

      {/* Empty State or Gantt Chart */}
      {!hasAnyRows ? (
        <div className="px-6 py-12 text-center">
          <div className="w-11 h-11 rounded-xl bg-blue-600/10 text-blue-600 dark:text-amber-400 mx-auto flex items-center justify-center">
            <CalendarRange className="w-5 h-5" />
          </div>
          <h3 className="mt-3 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            {hasFiltersActive ? t.overview.roadmap.emptyFiltered : t.overview.roadmap.emptyTitle}
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            {t.overview.roadmap.emptyBody}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            {hasFiltersActive ? (
              <button
                type="button"
                onClick={() => {
                  setDivisionFilter('all');
                  setTypeFilter('all');
                }}
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                {t.overview.roadmap.resetFilters}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => openCreateModal('phase')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t.overview.roadmap.addPhase}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openCreateModal('milestone')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Diamond className="w-3.5 h-3.5 text-amber-500" />
                  <span>{t.overview.roadmap.addMilestone}</span>
                </button>
                {tasks.some((tk) => tk.status !== 'completed') && (
                  <button
                    type="button"
                    onClick={() => setShowTasksOverlay(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>{t.overview.roadmap.showTasksOverlay}</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <div className={`${plotMinWidthClass} w-full`}>
            {/* Timeline Axis Header */}
            <div className="flex border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#090E1A]/80">
              <div className="w-[240px] sm:w-[280px] shrink-0 sticky left-0 z-20 bg-slate-50 dark:bg-[#0E1525] border-r border-slate-200 dark:border-slate-800 px-4 py-2.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <span>{t.overview.roadmap.itemColumnHeader}</span>
                <span className="font-mono-tabular">{t.tasks.progress}</span>
              </div>

              <div className="flex-1 relative">
                {/* Month Band */}
                <div className="relative h-6 border-b border-slate-200/80 dark:border-slate-800/80">
                  {monthSegments.map((seg) => (
                    <div
                      key={seg.key}
                      style={{ left: `${seg.leftPct}%`, width: `${seg.widthPct}%` }}
                      className="absolute top-0 bottom-0 border-r border-slate-200/80 dark:border-slate-800/80 px-2 flex items-center text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate"
                    >
                      {seg.label}
                    </div>
                  ))}
                </div>

                {/* Day / Week Ticks */}
                <div className="relative h-6">
                  {gridTicks.map((tick) => (
                    <div
                      key={tick.key}
                      style={{ left: `${tick.leftPct}%` }}
                      className="absolute top-0 bottom-0 pl-1.5 flex items-center text-[10px] font-mono-tabular text-slate-500 dark:text-slate-400 border-l border-slate-200/70 dark:border-slate-800/70 whitespace-nowrap"
                    >
                      {tick.label}
                    </div>
                  ))}
                  {todayLeftPct !== null && (
                    <div
                      style={{ left: `${todayLeftPct}%` }}
                      className="absolute top-0.5 -translate-x-1/2 z-10 px-1.5 py-0.5 rounded bg-amber-500 text-[10px] font-semibold text-slate-950 whitespace-nowrap shadow-xs"
                    >
                      {t.overview.roadmap.todayLabel}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Gantt Rows */}
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80 relative">
              {filteredItems.map((item) => {
                const style = STATUS_STYLE[item.status];
                const itemStart = parseYmdLocal(item.startDate);
                const itemEnd = parseYmdLocal(item.endDate || item.startDate);
                const durationDays = Math.max(1, diffDaysLocal(itemStart, itemEnd) + 1);

                const rawStartOffset = diffDaysLocal(timelineRange.start, itemStart);
                const rawEndOffset = diffDaysLocal(timelineRange.start, itemEnd) + 1;

                const clampedStart = Math.max(0, Math.min(timelineRange.totalDays, rawStartOffset));
                const clampedEnd = Math.max(
                  clampedStart,
                  Math.min(timelineRange.totalDays, rawEndOffset)
                );

                const leftPct = (clampedStart / timelineRange.totalDays) * 100;
                const widthPct = Math.max(
                  1.5,
                  ((clampedEnd - clampedStart) / timelineRange.totalDays) * 100
                );
                const isVisibleInRange =
                  rawEndOffset >= 0 && rawStartOffset <= timelineRange.totalDays;

                const milestoneCenterOffset = Math.max(
                  0,
                  Math.min(timelineRange.totalDays - 0.5, rawStartOffset + 0.5)
                );
                const milestoneLeftPct = (milestoneCenterOffset / timelineRange.totalDays) * 100;
                const labelOnLeft = milestoneLeftPct > 72;

                return (
                  <div
                    key={item.id}
                    onClick={() => openEditModal(item)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openEditModal(item);
                      }
                    }}
                    className="flex items-stretch group hover:bg-slate-50/90 dark:hover:bg-slate-800/30 transition-colors cursor-pointer"
                  >
                    {/* Sticky Row Label */}
                    <div className="w-[240px] sm:w-[280px] shrink-0 sticky left-0 z-10 bg-white dark:bg-[#111827] group-hover:bg-slate-50 dark:group-hover:bg-[#151F32] border-r border-slate-200 dark:border-slate-800 px-4 py-2.5 flex items-center justify-between gap-2.5 transition-colors">
                      <div className="min-w-0 flex items-start gap-2">
                        {item.itemType === 'milestone' ? (
                          <Diamond className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                        ) : (
                          <span
                            className={`w-2.5 h-2.5 rounded-xs shrink-0 mt-1 ${style.dotBg}`}
                          />
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {item.title}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {item.division} · {item.ownerName}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`font-mono-tabular text-xs font-semibold shrink-0 ${style.textAccent}`}
                      >
                        {item.itemType === 'milestone'
                          ? item.startDate.slice(5)
                          : `${item.progress}%`}
                      </span>
                    </div>

                    {/* Gantt Bar / Milestone Track */}
                    <div className="flex-1 relative min-h-[48px] flex items-center">
                      {/* Grid Lines */}
                      {gridTicks.map((tick) => (
                        <div
                          key={tick.key}
                          style={{ left: `${tick.leftPct}%` }}
                          className="absolute top-0 bottom-0 border-l border-slate-200/50 dark:border-slate-800/60 pointer-events-none"
                        />
                      ))}

                      {/* Today Vertical Line */}
                      {todayLeftPct !== null && (
                        <div
                          style={{ left: `${todayLeftPct}%` }}
                          className="absolute top-0 bottom-0 w-px bg-amber-500/80 z-10 pointer-events-none"
                        />
                      )}

                      {isVisibleInRange && item.itemType === 'phase' && (
                        <div
                          style={{
                            left: `${leftPct}%`,
                            width: `${widthPct}%`,
                          }}
                          title={`${item.title} (${item.startDate} → ${item.endDate}) · ${item.progress}%`}
                          className={`absolute h-7 rounded-md border overflow-hidden flex items-center shadow-2xs transition-all group-hover:ring-2 group-hover:ring-blue-500/35 ${style.trackBg}`}
                        >
                          <div
                            style={{ width: `${Math.max(4, item.progress)}%` }}
                            className={`h-full transition-all duration-300 ${style.fillBg}`}
                          />
                          <div className="absolute inset-0 px-2 flex items-center justify-between gap-2 text-[11px] font-medium">
                            <span className="truncate font-semibold text-slate-900 dark:text-white drop-shadow-[0_1px_1px_rgba(255,255,255,0.45)] dark:drop-shadow-[0_1px_1px_rgba(0,0,0,0.65)]">
                              {item.title}
                            </span>
                            <span className="font-mono-tabular text-[10px] font-semibold text-slate-800 dark:text-slate-100 shrink-0">
                              {durationDays}d
                            </span>
                          </div>
                        </div>
                      )}

                      {isVisibleInRange && item.itemType === 'milestone' && (
                        <div
                          style={{ left: `${milestoneLeftPct}%` }}
                          title={`${item.title} (${item.startDate})`}
                          className="absolute top-0 bottom-0 z-10 flex items-center"
                        >
                          <div className="absolute top-1.5 bottom-1.5 w-px border-l border-dashed border-amber-500/60 -translate-x-1/2 pointer-events-none" />
                          <div
                            className={`w-3.5 h-3.5 rotate-45 border-2 -translate-x-1/2 shadow-xs transition-transform group-hover:scale-115 ${style.diamondBg}`}
                          />
                          <span
                            className={`absolute whitespace-nowrap text-[11px] font-semibold px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#090E1A]/95 text-slate-800 dark:text-slate-100 shadow-2xs ${
                              labelOnLeft ? 'right-3' : 'left-3'
                            }`}
                          >
                            {item.title}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Optional Overlay of Active Project Tasks */}
              {showTasksOverlay && overlayTasks.length > 0 && (
                <>
                  <div className="flex bg-slate-50/80 dark:bg-[#090E1A]/70">
                    <div className="w-[240px] sm:w-[280px] shrink-0 sticky left-0 z-10 bg-slate-50 dark:bg-[#0E1525] border-r border-slate-200 dark:border-slate-800 px-4 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {t.overview.roadmap.linkedTasksGroup} ({overlayTasks.length})
                    </div>
                    <div className="flex-1" />
                  </div>

                  {overlayTasks.map((task) => {
                    const startYmd = task.createdAt
                      ? toYmdLocal(task.createdAt.toDate())
                      : todayStr;
                    const sDate = parseYmdLocal(startYmd);
                    const eDate = parseYmdLocal(task.dueDate);
                    const normStart = sDate > eDate ? addDaysLocal(eDate, -3) : sDate;
                    const rawStart = diffDaysLocal(timelineRange.start, normStart);
                    const rawEnd = diffDaysLocal(timelineRange.start, eDate) + 1;
                    const clampedStart = Math.max(0, Math.min(timelineRange.totalDays, rawStart));
                    const clampedEnd = Math.max(
                      clampedStart,
                      Math.min(timelineRange.totalDays, rawEnd)
                    );
                    const leftPct = (clampedStart / timelineRange.totalDays) * 100;
                    const widthPct = Math.max(
                      1.2,
                      ((clampedEnd - clampedStart) / timelineRange.totalDays) * 100
                    );
                    const isVisible = rawEnd >= 0 && rawStart <= timelineRange.totalDays;

                    return (
                      <div
                        key={`task-${task.id}`}
                        onClick={() => navigateToSearchResult({ view: 'tasks', itemId: task.id })}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            navigateToSearchResult({ view: 'tasks', itemId: task.id });
                          }
                        }}
                        className="flex items-stretch group hover:bg-blue-50/40 dark:hover:bg-blue-950/20 transition-colors cursor-pointer"
                      >
                        <div className="w-[240px] sm:w-[280px] shrink-0 sticky left-0 z-10 bg-white dark:bg-[#111827] group-hover:bg-slate-50 dark:group-hover:bg-[#151F32] border-r border-slate-200 dark:border-slate-800 px-4 py-2 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
                              {task.title}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {task.category} · {task.assigneeName}
                            </div>
                          </div>
                          <span className="font-mono-tabular text-[11px] font-medium text-blue-600 dark:text-blue-400 shrink-0">
                            {task.progress}%
                          </span>
                        </div>

                        <div className="flex-1 relative min-h-[40px] flex items-center">
                          {gridTicks.map((tick) => (
                            <div
                              key={tick.key}
                              style={{ left: `${tick.leftPct}%` }}
                              className="absolute top-0 bottom-0 border-l border-slate-200/50 dark:border-slate-800/60 pointer-events-none"
                            />
                          ))}
                          {todayLeftPct !== null && (
                            <div
                              style={{ left: `${todayLeftPct}%` }}
                              className="absolute top-0 bottom-0 w-px bg-amber-500/80 z-10 pointer-events-none"
                            />
                          )}
                          {isVisible && (
                            <div
                              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                              className={`absolute h-5 rounded border overflow-hidden flex items-center ${
                                task.hasBlocker
                                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700'
                                  : 'bg-slate-100 dark:bg-slate-800/80 border-slate-300 dark:border-slate-700'
                              }`}
                            >
                              <div
                                style={{ width: `${Math.max(4, task.progress)}%` }}
                                className={`h-full ${
                                  task.hasBlocker ? 'bg-amber-500/70' : 'bg-blue-500/65'
                                }`}
                              />
                              <span className="absolute inset-x-2 text-[10px] font-medium text-slate-800 dark:text-slate-100 truncate">
                                {task.dueDate.slice(5)} · {task.title}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Roadmap Item Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          onClick={() => {
            setModalOpen(false);
            setConfirmDeleteId(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="roadmap-modal-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <h3
                id="roadmap-modal-title"
                className="font-display text-base font-bold text-slate-900 dark:text-slate-100"
              >
                {editingItem
                  ? t.overview.roadmap.form.editTitle
                  : itemType === 'milestone'
                  ? t.overview.roadmap.form.createMilestoneTitle
                  : t.overview.roadmap.form.createPhaseTitle}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setConfirmDeleteId(null);
                }}
                aria-label={t.common.close}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSave(e)} className="p-5 space-y-4">
              {/* Item Type Switcher */}
              <div className="grid grid-cols-2 gap-2">
                {(['phase', 'milestone'] as RoadmapItemType[]).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    disabled={!canFullEdit(editingItem)}
                    onClick={() => {
                      setItemType(kind);
                      if (kind === 'milestone') {
                        setEndDate(startDate);
                      } else if (endDate <= startDate) {
                        setEndDate(toYmdLocal(addDaysLocal(parseYmdLocal(startDate), 14)));
                      }
                    }}
                    className={`px-3 py-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 ${
                      itemType === kind
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {kind === 'milestone' ? (
                      <Diamond className="w-3.5 h-3.5 text-amber-500" />
                    ) : (
                      <GanttChartSquare className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {kind === 'milestone'
                        ? t.overview.roadmap.milestoneLabel
                        : t.overview.roadmap.phaseLabel}
                    </span>
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t.overview.roadmap.form.titleLabel}
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={140}
                  disabled={!canFullEdit(editingItem)}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t.overview.roadmap.form.titlePlaceholder}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t.overview.roadmap.form.descLabel}
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  disabled={!canFullEdit(editingItem)}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t.overview.roadmap.form.descPlaceholder}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 disabled:opacity-60"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.overview.roadmap.form.divisionLabel}
                  </label>
                  <select
                    disabled={!canFullEdit(editingItem)}
                    value={division}
                    onChange={(e) => setDivision(e.target.value as Division)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 disabled:opacity-60"
                  >
                    {DIVISIONS.map((div) => (
                      <option key={div} value={div}>
                        {div}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.overview.roadmap.form.ownerLabel}
                  </label>
                  <select
                    disabled={!canFullEdit(editingItem)}
                    value={ownerUid}
                    onChange={(e) => setOwnerUid(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 disabled:opacity-60"
                  >
                    {activeMembers.map((m) => (
                      <option key={m.uid} value={m.uid}>
                        {m.displayName} ({m.division})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {itemType === 'milestone'
                      ? t.overview.roadmap.form.targetDateLabel
                      : t.overview.roadmap.form.startDateLabel}
                  </label>
                  <input
                    type="date"
                    required
                    disabled={!canFullEdit(editingItem)}
                    value={startDate}
                    onChange={(e) => {
                      const next = e.target.value;
                      setStartDate(next);
                      if (itemType === 'milestone' || endDate < next) {
                        setEndDate(next);
                      }
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-xs font-mono-tabular text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 disabled:opacity-60"
                  />
                </div>

                {itemType === 'phase' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {t.overview.roadmap.form.endDateLabel}
                    </label>
                    <input
                      type="date"
                      required
                      min={startDate}
                      disabled={!canFullEdit(editingItem)}
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-xs font-mono-tabular text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 disabled:opacity-60"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.overview.roadmap.form.statusLabel}
                  </label>
                  <select
                    disabled={!canUpdateProgress(editingItem)}
                    value={status}
                    onChange={(e) => {
                      const next = e.target.value as RoadmapStatus;
                      setStatus(next);
                      if (next === 'completed') setProgress(100);
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 disabled:opacity-60"
                  >
                    {ROADMAP_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {t.overview.roadmap.statusLabels[st]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {t.overview.roadmap.form.progressLabel}
                    </span>
                    <span className="font-mono-tabular font-semibold text-blue-600 dark:text-amber-400">
                      {progress}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    disabled={!canUpdateProgress(editingItem)}
                    value={progress}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setProgress(val);
                      if (val === 100) setStatus('completed');
                      else if (val > 0 && status === 'planned') setStatus('in_progress');
                    }}
                    className="w-full accent-blue-600 cursor-pointer disabled:opacity-60"
                  />
                </div>
              </div>

              {/* Footer Actions */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {editingItem && canFullEdit(editingItem) && (
                    confirmDeleteId === editingItem.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleDelete(editingItem.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-xs font-semibold text-white cursor-pointer"
                        >
                          {t.common.confirm}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          {t.common.cancel}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(editingItem.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{t.overview.roadmap.form.deleteItem}</span>
                      </button>
                    )
                  )}

                  {editingItem && (
                    <button
                      type="button"
                      onClick={() => {
                        setModalOpen(false);
                        setActiveView('tasks');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <span>{t.overview.roadmap.form.openTasks}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 ml-auto">
                  {editingItem && editingItem.status !== 'completed' && canUpdateProgress(editingItem) && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleMarkCompleted()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-semibold text-emerald-700 dark:text-emerald-300 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{t.overview.roadmap.form.markComplete}</span>
                    </button>
                  )}

                  {canUpdateProgress(editingItem) && (
                    <button
                      type="submit"
                      disabled={saving || title.trim().length < 2}
                      className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                    >
                      {editingItem
                        ? t.overview.roadmap.form.saveEdit
                        : t.overview.roadmap.form.saveCreate}
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};
