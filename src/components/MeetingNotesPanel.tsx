import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  FileAudio,
  Loader2,
  MessageSquareText,
  Mic,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { extractReadableError, parseApiJson } from '../lib/http';
import type { MeetingNoteRecord, TeamEvent } from '../types/portal';

interface MeetingNotesApiResponse {
  transcript: string;
  summaryOverview: string;
  actionItems: string[];
  decisionsMade: string[];
  keyDiscussions: string[];
  durationSeconds: number;
  processedAt: string;
  error?: string;
  message?: string;
}

interface MeetingNotesPanelProps {
  events: TeamEvent[];
  selectedEventId: string;
  onSelectEventId: (eventId: string) => void;
  onClose: () => void;
}

type CategoryKey = 'actionItems' | 'decisionsMade' | 'keyDiscussions';

const WAVE_BAR_COUNT = 24;

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function pickSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((mime) => MediaRecorder.isTypeSupported(mime)) || '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read recorded meeting audio.'));
    reader.readAsDataURL(blob);
  });
}

function formatNoteAsMarkdown(opts: {
  eventTitle: string;
  dateLabel?: string;
  summaryOverview: string;
  actionItems: string[];
  decisionsMade: string[];
  keyDiscussions: string[];
}): string {
  const lines: string[] = [`# ${opts.eventTitle}`];
  if (opts.dateLabel) lines.push(`_${opts.dateLabel}_`);
  if (opts.summaryOverview.trim()) {
    lines.push('', opts.summaryOverview.trim());
  }
  const appendSection = (heading: string, items: string[]) => {
    lines.push('', `## ${heading}`);
    if (items.length === 0) {
      lines.push('- (None)');
    } else {
      items.forEach((item) => lines.push(`- ${item}`));
    }
  };
  appendSection('Action Items', opts.actionItems);
  appendSection('Decisions Made', opts.decisionsMade);
  appendSection('Key Discussions', opts.keyDiscussions);
  return lines.join('\n');
}

