import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CheckSquare,
  Share2,
  Users,
  MessageSquare,
  Bell,
  ArrowLeft,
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
import {
  SharedTasksTab,
  type SharedSubSection,
} from '../components/taskConnect/SharedTasksTab';
import { MessengerTab } from '../components/taskConnect/MessengerTab';
import { NotificationsTab } from '../components/taskConnect/NotificationsTab';
import { Modal } from '../components/ui/Modal';
import { LoadingState } from '../components/ui/LoadingState';
import type {
  TcConnection,
  TcConversation,
  TcNotification,
  TcNotificationPreferences,
  TcTask,
  TcTaskAssignment,
} from '../types';

type TcTabKey =
  | 'my_tasks'
  | 'shared_tasks'
  | 'connections'
  | 'messenger'
  | 'notifications';

export function TaskConnectPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [activeTab, setActiveTab] = useState<TcTabKey>('my_tasks');
  const [lastNonMessengerTab, setLastNonMessengerTab] =
    useState<Exclude<TcTabKey, 'messenger'>>('my_tasks');
  const [sharedSubSection, setSharedSubSection] =
    useState<SharedSubSection>('shared_with_me');

  const selectTab = (nextTab: TcTabKey) => {
    if (nextTab !== 'messenger') {
      setLastNonMessengerTab(nextTab);
    }
    setActiveTab(nextTab);
  };
  const [loading, setLoading] = useState(true);
  const [setupError, setSetupError] = useState('');

  const [connections, setConnections] = useState<TcConnection[]>([]);
  const [ownTasks, setOwnTasks] = useState<TcTask[]>([]);
  const [sharedPersonalByMe, setSharedPersonalByMe] = useState<TcTask[]>([]);
  const [friendSharedTasks, setFriendSharedTasks] = useState<TcTask[]>([]);
  const [assignedToMe, setAssignedToMe] = useState<TcTaskAssignment[]>([]);
  const [assignedByMe, setAssignedByMe] = useState<TcTaskAssignment[]>([]);
  const [conversations, setConversations] = useState<TcConversation[]>([]);
  const [notifications, setNotifications] = useState<TcNotification[]>([]);
  const [notifPrefs, setNotifPrefs] = useState<TcNotificationPreferences>({
    user_id: user?.id || '',
    push_enabled: true,
    show_message_preview: true,
  });
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [convAccessError, setConvAccessError] = useState('');
  const [focusedTaskEntityId, setFocusedTaskEntityId] = useState<string | null>(null);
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

  const userId = user?.id || '';

  const loadAll = useCallback(async () => {
    if (!userId) return;
    setSetupError('');
    try {
      const [conns, tasksData, asgData, convs, notifs, prefs] = await Promise.all([
        taskConnectService.getConnections(userId),
        taskConnectService.getTasks(userId),
        taskConnectService.getAssignments(userId),
        taskConnectService.getConversations(userId),
        taskConnectService.getNotifications(userId),
        taskConnectService.getNotificationPreferences(userId),
      ]);
      setConnections(conns);
      setOwnTasks(tasksData.ownTasks);
      setSharedPersonalByMe(tasksData.sharedPersonalByMe);
      setFriendSharedTasks(tasksData.friendSharedTasks);
      setAssignedToMe(asgData.assignedToMe);
      setAssignedByMe(asgData.assignedByMe);
      setConversations(convs);
      setNotifications(notifs);
      setNotifPrefs(prefs);
    } catch (err) {
      setSetupError(
        err instanceof Error
          ? err.message
          : 'Failed to load Task Connect data.'
      );
    } finally {
      setLoading(false);
    }
  }, [userId]);

  const refreshConversations = useCallback(async () => {
    if (!userId) return;
    const updated = await taskConnectService.getConversations(userId);
    setConversations(updated);
  }, [userId]);

  const loadAllRef = useRef(loadAll);
  useEffect(() => {
    loadAllRef.current = loadAll;
  }, [loadAll]);

  const activeTabRef = useRef(activeTab);
  const selectedConvIdRef = useRef(selectedConvId);
  useEffect(() => {
    activeTabRef.current = activeTab;
    selectedConvIdRef.current = selectedConvId;
  }, [activeTab, selectedConvId]);

  useEffect(() => {
    if (!userId) return;
    loadAll();
    pushNotificationsService.syncPushRegistration(userId).then(setPushStatus);
  }, [userId, loadAll]);

  // Deep-link handling from notifications (?tab=messenger&id=..., ?tab=assigned_to_me&id=..., ?tab=shared_tasks&section=...&id=...)
  useEffect(() => {
    if (!userId) return;
    const rawTab = searchParams.get('tab');
    const idParam = searchParams.get('id');
    const sectionParam = searchParams.get('section');
    if (!rawTab) return;

    if (rawTab === 'assigned_to_me') {
      setActiveTab('shared_tasks');
      setSharedSubSection('shared_with_me');
      setFocusedTaskEntityId(idParam || null);
      setSearchParams({}, { replace: true });
      return;
    }

    if (rawTab === 'assigned_by_me') {
      setActiveTab('shared_tasks');
      setSharedSubSection('shared_by_me');
      setFocusedTaskEntityId(idParam || null);
      setSearchParams({}, { replace: true });
      return;
    }

    if (rawTab === 'tasks' || rawTab === 'my_tasks') {
      setActiveTab('my_tasks');
      setSearchParams({}, { replace: true });
      return;
    }

    if (
      ['shared_tasks', 'connections', 'messenger', 'notifications'].includes(rawTab)
    ) {
      setActiveTab(rawTab as TcTabKey);
      if (rawTab === 'shared_tasks') {
        if (sectionParam === 'shared_by_me') {
          setSharedSubSection('shared_by_me');
        } else if (sectionParam === 'shared_with_me') {
          setSharedSubSection('shared_with_me');
        }
        setFocusedTaskEntityId(idParam || null);
      }
      if (rawTab === 'messenger' && idParam) {
        taskConnectService
          .verifyConversationAccess(idParam, userId)
          .then((res) => {
            if (res.authorized) {
              setConvAccessError('');
              setSelectedConvId(idParam);
            } else {
              setSelectedConvId(null);
              setConvAccessError(
                res.reason === 'not_connected'
                  ? 'This conversation is unavailable because you are no longer connected with this user.'
                  : 'This conversation no longer exists or you are not authorized to view it.'
              );
            }
          })
          .catch(() => {
            setSelectedConvId(null);
            setConvAccessError('Unable to verify access to this conversation.');
          });
      }
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams, userId]);

  // Stable realtime subscriptions for connections, tasks, shares, assignments, conversations, notifications
  useEffect(() => {
    if (!userId) return;

    const channel = supabase
      .channel(`tc_live_${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tc_connections' },
        () => {
          loadAllRef.current();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tc_tasks' },
        () => {
          loadAllRef.current();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tc_task_shares' },
        () => {
          loadAllRef.current();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tc_task_assignments' },
        () => {
          loadAllRef.current();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tc_conversations' },
        () => {
          taskConnectService.getConversations(userId).then(setConversations).catch(() => {});
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'tc_notifications',
          filter: `recipient_id=eq.${userId}`,
        },
        (payload) => {
          const n = payload.new as TcNotification;
          setNotifications((prev) => (prev.some((x) => x.id === n.id) ? prev : [n, ...prev]));

          const viewingOpenChat =
            activeTabRef.current === 'messenger' &&
            n.entity_type === 'conversation' &&
            Boolean(n.entity_id) &&
            selectedConvIdRef.current === n.entity_id;

          if (!viewingOpenChat) {
            const targetRoute =
              n.entity_type === 'conversation' && n.entity_id
                ? `/task-connect?tab=messenger&id=${n.entity_id}`
                : n.entity_type === 'assignment'
                ? n.type === 'task_assigned' || n.type === 'task_updated'
                  ? `/task-connect?tab=assigned_to_me&id=${n.entity_id || ''}`
                  : `/task-connect?tab=assigned_by_me&id=${n.entity_id || ''}`
                : n.entity_type === 'task'
                ? `/task-connect?tab=shared_tasks&section=shared_with_me&id=${n.entity_id || ''}`
                : n.entity_type === 'connection'
                ? '/task-connect?tab=connections'
                : '/task-connect?tab=notifications';

            pushNotificationsService.showForegroundBrowserAlert(
              n.title,
              n.body,
              `tc_${n.id}`,
              targetRoute
            );
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId]);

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

    let assignTitle = newAssignTitle.trim();
    let assignDescription = newAssignDesc.trim();
    let effectiveDue = assignDueDate;

    if (assignSourceTaskId !== '__new__') {
      const templateTask = ownTasks.find((t) => t.id === assignSourceTaskId);
      if (!templateTask) {
        showToast('Please enter or select a valid task.', 'error');
        return;
      }
      assignTitle = templateTask.title;
      assignDescription = templateTask.description || '';
      if (!effectiveDue) effectiveDue = templateTask.due_date || '';
    }

    if (!assignTitle) {
      showToast('Please enter a task title.', 'error');
      return;
    }

    setAssigning(true);
    try {
      // Always creates a dedicated task_kind='assigned' task record so assigned tasks
      // NEVER appear inside the sender's personal "My Tasks" section.
      await taskConnectService.createAndAssignTask({
        assignedBy: user.id,
        assignedTo: assignPeerId,
        title: assignTitle,
        description: assignDescription,
        dueDate: effectiveDue || null,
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
      setActiveTab('shared_tasks');
      if (n.type === 'task_assigned' || n.type === 'task_updated') {
        const isAssignedToMe = assignedToMe.some((a) => a.id === n.entity_id);
        setSharedSubSection(isAssignedToMe || !n.entity_id ? 'shared_with_me' : 'shared_by_me');
      } else {
        setSharedSubSection('shared_by_me');
      }
      setFocusedTaskEntityId(n.entity_id || null);
    } else if (n.entity_type === 'task') {
      setActiveTab('shared_tasks');
      setSharedSubSection('shared_with_me');
      setFocusedTaskEntityId(n.entity_id || null);
    }
  };

  const tabs: { key: TcTabKey; label: string; icon: React.ReactNode; badge?: number }[] = [
    { key: 'my_tasks', label: 'My Tasks', icon: <CheckSquare size={15} /> },
    {
      key: 'shared_tasks',
      label: 'Shared Tasks',
      icon: <Share2 size={15} />,
      badge: pendingAsgCount,
    },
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

        <button
          type="button"
          className={`tc-mobile-messenger-btn${activeTab === 'messenger' ? ' active' : ''}`}
          onClick={() =>
            selectTab(activeTab === 'messenger' ? lastNonMessengerTab : 'messenger')
          }
          aria-label={
            activeTab === 'messenger'
              ? 'Back to Task Connect'
              : unreadMessagesCount > 0
              ? `Open Messenger (${unreadMessagesCount} unread)`
              : 'Open Messenger'
          }
          title={activeTab === 'messenger' ? 'Back to Task Connect' : 'Messenger'}
        >
          <MessageSquare size={18} />
          {unreadMessagesCount > 0 && (
            <span className="tc-mobile-messenger-badge">
              {unreadMessagesCount > 99 ? '99+' : unreadMessagesCount}
            </span>
          )}
        </button>
      </header>

      {/* Minimal Navigation Tabs */}
      <nav className="tc-tabs" aria-label="Task Connect sections">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            className={`tc-tab${t.key === 'messenger' ? ' tc-tab-messenger' : ''}${
              activeTab === t.key ? ' active' : ''
            }`}
            onClick={() => selectTab(t.key)}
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
          {activeTab === 'my_tasks' && (
            <TasksTab
              currentUserId={user.id}
              ownTasks={ownTasks}
              acceptedConnections={acceptedConnections}
              onRefresh={loadAll}
              onOpenAssignModal={(task) => openAssignModalWithTask(task)}
            />
          )}

          {activeTab === 'shared_tasks' && (
            <SharedTasksTab
              currentUserId={user.id}
              subSection={sharedSubSection}
              onChangeSubSection={setSharedSubSection}
              assignedToMe={assignedToMe}
              assignedByMe={assignedByMe}
              friendSharedTasks={friendSharedTasks}
              sharedPersonalByMe={sharedPersonalByMe}
              acceptedConnections={acceptedConnections}
              focusedEntityId={focusedTaskEntityId}
              onClearFocusedEntity={() => setFocusedTaskEntityId(null)}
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
            <>
              <div className="tc-mobile-messenger-bar">
                <button
                  type="button"
                  className="tc-mobile-back-btn"
                  onClick={() => setActiveTab(lastNonMessengerTab)}
                >
                  <ArrowLeft size={14} />
                  <span>Back to Task Connect</span>
                </button>
              </div>
              <MessengerTab
                currentUserId={user.id}
                acceptedConnections={acceptedConnections}
                conversations={conversations}
                selectedConversationId={selectedConvId}
                conversationAccessError={convAccessError}
                onSelectConversation={(convId) => {
                  setConvAccessError('');
                  setSelectedConvId(convId);
                }}
                onRefreshConversations={refreshConversations}
              />
            </>
          )}

          {activeTab === 'notifications' && (
            <NotificationsTab
              currentUserId={user.id}
              notifications={notifications}
              pushStatus={pushStatus}
              preferences={notifPrefs}
              onUpdatePreferences={async (updates) => {
                const saved = await taskConnectService.updateNotificationPreferences(
                  user.id,
                  updates
                );
                setNotifPrefs(saved);
                showToast('Notification settings saved');
              }}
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
                    Copy from My Tasks: {t.title}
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
