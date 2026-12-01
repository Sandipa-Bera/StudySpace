import { supabase } from '../lib/supabase';

declare global {
  interface Window {
    AndroidBridge?: {
      getFcmToken?: () => string | null;
      requestNotificationPermission?: () => void;
    };
    __onAndroidFcmToken?: (token: string) => void;
  }
}

export type PushRegistrationStatus =
  | 'registered_android_fcm'
  | 'registered_web_push'
  | 'permission_granted_browser'
  | 'permission_denied'
  | 'unsupported'
  | 'awaiting_native_bridge';

export const pushNotificationsService = {
  async saveDeviceToken(
    userId: string,
    platform: 'android_fcm' | 'web_push',
    token: string,
    deviceLabel?: string
  ): Promise<void> {
    if (!token.trim()) return;
    const { error } = await supabase.from('tc_push_tokens').upsert(
      {
        user_id: userId,
        platform,
        token: token.trim(),
        device_label: deviceLabel || navigator.userAgent.slice(0, 80),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,token' }
    );
    if (error) {
      console.warn('[pushNotificationsService] saveDeviceToken error:', error.message);
    }
  },

  /**
   * Registers available push token for either:
   * 1) Android WebView wrapper via window.AndroidBridge.getFcmToken()
   * 2) PWA / TWA browser Notification + Service Worker PushManager (when VAPID key is set)
   */
  async syncPushRegistration(userId: string): Promise<PushRegistrationStatus> {
    // 1. Check native Android WebView JS bridge
    if (window.AndroidBridge?.getFcmToken) {
      window.AndroidBridge.requestNotificationPermission?.();
      const fcmToken = window.AndroidBridge.getFcmToken();
      if (fcmToken) {
        await this.saveDeviceToken(userId, 'android_fcm', fcmToken, 'Android WebView APK');
        return 'registered_android_fcm';
      }
      return 'awaiting_native_bridge';
    }

    // 2. Fallback: Browser / PWA Notification API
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
        return 'registered_android_fcm';
      }
      return 'awaiting_native_bridge';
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
   * Shows an immediate local foreground notification when a new Realtime event arrives
   * and browser notification permission has been granted.
   */
  showForegroundBrowserAlert(title: string, body: string, tag?: string): void {
    if (
      typeof window === 'undefined' ||
      !('Notification' in window) ||
      Notification.permission !== 'granted'
    ) {
      return;
    }
    try {
      new Notification(title, {
        body,
        icon: '/pwa-icon-192.png',
        tag: tag || 'task-connect-live',
      });
    } catch {
      // Some mobile WebViews require ServiceWorkerRegistration.showNotification instead
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.ready
          .then((reg) =>
            reg.showNotification(title, {
              body,
              icon: '/pwa-icon-192.png',
              tag: tag || 'task-connect-live',
            })
          )
          .catch(() => {});
      }
    }
  },
};
