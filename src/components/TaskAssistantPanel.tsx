import React, { useMemo, useState } from 'react';
import { ArrowRight, Check, ListChecks, RefreshCw, X } from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { extractReadableError, parseApiJson } from '../lib/http';
import type { ProjectTask, TaskPriority } from '../types/portal';

type UrgencyTag = 'overdue' | 'due_soon' | 'blocked' | 'on_track';

interface AssistantSuggestion {
  taskId: string;
  suggestedPriority: TaskPriority;
  urgencyTag: UrgencyTag;
  reason: string;
}

interface AssistantResponse {
  executiveSummary: string;
  focusHighlights: string[];
  suggestions: AssistantSuggestion[];
  generatedAt: string;
}

interface TaskAssistantPanelProps {
  allTasks: ProjectTask[];
  filteredTasks: ProjectTask[];
  todayStr: string;
  isAdmin: boolean;
  currentUid: string;
  onApplyPriority: (taskId: string, priority: TaskPriority) => Promise<void>;
  onSelectTask: (taskId: string) => void;
  onClose: () => void;
}

function priorityColorClass(priority: TaskPriority): string {
  switch (priority) {
    case 'urgent':
      return 'text-red-600 dark:text-red-400 font-semibold';
    case 'high':
      return 'text-amber-600 dark:text-amber-400 font-semibold';
    case 'medium':
      return 'text-blue-600 dark:text-blue-400 font-medium';
    default:
      return 'text-slate-600 dark:text-slate-400 font-medium';
  }
}

function urgencyColorClass(tag: UrgencyTag): string {
  switch (tag) {
    case 'overdue':
      return 'text-red-600 dark:text-red-400';
    case 'due_soon':
    case 'blocked':
      return 'text-amber-600 dark:text-amber-400';
    default:
      return 'text-emerald-600 dark:text-emerald-400';
  }
}