export const MeetingNotesPanel: React.FC<MeetingNotesPanelProps> = ({
  events,
  selectedEventId,
  onSelectEventId,
  onClose,
}) => {
  const {
    language,
    memberProfile,
    isAdmin,
    eventMeetingNotes,
    subscribeEventMeetingNotes,
    saveEventMeetingNote,
    deleteEventMeetingNote,
    pushToast,
    t,
  } = usePortal();

  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [autoSaveEnabled, setAutoSaveEnabled] = useState(true);
  const [waveBars, setWaveBars] = useState<number[]>(() => Array(WAVE_BAR_COUNT).fill(12));

  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [transcript, setTranscript] = useState('');
  const [summaryOverview, setSummaryOverview] = useState('');
  const [actionItems, setActionItems] = useState<string[]>([]);
  const [decisionsMade, setDecisionsMade] = useState<string[]>([]);
  const [keyDiscussions, setKeyDiscussions] = useState<string[]>([]);
  const [lastDuration, setLastDuration] = useState(0);
  const [savedNoteId, setSavedNoteId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [expandedTranscripts, setExpandedTranscripts] = useState<Record<string, boolean>>({});

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const discardOnStopRef = useRef(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const elapsedRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedEvent = useMemo(
    () => events.find((ev) => ev.id === selectedEventId) || events[0] || null,
    [events, selectedEventId]
  );

  const savedNotesForEvent: MeetingNoteRecord[] = useMemo(
    () => (selectedEvent ? eventMeetingNotes[selectedEvent.id] || [] : []),
    [eventMeetingNotes, selectedEvent]
  );

  useEffect(() => {
    if (!selectedEvent) return;
    return subscribeEventMeetingNotes(selectedEvent.id);
  }, [selectedEvent, subscribeEventMeetingNotes]);

  const cleanupAudioPipeline = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    setWaveBars(Array(WAVE_BAR_COUNT).fill(12));
  }, []);

  useEffect(() => {
    return () => {
      discardOnStopRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore unmount stop errors
        }
      }
      cleanupAudioPipeline();
    };
  }, [cleanupAudioPipeline]);

  useEffect(() => {
    return () => {
      if (audioPreviewUrl) {
        URL.revokeObjectURL(audioPreviewUrl);
      }
    };
  }, [audioPreviewUrl]);

  const startWaveformLoop = useCallback(() => {
    const analyser = analyserRef.current;
    if (!analyser) return;
    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const tick = () => {
      if (!analyserRef.current) return;
      analyserRef.current.getByteFrequencyData(dataArray);
      const nextBars: number[] = [];
      for (let i = 0; i < WAVE_BAR_COUNT; i++) {
        const idx = Math.min(bufferLength - 1, Math.floor((i / WAVE_BAR_COUNT) * bufferLength));
        const val = dataArray[idx] ?? 0;
        nextBars.push(Math.max(12, Math.min(100, Math.round((val / 255) * 100))));
      }
      setWaveBars(nextBars);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const persistCurrentDraft = useCallback(
    async (opts: {
      event: TeamEvent;
      durationSeconds: number;
      transcriptText: string;
      overviewText: string;
      actions: string[];
      decisions: string[];
      discussions: string[];
    }) => {
      setSaving(true);
      try {
        const noteId = await saveEventMeetingNote({
          event: opts.event,
          durationSeconds: opts.durationSeconds,
          transcript: opts.transcriptText,
          summaryOverview: opts.overviewText,
          actionItems: opts.actions,
          decisionsMade: opts.decisions,
          keyDiscussions: opts.discussions,
        });
        return noteId;
      } finally {
        setSaving(false);
      }
    },
    [saveEventMeetingNote]
  );

  const processMeetingAudio = useCallback(
    async (opts: { audioBlob?: Blob; transcriptOverride?: string; durationSec: number }) => {
      if (!selectedEvent) return;
      setProcessing(true);
      setErrorMsg(null);
      setSavedNoteId(null);

      try {
        let audioBase64 = '';
        let mimeType = 'audio/webm';
        if (opts.audioBlob) {
          audioBase64 = await blobToBase64(opts.audioBlob);
          mimeType = opts.audioBlob.type || 'audio/webm';
        }

        const res = await fetch('/api/v1/ai/meeting-notes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64: audioBase64 || undefined,
            mimeType,
            transcriptOverride: opts.transcriptOverride,
            durationSeconds: opts.durationSec,
            language,
            eventTitle: selectedEvent.title,
            eventCategory: selectedEvent.category,
            eventDescription: selectedEvent.description,
          }),
        });

        const data = await parseApiJson<MeetingNotesApiResponse>(res);
        const nextTranscript = data.transcript || '';
        const nextOverview = data.summaryOverview || '';
        const nextActions = Array.isArray(data.actionItems) ? data.actionItems : [];
        const nextDecisions = Array.isArray(data.decisionsMade) ? data.decisionsMade : [];
        const nextDiscussions = Array.isArray(data.keyDiscussions) ? data.keyDiscussions : [];

        setTranscript(nextTranscript);
        setSummaryOverview(nextOverview);
        setActionItems(nextActions);
        setDecisionsMade(nextDecisions);
        setKeyDiscussions(nextDiscussions);
        setLastDuration(opts.durationSec);

        if (autoSaveEnabled && !opts.transcriptOverride && nextTranscript.trim()) {
          const noteId = await persistCurrentDraft({
            event: selectedEvent,
            durationSeconds: opts.durationSec,
            transcriptText: nextTranscript,
            overviewText: nextOverview,
            actions: nextActions,
            decisions: nextDecisions,
            discussions: nextDiscussions,
          });
          if (noteId) {
            setSavedNoteId(noteId);
          }
        }
      } catch (err) {
        setErrorMsg(extractReadableError(err, 'Failed to generate meeting notes.'));
      } finally {
        setProcessing(false);
      }
    },
    [autoSaveEnabled, language, persistCurrentDraft, selectedEvent]
  );

  const handleStartRecording = async () => {
    setErrorMsg(null);
    setSavedNoteId(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      setErrorMsg(t.events.meetingNotes.micUnsupported);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;

      const selectedMime = pickSupportedMimeType();
      const recorder = selectedMime
        ? new MediaRecorder(stream, { mimeType: selectedMime })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      discardOnStopRef.current = false;
      elapsedRef.current = 0;
      setElapsedSeconds(0);

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const finalDuration = elapsedRef.current;
        const mime = recorder.mimeType || selectedMime || 'audio/webm';
        const chunks = [...audioChunksRef.current];
        audioChunksRef.current = [];
        cleanupAudioPipeline();
        setRecordingState('idle');

        if (discardOnStopRef.current || chunks.length === 0) {
          return;
        }

        const blob = new Blob(chunks, { type: mime });
        const nextUrl = URL.createObjectURL(blob);
        setAudioPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return nextUrl;
        });

        void processMeetingAudio({ audioBlob: blob, durationSec: finalDuration });
      };

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        analyser.smoothingTimeConstant = 0.75;
        source.connect(analyser);
        audioCtxRef.current = ctx;
        analyserRef.current = analyser;
        startWaveformLoop();
      }

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setRecordingState('recording');

      timerRef.current = window.setInterval(() => {
        elapsedRef.current += 1;
        setElapsedSeconds(elapsedRef.current);
      }, 1000);
    } catch {
      cleanupAudioPipeline();
      setRecordingState('idle');
      setErrorMsg(t.events.meetingNotes.micDenied);
    }
  };

  const handlePauseResume = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;
    if (recordingState === 'recording' && recorder.state === 'recording') {
      recorder.pause();
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      setWaveBars(Array(WAVE_BAR_COUNT).fill(14));
      setRecordingState('paused');
    } else if (recordingState === 'paused' && recorder.state === 'paused') {
      recorder.resume();
      timerRef.current = window.setInterval(() => {
        elapsedRef.current += 1;
        setElapsedSeconds(elapsedRef.current);
      }, 1000);
      startWaveformLoop();
      setRecordingState('recording');
    }
  };

  const handleStopAndGenerate = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;
    discardOnStopRef.current = false;
    recorder.stop();
  };

  const handleDiscardRecording = () => {
    const recorder = mediaRecorderRef.current;
    discardOnStopRef.current = true;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      cleanupAudioPipeline();
      setRecordingState('idle');
    }
    setElapsedSeconds(0);
    elapsedRef.current = 0;
  };

  const handleAudioFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 6.5 * 1024 * 1024) {
      setErrorMsg(
        language === 'id'
          ? 'Ukuran file audio maksimal 6.5MB.'
          : 'Audio file size cannot exceed 6.5MB.'
      );
      return;
    }
    const nextUrl = URL.createObjectURL(file);
    setAudioPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return nextUrl;
    });
    void processMeetingAudio({ audioBlob: file, durationSec: 0 });
  };

  const handleManualSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEvent || !transcript.trim()) return;
    setErrorMsg(null);
    try {
      const noteId = await persistCurrentDraft({
        event: selectedEvent,
        durationSeconds: lastDuration,
        transcriptText: transcript,
        overviewText: summaryOverview,
        actions: actionItems,
        decisions: decisionsMade,
        discussions: keyDiscussions,
      });
      if (noteId) {
        setSavedNoteId(noteId);
      }
    } catch (err) {
      setErrorMsg(extractReadableError(err));
    }
  };

  const handleDeleteNote = async (eventId: string, noteId: string) => {
    setErrorMsg(null);
    try {
      await deleteEventMeetingNote(eventId, noteId);
    } catch (err) {
      setErrorMsg(extractReadableError(err));
    }
  };

  const handleCopyMarkdown = async (key: string, markdown: string) => {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch (err) {
      pushToast(t.events.meetingNotes.title, extractReadableError(err), 'error');
    }
  };

  const updateBullet = (category: CategoryKey, index: number, value: string) => {
    const updater = (prev: string[]) => prev.map((item, idx) => (idx === index ? value : item));
    if (category === 'actionItems') setActionItems(updater);
    else if (category === 'decisionsMade') setDecisionsMade(updater);
    else setKeyDiscussions(updater);
    setSavedNoteId(null);
  };

  const addBullet = (category: CategoryKey) => {
    const updater = (prev: string[]) => (prev.length >= 15 ? prev : [...prev, '']);
    if (category === 'actionItems') setActionItems(updater);
    else if (category === 'decisionsMade') setDecisionsMade(updater);
    else setKeyDiscussions(updater);
    setSavedNoteId(null);
  };

  const removeBullet = (category: CategoryKey, index: number) => {
    const updater = (prev: string[]) => prev.filter((_, idx) => idx !== index);
    if (category === 'actionItems') setActionItems(updater);
    else if (category === 'decisionsMade') setDecisionsMade(updater);
    else setKeyDiscussions(updater);
    setSavedNoteId(null);
  };

  const categoriesMeta: Array<{
    key: CategoryKey;
    label: string;
    items: string[];
    icon: React.ComponentType<{ className?: string }>;
    accentClass: string;
    bulletDotClass: string;
  }> = [
    {
      key: 'actionItems',
      label: t.events.meetingNotes.actionItems,
      items: actionItems,
      icon: CheckSquare,
      accentClass: 'text-blue-600 dark:text-blue-400',
      bulletDotClass: 'bg-blue-600 dark:bg-blue-400',
    },
    {
      key: 'decisionsMade',
      label: t.events.meetingNotes.decisionsMade,
      items: decisionsMade,
      icon: CheckCircle2,
      accentClass: 'text-emerald-600 dark:text-emerald-400',
      bulletDotClass: 'bg-emerald-600 dark:bg-emerald-400',
    },
    {
      key: 'keyDiscussions',
      label: t.events.meetingNotes.keyDiscussions,
      items: keyDiscussions,
      icon: MessageSquareText,
      accentClass: 'text-amber-600 dark:text-amber-400',
      bulletDotClass: 'bg-amber-500',
    },
  ];

  const hasDraftNotes =
    Boolean(transcript.trim()) ||
    actionItems.length > 0 ||
    decisionsMade.length > 0 ||
    keyDiscussions.length > 0;

  return (
    <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-blue-600/10 text-blue-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <FileAudio className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.events.meetingNotes.title}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {t.events.meetingNotes.subtitle}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 self-end sm:self-start cursor-pointer"
          aria-label={t.common.close}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Event Selector & Audio Controls */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090E1A] p-4 space-y-4">
        {events.length > 0 && (
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
              {t.events.meetingNotes.selectEventLabel}
            </label>
            <select
              value={selectedEvent?.id || ''}
              onChange={(e) => {
                onSelectEventId(e.target.value);
                setSavedNoteId(null);
              }}
              disabled={recordingState !== 'idle' || processing}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-xs font-medium text-slate-900 dark:text-slate-100 disabled:opacity-60"
            >
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.startAt.replace('T', ' ')} · {ev.title} ({t.events[ev.category]})
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2.5">
            {recordingState === 'idle' ? (
              <button
                type="button"
                disabled={processing || !selectedEvent}
                onClick={() => void handleStartRecording()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>{t.events.meetingNotes.startRecording}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleStopAndGenerate}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>{t.events.meetingNotes.stopAndGenerate}</span>
                </button>
                <button
                  type="button"
                  onClick={handlePauseResume}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  {recordingState === 'recording' ? (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      <span>{t.events.meetingNotes.pause}</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      <span>{t.events.meetingNotes.resume}</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleDiscardRecording}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t.events.meetingNotes.discard}</span>
                </button>
              </>
            )}

            {recordingState === 'idle' && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/*"
                  onChange={handleAudioFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={processing || !selectedEvent}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{t.events.meetingNotes.uploadAudio}</span>
                </button>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoSaveEnabled}
                onChange={(e) => setAutoSaveEnabled(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700 accent-blue-600 cursor-pointer"
              />
              <span>{t.events.meetingNotes.autoSaveToggle}</span>
            </label>

            <div className="flex items-center gap-2 font-mono-tabular text-xs font-semibold text-slate-800 dark:text-slate-200">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              <span>{formatDuration(elapsedSeconds)}</span>
            </div>
          </div>
        </div>

        {/* Live Audio Waveform Meter */}
        {recordingState !== 'idle' && (
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <span
              className={`text-xs font-medium ${
                recordingState === 'recording'
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {recordingState === 'recording'
                ? t.events.meetingNotes.recordingLive
                : t.events.meetingNotes.paused}
            </span>
            <div className="flex items-end gap-1 h-7 flex-1 max-w-md" aria-hidden="true">
              {waveBars.map((heightPct, index) => (
                <div
                  key={index}
                  className={`flex-1 rounded-sm transition-all duration-75 ${
                    recordingState === 'recording'
                      ? 'bg-blue-600 dark:bg-blue-500'
                      : 'bg-slate-400 dark:bg-slate-600'
                  }`}
                  style={{ height: `${heightPct}%` }}
                />
              ))}
            </div>
          </div>
        )}

        {events.length === 0 && (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t.events.meetingNotes.noEventsHint}
          </p>
        )}

        {processing && (
          <div className="flex items-center gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs font-medium text-blue-600 dark:text-blue-400">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>{t.events.meetingNotes.processing}</span>
          </div>
        )}

        {errorMsg && (
          <div className="flex items-start gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-red-600 dark:text-red-400">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">{t.events.meetingNotes.micErrorTitle}: </span>
              <span>{errorMsg}</span>
            </div>
          </div>
        )}

        {audioPreviewUrl && recordingState === 'idle' && (
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <audio controls src={audioPreviewUrl} className="w-full h-9" />
          </div>
        )}
      </div>

      {/* Generated Structured Meeting Notes Draft */}
      {hasDraftNotes && !processing && selectedEvent && (
        <form onSubmit={handleManualSave} className="space-y-4">
          {savedNoteId && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-300">
              <div className="flex items-center gap-2 font-medium">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {t.events.meetingNotes.savedSuccess} · {selectedEvent.title}
                </span>
              </div>
              <span className="font-mono-tabular">{formatDuration(lastDuration)}</span>
            </div>
          )}

          {/* Executive Overview + Actions */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#090E1A]/80 p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t.events.meetingNotes.overviewHeading}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                {summaryOverview}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  void handleCopyMarkdown(
                    'draft',
                    formatNoteAsMarkdown({
                      eventTitle: selectedEvent.title,
                      dateLabel: selectedEvent.startAt.replace('T', ' '),
                      summaryOverview,
                      actionItems,
                      decisionsMade,
                      keyDiscussions,
                    })
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                {copiedKey === 'draft' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    <span>{t.events.meetingNotes.copiedMarkdown}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>{t.events.meetingNotes.copyMarkdown}</span>
                  </>
                )}
              </button>

              {!savedNoteId && (
                <button
                  type="submit"
                  disabled={saving || !transcript.trim()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  {saving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {saving ? t.events.meetingNotes.savingNotes : t.events.meetingNotes.saveNotes}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Structured 3-Category Bulleted Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {categoriesMeta.map((cat) => {
              const Icon = cat.icon;
              return (
                <div
                  key={cat.key}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
                      <div className="flex items-center gap-2 min-w-0">
                        <Icon className={`w-4 h-4 shrink-0 ${cat.accentClass}`} />
                        <h3 className="font-display text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-slate-100 truncate">
                          {cat.label}
                        </h3>
                      </div>
                      <span className="font-mono-tabular text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {cat.items.length}
                      </span>
                    </div>

                    {cat.items.length === 0 ? (
                      <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                        {t.events.meetingNotes.emptyCategory}
                      </p>
                    ) : (
                      <ul className="mt-3 space-y-2">
                        {cat.items.map((bullet, idx) => (
                          <li key={idx} className="flex items-start gap-2 group">
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 mt-2 ${cat.bulletDotClass}`}
                            />
                            <input
                              type="text"
                              maxLength={400}
                              value={bullet}
                              placeholder={t.events.meetingNotes.bulletPlaceholder}
                              onChange={(e) => updateBullet(cat.key, idx, e.target.value)}
                              className="flex-1 min-w-0 px-2 py-1 rounded border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-blue-500 bg-transparent focus:bg-white dark:focus:bg-[#090E1A] text-xs text-slate-800 dark:text-slate-200 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => removeBullet(cat.key, idx)}
                              aria-label={t.common.delete}
                              className="p-1 text-slate-400 hover:text-red-500 opacity-60 group-hover:opacity-100 cursor-pointer shrink-0"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={cat.items.length >= 15}
                    onClick={() => addBullet(cat.key)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-40 self-start cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{t.events.meetingNotes.addBullet}</span>
                  </button>
                </div>
              );
            })}
          </div>

          {/* Editable Full Transcript & Regenerate */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {t.events.meetingNotes.transcriptHeading}
              </label>
              <button
                type="button"
                disabled={!transcript.trim() || processing}
                onClick={() =>
                  void processMeetingAudio({
                    transcriptOverride: transcript,
                    durationSec: lastDuration,
                  })
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>{t.events.meetingNotes.regenerateBtn}</span>
              </button>
            </div>
            <textarea
              rows={3}
              maxLength={8000}
              value={transcript}
              onChange={(e) => {
                setTranscript(e.target.value);
                setSavedNoteId(null);
              }}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-xs leading-relaxed text-slate-800 dark:text-slate-200"
            />
          </div>
        </form>
      )}

      {/* Saved Event Meeting Notes Archive */}
      {selectedEvent && (
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              {t.events.meetingNotes.historyHeading} ·{' '}
              <span className="text-blue-600 dark:text-amber-400">{selectedEvent.title}</span>
            </h3>
            <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
              {savedNotesForEvent.length}
            </span>
          </div>

          {savedNotesForEvent.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t.events.meetingNotes.historyEmpty}
            </p>
          ) : (
            <div className="space-y-3">
              {savedNotesForEvent.map((note) => {
                const isTranscriptOpen = Boolean(expandedTranscripts[note.id]);
                const dateLabel = note.createdAt?.toDate
                  ? note.createdAt.toDate().toLocaleString(language === 'id' ? 'id-ID' : 'en-US', {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : '';

                return (
                  <article
                    key={note.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/40 dark:bg-[#090E1A]/40"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {note.authorName}
                        </span>
                        {note.durationSeconds > 0 && (
                          <>
                            <span aria-hidden="true" className="text-slate-400">·</span>
                            <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                              {formatDuration(note.durationSeconds)}
                            </span>
                          </>
                        )}
                        {dateLabel && (
                          <>
                            <span aria-hidden="true" className="text-slate-400">·</span>
                            <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                              {dateLabel}
                            </span>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyMarkdown(
                              note.id,
                              formatNoteAsMarkdown({
                                eventTitle: selectedEvent.title,
                                dateLabel,
                                summaryOverview: note.summaryOverview,
                                actionItems: note.actionItems,
                                decisionsMade: note.decisionsMade,
                                keyDiscussions: note.keyDiscussions,
                              })
                            )
                          }
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                        >
                          {copiedKey === note.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                              <span>{t.events.meetingNotes.copiedMarkdown}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>{t.events.meetingNotes.copyMarkdown}</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedTranscripts((prev) => ({
                              ...prev,
                              [note.id]: !prev[note.id],
                            }))
                          }
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                        >
                          {isTranscriptOpen ? (
                            <>
                              <ChevronUp className="w-3.5 h-3.5" />
                              <span>{t.events.meetingNotes.hideTranscript}</span>
                            </>
                          ) : (
                            <>
                              <ChevronDown className="w-3.5 h-3.5" />
                              <span>{t.events.meetingNotes.showTranscript}</span>
                            </>
                          )}
                        </button>

                        {(isAdmin || note.authorUid === memberProfile?.uid) && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteNote(selectedEvent.id, note.id)}
                            aria-label={t.events.meetingNotes.deleteNote}
                            className="text-slate-400 hover:text-red-500 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {note.summaryOverview && (
                      <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                        {note.summaryOverview}
                      </p>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                      <div className="space-y-1.5">
                        <div className="font-semibold text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
                          <CheckSquare className="w-3.5 h-3.5" />
                          <span>{t.events.meetingNotes.actionItems}</span>
                        </div>
                        {note.actionItems.length === 0 ? (
                          <p className="text-slate-400">—</p>
                        ) : (
                          <ul className="space-y-1 list-disc pl-4 text-slate-700 dark:text-slate-300">
                            {note.actionItems.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <div className="font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{t.events.meetingNotes.decisionsMade}</span>
                        </div>
                        {note.decisionsMade.length === 0 ? (
                          <p className="text-slate-400">—</p>
                        ) : (
                          <ul className="space-y-1 list-disc pl-4 text-slate-700 dark:text-slate-300">
                            {note.decisionsMade.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <div className="font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                          <MessageSquareText className="w-3.5 h-3.5" />
                          <span>{t.events.meetingNotes.keyDiscussions}</span>
                        </div>
                        {note.keyDiscussions.length === 0 ? (
                          <p className="text-slate-400">—</p>
                        ) : (
                          <ul className="space-y-1 list-disc pl-4 text-slate-700 dark:text-slate-300">
                            {note.keyDiscussions.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>

                    {isTranscriptOpen && (
                      <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#090E1A] p-3 text-xs leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                        {note.transcript}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
