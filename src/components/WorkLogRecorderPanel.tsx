import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Loader2,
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
import type { ProjectTask, TaskStatus } from '../types/portal';

interface DraftWorkLogEntry {
  key: string;
  taskId: string;
  noteSummary: string;
  blocker: string;
  suggestedStatus: TaskStatus;
  suggestedProgress: number;
  confidence: 'high' | 'medium' | 'fallback';
}

interface WorkLogApiResponse {
  transcript: string;
  overallSummary: string;
  entries: Array<{
    taskId: string;
    noteSummary: string;
    blocker: string;
    suggestedStatus: TaskStatus;
    suggestedProgress: number;
    confidence: 'high' | 'medium' | 'fallback';
  }>;
  durationSeconds: number;
  processedAt: string;
  error?: string;
  message?: string;
}

interface WorkLogRecorderPanelProps {
  tasks: ProjectTask[];
  todayStr: string;
  onSelectTask: (taskId: string) => void;
  onClose: () => void;
}

const STATUS_OPTIONS: TaskStatus[] = ['todo', 'in_progress', 'review', 'completed'];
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
    reader.onerror = () => reject(new Error('Failed to read recorded audio data.'));
    reader.readAsDataURL(blob);
  });
}

export const WorkLogRecorderPanel: React.FC<WorkLogRecorderPanelProps> = ({
  tasks,
  todayStr,
  onSelectTask,
  onClose,
}) => {
  const {
    language,
    memberProfile,
    isAdmin,
    workLogs,
    submitWorkLog,
    deleteWorkLog,
    t,
  } = usePortal();

  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [autoLogEnabled, setAutoLogEnabled] = useState(true);
  const [waveBars, setWaveBars] = useState<number[]>(() => Array(WAVE_BAR_COUNT).fill(12));

  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [transcript, setTranscript] = useState('');
  const [overallSummary, setOverallSummary] = useState('');
  const [entries, setEntries] = useState<DraftWorkLogEntry[]>([]);
  const [lastDuration, setLastDuration] = useState(0);
  const [autoLoggedId, setAutoLoggedId] = useState<string | null>(null);
  const [expandedTranscriptIds, setExpandedTranscriptIds] = useState<Record<string, boolean>>({});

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

  const tasksMap = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);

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

  const canEditTaskStatus = useCallback(
    (task: ProjectTask | undefined) => {
      if (!task) return false;
      const hasRole = isAdmin || task.creatorUid === memberProfile?.uid || task.assigneeUid === memberProfile?.uid;
      return hasRole && (task.status !== 'completed' || isAdmin);
    },
    [isAdmin, memberProfile?.uid]
  );

  const persistDraftEntries = useCallback(
    async (
      draftTranscript: string,
      draftSummary: string,
      draftEntries: DraftWorkLogEntry[],
      durationSec: number
    ) => {
      const validMapped = draftEntries
        .map((item) => {
          const task = tasksMap.get(item.taskId);
          if (!task || item.noteSummary.trim().length < 2) return null;
          return {
            task,
            noteSummary: item.noteSummary,
            blocker: item.blocker,
            nextStatus: item.suggestedStatus,
            nextProgress: item.suggestedProgress,
          };
        })
        .filter((v): v is NonNullable<typeof v> => v !== null);

      if (validMapped.length === 0) return null;
      setSaving(true);
      try {
        const savedId = await submitWorkLog({
          durationSeconds: durationSec,
          transcript: draftTranscript,
          overallSummary: draftSummary,
          entries: validMapped,
        });
        return savedId;
      } finally {
        setSaving(false);
      }
    },
    [submitWorkLog, tasksMap]
  );

  const processWorkLogPayload = useCallback(
    async (opts: { audioBlob?: Blob; transcriptOverride?: string; durationSec: number }) => {
      setProcessing(true);
      setErrorMsg(null);
      setAutoLoggedId(null);

      try {
        let audioBase64 = '';
        let mimeType = 'audio/webm';
        if (opts.audioBlob) {
          audioBase64 = await blobToBase64(opts.audioBlob);
          mimeType = opts.audioBlob.type || 'audio/webm';
        }

        const res = await fetch('/api/v1/ai/work-log', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64: audioBase64 || undefined,
            mimeType,
            transcriptOverride: opts.transcriptOverride,
            durationSeconds: opts.durationSec,
            language,
            speakerName: memberProfile?.displayName || 'Team Member',
            today: todayStr,
            tasks: tasks.map((item) => ({
              id: item.id,
              title: item.title,
              category: item.category,
              status: item.status,
              progress: item.progress,
              assigneeName: item.assigneeName,
              dueDate: item.dueDate,
            })),
          }),
        });

        const data = await parseApiJson<WorkLogApiResponse>(res);

        const mappedEntries: DraftWorkLogEntry[] = (data.entries || []).map((entry, idx) => ({
          key: `${entry.taskId}_${idx}_${Date.now()}`,
          taskId: entry.taskId,
          noteSummary: entry.noteSummary,
          blocker: entry.blocker || '',
          suggestedStatus: entry.suggestedStatus,
          suggestedProgress: entry.suggestedProgress,
          confidence: entry.confidence,
        }));

        setTranscript(data.transcript || '');
        setOverallSummary(data.overallSummary || '');
        setEntries(mappedEntries);
        setLastDuration(opts.durationSec);

        // Automated persistence when auto-log is enabled and matching tasks exist
        if (autoLogEnabled && !opts.transcriptOverride && mappedEntries.length > 0) {
          const savedId = await persistDraftEntries(
            data.transcript || '',
            data.overallSummary || '',
            mappedEntries,
            opts.durationSec
          );
          if (savedId) {
            setAutoLoggedId(savedId);
          }
        }
      } catch (err) {
        setErrorMsg(extractReadableError(err, 'Failed to process work log audio.'));
      } finally {
        setProcessing(false);
      }
    },
    [autoLogEnabled, language, memberProfile?.displayName, persistDraftEntries, tasks, todayStr]
  );

  const handleStartRecording = async () => {
    setErrorMsg(null);
    setAutoLoggedId(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      setErrorMsg(t.tasks.workLog.micUnsupported);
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

        void processWorkLogPayload({ audioBlob: blob, durationSec: finalDuration });
      };

      // Set up real-time Web Audio analyser for visual feedback
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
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
      setErrorMsg(t.tasks.workLog.micDenied);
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

  const handleStopAndProcess = () => {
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
    void processWorkLogPayload({ audioBlob: file, durationSec: 0 });
  };

  const handleManualSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      const savedId = await persistDraftEntries(transcript, overallSummary, entries, lastDuration);
      if (savedId) {
        setAutoLoggedId(savedId);
      }
    } catch (err) {
      setErrorMsg(extractReadableError(err));
    }
  };

  const handleDeleteLog = async (logId: string) => {
    setErrorMsg(null);
    try {
      await deleteWorkLog(logId);
    } catch (err) {
      setErrorMsg(extractReadableError(err));
    }
  };

  const handleAddEntry = () => {
    if (tasks.length === 0) return;
    const defaultTask =
      tasks.find((item) => item.status !== 'completed' && !entries.some((e) => e.taskId === item.id)) ||
      tasks[0];
    setEntries((prev) => [
      ...prev,
      {
        key: `manual_${Date.now()}_${prev.length}`,
        taskId: defaultTask.id,
        noteSummary: overallSummary || transcript.slice(0, 300),
        blocker: '',
        suggestedStatus: defaultTask.status,
        suggestedProgress: defaultTask.progress,
        confidence: 'medium',
      },
    ]);
    setAutoLoggedId(null);
  };

  return (
    <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <Mic className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.tasks.workLog.title}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {t.tasks.workLog.subtitle}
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

      {/* Microphone Controls & Live Waveform */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090E1A] p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2.5">
            {recordingState === 'idle' ? (
              <button
                type="button"
                disabled={processing || tasks.length === 0}
                onClick={() => void handleStartRecording()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>{t.tasks.workLog.startRecording}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleStopAndProcess}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>{t.tasks.workLog.stopAndProcess}</span>
                </button>
                <button
                  type="button"
                  onClick={handlePauseResume}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  {recordingState === 'recording' ? (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      <span>{t.tasks.workLog.pause}</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      <span>{t.tasks.workLog.resume}</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleDiscardRecording}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t.tasks.workLog.discard}</span>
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
                  disabled={processing || tasks.length === 0}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{t.tasks.workLog.uploadAudio}</span>
                </button>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoLogEnabled}
                onChange={(e) => setAutoLogEnabled(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700 accent-blue-600 cursor-pointer"
              />
              <span>{t.tasks.workLog.autoLogToggle}</span>
            </label>

            <div className="flex items-center gap-2 font-mono-tabular text-xs font-semibold text-slate-800 dark:text-slate-200">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              <span>{formatDuration(elapsedSeconds)}</span>
            </div>
          </div>
        </div>

        {/* Live Audio Waveform Meter when recording or paused */}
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
                ? t.tasks.workLog.recordingLive
                : t.tasks.workLog.paused}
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

        {tasks.length === 0 && (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t.tasks.workLog.noTasksHint}
          </p>
        )}

        {processing && (
          <div className="flex items-center gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs font-medium text-blue-600 dark:text-blue-400">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>{t.tasks.workLog.processing}</span>
          </div>
        )}

        {errorMsg && (
          <div className="flex items-start gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-red-600 dark:text-red-400">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">{t.tasks.workLog.micErrorTitle}: </span>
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

      {/* Transcribed Stand-Up Draft & Task-Linked Notes */}
      {(transcript || entries.length > 0) && !processing && (
        <form onSubmit={handleManualSave} className="space-y-4">
          {autoLoggedId && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-300">
              <div className="flex items-center gap-2 font-medium">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {t.tasks.workLog.loggedSuccess} · {t.tasks.workLog.autoLoggedBadge}
                </span>
              </div>
              <span className="font-mono-tabular">{formatDuration(lastDuration)}</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {t.tasks.workLog.transcriptLabel}
                </label>
                <button
                  type="button"
                  disabled={!transcript.trim() || processing}
                  onClick={() =>
                    void processWorkLogPayload({
                      transcriptOverride: transcript,
                      durationSec: lastDuration,
                    })
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>{t.tasks.workLog.rematchButton}</span>
                </button>
              </div>
              <textarea
                rows={4}
                maxLength={4000}
                value={transcript}
                onChange={(e) => {
                  setTranscript(e.target.value);
                  setAutoLoggedId(null);
                }}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-xs leading-relaxed text-slate-800 dark:text-slate-200"
              />
              {overallSummary && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090E1A] p-3">
                  <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    {t.tasks.workLog.summaryLabel}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                    {overallSummary}
                  </p>
                </div>
              )}
            </div>

            <div className="lg:col-span-7 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {t.tasks.workLog.linkedNotesHeading} ({entries.length})
                </h3>
                <button
                  type="button"
                  onClick={handleAddEntry}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t.tasks.workLog.addEntry}</span>
                </button>
              </div>

              <div className="space-y-3">
                {entries.map((entry) => {
                  const matchedTask = tasksMap.get(entry.taskId);
                  const editable = canEditTaskStatus(matchedTask);
                  return (
                    <div
                      key={entry.key}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                            {t.tasks.workLog.targetTaskLabel} ·{' '}
                            <span
                              className={
                                entry.confidence === 'high'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : entry.confidence === 'medium'
                                  ? 'text-blue-600 dark:text-blue-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }
                            >
                              {t.tasks.workLog.confidenceLabels[entry.confidence]}
                            </span>
                          </label>
                          <select
                            value={entry.taskId}
                            onChange={(e) => {
                              const nextTask = tasksMap.get(e.target.value);
                              setEntries((prev) =>
                                prev.map((item) =>
                                  item.key === entry.key
                                    ? {
                                        ...item,
                                        taskId: e.target.value,
                                        suggestedStatus: nextTask?.status || item.suggestedStatus,
                                        suggestedProgress: nextTask?.progress ?? item.suggestedProgress,
                                      }
                                    : item
                                )
                              );
                              setAutoLoggedId(null);
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-xs font-medium text-slate-900 dark:text-slate-100"
                          >
                            {tasks.map((task) => (
                              <option key={task.id} value={task.id}>
                                {task.title} ({task.assigneeName})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center gap-2 self-end sm:self-end shrink-0">
                          {matchedTask && (
                            <button
                              type="button"
                              onClick={() => onSelectTask(matchedTask.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <span>{t.tasks.workLog.openTask}</span>
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          )}
                          {entries.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                setEntries((prev) => prev.filter((item) => item.key !== entry.key));
                                setAutoLoggedId(null);
                              }}
                              className="px-2 py-1.5 rounded-md text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                            >
                              {t.tasks.workLog.removeEntry}
                            </button>
                          )}
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                          {t.tasks.workLog.noteLabel}
                        </label>
                        <textarea
                          rows={2}
                          required
                          minLength={2}
                          maxLength={950}
                          value={entry.noteSummary}
                          onChange={(e) => {
                            setEntries((prev) =>
                              prev.map((item) =>
                                item.key === entry.key ? { ...item, noteSummary: e.target.value } : item
                              )
                            );
                            setAutoLoggedId(null);
                          }}
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-xs text-slate-900 dark:text-slate-100"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                        <div className="sm:col-span-6">
                          <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                            {t.tasks.workLog.blockerLabel}
                          </label>
                          <input
                            type="text"
                            maxLength={500}
                            placeholder={t.tasks.workLog.blockerPlaceholder}
                            value={entry.blocker}
                            onChange={(e) => {
                              setEntries((prev) =>
                                prev.map((item) =>
                                  item.key === entry.key ? { ...item, blocker: e.target.value } : item
                                )
                              );
                              setAutoLoggedId(null);
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-xs text-slate-900 dark:text-slate-100"
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                            Status
                          </label>
                          <select
                            disabled={!editable}
                            value={entry.suggestedStatus}
                            onChange={(e) => {
                              const nextStatus = e.target.value as TaskStatus;
                              setEntries((prev) =>
                                prev.map((item) =>
                                  item.key === entry.key
                                    ? {
                                        ...item,
                                        suggestedStatus: nextStatus,
                                        suggestedProgress:
                                          nextStatus === 'completed' ? 100 : item.suggestedProgress,
                                      }
                                    : item
                                )
                              );
                              setAutoLoggedId(null);
                            }}
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] disabled:opacity-60 text-xs text-slate-900 dark:text-slate-100"
                          >
                            {STATUS_OPTIONS.map((s) => (
                              <option key={s} value={s}>
                                {t.tasks[s]}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-3">
                          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                            <span>{t.tasks.progress}</span>
                            <span className="font-mono-tabular">{entry.suggestedProgress}%</span>
                          </div>
                          <input
                            type="range"
                            disabled={!editable}
                            min={0}
                            max={100}
                            step={5}
                            value={entry.suggestedProgress}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setEntries((prev) =>
                                prev.map((item) =>
                                  item.key === entry.key
                                    ? {
                                        ...item,
                                        suggestedProgress: val,
                                        suggestedStatus:
                                          val === 100 ? 'completed' : item.suggestedStatus,
                                      }
                                    : item
                                )
                              );
                              setAutoLoggedId(null);
                            }}
                            className="w-full accent-blue-600 cursor-pointer disabled:opacity-50"
                          />
                        </div>
                      </div>

                      {!editable && matchedTask && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {t.tasks.workLog.readonlyTaskHint}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {!autoLoggedId && (
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={saving || entries.length === 0}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                  >
                    {saving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {saving ? t.tasks.workLog.savingNotes : t.tasks.workLog.saveAllNotes}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </form>
      )}

      {/* Persistent Team Stand-Up Work Log History */}
      <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            {t.tasks.workLog.historyHeading}
          </h3>
          <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
            {workLogs.length}
          </span>
        </div>

        {workLogs.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t.tasks.workLog.historyEmpty}
          </p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
            {workLogs.slice(0, 6).map((log) => {
              const isExpanded = Boolean(expandedTranscriptIds[log.id]);
              const dateLabel = log.createdAt?.toDate
                ? log.createdAt.toDate().toLocaleString(language === 'id' ? 'id-ID' : 'en-US', {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : '';

              return (
                <div key={log.id} className="py-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {log.authorName}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">·</span>
                      <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                        {formatDuration(log.durationSeconds)}
                      </span>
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
                          setExpandedTranscriptIds((prev) => ({
                            ...prev,
                            [log.id]: !prev[log.id],
                          }))
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                      >
                        {isExpanded ? (
                          <>
                            <ChevronUp className="w-3.5 h-3.5" />
                            <span>{t.tasks.workLog.hideTranscript}</span>
                          </>
                        ) : (
                          <>
                            <ChevronDown className="w-3.5 h-3.5" />
                            <span>{t.tasks.workLog.showTranscript}</span>
                          </>
                        )}
                      </button>

                      {(isAdmin || log.authorUid === memberProfile?.uid) && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteLog(log.id)}
                          className="text-xs text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                          title={t.tasks.workLog.deleteLog}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                    {log.overallSummary}
                  </p>

                  <div className="flex flex-wrap items-center gap-2">
                    {log.linkedTaskIds.map((taskId, idx) => {
                      const liveTask = tasksMap.get(taskId);
                      const label = liveTask?.title || log.linkedTaskTitles[idx] || taskId;
                      return (
                        <button
                          key={`${log.id}_${taskId}`}
                          type="button"
                          onClick={() => {
                            if (liveTask) onSelectTask(liveTask.id);
                          }}
                          disabled={!liveTask}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#090E1A] hover:border-blue-500 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-50 cursor-pointer"
                        >
                          <span className="truncate max-w-[220px]">{label}</span>
                          {liveTask && <ArrowUpRight className="w-3 h-3 shrink-0 text-blue-600 dark:text-blue-400" />}
                        </button>
                      );
                    })}
                  </div>

                  {isExpanded && (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090E1A] p-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {log.transcript}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
