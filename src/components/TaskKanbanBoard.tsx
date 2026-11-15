import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CircleDashed,
  Clock,
  GripVertical,
  Lock,
  Plus,
  Timer,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { extractReadableError } from '../lib/http';
import type { ProjectTask, TaskStatus } from '../types/portal';

export type KanbanColumnId = 'backlog' | 'in_progress' | 'completed';

export interface TaskUrgencyInfo {
  isWithin24h: boolean;
  isOverdue: boolean;
  hoursLeft: number;
  minutesLeft: number;
}

interface TaskKanbanBoardProps {
  tasks: ProjectTask[];
  urgencyByTaskId: Map<string, TaskUrgencyInfo>;
  isAdmin: boolean;
  currentUid: string;
  onSelectTask: (taskId: string) => void;
  onMoveTaskStatus: (task: ProjectTask, targetStatus: TaskStatus, nextProgress: number) => Promise<void>;
  onCreateTask: () => void;
}

interface ColumnConfig {
  id: KanbanColumnId;
  targetStatus: TaskStatus;
  iconClass: string;
  activeDropClass: string;
}

const COLUMNS: ColumnConfig[] = [
  {
    id: 'backlog',
    targetStatus: 'todo',
    iconClass: 'text-amber-500',
    activeDropClass: 'border-amber-500 bg-amber-500/5 dark:bg-amber-500/10',
  },
  {
    id: 'in_progress',
    targetStatus: 'in_progress',
    iconClass: 'text-blue-600 dark:text-blue-400',
    activeDropClass: 'border-blue-600 bg-blue-600/5 dark:bg-blue-600/10',
  },
  {
    id: 'completed',
    targetStatus: 'completed',
    iconClass: 'text-emerald-600 dark:text-emerald-400',
    activeDropClass: 'border-emerald-500 bg-emerald-500/5 dark:bg-emerald-500/10',
  },
];

function statusToColumn(status: TaskStatus): KanbanColumnId {
  if (status === 'completed') return 'completed';
  if (status === 'in_progress' || status === 'review') return 'in_progress';
  return 'backlog';
}

function computeNextProgress(task: ProjectTask, targetColumn: KanbanColumnId): number {
  if (targetColumn === 'completed') return 100;
  if (targetColumn === 'backlog') return 0;
  if (task.status === 'completed') return 50;
  return task.progress > 0 && task.progress < 100 ? task.progress : 25;
}

