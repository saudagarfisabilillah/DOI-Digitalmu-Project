import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Clock,
  Edit3,
  Kanban,
  LayoutList,
  ListChecks,
  Lock,
  Mic,
  PanelRight,
  Plus,
  Search,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { getLocalDateStr } from '../lib/dateUtils';
import { extractReadableError } from '../lib/http';
import { dispatchBrowserPush } from '../lib/notifications';
import type { Division, ProjectTask, TaskPriority, TaskStatus } from '../types/portal';
import { TaskAssistantPanel } from './TaskAssistantPanel';
import { TaskInsightsSidebar } from './TaskInsightsSidebar';
import { TaskKanbanBoard } from './TaskKanbanBoard';
import { WorkLogRecorderPanel } from './WorkLogRecorderPanel';

interface DeadlineUrgency {
  isWithin24h: boolean;
  isOverdue: boolean;
  hoursLeft: number;
  minutesLeft: number;
}

function parseDeadlineMs(dueDate: string): number {
  if (!dueDate) return NaN;
  if (dueDate.includes('T')) {
    return new Date(dueDate).getTime();
  }
  const parts = dueDate.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    return NaN;
  }
  const [y, m, d] = parts;
  return new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
}

function getDeadlineUrgency(task: ProjectTask, nowMs: number): DeadlineUrgency {
  if (task.status === 'completed') {
    return { isWithin24h: false, isOverdue: false, hoursLeft: 0, minutesLeft: 0 };
  }
  const deadlineMs = parseDeadlineMs(task.dueDate);
  if (Number.isNaN(deadlineMs)) {
    return { isWithin24h: false, isOverdue: false, hoursLeft: 0, minutesLeft: 0 };
  }
  const msRemaining = deadlineMs - nowMs;
  const isOverdue = msRemaining < 0;
  const isWithin24h = msRemaining >= 0 && msRemaining <= 24 * 60 * 60 * 1000;
  const hoursLeft = Math.floor(Math.max(0, msRemaining) / 3600000);
  const minutesLeft = Math.max(1, Math.ceil((Math.max(0, msRemaining) % 3600000) / 60000));
  return { isWithin24h, isOverdue, hoursLeft, minutesLeft };
}

const ALERTED_STORAGE_KEY = 'doi_deadline_alerted_v1';

const STATUS_OPTIONS: TaskStatus[] = ['todo', 'in_progress', 'review', 'completed'];
const PRIORITY_OPTIONS: TaskPriority[] = ['low', 'medium', 'high', 'urgent'];
const DIVISIONS: Division[] = ['Engineering', 'Design', 'Product', 'Marketing', 'Operations'];

