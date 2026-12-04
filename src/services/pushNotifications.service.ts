import { supabase } from '../lib/supabase';

declare global {
  interface Window {
    AndroidBridge?: {
      getFcmToken?: () => string | null;
      requestNotificationPermission?: () => void;
      getNotificationPermissionStatus?: () => 'granted' | 'denied' | 'prompt';
      consumePendingNotificationRoute?: () => string | null;
      setActiveConversationId?: (conversationId: string) => void;
      shareImages?: (dataUrlsJson: string, title?: string) => boolean;
      saveImageToDevice?: (dataUrl: string, fileName?: string) => boolean;
    };
    __onAndroidFcmToken?: (token: string) => void;
    __onAndroidNotificationTap?: (route: string) => void;
  }
}

export type PushRegistrationStatus =
  | 'registered_android_fcm'
  | 'registered_web_push'
  | 'permission_granted_browser'
  | 'permission_denied'
  | 'unsupported'
  | 'awaiting_native_bridge';

const PENDING_ROUTE_KEY = 'studyspace_pending_tc_route';

export function sanitizeTaskConnectRoute(rawRoute: string | null | undefined): string | null {
  if (!rawRoute || typeof rawRoute !== 'string') return null;
  const trimmed = rawRoute.trim();
  if (!trimmed.startsWith('/task-connect')) return null;
  return trimmed;
}

