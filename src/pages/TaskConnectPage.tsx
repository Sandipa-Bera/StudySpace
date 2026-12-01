import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CheckSquare,
  Inbox,
  Send,
  Users,
  MessageSquare,
  Bell,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { taskConnectService } from '../services/taskConnect.service';
import {
  pushNotificationsService,
  type PushRegistrationStatus,
} from '../services/pushNotifications.service';
import { ConnectionsTab } from '../components/taskConnect/ConnectionsTab';
import { TasksTab } from '../components/taskConnect/TasksTab';
import { AssignmentsTab } from '../components/taskConnect/AssignmentsTab';
import { MessengerTab } from '../components/taskConnect/MessengerTab';
import { NotificationsTab } from '../components/taskConnect/NotificationsTab';
import { Modal } from '../components/ui/Modal';
import { LoadingState } from '../components/ui/LoadingState';
import type {
  TcConnection,
  TcConversation,
  TcNotification,
  TcTask,
  TcTaskAssignment,
} from '../types';

type TcTabKey =
  | 'tasks'
  | 'assigned_to_me'
  | 'assigned_by_me'
  | 'connections'
  | 'messenger'
  | 'notifications';

export function TaskConnectPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [activeTab, setActiveTab] = useState<TcTabKey>('tasks');
  const [loading, setLoading] = useState(true);
  const [setupError, setSetupError] = useState('');

  const [connections, setConnections] = useState<TcConnection[]>([]);
  const [ownTasks, setOwnTasks] = useState<TcTask[]>([]);
  const [friendSharedTasks, setFriendSharedTasks] = useState<TcTask[]>([]);
  const [assignedToMe, setAssignedToMe] = useState<TcTaskAssignment[]>([]);
  const [assignedByMe, setAssignedByMe] = useState<TcTaskAssignment[]>([]);
  const [conversations, setConversations] = useState<TcConversation[]>([]);
  const [notifications, setNotifications] = useState<TcNotification[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [pushStatus, setPushStatus] =
    useState<PushRegistrationStatus>('awaiting_native_bridge');

  // Assign Task Modal (can assign an existing task or create + assign a new task)
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [assignPeerId, setAssignPeerId] = useState('');
  const [assignSourceTaskId, setAssignSourceTaskId] = useState('__new__');
  const [newAssignTitle, setNewAssignTitle] = useState('');
  const [newAssignDesc, setNewAssignDesc] = useState('');
  const [assignDueDate, setAssignDueDate] = useState('');
  const [assigning, setAssigning] = useState(false);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setSetupError('');
    try {
      const [conns, tasksData, asgData, convs, notifs] = await Promise.all([
        taskConnectService.getConnections(user.id),
        taskConnectService.getTasks(user.id),
        taskConnectService.getAssignments(user.id),
        taskConnectService.getConversations(user.id),
        taskConnectService.getNotifications(user.id),
      ]);
      setConnections(conns);
      setOwnTasks(tasksData.ownTasks);
      setFriendSharedTasks(tasksData.friendSharedTasks);
      setAssignedToMe(asgData.assignedToMe);
      setAssignedByMe(asgData.assignedByMe);
      setConversations(convs);
      setNotifications(notifs);
    } catch (err) {
      setSetupError(
        err instanceof Error
          ? err.message
          : 'Failed to load Task Connect data.'
      );
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    loadAll();
    pushNotificationsService.syncPushRegistration(user.id).then(setPushStatus);

    // Handle Android native WebView token updates if injected asynchronously
    window.__onAndroidFcmToken = (token: string) => {
      if (token && user) {
        pushNotificationsService
          .saveDeviceToken(user.id, 'android_fcm', token, 'Android WebView APK')
          .then(() => setPushStatus('registered_android_fcm'));
      }
    };

    return () => {
      delete window.__onAndroidFcmToken;
    };
  }, [user, loadAll]);

  // Deep-link handling from notifications (?tab=messenger&id=...)
  useEffect(() => {
    const tabParam = searchParams.get('tab') as TcTabKey | null;
    const idParam = searchParams.get('id');
    if (
      tabParam &&
      ['tasks', 'assigned_to_me', 'assigned_by_me', 'connections', 'messenger', 'notifications'].includes(tabParam)
    ) {
      setActiveTab(tabParam);
      if (tabParam === 'messenger' && idParam) {
        setSelectedConvId(idParam);
      }
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // Realtime subscriptions for connections, assignments, conversations, notifications
  useEffect(() => {
    if (!user) return;

    const channel = supabase
      .channel(`tc_live_${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tc_connections' },
        () => {
          loadAll();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tc_task_assignments' },
        () => {
          loadAll();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tc_conversations' },
        () => {
          taskConnectService.getConversations(user.id).then(setConversations).catch(() => {});
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'tc_notifications',
          filter: `recipient_id=eq.${user.id}`,
        },
        (payload) => {
          const n = payload.new as TcNotification;
          setNotifications((prev) => (prev.some((x) => x.id === n.id) ? prev : [n, ...prev]));
          pushNotificationsService.showForegroundBrowserAlert(
            n.title,
            n.body,
            `${n.type}_${n.entity_id || n.id}`
          );
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, loadAll]);

  if (!user) return null;
  if (loading) return <LoadingState message="Loading Task Connect…" />;

  const acceptedConnections = connections.filter((c) => c.status === 'accepted');
  const pendingReqCount = connections.filter(
    (c) => c.status === 'pending' && c.receiver_id === user.id
  ).length;
  const pendingAsgCount = assignedToMe.filter(
    (a) => a.status === 'pending_acceptance'
  ).length;
  const unreadMessagesCount = conversations.reduce(
    (sum, c) => sum + (c.unread_count || 0),
    0
  );
  const unreadNotifsCount = notifications.filter((n) => !n.is_read).length;

  const openChatWith = async (peerId: string) => {
    try {
      const conv = await taskConnectService.openOrCreateConversation(user.id, peerId);
      const updatedConvs = await taskConnectService.getConversations(user.id);
      setConversations(updatedConvs);
      setSelectedConvId(conv.id);
      setActiveTab('messenger');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to open chat', 'error');
    }
  };

  const openAssignModalWithTask = (task?: TcTask, peerId?: string) => {
    setAssignPeerId(peerId || acceptedConnections[0]?.peer?.id || '');
    if (task) {
      setAssignSourceTaskId(task.id);
      setAssignDueDate(task.due_date || '');
    } else {
      setAssignSourceTaskId('__new__');
      setNewAssignTitle('');
      setNewAssignDesc('');
      setAssignDueDate('');
    }
    setShowAssignModal(true);
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignPeerId) {
      showToast('Please choose a connected friend.', 'error');
      return;
    }
    setAssigning(true);
    try {
      let taskId = assignSourceTaskId;
      if (assignSourceTaskId === '__new__') {
        if (!newAssignTitle.trim()) {
          showToast('Please enter a task title.', 'error');
          setAssigning(false);
          return;
        }
        const created = await taskConnectService.createTask(user.id, {
          title: newAssignTitle.trim(),
          description: newAssignDesc.trim(),
          visibility: 'private',
          due_date: assignDueDate,
        });
        taskId = created.id;
      }

      await taskConnectService.assignTask({
        taskId,
        assignedBy: user.id,
        assignedTo: assignPeerId,
        dueDate: assignDueDate || null,
      });

      showToast('Task assignment sent');
      setShowAssignModal(false);
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to assign task', 'error');
    } finally {
      setAssigning(false);
    }
  };

  const handleOpenNotification = async (n: TcNotification) => {
    if (!n.is_read) {
      await taskConnectService.markNotificationRead(n.id).catch(() => {});
      setNotifications((prev) =>
        prev.map((x) => (x.id === n.id ? { ...x, is_read: true } : x))
      );
    }

    if (n.entity_type === 'connection') {
      setActiveTab('connections');
    } else if (n.entity_type === 'conversation') {
      if (n.entity_id) setSelectedConvId(n.entity_id);
      setActiveTab('messenger');
    } else if (n.entity_type === 'assignment') {
      if (n.type === 'task_assigned' || n.type === 'task_updated') {
        setActiveTab('assigned_to_me');
      } else {
        setActiveTab('assigned_by_me');
      }
    }
  };

  const tabs: { key: TcTabKey; label: string; icon: React.ReactNode; badge?: number }[] = [
    { key: 'tasks', label: 'Tasks', icon: <CheckSquare size={15} /> },
    {
      key: 'assigned_to_me',
      label: 'Assigned to Me',
      icon: <Inbox size={15} />,
      badge: pendingAsgCount,
    },
    { key: 'assigned_by_me', label: 'Assigned by Me', icon: <Send size={15} /> },
    {
      key: 'connections',
      label: 'Connections',
      icon: <Users size={15} />,
      badge: pendingReqCount,
    },
    {
      key: 'messenger',
      label: 'Messenger',
      icon: <MessageSquare size={15} />,
      badge: unreadMessagesCount,
    },
    {
      key: 'notifications',
      label: 'Notifications',
      icon: <Bell size={15} />,
      badge: unreadNotifsCount,
    },
  ];

  return (
    <div className="tc-page">
      <header className="tc-header">
        <div>
          <h1 className="page-title" style={{ margin: 0 }}>
            Task Connect
          </h1>
          <p className="page-subtitle" style={{ marginTop: '0.2rem' }}>
            Private &amp; shared tasks, friend assignments, and 1-on-1 chat.
          </p>
        </div>
      </header>

      {/* Minimal Navigation Tabs */}
      <nav className="tc-tabs" aria-label="Task Connect sections">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            className={`tc-tab${activeTab === t.key ? ' active' : ''}`}
            onClick={() => setActiveTab(t.key)}
          >
            {t.icon}
            <span>{t.label}</span>
            {t.badge ? <span className="tc-tab-badge">{t.badge}</span> : null}
          </button>
        ))}
      </nav>

      {setupError ? (
        <div className="tc-error-panel">
          <h3>Database Setup Required</h3>
          <p>{setupError}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={loadAll}>
            Retry
          </button>
        </div>
      ) : (
        <>
          {activeTab === 'tasks' && (
            <TasksTab
              currentUserId={user.id}
              ownTasks={ownTasks}
              friendSharedTasks={friendSharedTasks}
              acceptedConnections={acceptedConnections}
              assignmentsByMe={assignedByMe}
              onRefresh={loadAll}
              onOpenAssignModal={(task) => openAssignModalWithTask(task)}
            />
          )}

          {activeTab === 'assigned_to_me' && (
            <AssignmentsTab
              mode="to_me"
              assignments={assignedToMe}
              acceptedConnections={acceptedConnections}
              onRefresh={loadAll}
              onOpenNewAssignModal={() => openAssignModalWithTask()}
            />
          )}

          {activeTab === 'assigned_by_me' && (
            <AssignmentsTab
              mode="by_me"
              assignments={assignedByMe}
              acceptedConnections={acceptedConnections}
              onRefresh={loadAll}
              onOpenNewAssignModal={() => openAssignModalWithTask()}
            />
          )}

          {activeTab === 'connections' && (
            <ConnectionsTab
              currentUserId={user.id}
              connections={connections}
              onRefresh={loadAll}
              onOpenChatWith={openChatWith}
              onAssignToPeer={(peerId) => openAssignModalWithTask(undefined, peerId)}
            />
          )}

          {activeTab === 'messenger' && (
            <MessengerTab
              currentUserId={user.id}
              acceptedConnections={acceptedConnections}
              conversations={conversations}
              selectedConversationId={selectedConvId}
              onSelectConversation={setSelectedConvId}
              onRefreshConversations={async () => {
                const updated = await taskConnectService.getConversations(user.id);
                setConversations(updated);
              }}
            />
          )}

          {activeTab === 'notifications' && (
            <NotificationsTab
              currentUserId={user.id}
              notifications={notifications}
              pushStatus={pushStatus}
              onEnablePush={async () => {
                const st = await pushNotificationsService.requestAndEnablePush(user.id);
                setPushStatus(st);
                if (st === 'permission_denied') {
                  showToast('Notification permission denied in browser/device settings.', 'error');
                } else {
                  showToast('Notification settings updated');
                }
              }}
              onRefresh={loadAll}
              onOpenNotification={handleOpenNotification}
            />
          )}
        </>
      )}

      {/* Assign Task Modal */}
      {showAssignModal && (
        <Modal title="Assign Task to Connection" onClose={() => setShowAssignModal(false)}>
          <form onSubmit={handleAssignSubmit}>
            <div className="form-group">
              <label className="form-label" htmlFor="tc-asg-peer">
                Assign To
              </label>
              <select
                id="tc-asg-peer"
                className="form-select"
                value={assignPeerId}
                onChange={(e) => setAssignPeerId(e.target.value)}
                required
              >
                <option value="">Select a connected friend…</option>
                {acceptedConnections.map((c) => (
                  <option key={c.id} value={c.peer?.id || ''}>
                    {c.peer?.display_name} ({c.peer?.email})
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="tc-asg-src">
                Task to Assign
              </label>
              <select
                id="tc-asg-src"
                className="form-select"
                value={assignSourceTaskId}
                onChange={(e) => setAssignSourceTaskId(e.target.value)}
              >
                <option value="__new__">+ Create a new task to assign</option>
                {ownTasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} ({t.visibility})
                  </option>
                ))}
              </select>
            </div>

            {assignSourceTaskId === '__new__' && (
              <>
                <div className="form-group">
                  <label className="form-label" htmlFor="tc-asg-new-title">
                    Task Title
                  </label>
                  <input
                    id="tc-asg-new-title"
                    type="text"
                    className="form-input"
                    placeholder="e.g., Review notes together"
                    value={newAssignTitle}
                    onChange={(e) => setNewAssignTitle(e.target.value)}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="tc-asg-new-desc">
                    Description (optional)
                  </label>
                  <textarea
                    id="tc-asg-new-desc"
                    className="form-textarea"
                    rows={2}
                    placeholder="Details for your friend…"
                    value={newAssignDesc}
                    onChange={(e) => setNewAssignDesc(e.target.value)}
                  />
                </div>
              </>
            )}

            <div className="form-group">
              <label className="form-label" htmlFor="tc-asg-due">
                Due Date (optional)
              </label>
              <input
                id="tc-asg-due"
                type="date"
                className="form-input"
                value={assignDueDate}
                onChange={(e) => setAssignDueDate(e.target.value)}
              />
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowAssignModal(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={assigning}>
                {assigning ? 'Sending…' : 'Send Assignment Request'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
