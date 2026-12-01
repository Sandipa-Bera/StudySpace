import { Bell, CheckCheck, Circle } from 'lucide-react';
import { taskConnectService } from '../../services/taskConnect.service';
import type { PushRegistrationStatus } from '../../services/pushNotifications.service';
import { useToast } from '../../hooks/useToast';
import type { TcNotification } from '../../types';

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
  onEnablePush: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onOpenNotification: (n: TcNotification) => void;
}

export function NotificationsTab({
  currentUserId,
  notifications,
  pushStatus,
  onEnablePush,
  onRefresh,
  onOpenNotification,
}: NotificationsTabProps) {
  const { showToast } = useToast();

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const handleMarkAllRead = async () => {
    try {
      await taskConnectService.markAllNotificationsRead(currentUserId);
      await onRefresh();
    } catch {
      showToast('Failed to mark notifications as read', 'error');
    }
  };

  const pushLabel =
    pushStatus === 'registered_android_fcm'
      ? 'Android push token registered for background notifications.'
      : pushStatus === 'registered_web_push'
      ? 'Web Push subscription active.'
      : pushStatus === 'permission_granted_browser'
      ? 'Browser notification permission granted (configure VAPID / FCM Edge Function for closed-app push).'
      : pushStatus === 'permission_denied'
      ? 'Notification permission was denied in device settings.'
      : pushStatus === 'unsupported'
      ? 'Push API is not available in this browser.'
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
        {pushStatus !== 'registered_android_fcm' &&
          pushStatus !== 'registered_web_push' &&
          pushStatus !== 'unsupported' && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onEnablePush}
            >
              Enable Notifications
            </button>
          )}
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
