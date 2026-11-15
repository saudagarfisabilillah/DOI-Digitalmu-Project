import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePortal } from '../context/PortalContext';
import { getLocalDateStr, getLocalDateTimeStr } from '../lib/dateUtils';
import { extractReadableError, parseApiJson } from '../lib/http';
import type { MemberProfile } from '../types/portal';

export type FocusConfidence = 'high' | 'medium' | 'exploratory';

export interface MemberFocusRecommendation {
  uid: string;
  primaryWindow: string;
  startHour: number;
  endHour: number;
  secondaryWindow: string;
  peakHourLabel: string;
  confidence: FocusConfidence;
  focusType: string;
  rationale: string;
}

export interface FocusHoursAnalysis {
  teamSummary: string;
  teamQuietWindow: {
    startHour: number;
    endHour: number;
    label: string;
    rationale: string;
  };
  memberRecommendations: MemberFocusRecommendation[];
  generatedAt: string;
}

export interface MemberTelemetrySummary {
  uid: string;
  displayName: string;
  division: string;
  jobTitle: string;
  completedCount: number;
  pendingCount: number;
  onTimeRate: number;
  avgTurnaroundHours: number | null;
  hourlyCompletions: number[];
  hourlyActivity: number[];
  recentCompletedSamples: Array<{
    title: string;
    category: string;
    priority: string;
    completedHour: number;
    completedDay: string;
    turnaroundHours: number | null;
  }>;
}

export interface HourlyBucketPoint {
  hour: number;
  label: string;
  completions: number;
  activity: number;
}

const FOCUS_CACHE_KEY = 'doi_focus_hours_cache_v1';
const inFlightRequests = new Map<string, Promise<FocusHoursAnalysis>>();
const memoryCache = new Map<string, FocusHoursAnalysis>();

