export type PushPermissionState = NotificationPermission | 'unsupported';

export function getPushPermissionState(): PushPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestPushPermission(): Promise<PushPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export interface PushAlertOptions {
  requireInteraction?: boolean;
  priority?: 'normal' | 'high';
}

export async function dispatchBrowserPush(
  title: string,
  body: string,
  tag?: string,
  options?: PushAlertOptions
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const isHighPriority = options?.priority === 'high' || Boolean(options?.requireInteraction);
  const notifOptions: NotificationOptions = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: tag || `doi-${Date.now()}`,
    requireInteraction: isHighPriority,
    silent: false,
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, notifOptions);
        return true;
      }
    }
    new Notification(title, notifOptions);
    return true;
  } catch {
    // Browser Notification context blocked in restricted iframe; in-app alert remains active
    return false;
  }
}
