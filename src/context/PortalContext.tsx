import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  generateSafeId,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from '../lib/firebase';
import { getLocalDateStr } from '../lib/dateUtils';
import { getTranslations, type TranslationSet } from '../lib/i18n';
import {
  dispatchBrowserPush,
  getPushPermissionState,
  requestPushPermission,
  type PushPermissionState,
} from '../lib/notifications';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  DEFAULT_NOTIFICATION_PREFS,
  LIMITS,
  TEAM_ID,
  type ApiKeyRecord,
  type ChannelId,
  type ChatMessage,
  type Division,
  type DocCategory,
  type EventCategory,
  type LanguageCode,
  type MeetingNoteRecord,
  type MemberProfile,
  type MemberRole,
  type MemberStatus,
  type NotificationEventPrefs,
  type NotificationType,
  type ProjectDocument,
  type ProjectTask,
  type RoadmapItem,
  type RoadmapItemType,
  type RoadmapStatus,
  type RsvpStatus,
  type TaskPriority,
  type TaskReport,
  type TaskStatus,
  type TeamEvent,
  type TeamNotification,
  type ThemeMode,
  type UserPrivateInfo,
  type WebhookConfig,
  type WebhookDeliveryLog,
  type WorkLogRecord,
  type WorkspaceView,
} from '../types/portal';

async function sha256Hex(value: string): Promise<string> {
  const encoded = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export interface ToastNotice {
  id: string;
  title: string;
  body: string;
  kind: 'info' | 'success' | 'warning' | 'error';
}

interface PortalContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  memberProfile: MemberProfile | null;
  privateInfo: UserPrivateInfo | null;
  isAdmin: boolean;
  needsOnboarding: boolean;
  authBusy: boolean;
  authError: string | null;
  language: LanguageCode;
  t: TranslationSet;
  theme: ThemeMode;
  pushPermission: PushPermissionState;
  pushMasterEnabled: boolean;
  notificationPrefs: NotificationEventPrefs;
  activeView: WorkspaceView;
  setActiveView: (view: WorkspaceView) => void;
  activeChannel: ChannelId;
  setActiveChannel: (channel: ChannelId) => void;
  members: MemberProfile[];
  tasks: ProjectTask[];
  taskReports: Record<string, TaskReport[]>;
  events: TeamEvent[];
  documents: ProjectDocument[];
  messages: ChatMessage[];
  allMessages: ChatMessage[];
  notifications: TeamNotification[];
  navigationFocus: { view: WorkspaceView; itemId: string; channelId?: ChannelId; nonce: number } | null;
  navigateToSearchResult: (target: { view: WorkspaceView; itemId: string; channelId?: ChannelId }) => void;
  clearNavigationFocus: () => void;
  apiKeys: ApiKeyRecord[];
  webhooks: WebhookConfig[];
  webhookLogs: WebhookDeliveryLog[];
  toasts: ToastNotice[];
  pushToast: (title: string, body: string, kind?: 'info' | 'success' | 'warning' | 'error') => void;
  dismissToast: (id: string) => void;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  registerMember: (input: { displayName: string; division: Division; jobTitle: string }) => Promise<void>;
  updateOwnProfile: (input: { displayName: string; division: Division; jobTitle: string }) => Promise<void>;
  setLanguage: (lang: LanguageCode) => Promise<void>;
  toggleTheme: () => Promise<void>;
  enablePushAlerts: () => Promise<void>;
  setPushMasterEnabled: (enabled: boolean) => Promise<void>;
  updateNotificationPrefs: (updates: Partial<NotificationEventPrefs>) => Promise<void>;
  resetNotificationPrefs: () => Promise<void>;
  sendTestPushNotification: () => Promise<boolean>;
  createTask: (input: {
    title: string;
    description: string;
    priority: TaskPriority;
    category: Division;
    assigneeUid: string;
    dueDate: string;
  }) => Promise<void>;
  updateTaskMeta: (
    taskId: string,
    updates: Partial<Pick<ProjectTask, 'title' | 'description' | 'status' | 'priority' | 'progress' | 'category' | 'assigneeUid' | 'assigneeName' | 'dueDate' | 'hasBlocker'>>
  ) => Promise<void>;
  deleteTask: (taskId: string) => Promise<void>;
  subscribeTaskReports: (taskId: string) => () => void;
  submitTaskReport: (input: {
    task: ProjectTask;
    progressPercent: number;
    statusSnapshot: TaskStatus;
    summary: string;
    blocker: string;
  }) => Promise<void>;
  workLogs: WorkLogRecord[];
  submitWorkLog: (input: {
    durationSeconds: number;
    transcript: string;
    overallSummary: string;
    entries: Array<{
      task: ProjectTask;
      noteSummary: string;
      blocker: string;
      nextStatus: TaskStatus;
      nextProgress: number;
    }>;
  }) => Promise<string | null>;
  deleteWorkLog: (logId: string) => Promise<void>;
  createEvent: (input: {
    title: string;
    description: string;
    startAt: string;
    endAt: string;
    locationOrUrl: string;
    category: EventCategory;
  }) => Promise<void>;
  updateEvent: (
    eventId: string,
    updates: {
      title: string;
      description: string;
      startAt: string;
      endAt: string;
      locationOrUrl: string;
      category: EventCategory;
    }
  ) => Promise<void>;
  updateEventRsvp: (event: TeamEvent, rsvp: RsvpStatus) => Promise<void>;
  deleteEvent: (eventId: string) => Promise<void>;
  eventMeetingNotes: Record<string, MeetingNoteRecord[]>;
  subscribeEventMeetingNotes: (eventId: string) => () => void;
  saveEventMeetingNote: (input: {
    event: TeamEvent;
    durationSeconds: number;
    transcript: string;
    summaryOverview: string;
    actionItems: string[];
    decisionsMade: string[];
    keyDiscussions: string[];
  }) => Promise<string | null>;
  updateEventMeetingNote: (input: {
    eventId: string;
    noteId: string;
    transcript: string;
    summaryOverview: string;
    actionItems: string[];
    decisionsMade: string[];
    keyDiscussions: string[];
  }) => Promise<void>;
  deleteEventMeetingNote: (eventId: string, noteId: string) => Promise<void>;
  roadmapItems: RoadmapItem[];
  createRoadmapItem: (input: {
    title: string;
    description: string;
    itemType: RoadmapItemType;
    division: Division;
    startDate: string;
    endDate: string;
    progress: number;
    status: RoadmapStatus;
    ownerUid: string;
  }) => Promise<void>;
  updateRoadmapItem: (
    item: RoadmapItem,
    updates: Partial<{
      title: string;
      description: string;
      itemType: RoadmapItemType;
      division: Division;
      startDate: string;
      endDate: string;
      progress: number;
      status: RoadmapStatus;
      ownerUid: string;
    }>
  ) => Promise<void>;
  deleteRoadmapItem: (itemId: string) => Promise<void>;
  createDocument: (input: {
    title: string;
    description: string;
    category: DocCategory;
    fileType: string;
    fileSizeBytes: number;
    storageMode: 'link' | 'inline';
    urlOrData: string;
    tags: string[];
  }) => Promise<void>;
  updateDocument: (
    docId: string,
    updates: {
      title: string;
      description: string;
      category: DocCategory;
      fileType: string;
      fileSizeBytes: number;
      storageMode: 'link' | 'inline';
      urlOrData: string;
      tags: string[];
    }
  ) => Promise<void>;
  deleteDocument: (docId: string) => Promise<void>;
  sendChatMessage: (input: {
    text: string;
    attachmentType: 'none' | 'task' | 'document';
    attachmentId: string;
    attachmentTitle: string;
  }) => Promise<void>;
  deleteChatMessage: (channelId: ChannelId, messageId: string) => Promise<void>;
  markNotificationRead: (notif: TeamNotification) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  updateMemberGovernance: (uid: string, updates: { role?: MemberRole; status?: MemberStatus }) => Promise<void>;
  createApiKey: (input: { name: string; scope: 'read' | 'read_write' }) => Promise<string>;
  toggleApiKey: (key: ApiKeyRecord) => Promise<void>;
  deleteApiKey: (keyId: string) => Promise<void>;
  createWebhook: (input: { name: string; targetUrl: string; events: string[] }) => Promise<void>;
  toggleWebhook: (hook: WebhookConfig) => Promise<void>;
  deleteWebhook: (hookId: string) => Promise<void>;
  testWebhookDispatch: (hook: WebhookConfig) => Promise<void>;
}

const PortalContext = createContext<PortalContextValue | null>(null);