export const TaskKanbanBoard: React.FC<TaskKanbanBoardProps> = ({
  tasks,
  urgencyByTaskId,
  isAdmin,
  currentUid,
  onSelectTask,
  onMoveTaskStatus,
  onCreateTask,
}) => {
  const { t, pushToast } = usePortal();

  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<KanbanColumnId | null>(null);
  const [optimisticMoves, setOptimisticMoves] = useState<
    Record<string, { status: TaskStatus; progress: number }>
  >({});
  const [pendingTaskIds, setPendingTaskIds] = useState<Record<string, boolean>>({});

  // Clear optimistic overrides once Firestore listener delivers the updated state
  useEffect(() => {
    setOptimisticMoves((prev) => {
      const entries = Object.entries(prev);
      if (entries.length === 0) return prev;
      let changed = false;
      const next: Record<string, { status: TaskStatus; progress: number }> = {};
      for (const [id, override] of entries) {
        const live = tasks.find((item) => item.id === id);
        if (!live || live.status === override.status) {
          changed = true;
        } else {
          next[id] = override;
        }
      }
      return changed ? next : prev;
    });
  }, [tasks]);

  const effectiveTasks = useMemo(
    () =>
      tasks.map((item) => {
        const override = optimisticMoves[item.id];
        return override ? { ...item, status: override.status, progress: override.progress } : item;
      }),
    [tasks, optimisticMoves]
  );

  const groupedColumns = useMemo(() => {
    const groups: Record<KanbanColumnId, ProjectTask[]> = {
      backlog: [],
      in_progress: [],
      completed: [],
    };
    effectiveTasks.forEach((item) => {
      groups[statusToColumn(item.status)].push(item);
    });
    return groups;
  }, [effectiveTasks]);

  const canMoveTask = (task: ProjectTask): { allowed: boolean; reason: string } => {
    const isCompletedLocked = task.status === 'completed' && !isAdmin;
    if (isCompletedLocked) {
      return { allowed: false, reason: t.tasks.kanban.lockedTooltip };
    }
    const isOwnerOrAssignee =
      isAdmin || task.creatorUid === currentUid || task.assigneeUid === currentUid;
    if (!isOwnerOrAssignee) {
      return { allowed: false, reason: t.tasks.kanban.noPermissionTooltip };
    }
    return { allowed: true, reason: '' };
  };

  const handleMove = async (task: ProjectTask, targetColumn: KanbanColumnId) => {
    const currentColumn = statusToColumn(task.status);
    if (currentColumn === targetColumn) return;

    const permission = canMoveTask(task);
    if (!permission.allowed) {
      pushToast(task.title, permission.reason, 'warning');
      return;
    }

    const colConfig = COLUMNS.find((c) => c.id === targetColumn);
    if (!colConfig) return;

    const targetStatus = colConfig.targetStatus;
    const nextProgress = computeNextProgress(task, targetColumn);

    setOptimisticMoves((prev) => ({
      ...prev,
      [task.id]: { status: targetStatus, progress: nextProgress },
    }));
    setPendingTaskIds((prev) => ({ ...prev, [task.id]: true }));

    try {
      await onMoveTaskStatus(task, targetStatus, nextProgress);
    } catch (err) {
      setOptimisticMoves((prev) => {
        const next = { ...prev };
        delete next[task.id];
        return next;
      });
      pushToast(
        task.title,
        extractReadableError(err, t.tasks.kanban.noPermissionTooltip),
        'error'
      );
    } finally {
      setPendingTaskIds((prev) => {
        const next = { ...prev };
        delete next[task.id];
        return next;
      });
    }
  };

  const columnTitles: Record<KanbanColumnId, string> = {
    backlog: t.tasks.kanban.backlog,
    in_progress: t.tasks.kanban.inProgress,
    completed: t.tasks.kanban.completed,
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
        <span>{t.tasks.kanban.dragHint}</span>
        <span className="font-mono-tabular shrink-0">
          {effectiveTasks.length} {t.overview.totalTasksLabel.toLowerCase()}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        {COLUMNS.map((col, colIndex) => {
          const columnTasks = groupedColumns[col.id];
          const isDropActive = dragOverColumn === col.id && Boolean(draggingTaskId);

          return (
            <section
              key={col.id}
              aria-label={columnTitles[col.id]}
              onDragOver={(e) => {
                if (!draggingTaskId) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dragOverColumn !== col.id) {
                  setDragOverColumn(col.id);
                }
              }}
              onDragEnter={(e) => {
                if (!draggingTaskId) return;
                e.preventDefault();
                setDragOverColumn(col.id);
              }}
              onDragLeave={(e) => {
                const nextTarget = e.relatedTarget as Node | null;
                if (nextTarget && e.currentTarget.contains(nextTarget)) return;
                if (dragOverColumn === col.id) {
                  setDragOverColumn(null);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                const droppedId = e.dataTransfer.getData('text/plain') || draggingTaskId;
                setDragOverColumn(null);
                setDraggingTaskId(null);
                if (!droppedId) return;
                const found = effectiveTasks.find((item) => item.id === droppedId);
                if (found) {
                  void handleMove(found, col.id);
                }
              }}
              className={`rounded-xl border transition-colors min-h-[360px] flex flex-col p-3.5 ${
                isDropActive
                  ? col.activeDropClass
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B1220]'
              }`}
            >
              {/* Column Header */}
              <header className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2 min-w-0">
                  {col.id === 'backlog' ? (
                    <CircleDashed className={`w-4 h-4 shrink-0 ${col.iconClass}`} aria-hidden="true" />
                  ) : col.id === 'in_progress' ? (
                    <Timer className={`w-4 h-4 shrink-0 ${col.iconClass}`} aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className={`w-4 h-4 shrink-0 ${col.iconClass}`} aria-hidden="true" />
                  )}
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {columnTitles[col.id]}
                  </h2>
                  <span className="font-mono-tabular text-xs font-medium text-slate-500 dark:text-slate-400">
                    {columnTasks.length}
                  </span>
                </div>

                {col.id === 'backlog' && (
                  <button
                    type="button"
                    onClick={onCreateTask}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-600/10 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t.tasks.newTask}</span>
                  </button>
                )}
              </header>

              {/* Cards Stack */}
              <div className="flex-1 space-y-2.5">
                {columnTasks.length === 0 ? (
                  <div
                    className={`rounded-lg border border-dashed px-4 py-10 text-center text-xs transition-colors ${
                      isDropActive
                        ? 'border-blue-500 text-blue-600 dark:text-blue-400 bg-white/60 dark:bg-[#111827]/60'
                        : 'border-slate-300 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {isDropActive ? t.tasks.kanban.dropHere : t.tasks.kanban.emptyColumn}
                  </div>
                ) : (
                  columnTasks.map((task) => {
                    const permission = canMoveTask(task);
                    const urg = urgencyByTaskId.get(task.id);
                    const isOverdue = Boolean(urg?.isOverdue);
                    const isWithin24h = Boolean(urg?.isWithin24h);
                    const isDragging = draggingTaskId === task.id;
                    const isSaving = Boolean(pendingTaskIds[task.id]);
                    const countdownText =
                      urg && urg.hoursLeft >= 1
                        ? `${urg.hoursLeft}${t.tasks.deadlineAlerts.hoursLeft}`
                        : `${urg?.minutesLeft ?? 1}${t.tasks.deadlineAlerts.minutesLeft}`;

                    const prevCol = colIndex > 0 ? COLUMNS[colIndex - 1] : null;
                    const nextCol = colIndex < COLUMNS.length - 1 ? COLUMNS[colIndex + 1] : null;

                    return (
                      <article
                        key={task.id}
                        draggable={permission.allowed && !isSaving}
                        onDragStart={(e) => {
                          if (!permission.allowed) {
                            e.preventDefault();
                            return;
                          }
                          e.dataTransfer.setData('text/plain', task.id);
                          e.dataTransfer.effectAllowed = 'move';
                          setDraggingTaskId(task.id);
                        }}
                        onDragEnd={() => {
                          setDraggingTaskId(null);
                          setDragOverColumn(null);
                        }}
                        onClick={() => onSelectTask(task.id)}
                        className={`group rounded-lg border bg-white dark:bg-[#111827] p-3.5 transition-all cursor-pointer select-none ${
                          isDragging
                            ? 'opacity-45 border-blue-500 scale-[0.99]'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        {/* Top Metadata Row (Zero-Pill Text + Drag/Lock Indicator) */}
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 min-w-0 truncate">
                            <span>{task.category}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                task.priority === 'urgent'
                                  ? 'text-red-600 dark:text-red-400 font-medium'
                                  : task.priority === 'high'
                                  ? 'text-amber-600 dark:text-amber-400 font-medium'
                                  : 'text-slate-600 dark:text-slate-400'
                              }
                            >
                              {t.tasks[task.priority]}
                            </span>
                            {task.status === 'review' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-blue-600 dark:text-blue-400 font-medium">
                                  {t.tasks.review}
                                </span>
                              </>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {!permission.allowed ? (
                              <span
                                title={permission.reason}
                                className="text-slate-400 dark:text-slate-500"
                              >
                                <Lock className="w-3.5 h-3.5" />
                              </span>
                            ) : (
                              <span
                                className="text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-300 cursor-grab active:cursor-grabbing"
                                aria-hidden="true"
                              >
                                <GripVertical className="w-3.5 h-3.5" />
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Title */}
                        <div className="mt-1.5 flex items-start gap-1.5">
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2 flex-1">
                            {task.title}
                          </h3>
                          {task.hasBlocker && task.status !== 'completed' && (
                            <AlertTriangle
                              className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
                              aria-label={t.tasks.blockerFlag}
                            />
                          )}
                        </div>

                        {/* Progress Bar */}
                        <div className="mt-3 flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-200 ${
                                task.status === 'completed' ? 'bg-emerald-600' : 'bg-blue-600'
                              }`}
                              style={{ width: `${task.progress}%` }}
                            />
                          </div>
                          <span className="font-mono-tabular text-[11px] font-medium text-slate-600 dark:text-slate-400 w-8 text-right">
                            {task.progress}%
                          </span>
                        </div>

                        {/* Footer: Assignee, Due Date, 24h Alert Badge & Quick Move */}
                        <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
                          <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
                            <span className="font-medium text-slate-700 dark:text-slate-300 truncate max-w-[115px]">
                              {task.assigneeName}
                            </span>
                            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                              ·
                            </span>
                            <span
                              className={`font-mono-tabular ${
                                isOverdue
                                  ? 'text-red-600 dark:text-red-400 font-medium'
                                  : isWithin24h
                                  ? 'text-amber-700 dark:text-amber-300 font-medium'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {task.dueDate}
                            </span>
                            {isWithin24h && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300 font-mono-tabular text-[10px] font-semibold">
                                <Clock className="w-2.5 h-2.5 shrink-0" />
                                <span>{t.tasks.deadlineAlerts.badge24h}</span>
                                <span aria-hidden="true">·</span>
                                <span>{countdownText}</span>
                              </span>
                            )}
                          </div>

                          {/* Accessible Keyboard/Touch Quick-Move Controls */}
                          {permission.allowed && (
                            <div
                              className="flex items-center gap-1 shrink-0"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {prevCol && (
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() => void handleMove(task, prevCol.id)}
                                  title={`${t.tasks.kanban.moveTo} ${columnTitles[prevCol.id]}`}
                                  aria-label={`${t.tasks.kanban.moveTo} ${columnTitles[prevCol.id]}`}
                                  className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer transition-colors"
                                >
                                  <ArrowLeft className="w-3 h-3" />
                                </button>
                              )}
                              {nextCol && (
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() => void handleMove(task, nextCol.id)}
                                  title={`${t.tasks.kanban.moveTo} ${columnTitles[nextCol.id]}`}
                                  aria-label={`${t.tasks.kanban.moveTo} ${columnTitles[nextCol.id]}`}
                                  className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer transition-colors"
                                >
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};
