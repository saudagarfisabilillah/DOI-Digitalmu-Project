import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  FileText,
  ListTodo,
  MessageSquare,
  Search,
  X,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import type { ChannelId, WorkspaceView } from '../types/portal';

type SearchScope = 'all' | 'task' | 'document' | 'chat';

interface IndexedSearchItem {
  key: string;
  id: string;
  kind: 'task' | 'document' | 'chat';
  title: string;
  snippet: string;
  meta: string;
  searchTitleLower: string;
  searchBodyLower: string;
  view: WorkspaceView;
  channelId?: ChannelId;
  timestampMs: number;
}

function highlightMatch(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-amber-300/50 dark:bg-amber-500/30 text-inherit rounded-xs px-0.5">
        {text.slice(idx, idx + q.length)}
      </mark>
      {text.slice(idx + q.length)}
    </>
  );
}

export const GlobalSearchBar: React.FC = () => {
  const {
    tasks,
    documents,
    allMessages,
    navigateToSearchResult,
    language,
    t,
  } = usePortal();

  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<SearchScope>('all');
  const [open, setOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const desktopInputRef = useRef<HTMLInputElement | null>(null);
  const mobileInputRef = useRef<HTMLInputElement | null>(null);

  const isMac = useMemo(
    () => typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/i.test(navigator.platform || ''),
    []
  );

  // Build unified real-time client search index across Tasks, Documents, and Chat History
  const searchIndex = useMemo<IndexedSearchItem[]>(() => {
    const items: IndexedSearchItem[] = [];

    tasks.forEach((task) => {
      const statusLabel = t.tasks[task.status];
      const meta = `${task.assigneeName} · ${task.category} · ${statusLabel} · ${task.progress}%`;
      const snippet = task.latestReportSummary || task.description || '';
      items.push({
        key: `task:${task.id}`,
        id: task.id,
        kind: 'task',
        title: task.title,
        snippet,
        meta,
        searchTitleLower: task.title.toLowerCase(),
        searchBodyLower: [
          task.description,
          task.assigneeName,
          task.category,
          task.latestReportSummary,
          task.dueDate,
          statusLabel,
          t.tasks[task.priority],
        ]
          .join(' ')
          .toLowerCase(),
        view: 'tasks',
        timestampMs: task.updatedAt?.toMillis?.() || task.createdAt?.toMillis?.() || 0,
      });
    });

    documents.forEach((docItem) => {
      const tagsLabel = docItem.tags.length > 0 ? ` · ${docItem.tags.join(', ')}` : '';
      const meta = `${docItem.category} · ${docItem.uploaderName}${tagsLabel}`;
      items.push({
        key: `doc:${docItem.id}`,
        id: docItem.id,
        kind: 'document',
        title: docItem.title,
        snippet: docItem.description || docItem.fileType,
        meta,
        searchTitleLower: docItem.title.toLowerCase(),
        searchBodyLower: [
          docItem.description,
          docItem.category,
          docItem.fileType,
          docItem.uploaderName,
          docItem.tags.join(' '),
        ]
          .join(' ')
          .toLowerCase(),
        view: 'documents',
        timestampMs: docItem.updatedAt?.toMillis?.() || docItem.createdAt?.toMillis?.() || 0,
      });
    });

    allMessages.forEach((msg) => {
      const channelLabel = t.chat.channelNames[msg.channelId] || msg.channelId;
      const timeStr = msg.createdAt?.toDate
        ? msg.createdAt.toDate().toLocaleString(language === 'id' ? 'id-ID' : 'en-US', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })
        : '';
      const meta = `#${channelLabel}${timeStr ? ` · ${timeStr}` : ''}${
        msg.attachmentTitle ? ` · ${msg.attachmentTitle}` : ''
      }`;
      items.push({
        key: `chat:${msg.channelId}:${msg.id}`,
        id: msg.id,
        kind: 'chat',
        title: msg.senderName,
        snippet: msg.text,
        meta,
        searchTitleLower: `${msg.senderName} ${channelLabel}`.toLowerCase(),
        searchBodyLower: [msg.text, msg.attachmentTitle, channelLabel, msg.senderName]
          .join(' ')
          .toLowerCase(),
        view: 'chat',
        channelId: msg.channelId,
        timestampMs: msg.createdAt?.toMillis?.() || 0,
      });
    });

    return items;
  }, [tasks, documents, allMessages, t, language]);

  const matchedResults = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) {
      return {
        all: [] as IndexedSearchItem[],
        counts: { all: 0, task: 0, document: 0, chat: 0 },
        visible: [] as IndexedSearchItem[],
      };
    }

    const terms = trimmed.split(/\s+/).filter(Boolean);
    const scored: Array<{ item: IndexedSearchItem; score: number }> = [];

    for (const item of searchIndex) {
      const combined = `${item.searchTitleLower} ${item.searchBodyLower}`;
      const matchesAllTerms = terms.every((term) => combined.includes(term));
      if (!matchesAllTerms) continue;

      let score = 0;
      if (item.searchTitleLower.startsWith(trimmed)) score += 100;
      else if (item.searchTitleLower.includes(trimmed)) score += 60;
      else if (terms.every((term) => item.searchTitleLower.includes(term))) score += 40;
      else score += 15;

      // Slight boost for tasks and documents over older chat items
      if (item.kind === 'task') score += 4;
      else if (item.kind === 'document') score += 3;

      scored.push({ item, score });
    }

    scored.sort((a, b) => b.score - a.score || b.item.timestampMs - a.item.timestampMs);
    const allMatched = scored.map((entry) => entry.item);
    const counts = {
      all: allMatched.length,
      task: allMatched.filter((i) => i.kind === 'task').length,
      document: allMatched.filter((i) => i.kind === 'document').length,
      chat: allMatched.filter((i) => i.kind === 'chat').length,
    };

    const scoped =
      scope === 'all' ? allMatched : allMatched.filter((item) => item.kind === scope);

    return {
      all: allMatched,
      counts,
      visible: scoped.slice(0, 12),
    };
  }, [query, scope, searchIndex]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, scope]);

  // Global keyboard shortcut: Cmd/Ctrl + K or '/' to open/focus search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (window.innerWidth < 768) {
          setMobileOpen(true);
          window.setTimeout(() => mobileInputRef.current?.focus(), 20);
        } else {
          setOpen(true);
          desktopInputRef.current?.focus();
          desktopInputRef.current?.select();
        }
        return;
      }

      if (!isEditingText && e.key === '/') {
        e.preventDefault();
        if (window.innerWidth < 768) {
          setMobileOpen(true);
          window.setTimeout(() => mobileInputRef.current?.focus(), 20);
        } else {
          setOpen(true);
          desktopInputRef.current?.focus();
        }
        return;
      }

      if (e.key === 'Escape') {
        setOpen(false);
        setMobileOpen(false);
        desktopInputRef.current?.blur();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Close desktop dropdown when clicking outside
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const handleSelectItem = (item: IndexedSearchItem) => {
    navigateToSearchResult({
      view: item.view,
      itemId: item.id,
      channelId: item.channelId,
    });
    setOpen(false);
    setMobileOpen(false);
    desktopInputRef.current?.blur();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const list = matchedResults.visible;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (list.length > 0) {
        setActiveIndex((prev) => (prev + 1) % list.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (list.length > 0) {
        setActiveIndex((prev) => (prev - 1 + list.length) % list.length);
      }
    } else if (e.key === 'Enter' && list.length > 0) {
      e.preventDefault();
      const chosen = list[Math.min(activeIndex, list.length - 1)];
      if (chosen) handleSelectItem(chosen);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      setMobileOpen(false);
      desktopInputRef.current?.blur();
    }
  };

  const renderResultsBody = () => {
    const trimmed = query.trim();

    return (
      <>
        {/* Scope Tabs */}
        <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1 overflow-x-auto">
          {(
            [
              { id: 'all', label: t.topbar.searchAll, count: matchedResults.counts.all },
              { id: 'task', label: t.topbar.searchTasks, count: matchedResults.counts.task },
              { id: 'document', label: t.topbar.searchDocs, count: matchedResults.counts.document },
              { id: 'chat', label: t.topbar.searchChat, count: matchedResults.counts.chat },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setScope(tab.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scope === tab.id
                  ? 'bg-blue-600/10 text-blue-600 dark:text-blue-400'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <span>{tab.label}</span>
              {trimmed && (
                <span className="font-mono-tabular text-[11px] opacity-80">{tab.count}</span>
              )}
            </button>
          ))}
        </div>

        {/* Result List / Empty States */}
        <div className="max-h-80 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
          {!trimmed ? (
            <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              {t.topbar.searchEmptyPrompt}
            </div>
          ) : matchedResults.visible.length === 0 ? (
            <div className="px-4 py-7 text-center text-xs text-slate-500 dark:text-slate-400">
              {t.topbar.searchNoResults}
            </div>
          ) : (
            matchedResults.visible.map((item, idx) => {
              const isActive = idx === activeIndex;
              const Icon =
                item.kind === 'task'
                  ? ListTodo
                  : item.kind === 'document'
                  ? FileText
                  : MessageSquare;
              const kindLabel =
                item.kind === 'task'
                  ? t.topbar.searchTasks
                  : item.kind === 'document'
                  ? t.topbar.searchDocs
                  : t.topbar.searchChat;

              return (
                <button
                  key={item.key}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => handleSelectItem(item)}
                  className={`w-full text-left px-4 py-2.5 flex items-start justify-between gap-3 transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-blue-600/8 dark:bg-blue-500/15'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-md border border-slate-200 dark:border-slate-800 flex items-center justify-center shrink-0 mt-0.5 text-blue-600 dark:text-blue-400">
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {highlightMatch(item.title, trimmed)}
                      </div>
                      {item.snippet && (
                        <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-300 line-clamp-1">
                          {highlightMatch(item.snippet, trimmed)}
                        </div>
                      )}
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        <span>{kindLabel}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono-tabular">{item.meta}</span>
                      </div>
                    </div>
                  </div>
                  <ArrowRight
                    className={`w-3.5 h-3.5 shrink-0 mt-1.5 transition-opacity ${
                      isActive ? 'text-blue-600 dark:text-blue-400 opacity-100' : 'text-slate-400 opacity-0'
                    }`}
                  />
                </button>
              );
            })
          )}
        </div>

        {/* Keyboard Footer Hint */}
        <div className="px-3.5 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090E1A] flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>{t.topbar.searchNavigateHint}</span>
          <span className="font-mono-tabular">
            {tasks.length + documents.length + allMessages.length}
          </span>
        </div>
      </>
    );
  };

  return (
    <>
      {/* Desktop Inline Global Search Bar */}
      <div ref={containerRef} className="hidden md:block relative flex-1 max-w-md">
        <div className="relative flex items-center">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
          <input
            ref={desktopInputRef}
            type="text"
            value={query}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onKeyDown={handleInputKeyDown}
            placeholder={t.topbar.searchPlaceholder}
            aria-label={t.topbar.searchLabel}
            className="w-full pl-9 pr-16 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#090E1A] text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white dark:focus:bg-[#090E1A] transition-colors"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                desktopInputRef.current?.focus();
              }}
              className="absolute right-2.5 p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              aria-label={t.common.close}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : (
            <kbd className="pointer-events-none absolute right-2.5 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] font-mono-tabular text-[10px] font-medium text-slate-400">
              {isMac ? '⌘K' : 'Ctrl+K'}
            </kbd>
          )}
        </div>

        {open && (
          <div className="absolute left-0 right-0 mt-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xl z-50 overflow-hidden">
            {renderResultsBody()}
          </div>
        )}
      </div>

      {/* Mobile Compact Search Trigger */}
      <button
        type="button"
        onClick={() => {
          setMobileOpen(true);
          window.setTimeout(() => mobileInputRef.current?.focus(), 20);
        }}
        className="md:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162033] cursor-pointer"
        aria-label={t.topbar.searchLabel}
      >
        <Search className="w-4 h-4" />
      </button>

      {/* Mobile Search Modal */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex items-start justify-center bg-black/60 p-4 pt-16">
          <div
            className="fixed inset-0"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 w-full max-w-lg rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
            <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                ref={mobileInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder={t.topbar.searchPlaceholder}
                aria-label={t.topbar.searchLabel}
                className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  if (query) {
                    setQuery('');
                    mobileInputRef.current?.focus();
                  } else {
                    setMobileOpen(false);
                  }
                }}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                aria-label={t.common.close}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderResultsBody()}
          </div>
        </div>
      )}
    </>
  );
};
