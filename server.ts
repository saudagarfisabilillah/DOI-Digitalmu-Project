import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

dotenv.config();

const geminiClient = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

interface SyncedApiKey {
  id: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  scope: 'read' | 'read_write';
  active: boolean;
}

interface WorkspaceSnapshot {
  tasks: Array<Record<string, unknown>>;
  events: Array<Record<string, unknown>>;
  documents: Array<Record<string, unknown>>;
  members: Array<Record<string, unknown>>;
  updatedAt: string;
}

interface InboundQueueItem {
  id: string;
  type: 'task' | 'event';
  payload: Record<string, unknown>;
  createdAt: string;
}

interface PersistedBridgeState {
  apiKeys: SyncedApiKey[];
  snapshot: WorkspaceSnapshot;
  inboundQueue: InboundQueueItem[];
}

const STATE_FILE = path.resolve(process.cwd(), '.doi-bridge-state.json');

function loadBridgeState(): PersistedBridgeState {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const raw = fs.readFileSync(STATE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as PersistedBridgeState;
      return {
        apiKeys: Array.isArray(parsed.apiKeys) ? parsed.apiKeys : [],
        snapshot: parsed.snapshot || { tasks: [], events: [], documents: [], members: [], updatedAt: new Date().toISOString() },
        inboundQueue: Array.isArray(parsed.inboundQueue) ? parsed.inboundQueue : [],
      };
    }
  } catch {
    // Ignore corrupt cache and initialize fresh
  }
  return {
    apiKeys: [],
    snapshot: { tasks: [], events: [], documents: [], members: [], updatedAt: new Date().toISOString() },
    inboundQueue: [],
  };
}

function saveBridgeState(state: PersistedBridgeState) {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf-8');
  } catch {
    // Ignore non-fatal cache write error
  }
}

const bridgeState: PersistedBridgeState = loadBridgeState();

function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

function isSafeWebhookUrl(rawUrl: string): { valid: boolean; reason?: string } {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, reason: 'Only HTTP and HTTPS protocols are permitted.' };
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === '169.254.169.254' ||
      host === 'metadata.google.internal' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host === '0.0.0.0'
    ) {
      return { valid: false, reason: 'Private network or cloud metadata targets are blocked.' };
    }
    return { valid: true };
  } catch {
    return { valid: false, reason: 'Malformed webhook URL.' };
  }
}

interface AuthenticatedApiRequest extends Request {
  apiKeyRecord?: SyncedApiKey;
}

