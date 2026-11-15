import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Hash, Paperclip, Search, Send, Trash2, X } from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { extractReadableError } from '../lib/http';
import type { ChannelId } from '../types/portal';

const CHANNELS: ChannelId[] = ['general', 'sprint-updates', 'design-assets', 'tech-ops'];

export const ChatView: React.FC = () => {
  const {
    activeChannel,
    setActiveChannel,
    messages,
    members,
    tasks,
    documents,
    memberProfile,
    isAdmin,
    t,
    pushToast,
    sendChatMessage,
    deleteChatMessage,
    navigateToSearchResult,
    navigationFocus,
    clearNavigationFocus,
  } = usePortal();

  const [text, setText] = useState('');
  const [msgSearch, setMsgSearch] = useState('');
  const [attachType, setAttachType] = useState<'none' | 'task' | 'document'>('none');
  const [attachId, setAttachId] = useState('');
  const [sending, setSending] = useState(false);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const memberDivisionByUid = useMemo(() => {
    const map = new Map<string, string>();
    members.forEach((m) => map.set(m.uid, m.division));
    return map;
  }, [members]);

  const filteredMessages = useMemo(() => {
    const q = msgSearch.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (msg) =>
        msg.text.toLowerCase().includes(q) ||
        msg.senderName.toLowerCase().includes(q) ||
        (msg.attachmentTitle && msg.attachmentTitle.toLowerCase().includes(q))
    );
  }, [messages, msgSearch]);

  useEffect(() => {
    if (!msgSearch.trim() && !highlightedMsgId) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, activeChannel, msgSearch, highlightedMsgId]);

  useEffect(() => {
    if (navigationFocus?.view !== 'chat' || !navigationFocus.itemId) return;
    const targetId = navigationFocus.itemId;
    setMsgSearch('');
    setHighlightedMsgId(targetId);
    window.setTimeout(() => {
      const safeSelector = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(targetId) : targetId;
      const el = document.querySelector(`[data-message-id="${safeSelector}"]`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    clearNavigationFocus();
  }, [navigationFocus, clearNavigationFocus]);

  useEffect(() => {
    if (!highlightedMsgId) return;
    const timer = window.setTimeout(() => setHighlightedMsgId(null), 3000);
    return () => window.clearTimeout(timer);
  }, [highlightedMsgId]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    let attachmentTitle = '';
    if (attachType === 'task' && attachId) {
      attachmentTitle = tasks.find((item) => item.id === attachId)?.title || '';
    } else if (attachType === 'document' && attachId) {
      attachmentTitle = documents.find((item) => item.id === attachId)?.title || '';
    }
    setSending(true);
    try {
      await sendChatMessage({
        text,
        attachmentType: attachId ? attachType : 'none',
        attachmentId: attachId,
        attachmentTitle,
      });
      setText('');
      setAttachType('none');
      setAttachId('');
    } catch (err) {
      pushToast(t.chat.title, extractReadableError(err), 'error');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMsg = async (msgId: string) => {
    try {
      await deleteChatMessage(activeChannel, msgId);
    } catch (err) {
      pushToast(t.common.delete, extractReadableError(err), 'error');
    }
  };

  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
        {t.chat.title}
      </h1>

      <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-[240px_1fr] min-h-[560px] max-h-[calc(100vh-210px)] overflow-hidden">
        {/* Channel List */}
        <aside className="border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 p-3">
          <div className="px-2.5 py-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
            {t.chat.channels}
          </div>
          <nav className="flex lg:flex-col gap-1 overflow-x-auto">
            {CHANNELS.map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => {
                  setActiveChannel(ch);
                  setMsgSearch('');
                }}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeChannel === ch
                    ? 'bg-blue-600/10 text-blue-600 dark:text-blue-400'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Hash className="w-4 h-4 shrink-0" />
                <span>{t.chat.channelNames[ch]}</span>
              </button>
            ))}
          </nav>
        </aside>

        {/* Active Channel Stream + Composer */}
        <div className="flex flex-col min-h-0">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Hash className="w-4 h-4 text-slate-400" />
              <span className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t.chat.channelNames[activeChannel]}
              </span>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={msgSearch}
                onChange={(e) => setMsgSearch(e.target.value)}
                placeholder={t.chat.searchMessages}
                className="w-full pl-8 pr-7 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#090E1A] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              {msgSearch && (
                <button
                  type="button"
                  onClick={() => setMsgSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  aria-label={t.common.close}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {messages.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-slate-500 dark:text-slate-400 text-center">
                {t.chat.emptyChannel}
              </div>
            ) : filteredMessages.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-slate-500 dark:text-slate-400 text-center">
                {t.chat.noSearchMessages}
              </div>
            ) : (
              filteredMessages.map((msg) => {
                const isOwn = msg.senderUid === memberProfile?.uid;
                const senderDiv = memberDivisionByUid.get(msg.senderUid);
                const timeStr = msg.createdAt
                  ? msg.createdAt.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                  : '';
                return (
                  <div
                    key={msg.id}
                    data-message-id={msg.id}
                    className={`group flex items-start gap-3 rounded-lg transition-colors ${
                      highlightedMsgId === msg.id ? 'bg-blue-600/10 dark:bg-blue-500/15 p-2 -mx-2' : ''
                    }`}
                  >
                    {msg.senderPhoto ? (
                      <img
                        src={msg.senderPhoto}
                        alt={msg.senderName}
                        referrerPolicy="no-referrer"
                        className="w-8 h-8 rounded-lg object-cover shrink-0 bg-slate-200 dark:bg-slate-800"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-lg bg-blue-600/15 text-blue-600 dark:text-blue-400 flex items-center justify-center text-xs font-semibold shrink-0">
                        {msg.senderName.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {msg.senderName}
                          </span>
                          {senderDiv && (
                            <span className="text-slate-400 dark:text-slate-500">· {senderDiv}</span>
                          )}
                          {timeStr && (
                            <span className="font-mono-tabular text-slate-400">· {timeStr}</span>
                          )}
                        </div>
                        {(isOwn || isAdmin) && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteMsg(msg.id)}
                            className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-red-500 transition-opacity cursor-pointer"
                            aria-label={t.common.delete}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <p className="mt-1 text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-words">
                        {msg.text}
                      </p>
                      {msg.attachmentType !== 'none' && msg.attachmentTitle && (
                        <button
                          type="button"
                          onClick={() =>
                            navigateToSearchResult({
                              view: msg.attachmentType === 'task' ? 'tasks' : 'documents',
                              itemId: msg.attachmentId,
                            })
                          }
                          className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs text-blue-600 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Paperclip className="w-3 h-3" />
                          <span>
                            {msg.attachmentType === 'task' ? t.chat.attachTask : t.chat.attachDoc}:{' '}
                            {msg.attachmentTitle}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>

          <form
            onSubmit={handleSend}
            className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5"
          >
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={attachType}
                onChange={(e) => {
                  setAttachType(e.target.value as 'none' | 'task' | 'document');
                  setAttachId('');
                }}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-slate-700 dark:text-slate-300"
              >
                <option value="none">{t.chat.noAttachment}</option>
                <option value="task">{t.chat.attachTask}</option>
                <option value="document">{t.chat.attachDoc}</option>
              </select>

              {attachType === 'task' && (
                <select
                  value={attachId}
                  onChange={(e) => setAttachId(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-slate-700 dark:text-slate-300 max-w-xs"
                >
                  <option value="">-- {t.chat.attachTask} --</option>
                  {tasks.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              )}

              {attachType === 'document' && (
                <select
                  value={attachId}
                  onChange={(e) => setAttachId(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-slate-700 dark:text-slate-300 max-w-xs"
                >
                  <option value="">-- {t.chat.attachDoc} --</option>
                  {documents.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                maxLength={2000}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={t.chat.messagePlaceholder}
                className="flex-1 px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                disabled={sending || !text.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
                <span>{t.chat.send}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