function readCachedAnalysis(signature: string): FocusHoursAnalysis | null {
  const inMem = memoryCache.get(signature);
  if (inMem) return inMem;
  try {
    const raw = sessionStorage.getItem(FOCUS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, FocusHoursAnalysis>;
    if (parsed[signature]) {
      memoryCache.set(signature, parsed[signature]);
      return parsed[signature];
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function writeCachedAnalysis(signature: string, data: FocusHoursAnalysis): void {
  memoryCache.set(signature, data);
  try {
    const raw = sessionStorage.getItem(FOCUS_CACHE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, FocusHoursAnalysis>) : {};
    const keys = Object.keys(parsed);
    if (keys.length >= 6) {
      delete parsed[keys[0]];
    }
    parsed[signature] = data;
    sessionStorage.setItem(FOCUS_CACHE_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore storage quota errors
  }
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function getNextFocusDateStrings(startHour: number, endHour: number): {
  startAt: string;
  endAt: string;
  dateStr: string;
} {
  const safeStart = Math.max(0, Math.min(22, Math.floor(Number.isFinite(startHour) ? startHour : 9)));
  const safeEnd = Math.max(safeStart + 1, Math.min(23, Math.floor(Number.isFinite(endHour) ? endHour : safeStart + 2)));
  const now = new Date();
  const target = new Date(now);
  if (now.getHours() >= safeStart) {
    target.setDate(target.getDate() + 1);
  }
  // Skip Sunday/Saturday to next workday if preferred
  while (target.getDay() === 0 || target.getDay() === 6) {
    target.setDate(target.getDate() + 1);
  }
  const dateStr = getLocalDateStr(target);
  const sH = String(safeStart).padStart(2, '0');
  const eH = String(safeEnd).padStart(2, '0');
  return {
    dateStr,
    startAt: `${dateStr}T${sH}:00`,
    endAt: `${dateStr}T${eH}:00`,
  };
}

export function useFocusHours(options?: { autoAnalyze?: boolean }) {
  const autoAnalyze = options?.autoAnalyze ?? true;
  const { members, tasks, events, language, pushToast, createEvent, t } = usePortal();

  const activeMembers = useMemo(
    () => members.filter((m) => m.status === 'active'),
    [members]
  );

  const { memberTelemetry, telemetryByUid, hourlyDistribution, totalHistoricalCompletions, signature } =
    useMemo(() => {
      const todayStr = getLocalDateStr();
      const teamCompletions = Array<number>(24).fill(0);
      const teamActivity = Array<number>(24).fill(0);
      const map = new Map<string, MemberTelemetrySummary>();

      const summaries: MemberTelemetrySummary[] = activeMembers.map((m: MemberProfile) => {
        const assigned = tasks.filter((item) => item.assigneeUid === m.uid);
        const completed = assigned.filter((item) => item.status === 'completed');
        const pending = assigned.filter((item) => item.status !== 'completed');

        const hourlyCompletions = Array<number>(24).fill(0);
        const hourlyActivity = Array<number>(24).fill(0);
        const turnaroundList: number[] = [];
        const samples: MemberTelemetrySummary['recentCompletedSamples'] = [];

        assigned.forEach((item) => {
          const updatedMs = item.updatedAt?.toMillis?.();
          if (typeof updatedMs === 'number') {
            const h = new Date(updatedMs).getHours();
            hourlyActivity[h] += 1;
            teamActivity[h] += 1;
          }
        });

        completed.forEach((item) => {
          const updatedMs = item.updatedAt?.toMillis?.();
          const createdMs = item.createdAt?.toMillis?.();
          if (typeof updatedMs === 'number') {
            const dt = new Date(updatedMs);
            const hour = dt.getHours();
            hourlyCompletions[hour] += 1;
            teamCompletions[hour] += 1;

            let turnaroundHours: number | null = null;
            if (typeof createdMs === 'number' && updatedMs >= createdMs) {
              turnaroundHours = Math.round(((updatedMs - createdMs) / 3600000) * 10) / 10;
              turnaroundList.push(turnaroundHours);
            }

            if (samples.length < 8) {
              samples.push({
                title: item.title.slice(0, 60),
                category: item.category,
                priority: item.priority,
                completedHour: hour,
                completedDay: DAY_NAMES[dt.getDay()],
                turnaroundHours,
              });
            }
          }
        });

        const onTimeRate =
          assigned.length > 0
            ? Math.round(
                (assigned.filter((item) => item.status === 'completed' || item.dueDate >= todayStr).length /
                  assigned.length) *
                  100
              )
            : 100;

        const avgTurnaroundHours =
          turnaroundList.length > 0
            ? Math.round((turnaroundList.reduce((a, b) => a + b, 0) / turnaroundList.length) * 10) / 10
            : null;

        const summary: MemberTelemetrySummary = {
          uid: m.uid,
          displayName: m.displayName,
          division: m.division,
          jobTitle: m.jobTitle,
          completedCount: completed.length,
          pendingCount: pending.length,
          onTimeRate,
          avgTurnaroundHours,
          hourlyCompletions,
          hourlyActivity,
          recentCompletedSamples: samples,
        };
        map.set(m.uid, summary);
        return summary;
      });

      const hourlyDistribution: HourlyBucketPoint[] = Array.from({ length: 24 }, (_, hour) => ({
        hour,
        label: `${String(hour).padStart(2, '0')}:00`,
        completions: teamCompletions[hour],
        activity: teamActivity[hour],
      }));

      const totalCompleted = summaries.reduce((sum, s) => sum + s.completedCount, 0);
      const taskFingerprint = tasks
        .slice(0, 40)
        .map((item) => `${item.id}:${item.status}:${item.updatedAt?.toMillis?.() || 0}`)
        .join(',');
      const memberFingerprint = activeMembers.map((m) => m.uid).join(',');
      const sig = `${language}|${memberFingerprint}|${taskFingerprint}`;

      return {
        memberTelemetry: summaries,
        telemetryByUid: map,
        hourlyDistribution,
        totalHistoricalCompletions: totalCompleted,
        signature: sig,
      };
    }, [activeMembers, tasks, language]);

  const [analysis, setAnalysis] = useState<FocusHoursAnalysis | null>(() =>
    readCachedAnalysis(signature)
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bookingUid, setBookingUid] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const runAnalysis = useCallback(
    async (forceRefresh = false) => {
      if (memberTelemetry.length === 0) return;

      if (!forceRefresh) {
        const cached = readCachedAnalysis(signature);
        if (cached) {
          if (mountedRef.current) {
            setAnalysis(cached);
            setError(null);
          }
          return;
        }
      }

      if (mountedRef.current) {
        setLoading(true);
        setError(null);
      }

      try {
        let promise = !forceRefresh ? inFlightRequests.get(signature) : undefined;
        if (!promise) {
          const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jakarta';
          const nowIso = getLocalDateTimeStr();
          const upcomingEvents = events
            .filter((ev) => ev.endAt >= nowIso)
            .slice(0, 12)
            .map((ev) => ({
              title: ev.title,
              startAt: ev.startAt,
              endAt: ev.endAt,
              category: ev.category,
            }));

          promise = fetch('/api/v1/ai/focus-hours', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              language,
              timezone,
              currentTimeIso: new Date().toISOString(),
              members: memberTelemetry,
              upcomingEvents,
            }),
          }).then(async (res) => {
            const data = await parseApiJson<Partial<FocusHoursAnalysis>>(res);
            const clean: FocusHoursAnalysis = {
              teamSummary: data.teamSummary || '',
              teamQuietWindow: data.teamQuietWindow || {
                startHour: 9,
                endHour: 11,
                label: '09:00 – 11:00',
                rationale: '',
              },
              memberRecommendations: Array.isArray(data.memberRecommendations)
                ? data.memberRecommendations
                : [],
              generatedAt: data.generatedAt || new Date().toISOString(),
            };
            writeCachedAnalysis(signature, clean);
            return clean;
          });

          inFlightRequests.set(signature, promise);
          void promise.finally(() => {
            if (inFlightRequests.get(signature) === promise) {
              inFlightRequests.delete(signature);
            }
          });
        }

        const result = await promise;
        if (mountedRef.current) {
          setAnalysis(result);
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(extractReadableError(err, 'Failed to analyze focus hours.'));
        }
      } finally {
        if (mountedRef.current) {
          setLoading(false);
        }
      }
    },
    [signature, memberTelemetry, events, language]
  );

  // Proactive auto-analysis after initial Firestore data settles
  useEffect(() => {
    if (!autoAnalyze || memberTelemetry.length === 0) return;
    const cached = readCachedAnalysis(signature);
    if (cached) {
      setAnalysis(cached);
      return;
    }
    const timer = window.setTimeout(() => {
      void runAnalysis(false);
    }, 550);
    return () => window.clearTimeout(timer);
  }, [autoAnalyze, signature, memberTelemetry.length, runAnalysis]);

  const isFocusBlockBooked = useCallback(
    (memberName: string, rec: MemberFocusRecommendation): boolean => {
      const { startAt } = getNextFocusDateStrings(rec.startHour, rec.endHour);
      const expectedTitle = `${t.analytics.focusHours.eventTitlePrefix} ${memberName}`;
      return events.some(
        (ev) => ev.title === expectedTitle && ev.startAt === startAt
      );
    },
    [events, t.analytics.focusHours.eventTitlePrefix]
  );

  const bookFocusBlock = useCallback(
    async (memberName: string, rec: MemberFocusRecommendation) => {
      const { startAt, endAt } = getNextFocusDateStrings(rec.startHour, rec.endHour);
      setBookingUid(rec.uid);
      try {
        await createEvent({
          title: `${t.analytics.focusHours.eventTitlePrefix} ${memberName}`,
          description: `${t.analytics.focusHours.eventDescPrefix} ${rec.focusType}. ${rec.rationale}`,
          startAt,
          endAt,
          locationOrUrl: 'Deep Work / Do Not Disturb',
          category: 'sprint',
        });
      } catch (err) {
        pushToast(t.analytics.focusHours.title, extractReadableError(err), 'error');
      } finally {
        setBookingUid(null);
      }
    },
    [createEvent, pushToast, t.analytics.focusHours.title, t.analytics.focusHours.eventTitlePrefix, t.analytics.focusHours.eventDescPrefix]
  );

  return {
    analysis,
    loading,
    error,
    bookingUid,
    memberTelemetry,
    telemetryByUid,
    hourlyDistribution,
    totalHistoricalCompletions,
    refresh: () => void runAnalysis(true),
    bookFocusBlock,
    isFocusBlockBooked,
  };
}
