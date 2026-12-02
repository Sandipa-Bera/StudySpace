import { useState } from 'react';
import { Bell, CheckCheck, Circle, Eye, EyeOff } from 'lucide-react';
import { taskConnectService } from '../../services/taskConnect.service';
import type { PushRegistrationStatus } from '../../services/pushNotifications.service';
import { useToast } from '../../hooks/useToast';
import type { TcNotification, TcNotificationPreferences } from '../../types';

function formatNotifTime(iso: string): string {
  try {
    const d = new Date(iso);
    const diffMins = Math.floor((Date.now() - d.getTime()) / 60000);
    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    return d.toLocaleDateString();
  } catch {
    return '';
  }
}

interface NotificationsTabProps {
  currentUserId: string;
  notifications: TcNotification[];
  pushStatus: PushRegistrationStatus;
  preferences: TcNotificationPreferences;
  onUpdatePreferences: (
    updates: Partial<Pick<TcNotificationPreferences, 'push_enabled' | 'show_message_preview'>>
  ) => Promise<void>;
  onEnablePush: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onOpenNotification: (n: TcNotification) => void;
}

export function NotificationsTab({
  currentUserId,
  notifications,
  pushStatus,
  preferences,
  onUpdatePreferences,
  onEnablePush,
  onRefresh,
  onOpenNotification,
}: NotificationsTabProps) {
  const { showToast } = useToast();
  const [savingPref, setSavingPref] = useState(false);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const handleMarkAllRead = async () => {
    try {
      await taskConnectService.markAllNotificationsRead(currentUserId);
      await onRefresh();
    } catch {
      showToast('Failed to mark notifications as read', 'error');
    }
  };

  const togglePref = async (
    key: 'push_enabled' | 'show_message_preview',
    nextValue: boolean
  ) => {
    setSavingPref(true);
    try {
      await onUpdatePreferences({ [key]: nextValue });
    } finally {
      setSavingPref(false);
    }
  };

  const pushLabel =
    pushStatus === 'registered_android_fcm'
      ? 'Android FCM token is registered for background & closed-app push notifications.'
      : pushStatus === 'registered_web_push'
      ? 'Web Push subscription active.'
      : pushStatus === 'permission_granted_browser'
      ? 'Browser alert permission granted (install the native Android FCM APK for closed-app push).'
      : pushStatus === 'permission_denied'
      ? 'Notification permission was denied in Android / browser settings.'
      : pushStatus === 'unsupported'
      ? 'Push notifications are not available in this browser.'
      : 'Enable device notifications to receive Task Connect alerts.';

  return (
    <div className="tc-tab-stack">
      {/* Device Push Status Banner */}
      <section className="tc-panel tc-push-banner">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <Bell size={18} style={{ color: 'var(--primary)', flexShrink: 0 }} />
          <div>
            <div className="tc-user-name">Device Push Notifications</div>
            <div className="tc-user-email">{pushLabel}</div>
          </div>
        </div>
        {pushStatus !== 'registered_web_push' && pushStatus !== 'unsupported' && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onEnablePush}
          >
            {pushStatus === 'registered_android_fcm' ? 'Re-sync Token' : 'Enable Notifications'}
          </button>
        )}
      </section>

      {/* Privacy & Notification Preferences */}
      <section className="tc-panel">
        <h2 className="tc-panel-title" style={{ marginBottom: '0.75rem' }}>
          Notification Preferences
        </h2>
        <div className="tc-pref-list">
          <label className="tc-pref-row">
            <div>
              <div className="tc-user-name">Push Notifications</div>
              <div className="tc-user-email">
                Deliver background Android push alerts for new messages and updates.
              </div>
            </div>
            <input
              type="checkbox"
              checked={preferences.push_enabled}
              disabled={savingPref}
              onChange={(e) => togglePref('push_enabled', e.target.checked)}
            />
          </label>

          <label className="tc-pref-row">
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem' }}>
              {preferences.show_message_preview ? (
                <Eye size={15} style={{ marginTop: '0.18rem', opacity: 0.7 }} />
              ) : (
                <EyeOff size={15} style={{ marginTop: '0.18rem', opacity: 0.7 }} />
              )}
              <div>
                <div className="tc-user-name">Show Message Preview</div>
                <div className="tc-user-email">
                  {preferences.show_message_preview
                    ? 'Notifications display "New message from [Name]" and a short message preview.'
                    : 'Privacy mode: notifications hide message text and only show "Sent you a new message".'}
                </div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={preferences.show_message_preview}
              disabled={savingPref || !preferences.push_enabled}
              onChange={(e) => togglePref('show_message_preview', e.target.checked)}
            />
          </label>
        </div>
      </section>

      {/* Notifications List */}
      <section className="tc-panel">
        <div className="tc-toolbar" style={{ marginBottom: '0.75rem' }}>
          <h2 className="tc-panel-title">
            Activity &amp; Alerts {unreadCount > 0 ? `(${unreadCount} unread)` : ''}
          </h2>
          {unreadCount > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleMarkAllRead}
            >
              <CheckCheck size={14} /> Mark all read
            </button>
          )}
        </div>

        {notifications.length === 0 ? (
          <div className="tc-empty">You are all caught up.</div>
        ) : (
          <div className="tc-list">
            {notifications.map((n) => (
              <button
                key={n.id}
                type="button"
                className={`tc-notif-row${n.is_read ? ' read' : ' unread'}`}
                onClick={() => onOpenNotification(n)}
              >
                <div className="tc-notif-dot">
                  {!n.is_read && <Circle size={9} fill="currentColor" />}
                </div>
                <div className="tc-notif-body">
                  <div className="tc-notif-title">{n.title}</div>
                  <div className="tc-notif-desc">{n.body}</div>
                  <div className="tc-notif-time">{formatNotifTime(n.created_at)}</div>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