export const TasksView: React.FC = () => {
  const {
    tasks,
    members,
    memberProfile,
    isAdmin,
    pushPermission,
    pushMasterEnabled,
    notificationPrefs,
    enablePushAlerts,
    pushToast,
    t,
    createTask,
    updateTaskMeta,
    deleteTask,
    subscribeTaskReports,
    taskReports,
    submitTaskReport,
    navigationFocus,
    clearNavigationFocus,
  } = usePortal();

  const [viewMode, setViewMode] = useState<'list' | 'kanban'>('list');
  const [statusFilter, setStatusFilter] = useState<'all' | TaskStatus>('all');
  const [divisionFilter, setDivisionFilter] = useState<'all' | Division>('all');
  const [myTasksOnly, setMyTasksOnly] = useState(false);
  const [urgent24hOnly, setUrgent24hOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [showAssistant, setShowAssistant] = useState(false);
  const [showWorkLog, setShowWorkLog] = useState(false);
  const [showInsights, setShowInsights] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [dismissedBannerSig, setDismissedBannerSig] = useState('');
  const alertedSetRef = useRef<Set<string> | null>(null);

  // Create form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [category, setCategory] = useState<Division>('Engineering');
  const [assigneeUid, setAssigneeUid] = useState(memberProfile?.uid || '');
  const [dueDate, setDueDate] = useState(() => getLocalDateStr(new Date(Date.now() + 5 * 86400000)));
  const [savingTask, setSavingTask] = useState(false);

  // Inline edit state for selected task
  const [editingMeta, setEditingMeta] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editPriority, setEditPriority] = useState<TaskPriority>('medium');
  const [editCategory, setEditCategory] = useState<Division>('Engineering');
  const [editAssigneeUid, setEditAssigneeUid] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);

  // Report drawer state
  const selectedTask = useMemo(
    () => tasks.find((item) => item.id === selectedTaskId) || null,
    [tasks, selectedTaskId]
  );

  const [reportProgress, setReportProgress] = useState(0);
  const [reportStatus, setReportStatus] = useState<TaskStatus>('in_progress');
  const [reportSummary, setReportSummary] = useState('');
  const [reportBlocker, setReportBlocker] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowCreate(false);
        setSelectedTaskId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!selectedTask) {
      setEditingMeta(false);
      return;
    }
    setReportProgress(selectedTask.progress);
    setReportStatus(selectedTask.status);
    setReportSummary('');
    setReportBlocker('');
    setEditingMeta(false);
    setEditTitle(selectedTask.title);
    setEditDesc(selectedTask.description);
    setEditPriority(selectedTask.priority);
    setEditCategory(selectedTask.category);
    setEditAssigneeUid(selectedTask.assigneeUid);
    setEditDueDate(selectedTask.dueDate);
    const unsub = subscribeTaskReports(selectedTask.id);
    return () => unsub();
  }, [selectedTask?.id, subscribeTaskReports]);

  useEffect(() => {
    if (navigationFocus?.view === 'tasks' && navigationFocus.itemId) {
      setSelectedTaskId(navigationFocus.itemId);
      clearNavigationFocus();
    }
  }, [navigationFocus, clearNavigationFocus]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60000);
    return () => window.clearInterval(timer);
  }, []);

  const todayStr = getLocalDateStr(new Date(nowMs));

  const urgencyByTaskId = useMemo(() => {
    const map = new Map<string, DeadlineUrgency>();
    tasks.forEach((item) => {
      map.set(item.id, getDeadlineUrgency(item, nowMs));
    });
    return map;
  }, [tasks, nowMs]);

  const urgent24hTasks = useMemo(
    () => tasks.filter((item) => urgencyByTaskId.get(item.id)?.isWithin24h),
    [tasks, urgencyByTaskId]
  );

  const urgentBannerSig = useMemo(
    () => urgent24hTasks.map((item) => `${item.id}:${item.dueDate}`).sort().join('|'),
    [urgent24hTasks]
  );

  // Automated high-priority browser & in-app alert trigger for deadlines within 24h
  useEffect(() => {
    if (urgent24hTasks.length === 0) return;

    if (!alertedSetRef.current) {
      try {
        const stored = sessionStorage.getItem(ALERTED_STORAGE_KEY);
        alertedSetRef.current = new Set(stored ? (JSON.parse(stored) as string[]) : []);
      } catch {
        alertedSetRef.current = new Set();
      }
    }

    const alerted = alertedSetRef.current;
    const newlyUrgent = urgent24hTasks.filter((item) => !alerted.has(`${item.id}:${item.dueDate}`));
    if (newlyUrgent.length === 0) return;

    newlyUrgent.forEach((item) => {
      alerted.add(`${item.id}:${item.dueDate}`);
      const urg = urgencyByTaskId.get(item.id);
      const timeLabel =
        urg && urg.hoursLeft >= 1
          ? `${urg.hoursLeft}${t.tasks.deadlineAlerts.hoursLeft}`
          : `${urg?.minutesLeft ?? 1}${t.tasks.deadlineAlerts.minutesLeft}`;
      const alertTitle = `${t.tasks.deadlineAlerts.browserAlertTitle}: ${item.title}`;
      const alertBody = `${item.assigneeName} · ${t.tasks.deadlineAlerts.browserAlertBody} ${timeLabel} (${item.dueDate})`;

      pushToast(alertTitle, alertBody, 'warning');
      if (pushMasterEnabled && notificationPrefs.deadlineReminders) {
        void dispatchBrowserPush(alertTitle, alertBody, `deadline-24h-${item.id}`, {
          priority: 'high',
          requireInteraction: true,
        });
      }
    });

    try {
      sessionStorage.setItem(ALERTED_STORAGE_KEY, JSON.stringify(Array.from(alerted).slice(-100)));
    } catch {
      // Ignore storage quota issues
    }
  }, [urgent24hTasks, urgencyByTaskId, pushToast, pushMasterEnabled, notificationPrefs.deadlineReminders, t]);

  const kanbanTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((item) => {
      if (divisionFilter !== 'all' && item.category !== divisionFilter) return false;
      if (myTasksOnly && item.assigneeUid !== memberProfile?.uid) return false;
      if (urgent24hOnly && !urgencyByTaskId.get(item.id)?.isWithin24h) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.assigneeName.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [tasks, divisionFilter, myTasksOnly, urgent24hOnly, urgencyByTaskId, memberProfile?.uid, search]);

  const filteredTasks = useMemo(() => {
    if (statusFilter === 'all') return kanbanTasks;
    return kanbanTasks.filter((item) => item.status === statusFilter);
  }, [kanbanTasks, statusFilter]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 2) return;
    setSavingTask(true);
    try {
      await createTask({
        title,
        description,
        priority,
        category,
        assigneeUid: assigneeUid || memberProfile?.uid || '',
        dueDate,
      });
      setTitle('');
      setDescription('');
      setShowCreate(false);
    } catch (err) {
      pushToast(t.tasks.newTask, extractReadableError(err), 'error');
    } finally {
      setSavingTask(false);
    }
  };

  const handleSendReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTask || reportSummary.trim().length < 2) return;
    setSubmittingReport(true);
    try {
      await submitTaskReport({
        task: selectedTask,
        progressPercent: reportProgress,
        statusSnapshot: reportStatus,
        summary: reportSummary,
        blocker: reportBlocker,
      });
      setReportSummary('');
      setReportBlocker('');
    } catch (err) {
      pushToast(t.tasks.submitReport, extractReadableError(err), 'error');
    } finally {
      setSubmittingReport(false);
    }
  };

  const isLockedForMember = selectedTask?.status === 'completed' && !isAdmin;
  const canEditSelected =
    Boolean(selectedTask) &&
    (isAdmin ||
      selectedTask?.creatorUid === memberProfile?.uid ||
      selectedTask?.assigneeUid === memberProfile?.uid);

  const reportsList = selectedTask ? taskReports[selectedTask.id] || [] : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          {t.tasks.title}
        </h1>
        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setShowWorkLog((prev) => !prev)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showWorkLog
                ? 'border-blue-600 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162033]'
            }`}
          >
            <Mic className="w-4 h-4" />
            <span>{t.tasks.workLog.button}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowInsights((prev) => !prev)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showInsights
                ? 'border-blue-600 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162033]'
            }`}
          >
            <PanelRight className="w-4 h-4" />
            <span>{t.tasks.insights.button}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAssistant((prev) => !prev)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showAssistant
                ? 'border-blue-600 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162033]'
            }`}
          >
            <ListChecks className="w-4 h-4" />
            <span>{t.tasks.assistant.button}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAssigneeUid(memberProfile?.uid || '');
              setShowCreate(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t.tasks.newTask}</span>
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.tasks.searchPlaceholder}
              className="w-full pl-9 pr-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <select
            value={divisionFilter}
            onChange={(e) => setDivisionFilter(e.target.value as 'all' | Division)}
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <option value="all">{t.tasks.allDivisions}</option>
            {DIVISIONS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setMyTasksOnly((prev) => !prev)}
            className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              myTasksOnly
                ? 'border-blue-600 bg-blue-600 text-white'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162033]'
            }`}
          >
            {t.tasks.myTasksOnly}
          </button>

          {urgent24hTasks.length > 0 && (
            <button
              type="button"
              onClick={() => setUrgent24hOnly((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                urgent24hOnly
                  ? 'border-amber-500 bg-amber-500 text-slate-950'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{t.tasks.deadlineAlerts.filterUrgent}</span>
              <span className="font-mono-tabular">({urgent24hTasks.length})</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {viewMode === 'list' && (
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/70 overflow-x-auto">
              {(['all', ...STATUS_OPTIONS] as const).map((statusKey) => (
                <button
                  key={statusKey}
                  type="button"
                  onClick={() => setStatusFilter(statusKey)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === statusKey
                      ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {statusKey === 'all' ? t.tasks.allStatuses : t.tasks[statusKey]}
                </button>
              ))}
            </div>
          )}

          {/* List | Kanban Segmented View Switcher */}
          <div
            role="group"
            aria-label="Task view mode"
            className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/70 shrink-0"
          >
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <LayoutList className="w-3.5 h-3.5" />
              <span>{t.tasks.viewList}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'kanban'
                  ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Kanban className="w-3.5 h-3.5" />
              <span>{t.tasks.viewKanban}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Automated High-Priority 24-Hour Deadline Alert Banner */}
      {urgent24hTasks.length > 0 && dismissedBannerSig !== urgentBannerSig && (
        <section
          role="alert"
          className="rounded-xl border border-amber-500/50 bg-amber-500/10 dark:bg-amber-500/10 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <BellRing className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t.tasks.deadlineAlerts.bannerTitle}
              </h2>
              <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300">
                <span className="font-mono-tabular font-semibold">{urgent24hTasks.length}</span>{' '}
                {t.tasks.deadlineAlerts.bannerBody}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {urgent24hTasks.slice(0, 4).map((item) => {
                  const urg = urgencyByTaskId.get(item.id);
                  const countdown =
                    urg && urg.hoursLeft >= 1
                      ? `${urg.hoursLeft}${t.tasks.deadlineAlerts.hoursLeft}`
                      : `${urg?.minutesLeft ?? 1}${t.tasks.deadlineAlerts.minutesLeft}`;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedTaskId(item.id)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-amber-500/40 bg-white/80 dark:bg-[#111827] hover:border-amber-500 text-xs font-medium text-slate-900 dark:text-slate-100 cursor-pointer transition-colors"
                    >
                      <span className="truncate max-w-[180px]">{item.title}</span>
                      <span className="font-mono-tabular text-[11px] text-amber-700 dark:text-amber-300">
                        · {countdown}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {pushPermission === 'default' && (
              <button
                type="button"
                onClick={() => void enablePushAlerts()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <BellRing className="w-3.5 h-3.5" />
                <span>{t.tasks.deadlineAlerts.enableBrowserAlert}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setUrgent24hOnly((prev) => !prev)}
              className="px-3 py-1.5 rounded-lg border border-amber-500/40 bg-white/80 dark:bg-[#111827] hover:bg-amber-500/15 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer whitespace-nowrap"
            >
              {urgent24hOnly ? t.tasks.deadlineAlerts.clearFilter : t.tasks.deadlineAlerts.filterUrgent}
            </button>
            <button
              type="button"
              onClick={() => setDismissedBannerSig(urgentBannerSig)}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              aria-label={t.tasks.deadlineAlerts.dismiss}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* Automated Daily Stand-Up Work Log Recorder */}
      {showWorkLog && (
        <WorkLogRecorderPanel
          tasks={tasks}
          todayStr={todayStr}
          onSelectTask={(taskId) => setSelectedTaskId(taskId)}
          onClose={() => setShowWorkLog(false)}
        />
      )}

      {/* AI-Driven Task Summary & Priority Assistant */}
      {showAssistant && (
        <TaskAssistantPanel
          allTasks={tasks}
          filteredTasks={filteredTasks}
          todayStr={todayStr}
          isAdmin={isAdmin}
          currentUid={memberProfile?.uid || ''}
          onApplyPriority={async (taskId, nextPriority) => {
            await updateTaskMeta(taskId, { priority: nextPriority });
          }}
          onSelectTask={(taskId) => setSelectedTaskId(taskId)}
          onClose={() => setShowAssistant(false)}
        />
      )}

      {/* Main Tasks Content + AI Task Insights Sidebar */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className={showInsights ? 'xl:col-span-8 min-w-0' : 'xl:col-span-12 min-w-0'}>
          {viewMode === 'kanban' ? (
            <TaskKanbanBoard
              tasks={kanbanTasks}
              urgencyByTaskId={urgencyByTaskId}
              isAdmin={isAdmin}
              currentUid={memberProfile?.uid || ''}
              onSelectTask={(taskId) => setSelectedTaskId(taskId)}
              onMoveTaskStatus={async (task, targetStatus, nextProgress) => {
                await updateTaskMeta(task.id, {
                  status: targetStatus,
                  progress: nextProgress,
                });
              }}
              onCreateTask={() => {
                setAssigneeUid(memberProfile?.uid || '');
                setShowCreate(true);
              }}
            />
          ) : (
            <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden">
              {filteredTasks.length === 0 ? (
                <div className="px-6 py-14 text-center">
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    {t.tasks.emptyTitle}
                  </h3>
                  <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    {t.tasks.emptyBody}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setAssigneeUid(memberProfile?.uid || '');
                      setShowCreate(true);
                    }}
                    className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{t.tasks.newTask}</span>
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                        <th className="py-3 px-4">{t.tasks.taskTitle}</th>
                        <th className="py-3 px-4">{t.tasks.assignee}</th>
                        <th className="py-3 px-4">{t.tasks.priority}</th>
                        <th className="py-3 px-4">{t.tasks.dueDate}</th>
                        <th className="py-3 px-4 text-right">{t.tasks.progress}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                      {filteredTasks.map((task: ProjectTask) => {
                        const urg = urgencyByTaskId.get(task.id);
                        const isOverdue = Boolean(urg?.isOverdue);
                        const isWithin24h = Boolean(urg?.isWithin24h);
                        const countdownText =
                          urg && urg.hoursLeft >= 1
                            ? `${urg.hoursLeft}${t.tasks.deadlineAlerts.hoursLeft}`
                            : `${urg?.minutesLeft ?? 1}${t.tasks.deadlineAlerts.minutesLeft}`;

                        return (
                          <tr
                            key={task.id}
                            onClick={() => setSelectedTaskId(task.id)}
                            className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                          >
                            <td className="py-3.5 px-4 max-w-md">
                              <div className="flex items-center gap-2">
                                <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                                  {task.title}
                                </span>
                                {task.hasBlocker && task.status !== 'completed' && (
                                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                )}
                              </div>
                              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                <span>{t.tasks[task.status]}</span>
                                <span aria-hidden="true"> · </span>
                                <span>{task.category}</span>
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {task.assigneeName}
                            </td>
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <span
                                className={`text-xs font-medium ${
                                  task.priority === 'urgent'
                                    ? 'text-red-600 dark:text-red-400'
                                    : task.priority === 'high'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                {t.tasks[task.priority]}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 font-mono-tabular text-xs whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                <span
                                  className={
                                    isOverdue
                                      ? 'text-red-600 dark:text-red-400 font-medium'
                                      : isWithin24h
                                      ? 'text-amber-700 dark:text-amber-300 font-medium'
                                      : 'text-slate-600 dark:text-slate-400'
                                  }
                                >
                                  {task.dueDate}
                                </span>
                                {isOverdue && (
                                  <span className="font-sans text-[11px] font-medium text-red-600 dark:text-red-400">
                                    ({t.tasks.overdue})
                                  </span>
                                )}
                                {isWithin24h && (
                                  <span
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[11px] font-semibold"
                                    title={t.tasks.deadlineAlerts.bannerTitle}
                                  >
                                    <Clock className="w-3 h-3 shrink-0" />
                                    <span>{t.tasks.deadlineAlerts.badge24h}</span>
                                    <span aria-hidden="true">·</span>
                                    <span>{countdownText}</span>
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2.5">
                                <div className="w-20 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${
                                      task.status === 'completed' ? 'bg-emerald-600' : 'bg-blue-600'
                                    }`}
                                    style={{ width: `${task.progress}%` }}
                                  />
                                </div>
                                <span className="font-mono-tabular text-xs font-medium text-slate-700 dark:text-slate-300 w-9 text-right">
                                  {task.progress}%
                                </span>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        {showInsights && (
          <div className="xl:col-span-4 min-w-0">
            <TaskInsightsSidebar
              tasks={tasks}
              members={members}
              todayStr={todayStr}
              activeSearchQuery={search}
              onFilterByMember={(memberName) => setSearch(memberName)}
              onClose={() => setShowInsights(false)}
            />
          </div>
        )}
      </div>

      {/* Create Task Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-lg rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                {t.tasks.newTask}
              </h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t.tasks.taskTitle}
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={140}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t.tasks.taskDescription}
                </label>
                <textarea
                  rows={3}
                  maxLength={2000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.tasks.assignee}
                  </label>
                  <select
                    value={assigneeUid}
                    onChange={(e) => setAssigneeUid(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                  >
                    {members
                      .filter((m) => m.status === 'active')
                      .map((m) => (
                        <option key={m.uid} value={m.uid}>
                          {m.displayName} ({m.division})
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.division}
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as Division)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                  >
                    {DIVISIONS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.tasks.priority}
                  </label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as TaskPriority)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                  >
                    {PRIORITY_OPTIONS.map((p) => (
                      <option key={p} value={p}>
                        {t.tasks[p]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.tasks.dueDate}
                  </label>
                  <input
                    type="date"
                    required
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm font-mono-tabular"
                  />
                </div>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium cursor-pointer"
              >
                {t.tasks.cancel}
              </button>
              <button
                type="submit"
                disabled={savingTask}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium cursor-pointer"
              >
                {t.tasks.saveTask}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Real-Time Task Detail & Progress Reporting Drawer */}
      {selectedTask && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60">
          <div className="w-full max-w-xl h-full bg-white dark:bg-[#111827] border-l border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
            <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    {selectedTask.category} · {t.tasks[selectedTask.priority]} ·{' '}
                    <span className="font-mono-tabular">{selectedTask.dueDate}</span>
                  </span>
                  {urgencyByTaskId.get(selectedTask.id)?.isWithin24h && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300 font-mono-tabular text-[11px] font-semibold">
                      <Clock className="w-3 h-3 shrink-0" />
                      <span>{t.tasks.deadlineAlerts.badge24h}</span>
                    </span>
                  )}
                </div>
                <h2 className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                  {selectedTask.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTaskId(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
              {selectedTask.description && (
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  {selectedTask.description}
                </p>
              )}

              {/* Admin / Creator quick controls */}
              <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-y border-slate-200 dark:border-slate-800 text-xs">
                <div className="text-slate-600 dark:text-slate-400">
                  {t.tasks.assignee}:{' '}
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {selectedTask.assigneeName}
                  </span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {(isAdmin || selectedTask.creatorUid === memberProfile?.uid) &&
                    (selectedTask.status !== 'completed' || isAdmin) && (
                      <button
                        type="button"
                        onClick={() => setEditingMeta((prev) => !prev)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>{t.tasks.editTask}</span>
                      </button>
                    )}
                  {selectedTask.status === 'completed' && isAdmin && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await updateTaskMeta(selectedTask.id, { status: 'in_progress', progress: 80 });
                        } catch (err) {
                          pushToast(t.tasks.reopenTask, extractReadableError(err), 'error');
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      <span>{t.tasks.reopenTask}</span>
                    </button>
                  )}
                  {(isAdmin || selectedTask.creatorUid === memberProfile?.uid) && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await deleteTask(selectedTask.id);
                          setSelectedTaskId(null);
                        } catch (err) {
                          pushToast(t.tasks.deleteTask, extractReadableError(err), 'error');
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t.tasks.deleteTask}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Inline Edit Task Details Form */}
              {editingMeta && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (editTitle.trim().length < 2) return;
                    const nextAssignee =
                      members.find((m) => m.uid === editAssigneeUid) || memberProfile;
                    setSavingMeta(true);
                    try {
                      await updateTaskMeta(selectedTask.id, {
                        title: editTitle.trim(),
                        description: editDesc.trim(),
                        priority: editPriority,
                        category: editCategory,
                        assigneeUid: nextAssignee?.uid || selectedTask.assigneeUid,
                        assigneeName: nextAssignee?.displayName || selectedTask.assigneeName,
                        dueDate: editDueDate,
                      });
                      setEditingMeta(false);
                    } catch (err) {
                      pushToast(t.tasks.editTask, extractReadableError(err), 'error');
                    } finally {
                      setSavingMeta(false);
                    }
                  }}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090E1A] p-4 space-y-3"
                >
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {t.tasks.taskTitle}
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={140}
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {t.tasks.taskDescription}
                    </label>
                    <textarea
                      rows={2}
                      maxLength={2000}
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        {t.tasks.assignee}
                      </label>
                      <select
                        value={editAssigneeUid}
                        onChange={(e) => setEditAssigneeUid(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-xs"
                      >
                        {members
                          .filter((m) => m.status === 'active')
                          .map((m) => (
                            <option key={m.uid} value={m.uid}>
                              {m.displayName}
                            </option>
                          ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        {t.division}
                      </label>
                      <select
                        value={editCategory}
                        onChange={(e) => setEditCategory(e.target.value as Division)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-xs"
                      >
                        {DIVISIONS.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        {t.tasks.priority}
                      </label>
                      <select
                        value={editPriority}
                        onChange={(e) => setEditPriority(e.target.value as TaskPriority)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-xs"
                      >
                        {PRIORITY_OPTIONS.map((p) => (
                          <option key={p} value={p}>
                            {t.tasks[p]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        {t.tasks.dueDate}
                      </label>
                      <input
                        type="date"
                        required
                        value={editDueDate}
                        onChange={(e) => setEditDueDate(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-xs font-mono-tabular"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditingMeta(false)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs cursor-pointer"
                    >
                      {t.tasks.cancel}
                    </button>
                    <button
                      type="submit"
                      disabled={savingMeta}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                    >
                      {t.tasks.saveChanges}
                    </button>
                  </div>
                </form>
              )}

              {/* Real-Time Progress Report Submission */}
              {isLockedForMember ? (
                <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 dark:border-slate-800 p-4 text-xs text-slate-600 dark:text-slate-400">
                  <Lock className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>{t.tasks.lockedNotice}</span>
                </div>
              ) : canEditSelected ? (
                <form onSubmit={handleSendReport} className="space-y-4">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {t.tasks.submitReport}
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <div className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        <span>{t.tasks.progress}</span>
                        <span className="font-mono-tabular text-blue-600 dark:text-blue-400">
                          {reportProgress}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={reportProgress}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setReportProgress(val);
                          if (val === 100) setReportStatus('completed');
                          else if (val > 0 && reportStatus === 'todo') setReportStatus('in_progress');
                        }}
                        className="w-full accent-blue-600 cursor-pointer"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Status
                      </label>
                      <select
                        value={reportStatus}
                        onChange={(e) => {
                          const next = e.target.value as TaskStatus;
                          setReportStatus(next);
                          if (next === 'completed') setReportProgress(100);
                        }}
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                      >
                        {STATUS_OPTIONS.map((s) => (
                          <option key={s} value={s}>
                            {t.tasks[s]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {t.tasks.reportSummary}
                    </label>
                    <textarea
                      required
                      rows={3}
                      minLength={2}
                      maxLength={1000}
                      placeholder={t.tasks.reportSummaryPlaceholder}
                      value={reportSummary}
                      onChange={(e) => setReportSummary(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {t.tasks.blockerNote}
                    </label>
                    <input
                      type="text"
                      maxLength={500}
                      placeholder={t.tasks.blockerPlaceholder}
                      value={reportBlocker}
                      onChange={(e) => setReportBlocker(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submittingReport}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{t.tasks.sendReport}</span>
                  </button>
                </form>
              ) : null}

              {/* Real-Time Report History */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                  {t.tasks.reportHistory}
                </h3>
                {reportsList.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t.tasks.noReportsForTask}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {reportsList.map((rep) => (
                      <div
                        key={rep.id}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {rep.authorName}
                          </span>
                          <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                            {rep.progressPercent}% · {t.tasks[rep.statusSnapshot]}
                          </span>
                        </div>
                        <p className="mt-1.5 text-sm text-slate-700 dark:text-slate-300">
                          {rep.summary}
                        </p>
                        {rep.blocker && (
                          <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>{rep.blocker}</span>
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