export const TaskAssistantPanel: React.FC<TaskAssistantPanelProps> = ({
  allTasks,
  filteredTasks,
  todayStr,
  isAdmin,
  currentUid,
  onApplyPriority,
  onSelectTask,
  onClose,
}) => {
  const { language, t } = usePortal();
  const [scope, setScope] = useState<'all' | 'filtered'>('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AssistantResponse | null>(null);
  const [applyingIds, setApplyingIds] = useState<Record<string, boolean>>({});
  const [applyingAll, setApplyingAll] = useState(false);

  const pendingPool = useMemo(() => {
    const source = scope === 'all' ? allTasks : filteredTasks;
    return source.filter((item) => item.status !== 'completed');
  }, [scope, allTasks, filteredTasks]);

  const taskMap = useMemo(() => {
    const map = new Map<string, ProjectTask>();
    allTasks.forEach((item) => map.set(item.id, item));
    return map;
  }, [allTasks]);

  const runAnalysis = async () => {
    if (pendingPool.length === 0) {
      setError(null);
      setResult({
        executiveSummary: t.tasks.assistant.noPending,
        focusHighlights: [],
        suggestions: [],
        generatedAt: new Date().toISOString(),
      });
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/v1/ai/task-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          language,
          today: todayStr,
          tasks: pendingPool.map((item) => ({
            id: item.id,
            title: item.title,
            description: item.description,
            status: item.status,
            priority: item.priority,
            progress: item.progress,
            category: item.category,
            assigneeName: item.assigneeName,
            dueDate: item.dueDate,
            hasBlocker: item.hasBlocker,
            latestReportSummary: item.latestReportSummary,
          })),
        }),
      });

      const data = await parseApiJson<Partial<AssistantResponse>>(response);

      setResult({
        executiveSummary: data.executiveSummary || '',
        focusHighlights: Array.isArray(data.focusHighlights) ? data.focusHighlights : [],
        suggestions: Array.isArray(data.suggestions) ? data.suggestions : [],
        generatedAt: data.generatedAt || new Date().toISOString(),
      });
    } catch (err) {
      setError(extractReadableError(err, 'Unknown error'));
    } finally {
      setLoading(false);
    }
  };

  const resolvedSuggestions = useMemo(() => {
    if (!result) return [];
    return result.suggestions
      .map((s) => ({
        ...s,
        task: taskMap.get(s.taskId) || null,
      }))
      .filter((s): s is AssistantSuggestion & { task: ProjectTask } => Boolean(s.task && s.task.status !== 'completed'));
  }, [result, taskMap]);

  const canChangePriority = (task: ProjectTask) => isAdmin || task.creatorUid === currentUid;

  const actionableChanges = useMemo(
    () =>
      resolvedSuggestions.filter(
        (s) => s.task.priority !== s.suggestedPriority && canChangePriority(s.task)
      ),
    [resolvedSuggestions, isAdmin, currentUid]
  );

  const handleApplyOne = async (taskId: string, priority: TaskPriority) => {
    setError(null);
    setApplyingIds((prev) => ({ ...prev, [taskId]: true }));
    try {
      await onApplyPriority(taskId, priority);
    } catch (err) {
      setError(extractReadableError(err));
    } finally {
      setApplyingIds((prev) => ({ ...prev, [taskId]: false }));
    }
  };

  const handleApplyAll = async () => {
    if (actionableChanges.length === 0) return;
    setError(null);
    setApplyingAll(true);
    try {
      for (const item of actionableChanges) {
        await onApplyPriority(item.taskId, item.suggestedPriority);
      }
    } catch (err) {
      setError(extractReadableError(err));
    } finally {
      setApplyingAll(false);
    }
  };

  return (
    <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden">
      {/* Header Bar */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
            <ListChecks className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.tasks.assistant.title}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {t.tasks.assistant.subtitle}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80">
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                scope === 'all'
                  ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {t.tasks.assistant.scopeAll}
            </button>
            <button
              type="button"
              onClick={() => setScope('filtered')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                scope === 'filtered'
                  ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {t.tasks.assistant.scopeFiltered}
            </button>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void runAnalysis()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>
              {loading
                ? t.tasks.assistant.analyzing
                : result
                ? t.tasks.assistant.refresh
                : t.tasks.assistant.analyze}
            </span>
            <span className="font-mono-tabular opacity-85">({pendingPool.length})</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700/80 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            aria-label={t.common.close}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Body States */}
      {error && (
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-red-50 dark:bg-red-950/20 text-xs text-red-700 dark:text-red-300">
          {t.tasks.assistant.errorPrefix}: {error}
        </div>
      )}

      {loading ? (
        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-2">
              <div className="h-3.5 w-32 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
              <div className="h-4 w-full rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
              <div className="h-4 w-5/6 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
            </div>
            <div className="space-y-2">
              <div className="h-3.5 w-36 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
              <div className="h-4 w-4/5 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
              <div className="h-4 w-3/4 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
            </div>
          </div>
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            {[1, 2, 3].map((row) => (
              <div key={row} className="h-10 w-full rounded bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
            ))}
          </div>
        </div>
      ) : !result ? (
        <div className="px-5 py-6 text-sm text-slate-600 dark:text-slate-400">
          {pendingPool.length === 0 ? t.tasks.assistant.noPending : t.tasks.assistant.emptyPrompt}
        </div>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {/* Summary + Action Focus Grid */}
          <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div>
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {t.tasks.assistant.summaryHeading}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                {result.executiveSummary || t.tasks.assistant.noPending}
              </p>
            </div>

            {result.focusHighlights.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {t.tasks.assistant.focusHeading}
                </h3>
                <ol className="mt-2 space-y-1.5 text-sm text-slate-700 dark:text-slate-200">
                  {result.focusHighlights.map((point, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="font-mono-tabular text-xs font-semibold text-amber-600 dark:text-amber-400 pt-0.5 shrink-0">
                        0{idx + 1}.
                      </span>
                      <span>{point}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>

          {/* Priority Recommendations List */}
          {resolvedSuggestions.length > 0 && (
            <div>
              <div className="px-5 py-3 bg-slate-50 dark:bg-[#090E1A]/60 flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {t.tasks.assistant.recommendationsHeading}
                </h3>
                {actionableChanges.length > 1 && (
                  <button
                    type="button"
                    disabled={applyingAll}
                    onClick={() => void handleApplyAll()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-slate-950 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>
                      {t.tasks.assistant.applyAll} ({actionableChanges.length})
                    </span>
                  </button>
                )}
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {resolvedSuggestions.map((item) => {
                  const task = item.task;
                  const needsChange = task.priority !== item.suggestedPriority;
                  const permitted = canChangePriority(task);
                  const isApplying = Boolean(applyingIds[task.id]);

                  return (
                    <div
                      key={item.taskId}
                      className="px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <button
                            type="button"
                            onClick={() => onSelectTask(task.id)}
                            className="font-medium text-sm text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 text-left cursor-pointer truncate max-w-md"
                            title={t.tasks.assistant.openTask}
                          >
                            {task.title}
                          </button>
                          <span className="text-xs text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                            {task.dueDate}
                          </span>
                          <span className="text-xs text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          <span className={`text-xs font-medium ${urgencyColorClass(item.urgencyTag)}`}>
                            {t.tasks.assistant.urgencyTags[item.urgencyTag]}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                          {item.reason}
                        </p>
                      </div>

                      <div className="flex items-center justify-between md:justify-end gap-4 shrink-0">
                        <div className="flex items-center gap-1.5 text-xs">
                          <span className={priorityColorClass(task.priority)}>
                            {t.tasks[task.priority]}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                          <span className={priorityColorClass(item.suggestedPriority)}>
                            {t.tasks[item.suggestedPriority]}
                          </span>
                        </div>

                        {!needsChange ? (
                          <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400 font-medium whitespace-nowrap">
                            <Check className="w-3.5 h-3.5" />
                            <span>{t.tasks.assistant.aligned}</span>
                          </span>
                        ) : permitted ? (
                          <button
                            type="button"
                            disabled={isApplying || applyingAll}
                            onClick={() => void handleApplyOne(task.id, item.suggestedPriority)}
                            className="px-3 py-1.5 rounded-lg border border-blue-600/30 bg-blue-600/10 hover:bg-blue-600 hover:text-white text-blue-600 dark:text-blue-400 dark:hover:text-white disabled:opacity-50 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                          >
                            {t.tasks.assistant.applyPriority}
                          </button>
                        ) : (
                          <span
                            className="text-xs text-slate-400 dark:text-slate-500 whitespace-nowrap"
                            title={t.tasks.assistant.permissionHint}
                          >
                            {t.tasks.assistant.suggestedPriority}: {t.tasks[item.suggestedPriority]}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