export const pushNotificationsService = {
  isAndroidNativeWrapper(): boolean {
    return typeof window !== 'undefined' && Boolean(window.AndroidBridge?.getFcmToken);
  },

  savePendingDeepLink(route: string | null | undefined): void {
    const safe = sanitizeTaskConnectRoute(route);
    if (!safe) return;
    try {
      window.sessionStorage.setItem(PENDING_ROUTE_KEY, safe);
    } catch {
      // Ignore storage error
    }
  },

  consumePendingDeepLink(): string | null {
    try {
      const nativeRoute = sanitizeTaskConnectRoute(
        window.AndroidBridge?.consumePendingNotificationRoute?.()
      );
      if (nativeRoute) {
        window.sessionStorage.removeItem(PENDING_ROUTE_KEY);
        return nativeRoute;
      }
      const stored = sanitizeTaskConnectRoute(window.sessionStorage.getItem(PENDING_ROUTE_KEY));
      if (stored) {
        window.sessionStorage.removeItem(PENDING_ROUTE_KEY);
      }
      return stored;
    } catch {
      return null;
    }
  },

  setActiveConversationForNative(conversationId: string | null): void {
    try {
      window.AndroidBridge?.setActiveConversationId?.(conversationId || '');
    } catch {
      // Ignore optional bridge call
    }
  },

  async saveDeviceToken(
    userId: string,
    platform: 'android_fcm' | 'web_push',
    token: string,
    deviceLabel?: string
  ): Promise<void> {
    const cleanToken = token.trim();
    if (!cleanToken) return;

    const label = deviceLabel || navigator.userAgent.slice(0, 80);

    // Prefer atomic RPC so token transfers cleanly if account changes on the same device
    const { error: rpcError } = await supabase.rpc('tc_register_push_token', {
      p_platform: platform,
      p_token: cleanToken,
      p_device_label: label,
    });

    if (!rpcError) return;

    const { error } = await supabase.from('tc_push_tokens').upsert(
      {
        user_id: userId,
        platform,
        token: cleanToken,
        device_label: label,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,token' }
    );
    if (error) {
      console.warn('[pushNotificationsService] saveDeviceToken error:', error.message);
    }
  },

  async unregisterCurrentDeviceToken(): Promise<void> {
    try {
      const fcmToken = window.AndroidBridge?.getFcmToken?.();
      if (!fcmToken) return;
      const cleanToken = fcmToken.trim();
      if (!cleanToken) return;

      const { error: rpcError } = await supabase.rpc('tc_unregister_push_token', {
        p_token: cleanToken,
      });
      if (rpcError) {
        await supabase.from('tc_push_tokens').delete().eq('token', cleanToken);
      }
    } catch {
      // Non-fatal during sign out
    }
  },

  /**
   * Registers available push token for either:
   * 1) Android WebView wrapper via window.AndroidBridge.getFcmToken()
   * 2) PWA / Browser Notification + Service Worker PushManager (when VAPID key is set)
   */
  async syncPushRegistration(
    userId: string,
    options?: { promptPermission?: boolean }
  ): Promise<PushRegistrationStatus> {
    if (window.AndroidBridge?.getFcmToken) {
      const nativePerm = window.AndroidBridge.getNotificationPermissionStatus?.();
      if (nativePerm === 'denied' && !options?.promptPermission) {
        return 'permission_denied';
      }

      if (options?.promptPermission || nativePerm !== 'denied') {
        window.AndroidBridge.requestNotificationPermission?.();
      }

      const fcmToken = window.AndroidBridge.getFcmToken();
      if (fcmToken) {
        await this.saveDeviceToken(userId, 'android_fcm', fcmToken, 'Android WebView APK');
        return window.AndroidBridge.getNotificationPermissionStatus?.() === 'denied'
          ? 'permission_denied'
          : 'registered_android_fcm';
      }

      if (nativePerm === 'denied') return 'permission_denied';
      return 'awaiting_native_bridge';
    }

    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }

    if (Notification.permission === 'denied') {
      return 'permission_denied';
    }

    if (Notification.permission === 'granted') {
      const vapidKey = import.meta.env.VITE_WEB_PUSH_PUBLIC_KEY as string | undefined;
      if (vapidKey && 'serviceWorker' in navigator) {
        try {
          const reg = await navigator.serviceWorker.ready;
          const existingSub = await reg.pushManager.getSubscription();
          const sub =
            existingSub ||
            (await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: vapidKey,
            }));
          if (sub) {
            await this.saveDeviceToken(
              userId,
              'web_push',
              JSON.stringify(sub.toJSON()),
              'PWA / Browser Push'
            );
            return 'registered_web_push';
          }
        } catch (err) {
          console.warn('[pushNotificationsService] Web Push subscribe skipped:', err);
        }
      }
      return 'permission_granted_browser';
    }

    return 'awaiting_native_bridge';
  },

  async requestAndEnablePush(userId: string): Promise<PushRegistrationStatus> {
    if (window.AndroidBridge?.requestNotificationPermission) {
      window.AndroidBridge.requestNotificationPermission();
      const token = window.AndroidBridge.getFcmToken?.();
      if (token) {
        await this.saveDeviceToken(userId, 'android_fcm', token, 'Android WebView APK');
        const perm = window.AndroidBridge.getNotificationPermissionStatus?.();
        return perm === 'denied' ? 'permission_denied' : 'registered_android_fcm';
      }
      return window.AndroidBridge.getNotificationPermissionStatus?.() === 'denied'
        ? 'permission_denied'
        : 'awaiting_native_bridge';
    }

    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      return 'permission_denied';
    }

    return this.syncPushRegistration(userId);
  },

  /**
   * Shows a local foreground browser notification when running on web/desktop (never
   * needed inside native Android WebView when FCM handles native tray notifications).
   */
  showForegroundBrowserAlert(title: string, body: string, tag?: string, route?: string): void {
    if (this.isAndroidNativeWrapper()) return;
    if (
      typeof window === 'undefined' ||
      !('Notification' in window) ||
      Notification.permission !== 'granted'
    ) {
      return;
    }
    try {
      const n = new Notification(title, {
        body,
        icon: '/pwa-icon-192.png',
        tag: tag || 'task-connect-live',
      });
      if (route) {
        n.onclick = () => {
          window.focus();
          window.dispatchEvent(new CustomEvent('tc:navigate', { detail: { route } }));
        };
      }
    } catch {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.ready
          .then((reg) =>
            reg.showNotification(title, {
              body,
              icon: '/pwa-icon-192.png',
              tag: tag || 'task-connect-live',
              data: { route: route || '/task-connect?tab=notifications' },
            })
          )
          .catch(() => {});
      }
    }
  },
};