export const PortalProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [memberProfile, setMemberProfile] = useState<MemberProfile | null>(null);
  const [privateInfo, setPrivateInfo] = useState<UserPrivateInfo | null>(null);
  const [isAdminDoc, setIsAdminDoc] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [language, setLanguageState] = useState<LanguageCode>(() => {
    const saved = localStorage.getItem('doi_lang');
    return saved === 'en' ? 'en' : 'id';
  });

  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('doi_theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  const [pushPermission, setPushPermission] = useState<PushPermissionState>(() => getPushPermissionState());
  const [activeView, setActiveView] = useState<WorkspaceView>('overview');
  const [activeChannel, setActiveChannel] = useState<ChannelId>('general');

  const [members, setMembers] = useState<MemberProfile[]>([]);
  const [tasks, setTasks] = useState<ProjectTask[]>([]);
  const [taskReports, setTaskReports] = useState<Record<string, TaskReport[]>>({});
  const [events, setEvents] = useState<TeamEvent[]>([]);
  const [documents, setDocuments] = useState<ProjectDocument[]>([]);
  const [channelMessagesMap, setChannelMessagesMap] = useState<Record<ChannelId, ChatMessage[]>>({
    general: [],
    'sprint-updates': [],
    'design-assets': [],
    'tech-ops': [],
  });
  const [navigationFocus, setNavigationFocus] = useState<{
    view: WorkspaceView;
    itemId: string;
    channelId?: ChannelId;
    nonce: number;
  } | null>(null);
  const [notifications, setNotifications] = useState<TeamNotification[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookConfig[]>([]);
  const [webhookLogs, setWebhookLogs] = useState<WebhookDeliveryLog[]>([]);
  const [workLogs, setWorkLogs] = useState<WorkLogRecord[]>([]);
  const [eventMeetingNotes, setEventMeetingNotes] = useState<Record<string, MeetingNoteRecord[]>>({});
  const [roadmapItems, setRoadmapItems] = useState<RoadmapItem[]>([]);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  const seenNotifsRef = useRef<Set<string>>(new Set());
  const initialNotifsLoadedRef = useRef(false);

  const pushMasterEnabled = privateInfo ? privateInfo.pushEnabled : pushPermission === 'granted';
  const notificationPrefs = useMemo<NotificationEventPrefs>(
    () => ({
      ...DEFAULT_NOTIFICATION_PREFS,
      ...(privateInfo?.notificationPrefs || {}),
    }),
    [privateInfo]
  );

  const pushPrefsRef = useRef<{ masterEnabled: boolean; prefs: NotificationEventPrefs }>({
    masterEnabled: pushMasterEnabled,
    prefs: notificationPrefs,
  });

  useEffect(() => {
    pushPrefsRef.current = {
      masterEnabled: pushMasterEnabled,
      prefs: notificationPrefs,
    };
  }, [pushMasterEnabled, notificationPrefs]);

  const pushToast = useCallback((title: string, body: string, kind: 'info' | 'success' | 'warning' | 'error' = 'info') => {
    const id = generateSafeId('toast');
    setToasts((prev) => [{ id, title, body, kind }, ...prev].slice(0, 4));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, kind === 'warning' || kind === 'error' ? 9000 : 5000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  // Sync HTML .dark class
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('doi_theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = language;
    localStorage.setItem('doi_lang', language);
  }, [language]);

  // Boot Firestore connectivity verification
  useEffect(() => {
    void testFirestoreConnection();
  }, []);

  const isBootstrappedAdmin =
    Boolean(firebaseUser?.emailVerified) && firebaseUser?.email === ADMIN_BOOTSTRAP_EMAIL;
  const isAdmin = isBootstrappedAdmin || isAdminDoc || memberProfile?.role === 'admin';

  // Auth listener & member bootstrap
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthError(null);

      if (!user) {
        setMemberProfile(null);
        setPrivateInfo(null);
        setIsAdminDoc(false);
        setNeedsOnboarding(false);
        setMembers([]);
        setTasks([]);
        setEvents([]);
        setDocuments([]);
        setChannelMessagesMap({
          general: [],
          'sprint-updates': [],
          'design-assets': [],
          'tech-ops': [],
        });
        setNavigationFocus(null);
        setNotifications([]);
        setApiKeys([]);
        setWebhooks([]);
        setWebhookLogs([]);
        setWorkLogs([]);
        setEventMeetingNotes({});
        setRoadmapItems([]);
        initialNotifsLoadedRef.current = false;
        seenNotifsRef.current.clear();
        setAuthReady(true);
        return;
      }

      try {
        // Check admin doc
        let adminFound = false;
        try {
          const adminSnap = await getDoc(doc(db, 'admins', user.uid));
          adminFound = adminSnap.exists();
        } catch {
          adminFound = false;
        }

        // Bootstrap admin record for Project Lead
        if (!adminFound && user.email === ADMIN_BOOTSTRAP_EMAIL && user.emailVerified) {
          try {
            await setDoc(doc(db, 'admins', user.uid), {
              uid: user.uid,
              email: user.email,
              grantedBy: user.uid,
              createdAt: serverTimestamp(),
            });
            adminFound = true;
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, `admins/${user.uid}`);
          }
        }
        setIsAdminDoc(adminFound);

        // Check member profile
        const memberRef = doc(db, 'members', user.uid);
        let memberSnap = await getDoc(memberRef).catch((err) =>
          handleFirestoreError(err, OperationType.GET, `members/${user.uid}`)
        );

        // Auto-create Project Lead member profile on first login
        if (!memberSnap.exists() && user.email === ADMIN_BOOTSTRAP_EMAIL && user.emailVerified) {
          const defaultName = (user.displayName || 'Project Lead').slice(0, LIMITS.NAME_MAX);
          try {
            await setDoc(memberRef, {
              uid: user.uid,
              teamId: TEAM_ID,
              displayName: defaultName.length >= 2 ? defaultName : 'Project Lead',
              photoURL: (user.photoURL || '').slice(0, LIMITS.URL_MAX),
              division: 'Product',
              jobTitle: 'Project Lead',
              role: 'admin',
              status: 'active',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            memberSnap = await getDoc(memberRef);
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, `members/${user.uid}`);
          }
        }

        if (memberSnap.exists()) {
          setMemberProfile(memberSnap.data() as MemberProfile);
          setNeedsOnboarding(false);

          // Ensure userPrivate exists / update lastLoginAt
          const privRef = doc(db, 'userPrivate', user.uid);
          const privSnap = await getDoc(privRef).catch((err) =>
            handleFirestoreError(err, OperationType.GET, `userPrivate/${user.uid}`)
          );
          if (!privSnap.exists() && user.email) {
            const initialPrivate = {
              uid: user.uid,
              email: user.email,
              languagePref: language,
              themePref: theme,
              pushEnabled: pushPermission === 'granted',
              notificationPrefs: DEFAULT_NOTIFICATION_PREFS,
            };
            await setDoc(privRef, {
              ...initialPrivate,
              lastLoginAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }).catch((err) => handleFirestoreError(err, OperationType.CREATE, `userPrivate/${user.uid}`));
            setPrivateInfo(initialPrivate);
          } else if (privSnap.exists()) {
            const privData = privSnap.data() as UserPrivateInfo;
            setPrivateInfo(privData);
            if (privData.languagePref === 'id' || privData.languagePref === 'en') {
              setLanguageState(privData.languagePref);
            }
            if (privData.themePref === 'dark' || privData.themePref === 'light') {
              setThemeState(privData.themePref);
            }
            await updateDoc(privRef, {
              lastLoginAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }).catch(() => undefined);
          }
        } else {
          setMemberProfile(null);
          setNeedsOnboarding(true);
        }
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Authentication initialization failed.');
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsub();
  }, []);

  // Attach real-time Firestore listeners once authenticated and active
  useEffect(() => {
    if (!authReady || !firebaseUser || memberProfile?.status !== 'active') return;

    const unsubs: Array<() => void> = [];

    // 0. Real-time admin registry listener so live promotion/demotion takes effect immediately
    if (firebaseUser.emailVerified) {
      unsubs.push(
        onSnapshot(
          doc(db, 'admins', firebaseUser.uid),
          (snap) => {
            setIsAdminDoc(snap.exists());
          },
          () => {
            setIsAdminDoc(false);
          }
        )
      );
    }

    // 1. Members directory
    const membersQuery = query(collection(db, 'members'), where('teamId', '==', TEAM_ID));
    unsubs.push(
      onSnapshot(
        membersQuery,
        (snap) => {
          const list = snap.docs.map((d) => d.data() as MemberProfile);
          list.sort((a, b) => a.displayName.localeCompare(b.displayName));
          setMembers(list);
          const own = list.find((m) => m.uid === firebaseUser.uid);
          if (own) setMemberProfile(own);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'members')
      )
    );

    // 2. Tasks
    const tasksQuery = query(collection(db, 'tasks'), where('teamId', '==', TEAM_ID), limit(150));
    unsubs.push(
      onSnapshot(
        tasksQuery,
        (snap) => {
          const items = snap.docs.map((d) => d.data() as ProjectTask);
          items.sort((a, b) => (b.updatedAt?.toMillis() || 0) - (a.updatedAt?.toMillis() || 0));
          setTasks(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'tasks')
      )
    );

    // 3. Events
    const eventsQuery = query(collection(db, 'events'), where('teamId', '==', TEAM_ID), limit(100));
    unsubs.push(
      onSnapshot(
        eventsQuery,
        (snap) => {
          const items = snap.docs.map((d) => d.data() as TeamEvent);
          items.sort((a, b) => a.startAt.localeCompare(b.startAt));
          setEvents(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'events')
      )
    );

    // 4. Documents
    const docsQuery = query(collection(db, 'documents'), where('teamId', '==', TEAM_ID), limit(150));
    unsubs.push(
      onSnapshot(
        docsQuery,
        (snap) => {
          const items = snap.docs.map((d) => d.data() as ProjectDocument);
          items.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
          setDocuments(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'documents')
      )
    );

    // 5. Notifications (with real-time Push alert trigger)
    const notifQuery = query(
      collection(db, 'notifications'),
      where('recipientUid', 'in', ['all', firebaseUser.uid]),
      limit(60)
    );
    unsubs.push(
      onSnapshot(
        notifQuery,
        (snap) => {
          const items = snap.docs.map((d) => d.data() as TeamNotification);
          items.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
          if (!initialNotifsLoadedRef.current) {
            items.forEach((n) => seenNotifsRef.current.add(n.id));
            initialNotifsLoadedRef.current = true;
          } else {
            items.forEach((n) => {
              if (!seenNotifsRef.current.has(n.id)) {
                seenNotifsRef.current.add(n.id);
                if (n.actorUid !== firebaseUser.uid) {
                  pushToast(n.title, n.body, 'info');
                  const { masterEnabled, prefs } = pushPrefsRef.current;
                  const eventAllowed =
                    n.type === 'task'
                      ? prefs.taskAssignments
                      : n.type === 'report'
                      ? prefs.taskReports
                      : n.type === 'event'
                      ? prefs.teamEvents
                      : n.type === 'document'
                      ? prefs.documents
                      : n.type === 'chat'
                      ? prefs.chatMessages
                      : true;
                  if (masterEnabled && eventAllowed) {
                    void dispatchBrowserPush(n.title, n.body, n.id);
                  }
                }
              }
            });
          }
          setNotifications(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
      )
    );

    // 5b. Stand-Up Work Logs
    const workLogsQuery = query(collection(db, 'workLogs'), where('teamId', '==', TEAM_ID), limit(40));
    unsubs.push(
      onSnapshot(
        workLogsQuery,
        (snap) => {
          const items = snap.docs.map((d) => d.data() as WorkLogRecord);
          items.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
          setWorkLogs(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'workLogs')
      )
    );

    // 5c. Project Roadmap Phases & Milestones
    const roadmapQuery = query(collection(db, 'roadmapItems'), where('teamId', '==', TEAM_ID), limit(100));
    unsubs.push(
      onSnapshot(
        roadmapQuery,
        (snap) => {
          const items = snap.docs.map((d) => d.data() as RoadmapItem);
          items.sort((a, b) => {
            const cmp = a.startDate.localeCompare(b.startDate);
            if (cmp !== 0) return cmp;
            return a.endDate.localeCompare(b.endDate);
          });
          setRoadmapItems(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'roadmapItems')
      )
    );

    // 6. Admin-only collections
    if (isAdmin) {
      const keysQuery = query(collection(db, 'apiKeys'), where('teamId', '==', TEAM_ID));
      unsubs.push(
        onSnapshot(
          keysQuery,
          (snap) => {
            const items = snap.docs.map((d) => d.data() as ApiKeyRecord);
            items.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
            setApiKeys(items);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'apiKeys')
        )
      );

      const hooksQuery = query(collection(db, 'webhooks'), where('teamId', '==', TEAM_ID));
      unsubs.push(
        onSnapshot(
          hooksQuery,
          (snap) => {
            const items = snap.docs.map((d) => d.data() as WebhookConfig);
            items.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
            setWebhooks(items);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'webhooks')
        )
      );

      const logsQuery = query(collection(db, 'webhookLogs'), where('teamId', '==', TEAM_ID), limit(40));
      unsubs.push(
        onSnapshot(
          logsQuery,
          (snap) => {
            const items = snap.docs.map((d) => d.data() as WebhookDeliveryLog);
            items.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
            setWebhookLogs(items);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'webhookLogs')
        )
      );
    } else {
      setApiKeys([]);
      setWebhooks([]);
      setWebhookLogs([]);
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, firebaseUser, memberProfile?.status, isAdmin, pushToast]);

  // All Chat Channels Listener (powers instant channel switching & global chat history search)
  useEffect(() => {
    if (!authReady || !firebaseUser || memberProfile?.status !== 'active') return;
    const channels: ChannelId[] = ['general', 'sprint-updates', 'design-assets', 'tech-ops'];
    const unsubs = channels.map((ch) => {
      const chatQuery = query(
        collection(db, 'channels', ch, 'messages'),
        where('channelId', '==', ch),
        limit(120)
      );
      return onSnapshot(
        chatQuery,
        (snap) => {
          const items = snap.docs.map((d) => d.data() as ChatMessage);
          items.sort((a, b) => (a.createdAt?.toMillis() || 0) - (b.createdAt?.toMillis() || 0));
          setChannelMessagesMap((prev) => ({ ...prev, [ch]: items }));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `channels/${ch}/messages`)
      );
    });
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, firebaseUser, memberProfile?.status]);

  const messages = useMemo(
    () => channelMessagesMap[activeChannel] || [],
    [channelMessagesMap, activeChannel]
  );

  const allMessages = useMemo(() => {
    const combined = [
      ...channelMessagesMap.general,
      ...channelMessagesMap['sprint-updates'],
      ...channelMessagesMap['design-assets'],
      ...channelMessagesMap['tech-ops'],
    ];
    combined.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
    return combined;
  }, [channelMessagesMap]);

  const navigateToSearchResult = useCallback(
    (target: { view: WorkspaceView; itemId: string; channelId?: ChannelId }) => {
      if (target.channelId) {
        setActiveChannel(target.channelId);
      }
      setActiveView(target.view);
      setNavigationFocus({ ...target, nonce: Date.now() });
    },
    []
  );

  const clearNavigationFocus = useCallback(() => {
    setNavigationFocus(null);
  }, []);

  // Sync workspace snapshot & API keys to Express REST API bridge
  useEffect(() => {
    if (!authReady || !firebaseUser || memberProfile?.status !== 'active') return;

    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch('/api/v1/internal/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(isAdmin
              ? {
                  apiKeys: apiKeys.map((k) => ({
                    id: k.id,
                    name: k.name,
                    keyPrefix: k.keyPrefix,
                    keyHash: k.keyHash,
                    scope: k.scope,
                    active: k.active,
                  })),
                }
              : {}),
            snapshot: {
              tasks: tasks.map((t) => ({
                id: t.id,
                title: t.title,
                status: t.status,
                priority: t.priority,
                progress: t.progress,
                category: t.category,
                assigneeName: t.assigneeName,
                dueDate: t.dueDate,
                hasBlocker: t.hasBlocker,
              })),
              events: events.map((e) => ({
                id: e.id,
                title: e.title,
                category: e.category,
                startAt: e.startAt,
                endAt: e.endAt,
                locationOrUrl: e.locationOrUrl,
              })),
              documents: documents.map((d) => ({
                id: d.id,
                title: d.title,
                category: d.category,
                fileType: d.fileType,
                storageMode: d.storageMode,
                uploaderName: d.uploaderName,
              })),
              members: members.map((m) => ({
                uid: m.uid,
                displayName: m.displayName,
                division: m.division,
                jobTitle: m.jobTitle,
                role: m.role,
                status: m.status,
              })),
            },
          }),
        });

        if (res.ok && isAdmin) {
          const data = (await res.json()) as {
            pendingInbound?: Array<{ id: string; type: string; payload: Record<string, unknown> }>;
          };
          if (Array.isArray(data.pendingInbound) && data.pendingInbound.length > 0) {
            const ackIds: string[] = [];
            for (const item of data.pendingInbound) {
              if (item.type === 'task') {
                const taskId = generateSafeId('task');
                await setDoc(doc(db, 'tasks', taskId), {
                  id: taskId,
                  teamId: TEAM_ID,
                  title: String(item.payload.title || 'API Task').slice(0, LIMITS.TITLE_MAX),
                  description: String(item.payload.description || '').slice(0, LIMITS.DESC_MAX),
                  status: 'todo',
                  priority: (['low', 'medium', 'high', 'urgent'].includes(String(item.payload.priority))
                    ? String(item.payload.priority)
                    : 'medium') as TaskPriority,
                  progress: 0,
                  category: (['Engineering', 'Design', 'Product', 'Marketing', 'Operations'].includes(String(item.payload.category))
                    ? String(item.payload.category)
                    : 'Engineering') as Division,
                  assigneeUid: firebaseUser.uid,
                  assigneeName: memberProfile?.displayName || 'Project Lead',
                  creatorUid: firebaseUser.uid,
                  dueDate: String(item.payload.dueDate || getLocalDateStr()),
                  latestReportSummary: `Created via REST API (${String(item.payload.sourceApiKey || 'External')})`,
                  hasBlocker: false,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
                ackIds.push(item.id);
              }
            }
            if (ackIds.length > 0) {
              await fetch('/api/v1/internal/sync', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ackInboundIds: ackIds }),
              });
            }
          }
        }
      } catch {
        // Non-blocking sync failure
      }
    }, 600);

    return () => window.clearTimeout(timer);
  }, [authReady, firebaseUser, memberProfile, isAdmin, apiKeys, tasks, events, documents, members]);

  const emitNotification = useCallback(
    async (input: {
      type: NotificationType;
      title: string;
      body: string;
      targetView: WorkspaceView;
      targetId: string;
      recipientUid?: string;
    }) => {
      if (!firebaseUser || !memberProfile) return;
      const notifId = generateSafeId('notif');
      try {
        await setDoc(doc(db, 'notifications', notifId), {
          id: notifId,
          teamId: TEAM_ID,
          recipientUid: input.recipientUid || 'all',
          actorUid: firebaseUser.uid,
          actorName: memberProfile.displayName.slice(0, LIMITS.NAME_MAX),
          type: input.type,
          title: input.title.slice(0, 160),
          body: input.body.slice(0, 400),
          targetView: input.targetView,
          targetId: input.targetId.slice(0, 128),
          readBy: [firebaseUser.uid],
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `notifications/${notifId}`);
      }
    },
    [firebaseUser, memberProfile]
  );

  const dispatchOutgoingWebhooks = useCallback(
    async (eventName: string, payload: Record<string, unknown>) => {
      if (!firebaseUser || webhooks.length === 0) return;
      const eligible = webhooks.filter((w) => w.active && (w.events.includes(eventName) || w.events.includes('*')));
      if (eligible.length === 0) return;

      try {
        const res = await fetch('/api/v1/webhooks/dispatch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            webhooks: eligible.map((w) => ({
              id: w.id,
              name: w.name,
              targetUrl: w.targetUrl,
              signingSecret: w.signingSecret,
              events: w.events,
              active: w.active,
            })),
            event: eventName,
            payload,
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          results?: Array<{
            webhookId: string;
            webhookName: string;
            targetUrl: string;
            event: string;
            statusCode: number;
            latencyMs: number;
            success: boolean;
            responseSnippet: string;
          }>;
        };
        if (Array.isArray(data.results)) {
          for (const r of data.results) {
            const logId = generateSafeId('wlog');
            await setDoc(doc(db, 'webhookLogs', logId), {
              id: logId,
              teamId: TEAM_ID,
              webhookId: r.webhookId,
              webhookName: r.webhookName.slice(0, 80),
              event: r.event.slice(0, 64),
              targetUrl: r.targetUrl.slice(0, 500),
              statusCode: r.statusCode,
              latencyMs: r.latencyMs,
              success: r.success,
              responseSnippet: r.responseSnippet.slice(0, 500),
              actorUid: firebaseUser.uid,
              createdAt: serverTimestamp(),
            });
          }
        }
      } catch {
        // Non-blocking webhook relay failure
      }
    },
    [firebaseUser, webhooks]
  );

  const signInWithGoogle = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const logout = async () => {
    await signOut(auth);
  };

  const registerMember = async (input: { displayName: string; division: Division; jobTitle: string }) => {
    if (!firebaseUser) return;
    const cleanName = input.displayName.trim().slice(0, LIMITS.NAME_MAX);
    const cleanTitle = input.jobTitle.trim().slice(0, LIMITS.TITLE_MAX);
    if (cleanName.length < 2 || cleanTitle.length < 2) return;

    const assignedRole: MemberRole = isBootstrappedAdmin ? 'admin' : 'member';
    try {
      await setDoc(doc(db, 'members', firebaseUser.uid), {
        uid: firebaseUser.uid,
        teamId: TEAM_ID,
        displayName: cleanName,
        photoURL: (firebaseUser.photoURL || '').slice(0, LIMITS.URL_MAX),
        division: input.division,
        jobTitle: cleanTitle.slice(0, LIMITS.NAME_MAX),
        role: assignedRole,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (firebaseUser.email) {
        const initialPrivate = {
          uid: firebaseUser.uid,
          email: firebaseUser.email,
          languagePref: language,
          themePref: theme,
          pushEnabled: pushPermission === 'granted',
          notificationPrefs: DEFAULT_NOTIFICATION_PREFS,
        };
        await setDoc(doc(db, 'userPrivate', firebaseUser.uid), {
          ...initialPrivate,
          lastLoginAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setPrivateInfo(initialPrivate);
      }

      const snap = await getDoc(doc(db, 'members', firebaseUser.uid));
      if (snap.exists()) {
        setMemberProfile(snap.data() as MemberProfile);
        setNeedsOnboarding(false);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `members/${firebaseUser.uid}`);
    }
  };

  const updateOwnProfile = async (input: { displayName: string; division: Division; jobTitle: string }) => {
    if (!firebaseUser) return;
    try {
      await updateDoc(doc(db, 'members', firebaseUser.uid), {
        displayName: input.displayName.trim().slice(0, LIMITS.NAME_MAX),
        division: input.division,
        jobTitle: input.jobTitle.trim().slice(0, LIMITS.NAME_MAX),
        updatedAt: serverTimestamp(),
      });
      pushToast(language === 'id' ? 'Profil diperbarui' : 'Profile updated', input.displayName, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `members/${firebaseUser.uid}`);
    }
  };

  const setLanguage = async (lang: LanguageCode) => {
    setLanguageState(lang);
    setPrivateInfo((prev) => (prev ? { ...prev, languagePref: lang } : prev));
    if (firebaseUser && memberProfile) {
      await updateDoc(doc(db, 'userPrivate', firebaseUser.uid), {
        languagePref: lang,
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
  };

  const toggleTheme = async () => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    setThemeState(next);
    setPrivateInfo((prev) => (prev ? { ...prev, themePref: next } : prev));
    if (firebaseUser && memberProfile) {
      await updateDoc(doc(db, 'userPrivate', firebaseUser.uid), {
        themePref: next,
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
  };

  const enablePushAlerts = async () => {
    const perm = await requestPushPermission();
    setPushPermission(perm);
    const enabled = perm === 'granted';
    setPrivateInfo((prev) => (prev ? { ...prev, pushEnabled: enabled } : prev));
    if (firebaseUser && memberProfile) {
      await updateDoc(doc(db, 'userPrivate', firebaseUser.uid), {
        pushEnabled: enabled,
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
    if (enabled) {
      void dispatchBrowserPush(
        'DOI Digitalmu',
        language === 'id'
          ? 'Notifikasi push real-time berhasil diaktifkan.'
          : 'Real-time push notifications enabled.'
      );
    }
  };

  const setPushMasterEnabled = async (enabled: boolean) => {
    let nextEnabled = enabled;
    if (enabled && pushPermission !== 'granted' && pushPermission !== 'unsupported') {
      const perm = await requestPushPermission();
      setPushPermission(perm);
      if (perm !== 'granted') {
        nextEnabled = false;
      }
    }
    setPrivateInfo((prev) => (prev ? { ...prev, pushEnabled: nextEnabled } : prev));
    if (firebaseUser && memberProfile) {
      try {
        await updateDoc(doc(db, 'userPrivate', firebaseUser.uid), {
          pushEnabled: nextEnabled,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `userPrivate/${firebaseUser.uid}`);
      }
    }
  };

  const updateNotificationPrefs = async (updates: Partial<NotificationEventPrefs>) => {
    const nextPrefs: NotificationEventPrefs = {
      ...notificationPrefs,
      ...updates,
    };
    setPrivateInfo((prev) => (prev ? { ...prev, notificationPrefs: nextPrefs } : prev));
    if (firebaseUser && memberProfile) {
      try {
        await updateDoc(doc(db, 'userPrivate', firebaseUser.uid), {
          notificationPrefs: nextPrefs,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `userPrivate/${firebaseUser.uid}`);
      }
    }
  };

  const resetNotificationPrefs = async () => {
    setPrivateInfo((prev) =>
      prev ? { ...prev, notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS } } : prev
    );
    if (firebaseUser && memberProfile) {
      try {
        await updateDoc(doc(db, 'userPrivate', firebaseUser.uid), {
          notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS },
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `userPrivate/${firebaseUser.uid}`);
      }
    }
  };

  const sendTestPushNotification = async (): Promise<boolean> => {
    const sent = await dispatchBrowserPush(
      `DOI Digitalmu · ${t.settings.testSentTitle}`,
      t.settings.testSentBody,
      `test-${Date.now()}`,
      { priority: 'high' }
    );
    pushToast(
      t.settings.testSentTitle,
      sent ? t.settings.testSentBody : t.settings.testBlockedBody,
      sent ? 'success' : 'info'
    );
    return sent;
  };

  const createTask = async (input: {
    title: string;
    description: string;
    priority: TaskPriority;
    category: Division;
    assigneeUid: string;
    dueDate: string;
  }) => {
    if (!firebaseUser || !memberProfile) return;
    const taskId = generateSafeId('task');
    const assignee = members.find((m) => m.uid === input.assigneeUid) || memberProfile;
    try {
      await setDoc(doc(db, 'tasks', taskId), {
        id: taskId,
        teamId: TEAM_ID,
        title: input.title.trim().slice(0, LIMITS.TITLE_MAX),
        description: input.description.trim().slice(0, LIMITS.DESC_MAX),
        status: 'todo',
        priority: input.priority,
        progress: 0,
        category: input.category,
        assigneeUid: assignee.uid,
        assigneeName: assignee.displayName.slice(0, LIMITS.NAME_MAX),
        creatorUid: firebaseUser.uid,
        dueDate: input.dueDate,
        latestReportSummary: '',
        hasBlocker: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await emitNotification({
        type: 'task',
        title: language === 'id' ? `Tugas Baru: ${input.title}` : `New Task: ${input.title}`,
        body:
          language === 'id'
            ? `${memberProfile.displayName} menugaskan ke ${assignee.displayName}`
            : `${memberProfile.displayName} assigned to ${assignee.displayName}`,
        targetView: 'tasks',
        targetId: taskId,
      });
      void dispatchOutgoingWebhooks('task.created', {
        taskId,
        title: input.title,
        assignee: assignee.displayName,
        priority: input.priority,
      });
      pushToast(
        language === 'id' ? 'Tugas dibuat' : 'Task created',
        input.title.trim(),
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `tasks/${taskId}`);
    }
  };

  const updateTaskMeta = async (
    taskId: string,
    updates: Partial<
      Pick<
        ProjectTask,
        | 'title'
        | 'description'
        | 'status'
        | 'priority'
        | 'progress'
        | 'category'
        | 'assigneeUid'
        | 'assigneeName'
        | 'dueDate'
        | 'hasBlocker'
      >
    >
  ) => {
    if (!firebaseUser || !memberProfile) return;
    const existingTask = tasks.find((item) => item.id === taskId);
    try {
      await updateDoc(doc(db, 'tasks', taskId), {
        ...updates,
        updatedAt: serverTimestamp(),
      });
      if (
        updates.assigneeUid &&
        existingTask &&
        updates.assigneeUid !== existingTask.assigneeUid &&
        updates.assigneeUid !== firebaseUser.uid
      ) {
        const assigneeName = updates.assigneeName || existingTask.assigneeName;
        await emitNotification({
          recipientUid: updates.assigneeUid,
          type: 'task',
          title:
            language === 'id'
              ? `Tugas Dialihkan: ${existingTask.title}`
              : `Task Assigned: ${existingTask.title}`,
          body:
            language === 'id'
              ? `${memberProfile.displayName} menugaskan ke ${assigneeName}`
              : `${memberProfile.displayName} assigned this task to ${assigneeName}`,
          targetView: 'tasks',
          targetId: taskId,
        });
      }
      void dispatchOutgoingWebhooks('task.updated', { taskId, ...updates });
      const existingTaskTitle = existingTask?.title;
      pushToast(
        language === 'id' ? 'Tugas diperbarui' : 'Task updated',
        updates.title || existingTaskTitle || taskId,
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tasks/${taskId}`);
    }
  };

  const deleteTask = async (taskId: string) => {
    try {
      await deleteDoc(doc(db, 'tasks', taskId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `tasks/${taskId}`);
    }
  };

  const subscribeTaskReports = useCallback(
    (taskId: string) => {
      if (!firebaseUser) return () => undefined;
      const q = query(
        collection(db, 'tasks', taskId, 'reports'),
        where('taskId', '==', taskId),
        limit(30)
      );
      return onSnapshot(
        q,
        (snap) => {
          const items = snap.docs.map((d) => d.data() as TaskReport);
          items.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
          setTaskReports((prev) => ({
            ...prev,
            [taskId]: items,
          }));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `tasks/${taskId}/reports`)
      );
    },
    [firebaseUser]
  );

  const submitTaskReport = async (input: {
    task: ProjectTask;
    progressPercent: number;
    statusSnapshot: TaskStatus;
    summary: string;
    blocker: string;
  }) => {
    if (!firebaseUser || !memberProfile) return;
    const reportId = generateSafeId('rep');
    const cleanSummary = input.summary.trim().slice(0, LIMITS.SUMMARY_MAX);
    const cleanBlocker = input.blocker.trim().slice(0, LIMITS.BLOCKER_MAX);
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'tasks', input.task.id, 'reports', reportId), {
        id: reportId,
        taskId: input.task.id,
        teamId: TEAM_ID,
        authorUid: firebaseUser.uid,
        authorName: memberProfile.displayName.slice(0, LIMITS.NAME_MAX),
        progressPercent: input.progressPercent,
        statusSnapshot: input.statusSnapshot,
        summary: cleanSummary,
        blocker: cleanBlocker,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'tasks', input.task.id), {
        progress: input.progressPercent,
        status: input.statusSnapshot,
        latestReportSummary: cleanSummary.slice(0, LIMITS.SHORT_SUMMARY_MAX),
        hasBlocker: cleanBlocker.length > 0,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      await emitNotification({
        type: 'report',
        title:
          language === 'id'
            ? `Laporan Progres (${input.progressPercent}%): ${input.task.title}`
            : `Progress Report (${input.progressPercent}%): ${input.task.title}`,
        body: `${memberProfile.displayName}: ${cleanSummary.slice(0, 120)}`,
        targetView: 'tasks',
        targetId: input.task.id,
      });
      void dispatchOutgoingWebhooks('report.submitted', {
        taskId: input.task.id,
        taskTitle: input.task.title,
        author: memberProfile.displayName,
        progressPercent: input.progressPercent,
        status: input.statusSnapshot,
        hasBlocker: cleanBlocker.length > 0,
      });
      pushToast(
        language === 'id' ? 'Laporan progres dikirim' : 'Progress report submitted',
        `${input.task.title} · ${input.progressPercent}%`,
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `tasks/${input.task.id}/reports/${reportId}`);
    }
  };

  const submitWorkLog = async (input: {
    durationSeconds: number;
    transcript: string;
    overallSummary: string;
    entries: Array<{
      task: ProjectTask;
      noteSummary: string;
      blocker: string;
      nextStatus: TaskStatus;
      nextProgress: number;
    }>;
  }): Promise<string | null> => {
    if (!firebaseUser || !memberProfile) return null;
    const validEntries = input.entries
      .filter((e) => e.task && e.noteSummary.trim().length >= 2)
      .slice(0, 10);
    if (validEntries.length === 0) return null;

    const logId = generateSafeId('wlog');
    const cleanTranscript = input.transcript.trim().slice(0, LIMITS.TRANSCRIPT_MAX) || validEntries[0].noteSummary.trim();
    const cleanOverallSummary =
      input.overallSummary.trim().slice(0, LIMITS.WORKLOG_SUMMARY_MAX) ||
      validEntries[0].noteSummary.trim().slice(0, LIMITS.WORKLOG_SUMMARY_MAX);
    const cleanDuration = Math.max(0, Math.min(3600, Math.round(input.durationSeconds)));

    const linkedTaskIds: string[] = [];
    const linkedTaskTitles: string[] = [];
    validEntries.forEach((entry) => {
      if (!linkedTaskIds.includes(entry.task.id)) {
        linkedTaskIds.push(entry.task.id);
        linkedTaskTitles.push(entry.task.title.slice(0, LIMITS.TITLE_MAX));
      }
    });

    try {
      const batch = writeBatch(db);

      validEntries.forEach((entry) => {
        const reportId = generateSafeId('rep');
        const cleanNote = `[Work Log] ${entry.noteSummary.trim()}`.slice(0, LIMITS.SUMMARY_MAX);
        const cleanBlocker = entry.blocker.trim().slice(0, LIMITS.BLOCKER_MAX);
        const canUpdateParentTask =
          (isAdmin || entry.task.creatorUid === firebaseUser.uid || entry.task.assigneeUid === firebaseUser.uid) &&
          (entry.task.status !== 'completed' || isAdmin);
        const nextStatus = canUpdateParentTask ? entry.nextStatus : entry.task.status;
        const nextProgress = canUpdateParentTask
          ? nextStatus === 'completed'
            ? 100
            : Math.max(0, Math.min(100, Math.round(entry.nextProgress)))
          : entry.task.progress;

        batch.set(doc(db, 'tasks', entry.task.id, 'reports', reportId), {
          id: reportId,
          taskId: entry.task.id,
          teamId: TEAM_ID,
          authorUid: firebaseUser.uid,
          authorName: memberProfile.displayName.slice(0, LIMITS.NAME_MAX),
          progressPercent: nextProgress,
          statusSnapshot: nextStatus,
          summary: cleanNote,
          blocker: cleanBlocker,
          createdAt: serverTimestamp(),
        });

        if (canUpdateParentTask) {
          batch.update(doc(db, 'tasks', entry.task.id), {
            progress: nextProgress,
            status: nextStatus,
            latestReportSummary: cleanNote.slice(0, LIMITS.SHORT_SUMMARY_MAX),
            hasBlocker: cleanBlocker.length > 0,
            updatedAt: serverTimestamp(),
          });
        }
      });

      batch.set(doc(db, 'workLogs', logId), {
        id: logId,
        teamId: TEAM_ID,
        authorUid: firebaseUser.uid,
        authorName: memberProfile.displayName.slice(0, LIMITS.NAME_MAX),
        durationSeconds: cleanDuration,
        transcript: cleanTranscript,
        overallSummary: cleanOverallSummary,
        linkedTaskIds,
        linkedTaskTitles,
        createdAt: serverTimestamp(),
      });

      await batch.commit();

      await emitNotification({
        type: 'report',
        title:
          language === 'id'
            ? `Work Log Stand-Up (${linkedTaskIds.length} tugas): ${memberProfile.displayName}`
            : `Stand-Up Work Log (${linkedTaskIds.length} task${linkedTaskIds.length > 1 ? 's' : ''}): ${memberProfile.displayName}`,
        body: cleanOverallSummary.slice(0, 140),
        targetView: 'tasks',
        targetId: linkedTaskIds[0],
      });

      void dispatchOutgoingWebhooks('work_log.logged', {
        logId,
        author: memberProfile.displayName,
        durationSeconds: cleanDuration,
        overallSummary: cleanOverallSummary,
        linkedTaskIds,
      });

      pushToast(
        language === 'id' ? 'Work Log tersimpan' : 'Work Log saved',
        linkedTaskTitles.join(', ').slice(0, 120),
        'success'
      );

      return logId;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workLogs/${logId}`);
      return null;
    }
  };

  const deleteWorkLog = async (logId: string) => {
    try {
      await deleteDoc(doc(db, 'workLogs', logId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `workLogs/${logId}`);
    }
  };

  const createEvent = async (input: {
    title: string;
    description: string;
    startAt: string;
    endAt: string;
    locationOrUrl: string;
    category: EventCategory;
  }) => {
    if (!firebaseUser || !memberProfile) return;
    const eventId = generateSafeId('evt');
    try {
      await setDoc(doc(db, 'events', eventId), {
        id: eventId,
        teamId: TEAM_ID,
        title: input.title.trim().slice(0, LIMITS.TITLE_MAX),
        description: input.description.trim().slice(0, 1500),
        startAt: input.startAt,
        endAt: input.endAt,
        locationOrUrl: input.locationOrUrl.trim().slice(0, 300),
        category: input.category,
        creatorUid: firebaseUser.uid,
        creatorName: memberProfile.displayName.slice(0, LIMITS.NAME_MAX),
        rsvps: { [firebaseUser.uid]: 'going' },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await emitNotification({
        type: 'event',
        title: language === 'id' ? `Event Baru: ${input.title}` : `New Event: ${input.title}`,
        body: `${input.startAt.replace('T', ' ')} · ${input.locationOrUrl}`,
        targetView: 'events',
        targetId: eventId,
      });
      void dispatchOutgoingWebhooks('event.created', {
        eventId,
        title: input.title,
        startAt: input.startAt,
        category: input.category,
      });
      pushToast(
        language === 'id' ? 'Event dijadwalkan' : 'Event scheduled',
        input.title.trim(),
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `events/${eventId}`);
    }
  };

  const updateEvent = async (
    eventId: string,
    updates: {
      title: string;
      description: string;
      startAt: string;
      endAt: string;
      locationOrUrl: string;
      category: EventCategory;
    }
  ) => {
    if (!firebaseUser) return;
    try {
      await updateDoc(doc(db, 'events', eventId), {
        title: updates.title.trim().slice(0, LIMITS.TITLE_MAX),
        description: updates.description.trim().slice(0, 1500),
        startAt: updates.startAt,
        endAt: updates.endAt,
        locationOrUrl: updates.locationOrUrl.trim().slice(0, 300),
        category: updates.category,
        updatedAt: serverTimestamp(),
      });
      pushToast(
        language === 'id' ? 'Event diperbarui' : 'Event updated',
        updates.title.trim(),
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `events/${eventId}`);
    }
  };

  const updateEventRsvp = async (event: TeamEvent, rsvp: RsvpStatus) => {
    if (!firebaseUser) return;
    try {
      await updateDoc(doc(db, 'events', event.id), {
        [`rsvps.${firebaseUser.uid}`]: rsvp,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `events/${event.id}`);
    }
  };

  const deleteEvent = async (eventId: string) => {
    try {
      await deleteDoc(doc(db, 'events', eventId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `events/${eventId}`);
    }
  };

  const createRoadmapItem = async (input: {
    title: string;
    description: string;
    itemType: RoadmapItemType;
    division: Division;
    startDate: string;
    endDate: string;
    progress: number;
    status: RoadmapStatus;
    ownerUid: string;
  }) => {
    if (!firebaseUser || !memberProfile) return;
    const itemId = generateSafeId('rm');
    const cleanStart = input.startDate.trim().slice(0, 20) || getLocalDateStr();
    const rawEnd = input.endDate.trim().slice(0, 20) || cleanStart;
    const cleanEnd = input.itemType === 'milestone' ? cleanStart : rawEnd < cleanStart ? cleanStart : rawEnd;
    const owner = members.find((m) => m.uid === input.ownerUid) || memberProfile;
    const cleanProgress =
      input.status === 'completed' ? 100 : Math.max(0, Math.min(100, Math.round(input.progress)));
    try {
      await setDoc(doc(db, 'roadmapItems', itemId), {
        id: itemId,
        teamId: TEAM_ID,
        title: input.title.trim().slice(0, LIMITS.TITLE_MAX),
        description: input.description.trim().slice(0, 1000),
        itemType: input.itemType,
        division: input.division,
        startDate: cleanStart,
        endDate: cleanEnd,
        progress: cleanProgress,
        status: input.status,
        ownerUid: owner.uid,
        ownerName: owner.displayName.slice(0, LIMITS.NAME_MAX),
        creatorUid: firebaseUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      pushToast(
        language === 'id' ? 'Roadmap ditambahkan' : 'Roadmap item added',
        input.title.trim(),
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `roadmapItems/${itemId}`);
    }
  };

  const updateRoadmapItem = async (
    item: RoadmapItem,
    updates: Partial<{
      title: string;
      description: string;
      itemType: RoadmapItemType;
      division: Division;
      startDate: string;
      endDate: string;
      progress: number;
      status: RoadmapStatus;
      ownerUid: string;
    }>
  ) => {
    if (!firebaseUser || !memberProfile) return;
    const canFullEdit = isAdmin || item.creatorUid === firebaseUser.uid;
    const nextStatus = updates.status ?? item.status;
    const nextProgress =
      updates.progress !== undefined
        ? nextStatus === 'completed'
          ? 100
          : Math.max(0, Math.min(100, Math.round(updates.progress)))
        : nextStatus === 'completed'
        ? 100
        : item.progress;

    const payload: Record<string, unknown> = {
      progress: nextProgress,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    };

    if (canFullEdit) {
      const nextType = updates.itemType ?? item.itemType;
      const nextStart = (updates.startDate ?? item.startDate).trim().slice(0, 20) || item.startDate;
      const candidateEnd = (updates.endDate ?? item.endDate).trim().slice(0, 20) || nextStart;
      const nextEnd = nextType === 'milestone' ? nextStart : candidateEnd < nextStart ? nextStart : candidateEnd;
      payload.title = (updates.title ?? item.title).trim().slice(0, LIMITS.TITLE_MAX);
      payload.description = (updates.description ?? item.description).trim().slice(0, 1000);
      payload.itemType = nextType;
      payload.division = updates.division ?? item.division;
      payload.startDate = nextStart;
      payload.endDate = nextEnd;
      if (updates.ownerUid) {
        const owner = members.find((m) => m.uid === updates.ownerUid);
        if (owner) {
          payload.ownerUid = owner.uid;
          payload.ownerName = owner.displayName.slice(0, LIMITS.NAME_MAX);
        }
      }
    }

    try {
      await updateDoc(doc(db, 'roadmapItems', item.id), payload);
      pushToast(
        language === 'id' ? 'Roadmap diperbarui' : 'Roadmap item updated',
        (typeof payload.title === 'string' ? payload.title : item.title).trim(),
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `roadmapItems/${item.id}`);
    }
  };

  const deleteRoadmapItem = async (itemId: string) => {
    try {
      await deleteDoc(doc(db, 'roadmapItems', itemId));
      pushToast(
        language === 'id' ? 'Item roadmap dihapus' : 'Roadmap item removed',
        '',
        'info'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `roadmapItems/${itemId}`);
    }
  };

  const subscribeEventMeetingNotes = useCallback(
    (eventId: string) => {
      if (!firebaseUser || !eventId) return () => undefined;
      const q = query(
        collection(db, 'events', eventId, 'meetingNotes'),
        where('eventId', '==', eventId),
        limit(25)
      );
      return onSnapshot(
        q,
        (snap) => {
          const items = snap.docs.map((d) => d.data() as MeetingNoteRecord);
          items.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
          setEventMeetingNotes((prev) => ({
            ...prev,
            [eventId]: items,
          }));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `events/${eventId}/meetingNotes`)
      );
    },
    [firebaseUser]
  );

  const sanitizeNoteBullets = (items: string[]) =>
    items
      .map((item) => item.trim().slice(0, 400))
      .filter((item) => item.length > 0)
      .slice(0, 15);

  const saveEventMeetingNote = async (input: {
    event: TeamEvent;
    durationSeconds: number;
    transcript: string;
    summaryOverview: string;
    actionItems: string[];
    decisionsMade: string[];
    keyDiscussions: string[];
  }): Promise<string | null> => {
    if (!firebaseUser || !memberProfile) return null;
    const noteId = generateSafeId('mnote');
    const cleanTranscript = input.transcript.trim().slice(0, 8000) || input.event.title;
    const cleanOverview = input.summaryOverview.trim().slice(0, 800);
    const actionItems = sanitizeNoteBullets(input.actionItems);
    const decisionsMade = sanitizeNoteBullets(input.decisionsMade);
    const keyDiscussions = sanitizeNoteBullets(input.keyDiscussions);
    const cleanDuration = Math.max(0, Math.min(7200, Math.round(input.durationSeconds)));

    try {
      await setDoc(doc(db, 'events', input.event.id, 'meetingNotes', noteId), {
        id: noteId,
        eventId: input.event.id,
        teamId: TEAM_ID,
        authorUid: firebaseUser.uid,
        authorName: memberProfile.displayName.slice(0, LIMITS.NAME_MAX),
        durationSeconds: cleanDuration,
        transcript: cleanTranscript,
        summaryOverview: cleanOverview,
        actionItems,
        decisionsMade,
        keyDiscussions,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await emitNotification({
        type: 'event',
        title:
          language === 'id'
            ? `Catatan Rapat: ${input.event.title}`
            : `Meeting Notes: ${input.event.title}`,
        body: `${memberProfile.displayName} · ${actionItems.length} action items, ${decisionsMade.length} decisions`,
        targetView: 'events',
        targetId: input.event.id,
      });

      pushToast(
        language === 'id' ? 'Catatan rapat disimpan' : 'Meeting notes saved',
        input.event.title,
        'success'
      );
      return noteId;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `events/${input.event.id}/meetingNotes/${noteId}`);
    }
  };

  const updateEventMeetingNote = async (input: {
    eventId: string;
    noteId: string;
    transcript: string;
    summaryOverview: string;
    actionItems: string[];
    decisionsMade: string[];
    keyDiscussions: string[];
  }) => {
    if (!firebaseUser || !memberProfile) return;
    try {
      await updateDoc(doc(db, 'events', input.eventId, 'meetingNotes', input.noteId), {
        transcript: input.transcript.trim().slice(0, 8000) || '-',
        summaryOverview: input.summaryOverview.trim().slice(0, 800),
        actionItems: sanitizeNoteBullets(input.actionItems),
        decisionsMade: sanitizeNoteBullets(input.decisionsMade),
        keyDiscussions: sanitizeNoteBullets(input.keyDiscussions),
        updatedAt: serverTimestamp(),
      });
      pushToast(
        language === 'id' ? 'Catatan rapat diperbarui' : 'Meeting notes updated',
        '',
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `events/${input.eventId}/meetingNotes/${input.noteId}`);
    }
  };

  const deleteEventMeetingNote = async (eventId: string, noteId: string) => {
    try {
      await deleteDoc(doc(db, 'events', eventId, 'meetingNotes', noteId));
      pushToast(
        language === 'id' ? 'Catatan rapat dihapus' : 'Meeting notes removed',
        '',
        'info'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `events/${eventId}/meetingNotes/${noteId}`);
    }
  };

  const createDocument = async (input: {
    title: string;
    description: string;
    category: DocCategory;
    fileType: string;
    fileSizeBytes: number;
    storageMode: 'link' | 'inline';
    urlOrData: string;
    tags: string[];
  }) => {
    if (!firebaseUser || !memberProfile) return;
    const docId = generateSafeId('doc');
    const cleanTags = input.tags
      .map((t) => t.trim().slice(0, 32))
      .filter(Boolean)
      .slice(0, LIMITS.MAX_TAGS);
    try {
      await setDoc(doc(db, 'documents', docId), {
        id: docId,
        teamId: TEAM_ID,
        title: input.title.trim().slice(0, LIMITS.TITLE_MAX),
        description: input.description.trim().slice(0, 1000),
        category: input.category,
        fileType: input.fileType.slice(0, 80),
        fileSizeBytes: input.fileSizeBytes,
        storageMode: input.storageMode,
        urlOrData: input.urlOrData,
        tags: cleanTags,
        uploaderUid: firebaseUser.uid,
        uploaderName: memberProfile.displayName.slice(0, LIMITS.NAME_MAX),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await emitNotification({
        type: 'document',
        title: language === 'id' ? `Dokumen Baru: ${input.title}` : `New Document: ${input.title}`,
        body: `${input.category} · ${memberProfile.displayName}`,
        targetView: 'documents',
        targetId: docId,
      });
      void dispatchOutgoingWebhooks('document.uploaded', {
        docId,
        title: input.title,
        category: input.category,
        uploader: memberProfile.displayName,
      });
      pushToast(
        language === 'id' ? 'Dokumen disimpan' : 'Document saved',
        input.title.trim(),
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `documents/${docId}`);
    }
  };

  const updateDocument = async (
    docId: string,
    updates: {
      title: string;
      description: string;
      category: DocCategory;
      fileType: string;
      fileSizeBytes: number;
      storageMode: 'link' | 'inline';
      urlOrData: string;
      tags: string[];
    }
  ) => {
    if (!firebaseUser || !memberProfile) return;
    const cleanTags = updates.tags
      .map((t) => t.trim().slice(0, 32))
      .filter(Boolean)
      .slice(0, LIMITS.MAX_TAGS);
    try {
      await updateDoc(doc(db, 'documents', docId), {
        title: updates.title.trim().slice(0, LIMITS.TITLE_MAX),
        description: updates.description.trim().slice(0, 1000),
        category: updates.category,
        fileType: updates.fileType.slice(0, 80),
        fileSizeBytes: updates.fileSizeBytes,
        storageMode: updates.storageMode,
        urlOrData: updates.urlOrData,
        tags: cleanTags,
        updatedAt: serverTimestamp(),
      });
      pushToast(
        language === 'id' ? 'Dokumen diperbarui' : 'Document updated',
        updates.title.trim(),
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `documents/${docId}`);
    }
  };

  const deleteDocument = async (docId: string) => {
    try {
      await deleteDoc(doc(db, 'documents', docId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `documents/${docId}`);
    }
  };

  const sendChatMessage = async (input: {
    text: string;
    attachmentType: 'none' | 'task' | 'document';
    attachmentId: string;
    attachmentTitle: string;
  }) => {
    if (!firebaseUser || !memberProfile) return;
    const messageId = generateSafeId('msg');
    const cleanText = input.text.trim().slice(0, LIMITS.DESC_MAX);
    if (!cleanText) return;
    try {
      await setDoc(doc(db, 'channels', activeChannel, 'messages', messageId), {
        id: messageId,
        channelId: activeChannel,
        teamId: TEAM_ID,
        senderUid: firebaseUser.uid,
        senderName: memberProfile.displayName.slice(0, LIMITS.NAME_MAX),
        senderPhoto: (memberProfile.photoURL || '').slice(0, LIMITS.URL_MAX),
        text: cleanText,
        attachmentType: input.attachmentType,
        attachmentId: input.attachmentId.slice(0, 128),
        attachmentTitle: input.attachmentTitle.slice(0, 140),
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `channels/${activeChannel}/messages/${messageId}`);
    }
  };

  const deleteChatMessage = async (channelId: ChannelId, messageId: string) => {
    try {
      await deleteDoc(doc(db, 'channels', channelId, 'messages', messageId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `channels/${channelId}/messages/${messageId}`);
    }
  };

  const markNotificationRead = async (notif: TeamNotification) => {
    if (!firebaseUser || notif.readBy.includes(firebaseUser.uid)) return;
    try {
      await updateDoc(doc(db, 'notifications', notif.id), {
        readBy: arrayUnion(firebaseUser.uid),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notifications/${notif.id}`);
    }
  };

  const markAllNotificationsRead = async () => {
    if (!firebaseUser) return;
    const unread = notifications.filter((n) => !n.readBy.includes(firebaseUser.uid));
    if (unread.length === 0) return;
    try {
      const batch = writeBatch(db);
      unread.slice(0, 450).forEach((n) => {
        batch.update(doc(db, 'notifications', n.id), {
          readBy: arrayUnion(firebaseUser.uid),
        });
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'notifications');
    }
  };

  const updateMemberGovernance = async (uid: string, updates: { role?: MemberRole; status?: MemberStatus }) => {
    if (!isAdmin || !firebaseUser) return;
    if (uid === firebaseUser.uid) {
      throw new Error('Anda tidak dapat mengubah peran atau status akun Anda sendiri.');
    }
    try {
      if (updates.role) {
        const adminRef = doc(db, 'admins', uid);
        const adminSnap = await getDoc(adminRef);
        const batch = writeBatch(db);
        batch.update(doc(db, 'members', uid), {
          ...updates,
          updatedAt: serverTimestamp(),
        });

        if (updates.role === 'admin' && !adminSnap.exists()) {
          let targetEmail = 'member@doi-digitalmu.local';
          try {
            const privSnap = await getDoc(doc(db, 'userPrivate', uid));
            const privEmail = privSnap.exists() ? (privSnap.data() as Partial<UserPrivateInfo>).email : undefined;
            if (typeof privEmail === 'string' && privEmail.trim().length >= 3) {
              targetEmail = privEmail.trim().slice(0, 160);
            }
          } catch {
            // Keep valid fallback email if private record is unreadable
          }
          batch.set(adminRef, {
            uid,
            email: targetEmail,
            grantedBy: firebaseUser.uid,
            createdAt: serverTimestamp(),
          });
        } else if (updates.role === 'member' && adminSnap.exists()) {
          batch.delete(adminRef);
        }

        await batch.commit();
      } else {
        await updateDoc(doc(db, 'members', uid), {
          ...updates,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `members/${uid}`);
    }
  };

  const createApiKey = async (input: { name: string; scope: 'read' | 'read_write' }): Promise<string> => {
    if (!firebaseUser || !isAdmin) throw new Error('Admin access required.');
    const keyId = generateSafeId('key');
    const randomPart = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').slice(0, 8);
    const rawKey = `doi_live_${randomPart}`;
    const keyPrefix = rawKey.slice(0, 14);
    const keyHash = await sha256Hex(rawKey);
    try {
      await setDoc(doc(db, 'apiKeys', keyId), {
        id: keyId,
        teamId: TEAM_ID,
        name: input.name.trim().slice(0, LIMITS.NAME_MAX),
        keyPrefix,
        keyHash,
        scope: input.scope,
        active: true,
        creatorUid: firebaseUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return rawKey;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `apiKeys/${keyId}`);
    }
  };

  const toggleApiKey = async (key: ApiKeyRecord) => {
    if (!isAdmin) return;
    try {
      await updateDoc(doc(db, 'apiKeys', key.id), {
        active: !key.active,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `apiKeys/${key.id}`);
    }
  };

  const deleteApiKey = async (keyId: string) => {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'apiKeys', keyId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `apiKeys/${keyId}`);
    }
  };

  const createWebhook = async (input: { name: string; targetUrl: string; events: string[] }) => {
    if (!firebaseUser || !isAdmin) return;
    const webhookId = generateSafeId('wh');
    const signingSecret = `whsec_${crypto.randomUUID().replace(/-/g, '')}`;
    try {
      await setDoc(doc(db, 'webhooks', webhookId), {
        id: webhookId,
        teamId: TEAM_ID,
        name: input.name.trim().slice(0, LIMITS.NAME_MAX),
        targetUrl: input.targetUrl.trim().slice(0, LIMITS.URL_MAX),
        events: input.events.slice(0, 10),
        secretPreview: `${signingSecret.slice(0, 12)}...`,
        signingSecret,
        active: true,
        creatorUid: firebaseUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `webhooks/${webhookId}`);
    }
  };

  const toggleWebhook = async (hook: WebhookConfig) => {
    if (!isAdmin) return;
    try {
      await updateDoc(doc(db, 'webhooks', hook.id), {
        active: !hook.active,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `webhooks/${hook.id}`);
    }
  };

  const deleteWebhook = async (hookId: string) => {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'webhooks', hookId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `webhooks/${hookId}`);
    }
  };

  const testWebhookDispatch = async (hook: WebhookConfig) => {
    if (!firebaseUser || !isAdmin) return;
    const res = await fetch('/api/v1/webhooks/dispatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        webhooks: [
          {
            id: hook.id,
            name: hook.name,
            targetUrl: hook.targetUrl,
            signingSecret: hook.signingSecret,
            events: ['*'],
            active: true,
          },
        ],
        event: 'webhook.test',
        payload: {
          triggeredBy: memberProfile?.displayName || firebaseUser.email,
          message: 'DOI Digitalmu Webhook Connectivity Test',
        },
      }),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        results?: Array<{
          webhookId: string;
          webhookName: string;
          targetUrl: string;
          event: string;
          statusCode: number;
          latencyMs: number;
          success: boolean;
          responseSnippet: string;
        }>;
      };
      const first = data.results?.[0];
      if (first) {
        const logId = generateSafeId('wlog');
        await setDoc(doc(db, 'webhookLogs', logId), {
          id: logId,
          teamId: TEAM_ID,
          webhookId: first.webhookId,
          webhookName: first.webhookName.slice(0, 80),
          event: first.event.slice(0, 64),
          targetUrl: first.targetUrl.slice(0, 500),
          statusCode: first.statusCode,
          latencyMs: first.latencyMs,
          success: first.success,
          responseSnippet: first.responseSnippet.slice(0, 500),
          actorUid: firebaseUser.uid,
          createdAt: serverTimestamp(),
        });
        pushToast(
          first.success ? 'Webhook Delivered' : 'Webhook Failed',
          `HTTP ${first.statusCode} · ${first.latencyMs}ms`,
          first.success ? 'success' : 'error'
        );
      }
    }
  };

  const t = useMemo(() => getTranslations(language), [language]);

  const value: PortalContextValue = {
    authReady,
    firebaseUser,
    memberProfile,
    privateInfo,
    isAdmin,
    needsOnboarding,
    authBusy,
    authError,
    language,
    t,
    theme,
    pushPermission,
    pushMasterEnabled,
    notificationPrefs,
    activeView,
    setActiveView,
    activeChannel,
    setActiveChannel,
    members,
    tasks,
    taskReports,
    events,
    documents,
    messages,
    allMessages,
    notifications,
    navigationFocus,
    navigateToSearchResult,
    clearNavigationFocus,
    apiKeys,
    webhooks,
    webhookLogs,
    toasts,
    pushToast,
    dismissToast,
    signInWithGoogle,
    logout,
    registerMember,
    updateOwnProfile,
    setLanguage,
    toggleTheme,
    enablePushAlerts,
    setPushMasterEnabled,
    updateNotificationPrefs,
    resetNotificationPrefs,
    sendTestPushNotification,
    createTask,
    updateTaskMeta,
    deleteTask,
    subscribeTaskReports,
    submitTaskReport,
    workLogs,
    submitWorkLog,
    deleteWorkLog,
    createEvent,
    updateEvent,
    updateEventRsvp,
    deleteEvent,
    eventMeetingNotes,
    subscribeEventMeetingNotes,
    saveEventMeetingNote,
    updateEventMeetingNote,
    deleteEventMeetingNote,
    roadmapItems,
    createRoadmapItem,
    updateRoadmapItem,
    deleteRoadmapItem,
    createDocument,
    updateDocument,
    deleteDocument,
    sendChatMessage,
    deleteChatMessage,
    markNotificationRead,
    markAllNotificationsRead,
    updateMemberGovernance,
    createApiKey,
    toggleApiKey,
    deleteApiKey,
    createWebhook,
    toggleWebhook,
    deleteWebhook,
    testWebhookDispatch,
  };

  return <PortalContext.Provider value={value}>{children}</PortalContext.Provider>;
};

export function usePortal(): PortalContextValue {
  const ctx = useContext(PortalContext);
  if (!ctx) throw new Error('usePortal must be used inside PortalProvider');
  return ctx;
}