function requireApiKey(requiredScope: 'read' | 'read_write') {
  return (req: AuthenticatedApiRequest, res: Response, next: NextFunction) => {
    const provided = req.header('X-API-Key') || req.header('Authorization')?.replace(/^Bearer\s+/i, '');
    if (!provided) {
      res.status(401).json({
        error: 'unauthorized',
        message: 'Missing X-API-Key header or Bearer token.',
      });
      return;
    }

    const hashed = hashApiKey(provided.trim());
    const matched = bridgeState.apiKeys.find((k) => k.active && k.keyHash === hashed);
    if (!matched) {
      res.status(401).json({
        error: 'invalid_api_key',
        message: 'API key is invalid, revoked, or not synced.',
      });
      return;
    }

    if (requiredScope === 'read_write' && matched.scope !== 'read_write') {
      res.status(403).json({
        error: 'insufficient_scope',
        message: 'This API key is scoped to read-only access.',
      });
      return;
    }

    req.apiKeyRecord = matched;
    next();
  };
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '10mb' }));

  // Public Health Check
  app.get('/api/v1/health', (_req: Request, res: Response) => {
    res.json({
      service: 'doi-digitalmu-portal',
      status: 'operational',
      timestamp: new Date().toISOString(),
      activeApiKeys: bridgeState.apiKeys.filter((k) => k.active).length,
    });
  });

  // Internal Sync from Authenticated Admin/Member Session
  app.post('/api/v1/internal/sync', (req: Request, res: Response) => {
    const body = req.body as {
      apiKeys?: SyncedApiKey[];
      snapshot?: Partial<WorkspaceSnapshot>;
      ackInboundIds?: string[];
    };

    if (Array.isArray(body.apiKeys)) {
      bridgeState.apiKeys = body.apiKeys;
    }

    if (body.snapshot) {
      bridgeState.snapshot = {
        tasks: Array.isArray(body.snapshot.tasks) ? body.snapshot.tasks : bridgeState.snapshot.tasks,
        events: Array.isArray(body.snapshot.events) ? body.snapshot.events : bridgeState.snapshot.events,
        documents: Array.isArray(body.snapshot.documents) ? body.snapshot.documents : bridgeState.snapshot.documents,
        members: Array.isArray(body.snapshot.members) ? body.snapshot.members : bridgeState.snapshot.members,
        updatedAt: new Date().toISOString(),
      };
    }

    if (Array.isArray(body.ackInboundIds) && body.ackInboundIds.length > 0) {
      const ackSet = new Set(body.ackInboundIds);
      bridgeState.inboundQueue = bridgeState.inboundQueue.filter((item) => !ackSet.has(item.id));
    }

    saveBridgeState(bridgeState);
    res.json({
      synced: true,
      pendingInbound: bridgeState.inboundQueue,
    });
  });

  // External REST API v1 Endpoints (Authenticated via X-API-Key)
  app.get('/api/v1/tasks', requireApiKey('read'), (req: AuthenticatedApiRequest, res: Response) => {
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : undefined;
    const tasks = statusFilter
      ? bridgeState.snapshot.tasks.filter((t) => t.status === statusFilter)
      : bridgeState.snapshot.tasks;
    res.json({
      team: 'doi-digitalmu',
      count: tasks.length,
      syncedAt: bridgeState.snapshot.updatedAt,
      data: tasks,
    });
  });

  app.post('/api/v1/tasks', requireApiKey('read_write'), (req: AuthenticatedApiRequest, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (title.length < 2 || title.length > 140) {
      res.status(400).json({
        error: 'validation_error',
        message: 'Field "title" is required (2–140 characters).',
      });
      return;
    }

    const inboundId = `ext_task_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const item: InboundQueueItem = {
      id: inboundId,
      type: 'task',
      payload: {
        title,
        description: typeof body.description === 'string' ? body.description.slice(0, 2000) : '',
        priority: ['low', 'medium', 'high', 'urgent'].includes(String(body.priority)) ? String(body.priority) : 'medium',
        category: ['Engineering', 'Design', 'Product', 'Marketing', 'Operations'].includes(String(body.category))
          ? String(body.category)
          : 'Engineering',
        dueDate: typeof body.dueDate === 'string' && body.dueDate.length >= 10
          ? body.dueDate.slice(0, 10)
          : new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
        sourceApiKey: req.apiKeyRecord?.name || 'External API',
      },
      createdAt: new Date().toISOString(),
    };

    bridgeState.inboundQueue.push(item);
    saveBridgeState(bridgeState);

    res.status(202).json({
      accepted: true,
      id: inboundId,
      message: 'Task queued for real-time DOI Digitalmu Firestore synchronization.',
      data: item.payload,
    });
  });

  app.get('/api/v1/events', requireApiKey('read'), (_req: AuthenticatedApiRequest, res: Response) => {
    res.json({
      team: 'doi-digitalmu',
      count: bridgeState.snapshot.events.length,
      syncedAt: bridgeState.snapshot.updatedAt,
      data: bridgeState.snapshot.events,
    });
  });

  app.get('/api/v1/documents', requireApiKey('read'), (req: AuthenticatedApiRequest, res: Response) => {
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const docs = category
      ? bridgeState.snapshot.documents.filter((d) => d.category === category)
      : bridgeState.snapshot.documents;
    res.json({
      team: 'doi-digitalmu',
      count: docs.length,
      syncedAt: bridgeState.snapshot.updatedAt,
      data: docs,
    });
  });

  app.get('/api/v1/analytics', requireApiKey('read'), (_req: AuthenticatedApiRequest, res: Response) => {
    const tasks = bridgeState.snapshot.tasks;
    const total = tasks.length;
    const completed = tasks.filter((t) => t.status === 'completed').length;
    const inProgress = tasks.filter((t) => t.status === 'in_progress').length;
    const blocked = tasks.filter((t) => t.hasBlocker === true).length;
    res.json({
      team: 'doi-digitalmu',
      memberCount: bridgeState.snapshot.members.length,
      tasks: {
        total,
        completed,
        inProgress,
        blocked,
        completionRate: total > 0 ? Math.round((completed / total) * 100) : 0,
      },
      eventsCount: bridgeState.snapshot.events.length,
      documentsCount: bridgeState.snapshot.documents.length,
      syncedAt: bridgeState.snapshot.updatedAt,
    });
  });

  // AI-Driven Task Assistant (Server-Side @google/genai)
  app.post('/api/v1/ai/task-assistant', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'gemini_not_configured',
        message: 'Gemini API key is not configured in server environment.',
      });
      return;
    }

    const body = req.body as {
      language?: string;
      today?: string;
      tasks?: Array<{
        id?: unknown;
        title?: unknown;
        description?: unknown;
        status?: unknown;
        priority?: unknown;
        progress?: unknown;
        category?: unknown;
        assigneeName?: unknown;
        dueDate?: unknown;
        hasBlocker?: unknown;
        latestReportSummary?: unknown;
      }>;
    };

    const lang = body.language === 'en' ? 'en' : 'id';
    const today =
      typeof body.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.today)
        ? body.today
        : new Date().toISOString().slice(0, 10);

    const rawTasks = Array.isArray(body.tasks) ? body.tasks : [];
    const pendingTasks = rawTasks
      .filter((item) => item && typeof item.id === 'string' && item.status !== 'completed')
      .slice(0, 40)
      .map((item) => ({
        id: String(item.id),
        title: String(item.title || '').slice(0, 140),
        description: String(item.description || '').slice(0, 240),
        status: String(item.status || 'todo'),
        currentPriority: ['low', 'medium', 'high', 'urgent'].includes(String(item.priority))
          ? String(item.priority)
          : 'medium',
        progress: typeof item.progress === 'number' ? item.progress : 0,
        category: String(item.category || 'Engineering'),
        assigneeName: String(item.assigneeName || ''),
        dueDate: String(item.dueDate || today).slice(0, 10),
        hasBlocker: Boolean(item.hasBlocker),
        latestReportSummary: String(item.latestReportSummary || '').slice(0, 200),
      }));

    if (pendingTasks.length === 0) {
      res.json({
        executiveSummary:
          lang === 'id'
            ? 'Semua tugas telah selesai. Tidak ada pekerjaan tertunda yang memerlukan penyesuaian prioritas saat ini.'
            : 'All tasks are completed. There are no pending tasks requiring priority adjustments right now.',
        focusHighlights: [],
        suggestions: [],
        generatedAt: new Date().toISOString(),
      });
      return;
    }

    const validIds = new Set(pendingTasks.map((t) => t.id));
    const systemInstruction =
      lang === 'id'
        ? [
            'Anda adalah asisten manajemen proyek untuk tim DOI Digitalmu.',
            'Tugas Anda: merangkum daftar tugas yang belum selesai dan menyarankan tingkat prioritas yang objektif berdasarkan kedekatan tenggat waktu (dueDate terhadap today), progres saat ini, status review/in_progress/todo, dan adanya kendala (hasBlocker).',
            'Aturan prioritas:',
            '- "urgent": sudah melewati tenggat (dueDate < today), jatuh tempo hari ini/besok (0-1 hari lagi), atau memiliki blocker dengan tenggat <= 3 hari.',
            '- "high": jatuh tempo dalam 2-4 hari dengan progres belum selesai, atau dalam tahap review menjelang tenggat.',
            '- "medium": jatuh tempo dalam 5-10 hari dengan progres wajar.',
            '- "low": jatuh tempo > 10 hari tanpa blocker dan tidak mendesak.',
            'Kembalikan semua teks (executiveSummary, focusHighlights, reason) dalam Bahasa Indonesia yang ringkas, profesional, dan langsung pada inti tindakan. Pastikan setiap taskId dalam suggestions persis sama dengan id dari input.',
          ].join('\n')
        : [
            'You are a project coordination assistant for the DOI Digitalmu team.',
            'Summarize the pending tasks and recommend an objective priority level based on deadline proximity (dueDate relative to today), current progress, status, and blockers (hasBlocker).',
            'Priority guidelines:',
            '- "urgent": overdue (dueDate < today), due within 0-1 days, or blocked with dueDate <= 3 days away.',
            '- "high": due within 2-4 days with remaining work, or awaiting review near deadline.',
            '- "medium": due within 5-10 days on normal track.',
            '- "low": due > 10 days out with no blockers.',
            'Write all natural-language fields (executiveSummary, focusHighlights, reason) in concise, professional English. Every taskId in suggestions must match an id from the input exactly.',
          ].join('\n');

    const promptPayload = JSON.stringify({
      today,
      pendingCount: pendingTasks.length,
      tasks: pendingTasks,
    });

    const invokeGemini = async () =>
      aiModelsGenerateContentCompat(promptPayload, systemInstruction);

    async function aiModelsGenerateContentCompat(contents: string, instruction: string) {
      return geminiClient.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          systemInstruction: instruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              executiveSummary: {
                type: Type.STRING,
                description: '2-3 sentence summary of overall pending workload, overdue risks, and blockers.',
              },
              focusHighlights: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Up to 4 concise action items for the team to focus on today.',
              },
              suggestions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    taskId: { type: Type.STRING },
                    suggestedPriority: {
                      type: Type.STRING,
                      description: 'Must be one of: low, medium, high, urgent',
                    },
                    urgencyTag: {
                      type: Type.STRING,
                      description: 'Must be one of: overdue, due_soon, blocked, on_track',
                    },
                    reason: {
                      type: Type.STRING,
                      description: 'Concise 1-sentence justification referencing deadline and progress.',
                    },
                  },
                  required: ['taskId', 'suggestedPriority', 'urgencyTag', 'reason'],
                },
              },
            },
            required: ['executiveSummary', 'focusHighlights', 'suggestions'],
          },
        },
      });
    }

    try {
      let response;
      try {
        response = await invokeGemini();
      } catch (firstErr) {
        const msg = firstErr instanceof Error ? firstErr.message : String(firstErr);
        if (msg.includes('429') || msg.includes('503') || msg.includes('500') || msg.includes('fetch')) {
          await new Promise((r) => setTimeout(r, 700));
          response = await invokeGemini();
        } else {
          throw firstErr;
        }
      }

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText) as {
        executiveSummary?: unknown;
        focusHighlights?: unknown;
        suggestions?: Array<{
          taskId?: unknown;
          suggestedPriority?: unknown;
          urgencyTag?: unknown;
          reason?: unknown;
        }>;
      };

      const validPriorities = new Set(['low', 'medium', 'high', 'urgent']);
      const validTags = new Set(['overdue', 'due_soon', 'blocked', 'on_track']);

      const cleanSuggestions = Array.isArray(parsed.suggestions)
        ? parsed.suggestions
            .filter((s) => s && typeof s.taskId === 'string' && validIds.has(s.taskId))
            .map((s) => ({
              taskId: String(s.taskId),
              suggestedPriority: validPriorities.has(String(s.suggestedPriority))
                ? (String(s.suggestedPriority) as 'low' | 'medium' | 'high' | 'urgent')
                : 'medium',
              urgencyTag: validTags.has(String(s.urgencyTag))
                ? (String(s.urgencyTag) as 'overdue' | 'due_soon' | 'blocked' | 'on_track')
                : 'on_track',
              reason: typeof s.reason === 'string' ? s.reason.slice(0, 260) : '',
            }))
        : [];

      res.json({
        executiveSummary:
          typeof parsed.executiveSummary === 'string' ? parsed.executiveSummary : '',
        focusHighlights: Array.isArray(parsed.focusHighlights)
          ? parsed.focusHighlights
              .filter((h): h is string => typeof h === 'string' && h.trim().length > 0)
              .slice(0, 4)
          : [],
        suggestions: cleanSuggestions,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Failed to analyze pending tasks.';
      const status =
        errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED')
          ? 429
          : errMsg.includes('403') || errMsg.includes('PERMISSION_DENIED')
          ? 403
          : errMsg.includes('400') || errMsg.includes('API_KEY_INVALID')
          ? 400
          : 500;
      res.status(status).json({
        error: 'gemini_assistant_error',
        message: errMsg.slice(0, 400),
      });
    }
  });

  // AI Focus Hours Optimizer (Server-Side @google/genai)
  app.post('/api/v1/ai/focus-hours', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'gemini_not_configured',
        message: 'Gemini API key is not configured in server environment.',
      });
      return;
    }

    const body = req.body as {
      language?: string;
      timezone?: string;
      currentTimeIso?: string;
      members?: Array<{
        uid?: unknown;
        displayName?: unknown;
        division?: unknown;
        jobTitle?: unknown;
        completedCount?: unknown;
        pendingCount?: unknown;
        onTimeRate?: unknown;
        avgTurnaroundHours?: unknown;
        hourlyCompletions?: unknown;
        hourlyActivity?: unknown;
        recentCompletedSamples?: unknown;
      }>;
      upcomingEvents?: Array<{
        title?: unknown;
        startAt?: unknown;
        endAt?: unknown;
        category?: unknown;
      }>;
    };

    const lang = body.language === 'en' ? 'en' : 'id';
    const timezone = typeof body.timezone === 'string' && body.timezone.length <= 64 ? body.timezone : 'Asia/Jakarta';
    const currentTimeIso =
      typeof body.currentTimeIso === 'string' ? body.currentTimeIso.slice(0, 32) : new Date().toISOString();

    const rawMembers = Array.isArray(body.members) ? body.members : [];
    const cleanMembers = rawMembers
      .filter((m) => m && typeof m.uid === 'string' && m.uid.length > 0)
      .slice(0, 25)
      .map((m) => ({
        uid: String(m.uid),
        displayName: String(m.displayName || 'Member').slice(0, 80),
        division: String(m.division || 'Engineering').slice(0, 40),
        jobTitle: String(m.jobTitle || '').slice(0, 80),
        completedCount: typeof m.completedCount === 'number' ? m.completedCount : 0,
        pendingCount: typeof m.pendingCount === 'number' ? m.pendingCount : 0,
        onTimeRate: typeof m.onTimeRate === 'number' ? m.onTimeRate : 100,
        avgTurnaroundHours: typeof m.avgTurnaroundHours === 'number' ? m.avgTurnaroundHours : null,
        hourlyCompletions: Array.isArray(m.hourlyCompletions)
          ? m.hourlyCompletions.slice(0, 24).map((n) => (typeof n === 'number' ? n : 0))
          : Array(24).fill(0),
        hourlyActivity: Array.isArray(m.hourlyActivity)
          ? m.hourlyActivity.slice(0, 24).map((n) => (typeof n === 'number' ? n : 0))
          : Array(24).fill(0),
        recentCompletedSamples: Array.isArray(m.recentCompletedSamples)
          ? m.recentCompletedSamples.slice(0, 8)
          : [],
      }));

    if (cleanMembers.length === 0) {
      res.json({
        teamSummary:
          lang === 'id'
            ? 'Belum ada anggota aktif dengan data tugas untuk dianalisis.'
            : 'No active team members with task telemetry to analyze yet.',
        teamQuietWindow: {
          startHour: 9,
          endHour: 11,
          label: '09:00 – 11:00',
          rationale:
            lang === 'id'
              ? 'Jendela fokus pagi standar hingga riwayat penyelesaian tugas terkumpul.'
              : 'Baseline morning deep-work window until historical completions accumulate.',
        },
        memberRecommendations: [],
        generatedAt: new Date().toISOString(),
      });
      return;
    }

    const cleanEvents = Array.isArray(body.upcomingEvents)
      ? body.upcomingEvents.slice(0, 12).map((ev) => ({
          title: String(ev?.title || '').slice(0, 100),
          startAt: String(ev?.startAt || '').slice(0, 24),
          endAt: String(ev?.endAt || '').slice(0, 24),
          category: String(ev?.category || 'meeting'),
        }))
      : [];

    const validUids = new Set(cleanMembers.map((m) => m.uid));

    const systemInstruction =
      lang === 'id'
        ? [
            'Anda adalah analis produktivitas kerja mendalam (deep-work) untuk tim DOI Digitalmu.',
            'Analisis pola waktu penyelesaian tugas historis setiap anggota (hourlyCompletions 0-23, hourlyActivity 0-23, recentCompletedSamples, avgTurnaroundHours, onTimeRate) serta jadwal upcomingEvents agar tidak bentrok dengan rapat.',
            'Tugas Anda:',
            '1. Tentukan teamQuietWindow (blok waktu fokus tim bersama paling optimal, durasi 2-3 jam antara jam 07 hingga 20) dengan alasan berbasis data.',
            '2. Untuk SETIAP anggota dalam input (uid harus persis sama), rekomendasikan:',
            '   - primaryWindow (format "HH:00 – HH:00", durasi 2-3 jam, misalnya "09:00 – 11:00") serta startHour (integer 6..20) dan endHour (integer startHour+1..22).',
            '   - secondaryWindow (jendela cadangan 1-2 jam, format "HH:00 – HH:00").',
            '   - peakHourLabel (jam puncak historis atau jam paling efektif, misal "10:00").',
            '   - confidence: "high" jika completedCount >= 5, "medium" jika completedCount 2-4, atau "exploratory" jika completedCount <= 1.',
            '   - focusType: jenis pekerjaan paling cocok untuk jam tersebut sesuai divisi & jabatan anggota.',
            '   - rationale: 1-2 kalimat ringkas dalam Bahasa Indonesia yang jujur merujuk data penyelesaian historis (atau menyatakan estimasi awal berbasis peran & jadwal jika riwayat masih minim).',
            'Jangan pernah mengarang angka penyelesaian historis yang tidak ada di input.',
          ].join('\n')
        : [
            'You are a deep-work and team productivity analyst for DOI Digitalmu.',
            'Analyze each member’s historical task completion patterns (hourlyCompletions 0-23, hourlyActivity 0-23, recentCompletedSamples, avgTurnaroundHours, onTimeRate) alongside upcomingEvents to avoid meeting collisions.',
            'Your task:',
            '1. Recommend a shared teamQuietWindow (2-3 hour optimal team deep-work block between 07:00 and 20:00) backed by the observed patterns.',
            '2. For EVERY member in the input (uid must match verbatim), recommend:',
            '   - primaryWindow (formatted "HH:00 – HH:00", 2-3 hours long) plus integer startHour (6..20) and endHour (startHour+1..22).',
            '   - secondaryWindow (1-2 hour secondary block, formatted "HH:00 – HH:00").',
            '   - peakHourLabel (observed peak completion hour or top focus anchor, e.g., "10:00").',
            '   - confidence: "high" if completedCount >= 5, "medium" if completedCount 2-4, or "exploratory" if completedCount <= 1.',
            '   - focusType: concise work type suited to the window and their division/role.',
            '   - rationale: 1-2 concise sentences in English referencing actual completion patterns (or explicitly noting baseline role/calendar estimation when completedCount is low).',
            'Never fabricate historical completion counts that are not present in the input.',
          ].join('\n');

    const promptPayload = JSON.stringify({
      timezone,
      currentTimeIso,
      members: cleanMembers,
      upcomingEvents: cleanEvents,
    });

    const invokeFocusGemini = async () =>
      geminiClient.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: promptPayload,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              teamSummary: {
                type: Type.STRING,
                description: '2-sentence overview of observed team completion cadence and recommended deep-work rhythm.',
              },
              teamQuietWindow: {
                type: Type.OBJECT,
                properties: {
                  startHour: { type: Type.INTEGER },
                  endHour: { type: Type.INTEGER },
                  label: { type: Type.STRING },
                  rationale: { type: Type.STRING },
                },
                required: ['startHour', 'endHour', 'label', 'rationale'],
              },
              memberRecommendations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    uid: { type: Type.STRING },
                    primaryWindow: { type: Type.STRING },
                    startHour: { type: Type.INTEGER },
                    endHour: { type: Type.INTEGER },
                    secondaryWindow: { type: Type.STRING },
                    peakHourLabel: { type: Type.STRING },
                    confidence: {
                      type: Type.STRING,
                      description: 'Must be one of: high, medium, exploratory',
                    },
                    focusType: { type: Type.STRING },
                    rationale: { type: Type.STRING },
                  },
                  required: [
                    'uid',
                    'primaryWindow',
                    'startHour',
                    'endHour',
                    'secondaryWindow',
                    'peakHourLabel',
                    'confidence',
                    'focusType',
                    'rationale',
                  ],
                },
              },
            },
            required: ['teamSummary', 'teamQuietWindow', 'memberRecommendations'],
          },
        },
      });

    try {
      let response;
      try {
        response = await invokeFocusGemini();
      } catch (firstErr) {
        const msg = firstErr instanceof Error ? firstErr.message : String(firstErr);
        if (msg.includes('429') || msg.includes('503') || msg.includes('500') || msg.includes('fetch')) {
          await new Promise((r) => setTimeout(r, 700));
          response = await invokeFocusGemini();
        } else {
          throw firstErr;
        }
      }

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText) as {
        teamSummary?: unknown;
        teamQuietWindow?: {
          startHour?: unknown;
          endHour?: unknown;
          label?: unknown;
          rationale?: unknown;
        };
        memberRecommendations?: Array<{
          uid?: unknown;
          primaryWindow?: unknown;
          startHour?: unknown;
          endHour?: unknown;
          secondaryWindow?: unknown;
          peakHourLabel?: unknown;
          confidence?: unknown;
          focusType?: unknown;
          rationale?: unknown;
        }>;
      };

      const clampHour = (val: unknown, fallback: number, min = 6, max = 22) => {
        const n = typeof val === 'number' && Number.isFinite(val) ? Math.round(val) : fallback;
        return Math.min(max, Math.max(min, n));
      };
      const fmtWindow = (start: number, end: number) =>
        `${String(start).padStart(2, '0')}:00 – ${String(end).padStart(2, '0')}:00`;

      const qStart = clampHour(parsed.teamQuietWindow?.startHour, 9, 6, 20);
      const qEnd = clampHour(parsed.teamQuietWindow?.endHour, Math.min(22, qStart + 2), qStart + 1, 23);

      const validConfidence = new Set(['high', 'medium', 'exploratory']);
      const cleanRecs = Array.isArray(parsed.memberRecommendations)
        ? parsed.memberRecommendations
            .filter((rec) => rec && typeof rec.uid === 'string' && validUids.has(rec.uid))
            .map((rec) => {
              const sHour = clampHour(rec.startHour, 9, 6, 20);
              const eHour = clampHour(rec.endHour, Math.min(22, sHour + 2), sHour + 1, 23);
              return {
                uid: String(rec.uid),
                primaryWindow:
                  typeof rec.primaryWindow === 'string' && rec.primaryWindow.trim().length > 0
                    ? rec.primaryWindow.trim().slice(0, 32)
                    : fmtWindow(sHour, eHour),
                startHour: sHour,
                endHour: eHour,
                secondaryWindow:
                  typeof rec.secondaryWindow === 'string' && rec.secondaryWindow.trim().length > 0
                    ? rec.secondaryWindow.trim().slice(0, 32)
                    : fmtWindow(14, 16),
                peakHourLabel:
                  typeof rec.peakHourLabel === 'string' && rec.peakHourLabel.trim().length > 0
                    ? rec.peakHourLabel.trim().slice(0, 16)
                    : `${String(sHour).padStart(2, '0')}:00`,
                confidence: validConfidence.has(String(rec.confidence))
                  ? (String(rec.confidence) as 'high' | 'medium' | 'exploratory')
                  : 'exploratory',
                focusType: typeof rec.focusType === 'string' ? rec.focusType.slice(0, 100) : '',
                rationale: typeof rec.rationale === 'string' ? rec.rationale.slice(0, 320) : '',
              };
            })
        : [];

      res.json({
        teamSummary: typeof parsed.teamSummary === 'string' ? parsed.teamSummary.slice(0, 500) : '',
        teamQuietWindow: {
          startHour: qStart,
          endHour: qEnd,
          label:
            typeof parsed.teamQuietWindow?.label === 'string' && parsed.teamQuietWindow.label.trim().length > 0
              ? parsed.teamQuietWindow.label.trim().slice(0, 32)
              : fmtWindow(qStart, qEnd),
          rationale:
            typeof parsed.teamQuietWindow?.rationale === 'string'
              ? parsed.teamQuietWindow.rationale.slice(0, 320)
              : '',
        },
        memberRecommendations: cleanRecs,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Failed to analyze focus hours.';
      const status =
        errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED')
          ? 429
          : errMsg.includes('403') || errMsg.includes('PERMISSION_DENIED')
          ? 403
          : errMsg.includes('400') || errMsg.includes('API_KEY_INVALID')
          ? 400
          : 500;
      res.status(status).json({
        error: 'gemini_focus_hours_error',
        message: errMsg.slice(0, 400),
      });
    }
  });

  // AI Task Insights Workload Summary (Server-Side @google/genai)
  app.post('/api/v1/ai/task-insights', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'gemini_not_configured',
        message: 'Gemini API key is not configured in server environment.',
      });
      return;
    }

    const body = req.body as {
      language?: string;
      today?: string;
      projectTotals?: {
        total?: unknown;
        todo?: unknown;
        inProgress?: unknown;
        review?: unknown;
        completed?: unknown;
        blocked?: unknown;
        overdue?: unknown;
      };
      members?: Array<{
        uid?: unknown;
        displayName?: unknown;
        division?: unknown;
        jobTitle?: unknown;
        todoCount?: unknown;
        inProgressCount?: unknown;
        reviewCount?: unknown;
        completedCount?: unknown;
        activeCount?: unknown;
        urgentOrHighCount?: unknown;
        overdueCount?: unknown;
        blockedCount?: unknown;
        avgProgress?: unknown;
        topPendingTitles?: unknown;
      }>;
    };

    const lang = body.language === 'en' ? 'en' : 'id';
    const today =
      typeof body.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.today)
        ? body.today
        : new Date().toISOString().slice(0, 10);

    const rawMembers = Array.isArray(body.members) ? body.members : [];
    const cleanMembers = rawMembers
      .filter((m) => m && typeof m.uid === 'string' && m.uid.length > 0)
      .slice(0, 25)
      .map((m) => ({
        uid: String(m.uid),
        displayName: String(m.displayName || 'Member').slice(0, 80),
        division: String(m.division || 'Engineering').slice(0, 40),
        jobTitle: String(m.jobTitle || '').slice(0, 80),
        todoCount: typeof m.todoCount === 'number' ? m.todoCount : 0,
        inProgressCount: typeof m.inProgressCount === 'number' ? m.inProgressCount : 0,
        reviewCount: typeof m.reviewCount === 'number' ? m.reviewCount : 0,
        completedCount: typeof m.completedCount === 'number' ? m.completedCount : 0,
        activeCount: typeof m.activeCount === 'number' ? m.activeCount : 0,
        urgentOrHighCount: typeof m.urgentOrHighCount === 'number' ? m.urgentOrHighCount : 0,
        overdueCount: typeof m.overdueCount === 'number' ? m.overdueCount : 0,
        blockedCount: typeof m.blockedCount === 'number' ? m.blockedCount : 0,
        avgProgress: typeof m.avgProgress === 'number' ? m.avgProgress : 0,
        topPendingTitles: Array.isArray(m.topPendingTitles)
          ? m.topPendingTitles.slice(0, 4).map((s) => String(s).slice(0, 80))
          : [],
      }));

    if (cleanMembers.length === 0) {
      res.json({
        overallSummary:
          lang === 'id'
            ? 'Belum ada anggota tim aktif atau tugas proyek untuk dirangkum.'
            : 'No active team members or project tasks available to summarize yet.',
        rebalanceAdvice: '',
        memberInsights: [],
        generatedAt: new Date().toISOString(),
      });
      return;
    }

    const validUids = new Set(cleanMembers.map((m) => m.uid));
    const systemInstruction =
      lang === 'id'
        ? [
            'Anda adalah analis beban kerja proyek untuk tim DOI Digitalmu.',
            'Berdasarkan status proyek terkini (jumlah tugas todo, inProgress, review, completed, blocked, overdue, dan prioritas tinggi/mendesak per anggota), buat ringkasan beban kerja tim yang akurat dan ringkas.',
            'Aturan loadLevel per anggota:',
            '- "overloaded": activeCount >= 4, atau overdueCount >= 1, atau blockedCount >= 1 dengan beberapa tugas aktif, atau urgentOrHighCount >= 2.',
            '- "balanced": activeCount 1-3 dengan risiko tenggat terkendali.',
            '- "light": activeCount == 0 (semua tugas selesai atau belum ada tugas aktif).',
            'Kembalikan overallSummary (2 kalimat), rebalanceAdvice (1 kalimat saran pemerataan beban atau stabilitas tim), dan memberInsights untuk SETIAP anggota input (uid harus persis sama) dengan summary 1 kalimat dalam Bahasa Indonesia yang menyebutkan fakta angka/status nyata.',
          ].join('\n')
        : [
            'You are a project workload analyst for the DOI Digitalmu team.',
            'Based on current project statuses (per-member todo, inProgress, review, completed, blocked, overdue, and high/urgent counts), produce a concise, accurate team workload summary.',
            'Rules for loadLevel per member:',
            '- "overloaded": activeCount >= 4, or overdueCount >= 1, or blockedCount >= 1 with active tasks, or urgentOrHighCount >= 2.',
            '- "balanced": activeCount 1-3 with manageable deadlines.',
            '- "light": activeCount == 0 (all completed or no active tasks).',
            'Return overallSummary (2 sentences), rebalanceAdvice (1 actionable workload-balancing sentence), and memberInsights for EVERY member in the input (uid must match verbatim) with a 1-sentence summary in English grounded in actual counts.',
          ].join('\n');

    const promptPayload = JSON.stringify({
      today,
      projectTotals: body.projectTotals || {},
      members: cleanMembers,
    });

    const invokeInsightsGemini = async () =>
      geminiClient.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: promptPayload,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              overallSummary: {
                type: Type.STRING,
                description: '2-sentence summary of current team workload distribution and project bottlenecks.',
              },
              rebalanceAdvice: {
                type: Type.STRING,
                description: '1 concise actionable recommendation for workload balancing or unblocking.',
              },
              memberInsights: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    uid: { type: Type.STRING },
                    loadLevel: {
                      type: Type.STRING,
                      description: 'Must be one of: overloaded, balanced, light',
                    },
                    summary: {
                      type: Type.STRING,
                      description: '1 concise sentence summarizing this member’s current workload.',
                    },
                  },
                  required: ['uid', 'loadLevel', 'summary'],
                },
              },
            },
            required: ['overallSummary', 'rebalanceAdvice', 'memberInsights'],
          },
        },
      });

    try {
      let response;
      try {
        response = await invokeInsightsGemini();
      } catch (firstErr) {
        const msg = firstErr instanceof Error ? firstErr.message : String(firstErr);
        if (msg.includes('429') || msg.includes('503') || msg.includes('500') || msg.includes('fetch')) {
          await new Promise((r) => setTimeout(r, 700));
          response = await invokeInsightsGemini();
        } else {
          throw firstErr;
        }
      }

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText) as {
        overallSummary?: unknown;
        rebalanceAdvice?: unknown;
        memberInsights?: Array<{
          uid?: unknown;
          loadLevel?: unknown;
          summary?: unknown;
        }>;
      };

      const validLevels = new Set(['overloaded', 'balanced', 'light']);
      const cleanInsights = Array.isArray(parsed.memberInsights)
        ? parsed.memberInsights
            .filter((item) => item && typeof item.uid === 'string' && validUids.has(item.uid))
            .map((item) => ({
              uid: String(item.uid),
              loadLevel: validLevels.has(String(item.loadLevel))
                ? (String(item.loadLevel) as 'overloaded' | 'balanced' | 'light')
                : 'balanced',
              summary: typeof item.summary === 'string' ? item.summary.slice(0, 240) : '',
            }))
        : [];

      res.json({
        overallSummary:
          typeof parsed.overallSummary === 'string' ? parsed.overallSummary.slice(0, 420) : '',
        rebalanceAdvice:
          typeof parsed.rebalanceAdvice === 'string' ? parsed.rebalanceAdvice.slice(0, 260) : '',
        memberInsights: cleanInsights,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Failed to generate task insights.';
      const status =
        errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED')
          ? 429
          : errMsg.includes('403') || errMsg.includes('PERMISSION_DENIED')
          ? 403
          : errMsg.includes('400') || errMsg.includes('API_KEY_INVALID')
          ? 400
          : 500;
      res.status(status).json({
        error: 'gemini_task_insights_error',
        message: errMsg.slice(0, 400),
      });
    }
  });

  // Automated Voice Stand-Up Work Log (Audio Transcription via gemini-3.5-transcribe + Task Linking via gemini-4-hydrogen)
  app.post('/api/v1/ai/work-log', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'gemini_not_configured',
        message: 'Gemini API key is not configured in server environment.',
      });
      return;
    }

    const body = req.body as {
      audioBase64?: unknown;
      mimeType?: unknown;
      transcriptOverride?: unknown;
      durationSeconds?: unknown;
      language?: unknown;
      speakerName?: unknown;
      today?: unknown;
      tasks?: Array<{
        id?: unknown;
        title?: unknown;
        category?: unknown;
        status?: unknown;
        progress?: unknown;
        assigneeName?: unknown;
        dueDate?: unknown;
      }>;
    };

    const lang = body.language === 'en' ? 'en' : 'id';
    const speakerName = typeof body.speakerName === 'string' && body.speakerName.trim()
      ? body.speakerName.trim().slice(0, 80)
      : 'Team Member';
    const today =
      typeof body.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.today)
        ? body.today
        : new Date().toISOString().slice(0, 10);
    const durationSeconds =
      typeof body.durationSeconds === 'number' && Number.isFinite(body.durationSeconds)
        ? Math.max(0, Math.min(3600, Math.round(body.durationSeconds)))
        : 0;

    const rawTasks = Array.isArray(body.tasks) ? body.tasks : [];
    const cleanTasks = rawTasks
      .filter((t) => t && typeof t.id === 'string' && t.id.length > 0 && typeof t.title === 'string')
      .slice(0, 60)
      .map((t) => ({
        id: String(t.id),
        title: String(t.title).slice(0, 140),
        category: String(t.category || 'Engineering').slice(0, 40),
        status: ['todo', 'in_progress', 'review', 'completed'].includes(String(t.status))
          ? String(t.status)
          : 'in_progress',
        progress: typeof t.progress === 'number' && Number.isFinite(t.progress) ? Math.max(0, Math.min(100, t.progress)) : 0,
        assigneeName: String(t.assigneeName || '').slice(0, 80),
        dueDate: String(t.dueDate || '').slice(0, 20),
      }));

    const taskById = new Map(cleanTasks.map((t) => [t.id, t]));
    const overrideText = typeof body.transcriptOverride === 'string' ? body.transcriptOverride.trim() : '';

    const rawAudioInput = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const cleanBase64 = rawAudioInput.includes(',') ? rawAudioInput.split(',')[1] || '' : rawAudioInput;
    const rawMime = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : 'audio/webm';
    const normalizedMime = rawMime.split(';')[0]?.trim() || 'audio/webm';
    const supportedAudioMimes = new Set([
      'audio/webm',
      'audio/mp4',
      'audio/m4a',
      'audio/x-m4a',
      'audio/mp4a-latm',
      'audio/mpeg',
      'audio/mp3',
      'audio/wav',
      'audio/wave',
      'audio/x-wav',
      'audio/ogg',
      'audio/opus',
      'audio/aac',
      'audio/flac',
    ]);
    const safeMimeType = supportedAudioMimes.has(normalizedMime) ? normalizedMime : 'audio/webm';

    if (!overrideText && !cleanBase64) {
      res.status(400).json({
        error: 'missing_audio_or_transcript',
        message: lang === 'id' ? 'Rekaman audio atau transkrip diperlukan.' : 'Audio recording or transcript is required.',
      });
      return;
    }

    try {
      let transcript = overrideText.slice(0, 4000);

      if (!transcript && cleanBase64) {
        const transcribePrompt =
          lang === 'id'
            ? 'Transkripsikan rekaman suara daily stand-up ini secara akurat dan jelas dalam bahasa aslinya (Bahasa Indonesia atau Inggris). Jangan tambahkan komentar atau penjelasan di luar ucapan pembicara.'
            : 'Transcribe this daily stand-up audio recording accurately and cleanly in its spoken language. Return only the spoken transcript without extra commentary.';

        const invokeTranscribe = async () =>
          geminiClient.models.generateContent({
            model: 'gemini-3.5-transcribe',
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: safeMimeType,
                    data: cleanBase64,
                  },
                },
                { text: transcribePrompt },
              ],
            },
          });

        let transcribeRes;
        try {
          transcribeRes = await invokeTranscribe();
        } catch (firstErr) {
          const msg = firstErr instanceof Error ? firstErr.message : String(firstErr);
          if (msg.includes('429') || msg.includes('503') || msg.includes('500') || msg.includes('fetch')) {
            await new Promise((r) => setTimeout(r, 700));
            transcribeRes = await invokeTranscribe();
          } else {
            throw firstErr;
          }
        }

        transcript = (transcribeRes.text ?? '').trim().slice(0, 4000);
        if (!transcript) {
          res.status(422).json({
            error: 'empty_transcript',
            message:
              lang === 'id'
                ? 'Suara tidak terdeteksi atau terlalu pelan. Coba rekam ulang lebih dekat ke mikrofon.'
                : 'No clear speech was detected in the recording. Please record again closer to the microphone.',
          });
          return;
        }
      }

      if (cleanTasks.length === 0) {
        res.json({
          transcript,
          overallSummary: transcript.slice(0, 280),
          entries: [],
          durationSeconds,
          processedAt: new Date().toISOString(),
        });
        return;
      }

      const linkInstruction =
        lang === 'id'
          ? [
              'Anda adalah asisten pencatat daily stand-up untuk tim DOI Digitalmu.',
              'Diberikan transkrip ucapan anggota tim dan daftar tugas proyek (id, title, category, status, progress, assigneeName, dueDate), petakan setiap pembaruan kerja ke ID tugas yang paling tepat.',
              'Aturan:',
              '- Buat overallSummary: ringkasan singkat 1–2 kalimat dari seluruh stand-up dalam Bahasa Indonesia.',
              '- Pecah menjadi 1 atau lebih entries berdasarkan tugas spesifik yang dibahas (jika pembicara membahas 2 tugas berbeda, hasilkan 2 entry terpisah).',
              '- Setiap taskId HARUS persis sama dengan salah satu id pada daftar tasks input.',
              '- noteSummary: catatan kerja siap log (1–2 kalimat padat, tanpa filler ucapan).',
              '- blocker: isi kendala/hambatan jika disebutkan untuk tugas tersebut, atau string kosong "" jika tidak ada.',
              '- suggestedStatus: pilih dari todo, in_progress, review, completed berdasarkan ucapan pembicara (pertahankan status saat ini jika tidak ada perubahan status yang jelas).',
              '- suggestedProgress: angka 0-100 kelipatan 5 (pertahankan progress saat ini jika tidak disebutkan kemajuan spesifik).',
              '- confidence: "high" jika judul/topik tugas jelas cocok, "medium" jika kecocokan kontekstual, "fallback" jika dikaitkan ke tugas aktif terdekat karena tidak disebutkan spesifik.',
            ].join('\n')
          : [
              'You are a daily stand-up work log assistant for the DOI Digitalmu team.',
              'Given a team member’s stand-up transcript and the project task list (id, title, category, status, progress, assigneeName, dueDate), map each spoken update to the exact matching task ID.',
              'Rules:',
              '- Produce overallSummary: a concise 1–2 sentence overview of the stand-up in English.',
              '- Split into 1 or more entries corresponding to the specific tasks discussed (if the speaker mentions 2 tasks, produce 2 separate entries).',
              '- Every taskId MUST match one of the provided input task IDs verbatim.',
              '- noteSummary: a clean, ready-to-log work note (1–2 concise sentences without verbal filler).',
              '- blocker: any blocker/impediment mentioned for that task, or empty string "" if none.',
              '- suggestedStatus: one of todo, in_progress, review, completed inferred from the stand-up (preserve current status if unchanged).',
              '- suggestedProgress: integer 0-100 (preserve current progress if no clear change is stated).',
              '- confidence: "high" if task name/topic clearly matches, "medium" if contextual match, "fallback" if linked to closest active task.',
            ].join('\n');

      const linkPayload = JSON.stringify({
        today,
        speakerName,
        transcript,
        tasks: cleanTasks,
      });

      const invokeLinkGemini = async () =>
        geminiClient.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: linkPayload,
          config: {
            systemInstruction: linkInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                overallSummary: {
                  type: Type.STRING,
                  description: 'Concise 1-2 sentence overview of the stand-up update.',
                },
                entries: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      taskId: { type: Type.STRING },
                      noteSummary: { type: Type.STRING },
                      blocker: { type: Type.STRING },
                      suggestedStatus: {
                        type: Type.STRING,
                        description: 'Must be one of: todo, in_progress, review, completed',
                      },
                      suggestedProgress: { type: Type.INTEGER },
                      confidence: {
                        type: Type.STRING,
                        description: 'Must be one of: high, medium, fallback',
                      },
                    },
                    required: ['taskId', 'noteSummary', 'blocker', 'suggestedStatus', 'suggestedProgress', 'confidence'],
                  },
                },
              },
              required: ['overallSummary', 'entries'],
            },
          },
        });

      let linkRes;
      try {
        linkRes = await invokeLinkGemini();
      } catch (firstErr) {
        const msg = firstErr instanceof Error ? firstErr.message : String(firstErr);
        if (msg.includes('429') || msg.includes('503') || msg.includes('500') || msg.includes('fetch')) {
          await new Promise((r) => setTimeout(r, 700));
          linkRes = await invokeLinkGemini();
        } else {
          throw firstErr;
        }
      }

      const parsed = JSON.parse((linkRes.text ?? '{}').trim()) as {
        overallSummary?: unknown;
        entries?: Array<{
          taskId?: unknown;
          noteSummary?: unknown;
          blocker?: unknown;
          suggestedStatus?: unknown;
          suggestedProgress?: unknown;
          confidence?: unknown;
        }>;
      };

      const validStatuses = new Set(['todo', 'in_progress', 'review', 'completed']);
      const validConfidences = new Set(['high', 'medium', 'fallback']);

      const cleanEntries = Array.isArray(parsed.entries)
        ? parsed.entries
            .filter((item) => item && typeof item.taskId === 'string' && taskById.has(item.taskId))
            .slice(0, 10)
            .map((item) => {
              const matchedTask = taskById.get(String(item.taskId))!;
              const rawStatus = String(item.suggestedStatus);
              const nextStatus = validStatuses.has(rawStatus) ? rawStatus : matchedTask.status;
              const rawProg =
                typeof item.suggestedProgress === 'number' && Number.isFinite(item.suggestedProgress)
                  ? Math.max(0, Math.min(100, Math.round(item.suggestedProgress)))
                  : matchedTask.progress;
              return {
                taskId: matchedTask.id,
                noteSummary:
                  typeof item.noteSummary === 'string' && item.noteSummary.trim()
                    ? item.noteSummary.trim().slice(0, 900)
                    : transcript.slice(0, 400),
                blocker: typeof item.blocker === 'string' ? item.blocker.trim().slice(0, 500) : '',
                suggestedStatus: nextStatus,
                suggestedProgress: nextStatus === 'completed' ? 100 : rawProg,
                confidence: validConfidences.has(String(item.confidence))
                  ? (String(item.confidence) as 'high' | 'medium' | 'fallback')
                  : 'medium',
              };
            })
        : [];

      // Guarantee at least 1 entry if tasks exist
      if (cleanEntries.length === 0 && cleanTasks.length > 0) {
        const fallbackTask =
          cleanTasks.find((t) => t.assigneeName.toLowerCase() === speakerName.toLowerCase() && t.status !== 'completed') ||
          cleanTasks.find((t) => t.status !== 'completed') ||
          cleanTasks[0];
        cleanEntries.push({
          taskId: fallbackTask.id,
          noteSummary: transcript.slice(0, 900),
          blocker: '',
          suggestedStatus: fallbackTask.status,
          suggestedProgress: fallbackTask.progress,
          confidence: 'fallback',
        });
      }

      res.json({
        transcript,
        overallSummary:
          typeof parsed.overallSummary === 'string' && parsed.overallSummary.trim()
            ? parsed.overallSummary.trim().slice(0, 550)
            : transcript.slice(0, 300),
        entries: cleanEntries,
        durationSeconds,
        processedAt: new Date().toISOString(),
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Failed to transcribe and process work log.';
      const status =
        errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED')
          ? 429
          : errMsg.includes('403') || errMsg.includes('PERMISSION_DENIED')
          ? 403
          : errMsg.includes('400') || errMsg.includes('API_KEY_INVALID')
          ? 400
          : 500;
      res.status(status).json({
        error: 'gemini_work_log_error',
        message: errMsg.slice(0, 400),
      });
    }
  });

  // Automated Meeting Notes Generator (Audio Transcription via gemini-3.5-transcribe + Categorization via gemini-4-hydrogen)
  app.post('/api/v1/ai/meeting-notes', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'gemini_not_configured',
        message: 'Gemini API key is not configured in server environment.',
      });
      return;
    }

    const body = req.body as {
      audioBase64?: unknown;
      mimeType?: unknown;
      transcriptOverride?: unknown;
      durationSeconds?: unknown;
      language?: unknown;
      eventTitle?: unknown;
      eventCategory?: unknown;
      eventDescription?: unknown;
    };

    const lang = body.language === 'en' ? 'en' : 'id';
    const eventTitle = typeof body.eventTitle === 'string' ? body.eventTitle.trim().slice(0, 140) : 'Team Meeting';
    const eventCategory = typeof body.eventCategory === 'string' ? body.eventCategory.trim().slice(0, 40) : 'meeting';
    const eventDescription = typeof body.eventDescription === 'string' ? body.eventDescription.trim().slice(0, 600) : '';
    const durationSeconds =
      typeof body.durationSeconds === 'number' && Number.isFinite(body.durationSeconds)
        ? Math.max(0, Math.min(7200, Math.round(body.durationSeconds)))
        : 0;

    const overrideText = typeof body.transcriptOverride === 'string' ? body.transcriptOverride.trim() : '';
    const rawAudioInput = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const cleanBase64 = rawAudioInput.includes(',') ? rawAudioInput.split(',')[1] || '' : rawAudioInput;
    const rawMime = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : 'audio/webm';
    const normalizedMime = rawMime.split(';')[0]?.trim() || 'audio/webm';
    const supportedAudioMimes = new Set([
      'audio/webm',
      'audio/mp4',
      'audio/m4a',
      'audio/x-m4a',
      'audio/mp4a-latm',
      'audio/mpeg',
      'audio/mp3',
      'audio/wav',
      'audio/wave',
      'audio/x-wav',
      'audio/ogg',
      'audio/opus',
      'audio/aac',
      'audio/flac',
    ]);
    const safeMimeType = supportedAudioMimes.has(normalizedMime) ? normalizedMime : 'audio/webm';

    if (!overrideText && !cleanBase64) {
      res.status(400).json({
        error: 'missing_audio_or_transcript',
        message:
          lang === 'id'
            ? 'Rekaman audio rapat atau transkrip diperlukan.'
            : 'Meeting audio recording or transcript is required.',
      });
      return;
    }

    try {
      let transcript = overrideText.slice(0, 8000);

      if (!transcript && cleanBase64) {
        const transcribePrompt =
          lang === 'id'
            ? 'Transkripsikan rekaman audio rapat tim ini secara lengkap, akurat, dan jelas dalam bahasa aslinya (Bahasa Indonesia atau Inggris). Jangan tambahkan komentar atau catatan di luar isi pembicaraan.'
            : 'Transcribe this team meeting audio recording accurately and cleanly in its spoken language. Return only the spoken transcript without extra commentary.';

        const invokeTranscribe = async () =>
          geminiClient.models.generateContent({
            model: 'gemini-3.5-transcribe',
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: safeMimeType,
                    data: cleanBase64,
                  },
                },
                { text: transcribePrompt },
              ],
            },
          });

        let transcribeRes;
        try {
          transcribeRes = await invokeTranscribe();
        } catch (firstErr) {
          const msg = firstErr instanceof Error ? firstErr.message : String(firstErr);
          if (msg.includes('429') || msg.includes('503') || msg.includes('500') || msg.includes('fetch')) {
            await new Promise((r) => setTimeout(r, 700));
            transcribeRes = await invokeTranscribe();
          } else {
            throw firstErr;
          }
        }

        transcript = (transcribeRes.text ?? '').trim().slice(0, 8000);
        if (!transcript) {
          res.status(422).json({
            error: 'empty_transcript',
            message:
              lang === 'id'
                ? 'Suara tidak terdeteksi atau terlalu pelan. Coba rekam ulang lebih dekat ke mikrofon.'
                : 'No clear speech was detected in the meeting audio. Please try recording again closer to the microphone.',
          });
          return;
        }
      }

      const structureInstruction =
        lang === 'id'
          ? [
              'Anda adalah notulen rapat eksekutif untuk tim DOI Digitalmu.',
              'Diberikan transkrip rapat beserta konteks acara (judul, kategori, deskripsi), susun catatan rapat terstruktur dalam Bahasa Indonesia yang jelas, padat, dan siap ditindaklanjuti.',
              'Aturan keluaran:',
              '- summaryOverview: ringkasan singkat 1–2 kalimat mengenai inti pertemuan.',
              '- actionItems: array poin tindakan konkret (siapa melakukan apa, atau langkah lanjut spesifik yang disepakati). Maksimal 15 poin.',
              '- decisionsMade: array keputusan final atau kesepakatan resmi yang diambil selama rapat. Maksimal 15 poin.',
              '- keyDiscussions: array topik utama, sudut pandang penting, atau risiko yang dibahas. Maksimal 15 poin.',
              '- Jangan mengarang keputusan atau tindakan yang tidak ada di transkrip. Jika salah satu kategori memang tidak dibahas, kembalikan array kosong [] untuk kategori tersebut.',
            ].join('\n')
          : [
              'You are an executive meeting note-taker for the DOI Digitalmu team.',
              'Given the meeting transcript and event context (title, category, description), produce clear, concise structured meeting notes in English.',
              'Output guidelines:',
              '- summaryOverview: concise 1–2 sentence executive summary of the meeting.',
              '- actionItems: array of specific follow-up tasks or next steps discussed (include owner if mentioned). Up to 15 bullets.',
              '- decisionsMade: array of concrete decisions or agreements reached during the meeting. Up to 15 bullets.',
              '- keyDiscussions: array of main discussion points, trade-offs, or questions raised. Up to 15 bullets.',
              '- Never invent decisions or action items not supported by the transcript. If a category has no items in the transcript, return [].',
            ].join('\n');

      const invokeStructureGemini = async () =>
        geminiClient.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: JSON.stringify({
            eventTitle,
            eventCategory,
            eventDescription,
            transcript,
          }),
          config: {
            systemInstruction: structureInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summaryOverview: {
                  type: Type.STRING,
                  description: 'Concise 1-2 sentence executive overview of the meeting.',
                },
                actionItems: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: 'Bulleted list of Action Items.',
                },
                decisionsMade: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: 'Bulleted list of Decisions Made.',
                },
                keyDiscussions: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: 'Bulleted list of Key Discussions.',
                },
              },
              required: ['summaryOverview', 'actionItems', 'decisionsMade', 'keyDiscussions'],
            },
          },
        });

      let structureRes;
      try {
        structureRes = await invokeStructureGemini();
      } catch (firstErr) {
        const msg = firstErr instanceof Error ? firstErr.message : String(firstErr);
        if (msg.includes('429') || msg.includes('503') || msg.includes('500') || msg.includes('fetch')) {
          await new Promise((r) => setTimeout(r, 700));
          structureRes = await invokeStructureGemini();
        } else {
          throw firstErr;
        }
      }

      const parsed = JSON.parse((structureRes.text ?? '{}').trim()) as {
        summaryOverview?: unknown;
        actionItems?: unknown;
        decisionsMade?: unknown;
        keyDiscussions?: unknown;
      };

      const sanitizeBullets = (raw: unknown): string[] =>
        Array.isArray(raw)
          ? raw
              .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
              .map((item) => item.trim().slice(0, 400))
              .slice(0, 15)
          : [];

      const actionItems = sanitizeBullets(parsed.actionItems);
      const decisionsMade = sanitizeBullets(parsed.decisionsMade);
      const keyDiscussions = sanitizeBullets(parsed.keyDiscussions);

      if (actionItems.length === 0 && decisionsMade.length === 0 && keyDiscussions.length === 0) {
        keyDiscussions.push(transcript.slice(0, 380));
      }

      res.json({
        transcript,
        summaryOverview:
          typeof parsed.summaryOverview === 'string' && parsed.summaryOverview.trim()
            ? parsed.summaryOverview.trim().slice(0, 800)
            : transcript.slice(0, 300),
        actionItems,
        decisionsMade,
        keyDiscussions,
        durationSeconds,
        processedAt: new Date().toISOString(),
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Failed to generate structured meeting notes.';
      const status =
        errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED')
          ? 429
          : errMsg.includes('403') || errMsg.includes('PERMISSION_DENIED')
          ? 403
          : errMsg.includes('400') || errMsg.includes('API_KEY_INVALID')
          ? 400
          : 500;
      res.status(status).json({
        error: 'gemini_meeting_notes_error',
        message: errMsg.slice(0, 400),
      });
    }
  });

  // Outgoing Webhook Dispatcher (Server-Side HMAC-SHA256 Signed HTTP POST)
  app.post('/api/v1/webhooks/dispatch', async (req: Request, res: Response) => {
    const body = req.body as {
      webhooks?: Array<{
        id: string;
        name: string;
        targetUrl: string;
        signingSecret: string;
        events: string[];
        active: boolean;
      }>;
      event?: string;
      payload?: Record<string, unknown>;
    };

    const eventName = body.event || 'task.updated';
    const targets = Array.isArray(body.webhooks)
      ? body.webhooks.filter((w) => w.active && (w.events.includes(eventName) || w.events.includes('*')))
      : [];

    const results = await Promise.all(
      targets.map(async (hook) => {
        const safety = isSafeWebhookUrl(hook.targetUrl);
        if (!safety.valid) {
          return {
            webhookId: hook.id,
            webhookName: hook.name,
            targetUrl: hook.targetUrl,
            event: eventName,
            statusCode: 0,
            latencyMs: 0,
            success: false,
            responseSnippet: safety.reason || 'Blocked target URL',
          };
        }

        const envelope = JSON.stringify({
          id: `evt_${crypto.randomUUID()}`,
          team: 'doi-digitalmu',
          event: eventName,
          timestamp: new Date().toISOString(),
          data: body.payload || {},
        });

        const signature = crypto
          .createHmac('sha256', hook.signingSecret)
          .update(envelope)
          .digest('hex');

        const started = Date.now();
        try {
          const response = await fetch(hook.targetUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'User-Agent': 'DOI-Digitalmu-Webhook/1.0',
              'X-DOI-Event': eventName,
              'X-DOI-Signature': `sha256=${signature}`,
            },
            body: envelope,
            signal: AbortSignal.timeout(5000),
          });
          const latencyMs = Date.now() - started;
          const text = (await response.text()).slice(0, 300);
          return {
            webhookId: hook.id,
            webhookName: hook.name,
            targetUrl: hook.targetUrl,
            event: eventName,
            statusCode: response.status,
            latencyMs,
            success: response.ok,
            responseSnippet: text || `HTTP ${response.status} ${response.statusText}`,
          };
        } catch (err) {
          return {
            webhookId: hook.id,
            webhookName: hook.name,
            targetUrl: hook.targetUrl,
            event: eventName,
            statusCode: 0,
            latencyMs: Date.now() - started,
            success: false,
            responseSnippet: err instanceof Error ? err.message.slice(0, 300) : 'Network dispatch failure',
          };
        }
      })
    );

    res.json({ dispatched: results.length, results });
  });

  // Built-in Echo Receiver for Webhook Verification Tests
  app.post('/api/v1/webhooks/echo-receiver', (req: Request, res: Response) => {
    res.json({
      received: true,
      event: req.header('X-DOI-Event') || 'unknown',
      signaturePresent: Boolean(req.header('X-DOI-Signature')),
      receivedAt: new Date().toISOString(),
    });
  });

  // Return structured JSON for unknown API routes and JSON body parser / payload errors
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({
      error: 'not_found',
      message: 'API endpoint not found.',
    });
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const errObj = err as { status?: number; type?: string; message?: string };
    const status = typeof errObj?.status === 'number' ? errObj.status : 500;
    if (req.path.startsWith('/api')) {
      if (errObj?.type === 'entity.too.large' || status === 413) {
        res.status(413).json({
          error: 'payload_too_large',
          message: 'Payload audio atau JSON melebihi batas maksimal 10 MB.',
        });
        return;
      }
      if (errObj?.type === 'entity.parse.failed' || (err instanceof SyntaxError && status === 400)) {
        res.status(400).json({
          error: 'invalid_json',
          message: 'Format JSON pada permintaan tidak valid.',
        });
        return;
      }
      res.status(status >= 400 && status < 600 ? status : 500).json({
        error: 'server_error',
        message: errObj?.message || 'Internal server error.',
      });
      return;
    }
    next(err);
  });

  // Mount Vite Dev Middleware or Static Production Build
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`DOI Digitalmu Portal listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
