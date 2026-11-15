import type { Timestamp } from 'firebase/firestore';

export const TEAM_ID = 'doi-digitalmu' as const;
export const ADMIN_BOOTSTRAP_EMAIL = 'saudagarfisabilillah@gmail.com';

export const LIMITS = {
  ID_MAX: 128,
  NAME_MIN: 2,
  NAME_MAX: 80,
  TITLE_MIN: 2,
  TITLE_MAX: 140,
  DESC_MAX: 2000,
  SUMMARY_MIN: 2,
  SUMMARY_MAX: 1000,
  SHORT_SUMMARY_MAX: 400,
  BLOCKER_MAX: 500,
  TRANSCRIPT_MAX: 4000,
  WORKLOG_SUMMARY_MAX: 600,
  URL_MAX: 500,
  INLINE_DOC_MAX_BYTES: 650000,
  MAX_TAGS: 8,
} as const;

export type LanguageCode = 'id' | 'en';
export type ThemeMode = 'dark' | 'light';
export type Division = 'Engineering' | 'Design' | 'Product' | 'Marketing' | 'Operations';
export type MemberRole = 'admin' | 'member';
export type MemberStatus = 'active' | 'suspended';

export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'completed';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type EventCategory = 'sprint' | 'meeting' | 'release' | 'workshop';
export type RsvpStatus = 'going' | 'tentative' | 'declined';
export type DocCategory = 'Design' | 'Engineering' | 'SOP' | 'Assets' | 'Reports';
export type ChannelId = 'general' | 'sprint-updates' | 'design-assets' | 'tech-ops';
export type NotificationType = 'task' | 'report' | 'event' | 'document' | 'chat' | 'system';

export type WorkspaceView =
  | 'overview'
  | 'tasks'
  | 'events'
  | 'analytics'
  | 'documents'
  | 'chat'
  | 'integrations'
  | 'team';

export interface MemberProfile {
  uid: string;
  teamId: typeof TEAM_ID;
  displayName: string;
  photoURL: string;
  division: Division;
  jobTitle: string;
  role: MemberRole;
  status: MemberStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface NotificationEventPrefs {
  taskAssignments: boolean;
  deadlineReminders: boolean;
  taskReports: boolean;
  teamEvents: boolean;
  documents: boolean;
  chatMessages: boolean;
}

export type NotificationEventKey = keyof NotificationEventPrefs;

export const DEFAULT_NOTIFICATION_PREFS: NotificationEventPrefs = {
  taskAssignments: true,
  deadlineReminders: true,
  taskReports: true,
  teamEvents: true,
  documents: true,
  chatMessages: true,
};

export interface UserPrivateInfo {
  uid: string;
  email: string;
  languagePref: LanguageCode;
  themePref: ThemeMode;
  pushEnabled: boolean;
  notificationPrefs?: NotificationEventPrefs;
  lastLoginAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ProjectTask {
  id: string;
  teamId: typeof TEAM_ID;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  progress: number;
  category: Division;
  assigneeUid: string;
  assigneeName: string;
  creatorUid: string;
  dueDate: string;
  latestReportSummary: string;
  hasBlocker: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface TaskReport {
  id: string;
  taskId: string;
  teamId: typeof TEAM_ID;
  authorUid: string;
  authorName: string;
  progressPercent: number;
  statusSnapshot: TaskStatus;
  summary: string;
  blocker: string;
  createdAt?: Timestamp;
}

export interface TeamEvent {
  id: string;
  teamId: typeof TEAM_ID;
  title: string;
  description: string;
  startAt: string;
  endAt: string;
  locationOrUrl: string;
  category: EventCategory;
  creatorUid: string;
  creatorName: string;
  rsvps: Record<string, RsvpStatus>;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ProjectDocument {
  id: string;
  teamId: typeof TEAM_ID;
  title: string;
  description: string;
  category: DocCategory;
  fileType: string;
  fileSizeBytes: number;
  storageMode: 'link' | 'inline';
  urlOrData: string;
  tags: string[];
  uploaderUid: string;
  uploaderName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ChatMessage {
  id: string;
  channelId: ChannelId;
  teamId: typeof TEAM_ID;
  senderUid: string;
  senderName: string;
  senderPhoto: string;
  text: string;
  attachmentType: 'none' | 'task' | 'document';
  attachmentId: string;
  attachmentTitle: string;
  createdAt?: Timestamp;
}

export interface TeamNotification {
  id: string;
  teamId: typeof TEAM_ID;
  recipientUid: string;
  actorUid: string;
  actorName: string;
  type: NotificationType;
  title: string;
  body: string;
  targetView: WorkspaceView;
  targetId: string;
  readBy: string[];
  createdAt?: Timestamp;
}

export interface ApiKeyRecord {
  id: string;
  teamId: typeof TEAM_ID;
  name: string;
  keyPrefix: string;
  keyHash: string;
  scope: 'read' | 'read_write';
  active: boolean;
  creatorUid: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface WebhookConfig {
  id: string;
  teamId: typeof TEAM_ID;
  name: string;
  targetUrl: string;
  events: string[];
  secretPreview: string;
  signingSecret: string;
  active: boolean;
  creatorUid: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface WebhookDeliveryLog {
  id: string;
  teamId: typeof TEAM_ID;
  webhookId: string;
  webhookName: string;
  event: string;
  targetUrl: string;
  statusCode: number;
  latencyMs: number;
  success: boolean;
  responseSnippet: string;
  actorUid: string;
  createdAt?: Timestamp;
}

export interface WorkLogRecord {
  id: string;
  teamId: typeof TEAM_ID;
  authorUid: string;
  authorName: string;
  durationSeconds: number;
  transcript: string;
  overallSummary: string;
  linkedTaskIds: string[];
  linkedTaskTitles: string[];
  createdAt?: Timestamp;
}

export type RoadmapItemType = 'phase' | 'milestone';
export type RoadmapStatus = 'planned' | 'in_progress' | 'at_risk' | 'completed';

export interface RoadmapItem {
  id: string;
  teamId: typeof TEAM_ID;
  title: string;
  description: string;
  itemType: RoadmapItemType;
  division: Division;
  startDate: string;
  endDate: string;
  progress: number;
  status: RoadmapStatus;
  ownerUid: string;
  ownerName: string;
  creatorUid: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface MeetingNoteRecord {
  id: string;
  eventId: string;
  teamId: typeof TEAM_ID;
  authorUid: string;
  authorName: string;
  durationSeconds: number;
  transcript: string;
  summaryOverview: string;
  actionItems: string[];
  decisionsMade: string[];
  keyDiscussions: string[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}
