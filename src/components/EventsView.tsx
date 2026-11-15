import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  Clock,
  Copy,
  Edit3,
  HelpCircle,
  MapPin,
  Mic,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { getLocalDateStr, getLocalDateTimeStr } from '../lib/dateUtils';
import { extractReadableError, isSafeHttpUrl } from '../lib/http';
import type { EventCategory, RsvpStatus, TeamEvent } from '../types/portal';
import { MeetingNotesPanel } from './MeetingNotesPanel';

const EVENT_CATEGORIES: EventCategory[] = ['sprint', 'meeting', 'release', 'workshop'];

export const EventsView: React.FC = () => {
  const {
    events,
    memberProfile,
    isAdmin,
    language,
    t,
    pushToast,
    createEvent,
    updateEvent,
    updateEventRsvp,
    deleteEvent,
  } = usePortal();

  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const [showModal, setShowModal] = useState(false);
  const [showMeetingNotes, setShowMeetingNotes] = useState(false);
  const [notesEventId, setNotesEventId] = useState<string>('');
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<EventCategory>('sprint');
  const [startAt, setStartAt] = useState(() => {
    const d = getLocalDateStr(new Date(Date.now() + 86400000));
    return `${d}T10:00`;
  });
  const [endAt, setEndAt] = useState(() => {
    const d = getLocalDateStr(new Date(Date.now() + 86400000));
    return `${d}T11:00`;
  });
  const [locationOrUrl, setLocationOrUrl] = useState('https://meet.google.com/');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const nowIso = getLocalDateTimeStr();

  const filteredEvents = useMemo(() => {
    return events.filter((ev) => (tab === 'upcoming' ? ev.endAt >= nowIso : ev.endAt < nowIso));
  }, [events, tab, nowIso]);

  const openCreateModal = () => {
    setEditingEventId(null);
    const d = getLocalDateStr(new Date(Date.now() + 86400000));
    setTitle('');
    setCategory('sprint');
    setStartAt(`${d}T10:00`);
    setEndAt(`${d}T11:00`);
    setLocationOrUrl('https://meet.google.com/');
    setDescription('');
    setFormError(null);
    setShowModal(true);
  };

  const openEditModal = (ev: TeamEvent) => {
    setEditingEventId(ev.id);
    setTitle(ev.title);
    setCategory(ev.category);
    setStartAt(ev.startAt);
    setEndAt(ev.endAt);
    setLocationOrUrl(ev.locationOrUrl);
    setDescription(ev.description);
    setFormError(null);
    setShowModal(true);
  };

  const handleCopyLocation = async (ev: TeamEvent) => {
    try {
      await navigator.clipboard.writeText(ev.locationOrUrl);
      setCopiedId(ev.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === ev.id ? null : prev)), 2000);
    } catch (err) {
      pushToast(t.events.title, extractReadableError(err), 'error');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 2 || locationOrUrl.trim().length < 1) return;
    if (!startAt || !endAt || endAt <= startAt) {
      setFormError(
        language === 'id'
          ? 'Waktu selesai harus lebih lambat daripada waktu mulai.'
          : 'End time must be after the start time.'
      );
      return;
    }
    setFormError(null);
    setSaving(true);
    try {
      if (editingEventId) {
        await updateEvent(editingEventId, {
          title,
          category,
          startAt,
          endAt,
          locationOrUrl,
          description,
        });
      } else {
        await createEvent({
          title,
          category,
          startAt,
          endAt,
          locationOrUrl,
          description,
        });
      }
      setShowModal(false);
      setEditingEventId(null);
    } catch (err) {
      const message = extractReadableError(err);
      setFormError(message);
      pushToast(t.events.title, message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    try {
      await deleteEvent(eventId);
    } catch (err) {
      pushToast(t.events.deleteEvent, extractReadableError(err), 'error');
    }
  };

  const handleRsvp = async (ev: TeamEvent, status: RsvpStatus) => {
    try {
      await updateEventRsvp(ev, status);
    } catch (err) {
      pushToast(t.events.title, extractReadableError(err), 'error');
    }
  };

  const openMeetingNotesForEvent = (eventId?: string) => {
    const fallbackId = filteredEvents[0]?.id || events[0]?.id || '';
    setNotesEventId(eventId || notesEventId || fallbackId);
    setShowMeetingNotes(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          {t.events.title}
        </h1>
        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() =>
              showMeetingNotes ? setShowMeetingNotes(false) : openMeetingNotesForEvent()
            }
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showMeetingNotes
                ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-200'
            }`}
          >
            <Mic className="w-4 h-4 text-blue-600 dark:text-amber-400" />
            <span>{t.events.meetingNotes.button}</span>
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t.events.newEvent}</span>
          </button>
        </div>
      </div>

      {showMeetingNotes && (
        <MeetingNotesPanel
          events={events}
          selectedEventId={notesEventId || filteredEvents[0]?.id || events[0]?.id || ''}
          onSelectEventId={setNotesEventId}
          onClose={() => setShowMeetingNotes(false)}
        />
      )}

      {/* Segmented Upcoming / Past Toggle */}
      <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/70">
        {(['upcoming', 'past'] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              tab === key
                ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {t.events[key]}
          </button>
        ))}
      </div>

      {filteredEvents.length === 0 ? (
        <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 px-6 py-14 text-center">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            {t.events.emptyTitle}
          </h3>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {t.events.emptyBody}
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t.events.newEvent}</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredEvents.map((ev) => {
            const myRsvp = memberProfile ? ev.rsvps?.[memberProfile.uid] : undefined;
            const rsvpVals = Object.values(ev.rsvps || {});
            const goingCount = rsvpVals.filter((v) => v === 'going').length;
            const tentativeCount = rsvpVals.filter((v) => v === 'tentative').length;
            const isUrl = isSafeHttpUrl(ev.locationOrUrl);
            const canManage = isAdmin || ev.creatorUid === memberProfile?.uid;

            return (
              <div
                key={ev.id}
                className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      <span>{t.events[ev.category]}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{ev.creatorName}</span>
                    </div>
                    {canManage && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(ev)}
                          className="p-1 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                          aria-label={t.events.editEvent}
                          title={t.events.editEvent}
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteEvent(ev.id)}
                          className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                          aria-label={t.events.deleteEvent}
                          title={t.events.deleteEvent}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  <h3 className="mt-1.5 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    {ev.title}
                  </h3>

                  {ev.description && (
                    <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 line-clamp-3">
                      {ev.description}
                    </p>
                  )}

                  <div className="mt-4 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                    <div className="flex items-center gap-2 font-mono-tabular">
                      <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>
                        {ev.startAt.replace('T', ' ')} — {ev.endAt.replace('T', ' ')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        {isUrl ? (
                          <a
                            href={ev.locationOrUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-blue-600 dark:text-blue-400 hover:underline truncate"
                          >
                            {ev.locationOrUrl}
                          </a>
                        ) : (
                          <span className="truncate">{ev.locationOrUrl}</span>
                        )}
                      </div>
                      {isUrl && (
                        <button
                          type="button"
                          onClick={() => void handleCopyLocation(ev)}
                          className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 shrink-0 cursor-pointer"
                        >
                          {copiedId === ev.id ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-500" />
                              <span>{t.events.linkCopied}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>{t.events.copyLink}</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2 font-mono-tabular">
                      <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>
                        {goingCount} {t.events.rsvpGoing}
                        {tentativeCount > 0 ? ` · ${tentativeCount} ${t.events.rsvpTentative}` : ''}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Collaborative RSVP Action Bar + Meeting Notes Trigger */}
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    {(
                      [
                        { key: 'going' as RsvpStatus, label: t.events.rsvpGoing, icon: Check },
                        { key: 'tentative' as RsvpStatus, label: t.events.rsvpTentative, icon: HelpCircle },
                        { key: 'declined' as RsvpStatus, label: t.events.rsvpDeclined, icon: X },
                      ] as const
                    ).map((opt) => {
                      const Icon = opt.icon;
                      const active = myRsvp === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => void handleRsvp(ev, opt.key)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                            active
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => openMeetingNotesForEvent(ev.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      showMeetingNotes && notesEventId === ev.id
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Mic className="w-3.5 h-3.5 text-blue-600 dark:text-amber-400" />
                    <span>{t.events.meetingNotes.cardButton}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Event Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-lg rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {editingEventId ? t.events.editEvent : t.events.newEvent}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t.events.eventTitle}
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.events.category}
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as EventCategory)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                  >
                    {EVENT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {t.events[c]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.events.locationOrUrl}
                  </label>
                  <input
                    type="text"
                    required
                    minLength={1}
                    maxLength={300}
                    value={locationOrUrl}
                    onChange={(e) => setLocationOrUrl(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.events.startAt}
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={startAt}
                    onChange={(e) => setStartAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm font-mono-tabular"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.events.endAt}
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={endAt}
                    onChange={(e) => setEndAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm font-mono-tabular"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t.events.description}
                </label>
                <textarea
                  rows={3}
                  maxLength={1500}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                />
              </div>
            </div>

            {formError && (
              <div className="mt-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2 text-xs text-red-700 dark:text-red-300">
                {formError}
              </div>
            )}

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium cursor-pointer"
              >
                {t.events.saveEvent}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
