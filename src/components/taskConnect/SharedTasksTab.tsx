import React, { useMemo, useState } from 'react';
import {
  Check,
  X,
  Play,
  RotateCcw,
  Pencil,
  Ban,
  Plus,
  Send,
  Users,
  Lock,
  Inbox,
  Eye,
} from 'lucide-react';
import { taskConnectService } from '../../services/taskConnect.service';
import { useToast } from '../../hooks/useToast';
import { Modal } from '../ui/Modal';
import { formatEntryDate } from '../../utils/date';
import type {
  TcAssignmentStatus,
  TcConnection,
  TcTask,
  TcTaskAssignment,
} from '../../types';

const STATUS_LABELS: Record<TcAssignmentStatus, string> = {
  pending_acceptance: 'Pending Acceptance',
  accepted: 'Accepted',
  declined: 'Declined',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export type SharedSubSection = 'shared_with_me' | 'shared_by_me';

interface SharedTasksTabProps {
  currentUserId: string;
  subSection: SharedSubSection;
  onChangeSubSection: (next: SharedSubSection) => void;
  assignedToMe: TcTaskAssignment[];
  assignedByMe: TcTaskAssignment[];
  friendSharedTasks: TcTask[];
  sharedPersonalByMe: TcTask[];
  acceptedConnections: TcConnection[];
  focusedEntityId?: string | null;
  onClearFocusedEntity?: () => void;
  onRefresh: () => Promise<void>;
  onOpenNewAssignModal: () => void;
}

interface TaskDetailPayload {
  title: string;
  description: string;
  kindLabel: string;
  statusLabel: string;
  statusClass: string;
  fromLabel: string;
  fromValue: string;
  toLabel: string;
  toValue: string;
  sentOrCreatedAt: string;
  dueDate: string | null;
  completedAt: string | null;
  missingDetailsHint?: boolean;
}

export function SharedTasksTab({
  currentUserId,
  subSection,
  onChangeSubSection,
  assignedToMe,
  assignedByMe,
  friendSharedTasks,
  sharedPersonalByMe,
  acceptedConnections,
  focusedEntityId,
  onClearFocusedEntity,
  onRefresh,
  onOpenNewAssignModal,
}: SharedTasksTabProps) {
  const { showToast } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<TcTaskAssignment | null>(null);
  const [detailTarget, setDetailTarget] = useState<TaskDetailPayload | null>(null);
  const [editingTask, setEditingTask] = useState<TcTask | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editDue, setEditDue] = useState('');

  const focusedDetailTarget = useMemo<TaskDetailPayload | null>(() => {
    if (!focusedEntityId) return null;

    const incomingAsg = assignedToMe.find(
      (a) => a.id === focusedEntityId || a.task_id === focusedEntityId
    );
    if (incomingAsg) {
      return {
        title: incomingAsg.task?.title || incomingAsg.task_title || 'Assigned Task',
        description: incomingAsg.task?.description ?? incomingAsg.task_description ?? '',
        kindLabel: 'Assigned Task',
        statusLabel: STATUS_LABELS[incomingAsg.status],
        statusClass: incomingAsg.status,
        fromLabel: 'Assigned By',
        fromValue:
          incomingAsg.assigner?.display_name ||
          incomingAsg.task?.owner_profile?.display_name ||
          'Friend',
        toLabel: 'Assigned To',
        toValue: incomingAsg.assignee?.display_name || 'You',
        sentOrCreatedAt: incomingAsg.assigned_at.slice(0, 10),
        dueDate: incomingAsg.due_date || incomingAsg.task?.due_date || null,
        completedAt: incomingAsg.completed_at ? incomingAsg.completed_at.slice(0, 10) : null,
        missingDetailsHint: !incomingAsg.task && !incomingAsg.task_title,
      };
    }

    const outgoingAsg = assignedByMe.find(
      (a) => a.id === focusedEntityId || a.task_id === focusedEntityId
    );
    if (outgoingAsg) {
      return {
        title: outgoingAsg.task?.title || outgoingAsg.task_title || 'Assigned Task',
        description: outgoingAsg.task?.description ?? outgoingAsg.task_description ?? '',
        kindLabel: 'Assigned Task',
        statusLabel: STATUS_LABELS[outgoingAsg.status],
        statusClass: outgoingAsg.status,
        fromLabel: 'Assigned By',
        fromValue: 'You',
        toLabel: 'Assigned To',
        toValue: outgoingAsg.assignee?.display_name || 'Friend',
        sentOrCreatedAt: outgoingAsg.assigned_at.slice(0, 10),
        dueDate: outgoingAsg.due_date || outgoingAsg.task?.due_date || null,
        completedAt: outgoingAsg.completed_at ? outgoingAsg.completed_at.slice(0, 10) : null,
      };
    }

    const sharedFromFriend = friendSharedTasks.find((t) => t.id === focusedEntityId);
    if (sharedFromFriend) {
      return {
        title: sharedFromFriend.title,
        description: sharedFromFriend.description || '',
        kindLabel: 'Shared Personal Task',
        statusLabel: sharedFromFriend.is_completed ? 'Completed' : 'Active',
        statusClass: sharedFromFriend.is_completed ? 'completed' : 'accepted',
        fromLabel: 'Shared By',
        fromValue: sharedFromFriend.owner_profile?.display_name || 'Friend',
        toLabel: 'Shared With',
        toValue: 'You (View-only)',
        sentOrCreatedAt: sharedFromFriend.created_at.slice(0, 10),
        dueDate: sharedFromFriend.due_date,
        completedAt: sharedFromFriend.completed_at
          ? sharedFromFriend.completed_at.slice(0, 10)
          : null,
      };
    }

    const sharedByMeTask = sharedPersonalByMe.find((t) => t.id === focusedEntityId);
    if (sharedByMeTask) {
      const names = (sharedByMeTask.shares || [])
        .map((s) => s.recipient?.display_name || 'Friend')
        .join(', ');
      return {
        title: sharedByMeTask.title,
        description: sharedByMeTask.description || '',
        kindLabel: 'Shared Personal Task',
        statusLabel: sharedByMeTask.is_completed ? 'Completed' : 'Active',
        statusClass: sharedByMeTask.is_completed ? 'completed' : 'accepted',
        fromLabel: 'Shared By',
        fromValue: 'You',
        toLabel: 'Shared With',
        toValue: names || 'Accepted connections',
        sentOrCreatedAt: sharedByMeTask.created_at.slice(0, 10),
        dueDate: sharedByMeTask.due_date,
        completedAt: sharedByMeTask.completed_at
          ? sharedByMeTask.completed_at.slice(0, 10)
          : null,
      };
    }

    return null;
  }, [
    focusedEntityId,
    assignedToMe,
    assignedByMe,
    friendSharedTasks,
    sharedPersonalByMe,
  ]);

  const activeDetailTarget = detailTarget ?? focusedDetailTarget;

  const closeDetailModal = () => {
    setDetailTarget(null);
    onClearFocusedEntity?.();
  };

  const pendingIncomingCount = assignedToMe.filter(
    (a) => a.status === 'pending_acceptance'
  ).length;
  const sharedWithMeCount = assignedToMe.length + friendSharedTasks.length;
  const sharedByMeCount = assignedByMe.length + sharedPersonalByMe.length;

  const handleStatusChange = async (
    assignmentId: string,
    nextStatus: TcAssignmentStatus,
    toastMsg: string
  ) => {
    setBusyId(assignmentId);
    try {
      await taskConnectService.updateAssignmentStatus(assignmentId, nextStatus);
      showToast(toastMsg);
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update status', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    await handleStatusChange(cancelTarget.id, 'cancelled', 'Assignment cancelled');
    setCancelTarget(null);
  };

  const openEditCreatorTask = (task: TcTask) => {
    setEditingTask(task);
    setEditTitle(task.title);
    setEditDesc(task.description || '');
    setEditDue(task.due_date || '');
  };

  const handleSaveTaskEdits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask || !editTitle.trim()) return;
    setBusyId(editingTask.id);
    try {
      await taskConnectService.updateTask(editingTask.id, {
        title: editTitle.trim(),
        description: editDesc.trim(),
        due_date: editDue || null,
      });
      showToast('Assigned task updated');
      setEditingTask(null);
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update task', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokePersonalShare = async (task: TcTask) => {
    setBusyId(task.id);
    try {
      await taskConnectService.setTaskShares(task.id, currentUserId, []);
      showToast(`"${task.title}" is now private`);
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to revoke sharing', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="tc-tab-stack">
      {/* Sub-navigation & Assign CTA */}
      <div className="tc-toolbar">
        <div className="tc-filter-pills" role="tablist" aria-label="Shared task views">
          <button
            type="button"
            role="tab"
            aria-selected={subSection === 'shared_with_me'}
            className={`tc-pill${subSection === 'shared_with_me' ? ' active' : ''}`}
            onClick={() => onChangeSubSection('shared_with_me')}
          >
            <Inbox size={13} />
            <span>Shared with me ({sharedWithMeCount})</span>
            {pendingIncomingCount > 0 && (
              <span className="tc-unread-pill" style={{ marginLeft: '0.2rem' }}>
                {pendingIncomingCount}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subSection === 'shared_by_me'}
            className={`tc-pill${subSection === 'shared_by_me' ? ' active' : ''}`}
            onClick={() => onChangeSubSection('shared_by_me')}
          >
            <Send size={13} />
            <span>Shared by me ({sharedByMeCount})</span>
          </button>
        </div>

        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={onOpenNewAssignModal}
          disabled={acceptedConnections.length === 0}
        >
          <Plus size={14} /> Assign Task
        </button>
      </div>

      {subSection === 'shared_with_me' ? (
        <>
          {/* 1A. Tasks Assigned to Me */}
          <section className="tc-panel">
            <div className="tc-panel-header">
              <h2 className="tc-panel-title">Assigned to Me ({assignedToMe.length})</h2>
              <span className="tc-panel-sub">
                Tasks connections asked you to complete. Accept, update progress, or mark complete.
              </span>
            </div>

            {assignedToMe.length === 0 ? (
              <div className="tc-empty">No tasks have been assigned to you yet.</div>
            ) : (
              <div className="tc-list">
                {assignedToMe.map((a) => {
                  const resolvedTitle =
                    a.task?.title || a.task_title || 'Assigned Task';
                  const resolvedDesc =
                    a.task?.description ?? a.task_description ?? '';
                  const missingTaskJoin = !a.task && !a.task_title;
                  const dueDate = a.due_date || a.task?.due_date || null;
                  const assignerName =
                    a.assigner?.display_name ||
                    a.task?.owner_profile?.display_name ||
                    'Friend';
                  const assigneeName = a.assignee?.display_name || 'You';

                  return (
                    <div
                      key={a.id}
                      className={`tc-task-card${a.status === 'completed' ? ' completed' : ''}`}
                    >
                      <div className="tc-task-body">
                        <div className="tc-task-top">
                          <span
                            className={`tc-task-title${
                              a.status === 'completed' ? ' done' : ''
                            }`}
                          >
                            {resolvedTitle}
                          </span>
                          <span className="tc-kind-badge assigned">
                            Assigned by {assignerName}
                          </span>
                          <span className={`tc-status-badge ${a.status}`}>
                            {STATUS_LABELS[a.status]}
                          </span>
                        </div>

                        {resolvedDesc ? (
                          <p className="tc-task-desc">{resolvedDesc}</p>
                        ) : missingTaskJoin ? (
                          <p className="tc-task-desc" style={{ color: 'var(--warning)' }}>
                            Full task details could not be loaded. Please apply{' '}
                            <code>supabase/task_connect_shared_visibility_fix.sql</code> in Supabase SQL Editor.
                          </p>
                        ) : null}

                        <div className="tc-task-meta">
                          <span>
                            Assigned by <strong>{assignerName}</strong>
                          </span>
                          <span>· Sent {formatEntryDate(a.assigned_at.slice(0, 10))}</span>
                          {dueDate && <span>· Due {formatEntryDate(dueDate)}</span>}
                          {a.completed_at && (
                            <span>
                              · Completed {formatEntryDate(a.completed_at.slice(0, 10))}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="tc-row-actions">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            setDetailTarget({
                              title: resolvedTitle,
                              description: resolvedDesc,
                              kindLabel: 'Assigned Task',
                              statusLabel: STATUS_LABELS[a.status],
                              statusClass: a.status,
                              fromLabel: 'Assigned By',
                              fromValue: assignerName,
                              toLabel: 'Assigned To',
                              toValue: assigneeName,
                              sentOrCreatedAt: a.assigned_at.slice(0, 10),
                              dueDate,
                              completedAt: a.completed_at ? a.completed_at.slice(0, 10) : null,
                              missingDetailsHint: missingTaskJoin,
                            })
                          }
                          title="View complete task details"
                        >
                          <Eye size={13} /> Details
                        </button>

                        {a.status === 'pending_acceptance' && (
                          <>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={busyId === a.id}
                              onClick={() =>
                                handleStatusChange(a.id, 'accepted', 'Task accepted')
                              }
                            >
                              <Check size={14} /> Accept
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              disabled={busyId === a.id}
                              onClick={() =>
                                handleStatusChange(a.id, 'declined', 'Task declined')
                              }
                            >
                              <X size={14} /> Decline
                            </button>
                          </>
                        )}

                        {a.status === 'accepted' && (
                          <>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={busyId === a.id}
                              onClick={() =>
                                handleStatusChange(a.id, 'in_progress', 'Marked in progress')
                              }
                            >
                              <Play size={13} /> In Progress
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={busyId === a.id}
                              onClick={() =>
                                handleStatusChange(a.id, 'completed', 'Task completed!')
                              }
                            >
                              <Check size={14} /> Complete
                            </button>
                          </>
                        )}

                        {a.status === 'in_progress' && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={busyId === a.id}
                            onClick={() =>
                              handleStatusChange(a.id, 'completed', 'Task completed!')
                            }
                          >
                            <Check size={14} /> Mark Completed
                          </button>
                        )}

                        {a.status === 'completed' && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={busyId === a.id}
                            onClick={() =>
                              handleStatusChange(a.id, 'in_progress', 'Task reopened')
                            }
                          >
                            <RotateCcw size={13} /> Reopen
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 1B. Personal Tasks Friends Shared with Me (Read-only) */}
          <section className="tc-panel">
            <div className="tc-panel-header">
              <h2 className="tc-panel-title">
                Personal Tasks Shared with Me ({friendSharedTasks.length})
              </h2>
              <span className="tc-panel-sub">
                Personal tasks your friends explicitly chose to share with you (view-only).
              </span>
            </div>

            {friendSharedTasks.length === 0 ? (
              <div className="tc-empty">
                No connections have shared personal tasks with you right now.
              </div>
            ) : (
              <div className="tc-list">
                {friendSharedTasks.map((task) => {
                  const sharedByName = task.owner_profile?.display_name || 'Friend';
                  return (
                    <div
                      key={task.id}
                      className={`tc-task-card${task.is_completed ? ' completed' : ''}`}
                    >
                      <div className="tc-task-body">
                        <div className="tc-task-top">
                          <span className={`tc-task-title${task.is_completed ? ' done' : ''}`}>
                            {task.title}
                          </span>
                          <span className="tc-vis-badge shared">
                            <Users size={11} /> Shared by {sharedByName}
                          </span>
                          <span
                            className={`tc-status-badge ${
                              task.is_completed ? 'completed' : 'accepted'
                            }`}
                          >
                            {task.is_completed ? 'Completed' : 'Active'}
                          </span>
                        </div>
                        {task.description && (
                          <p className="tc-task-desc">{task.description}</p>
                        )}
                        <div className="tc-task-meta">
                          <span>
                            Shared by <strong>{sharedByName}</strong>
                          </span>
                          <span>· Added {formatEntryDate(task.created_at.slice(0, 10))}</span>
                          {task.due_date && <span>· Due {formatEntryDate(task.due_date)}</span>}
                          {task.completed_at && (
                            <span>
                              · Completed {formatEntryDate(task.completed_at.slice(0, 10))}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="tc-row-actions">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            setDetailTarget({
                              title: task.title,
                              description: task.description || '',
                              kindLabel: 'Shared Personal Task',
                              statusLabel: task.is_completed ? 'Completed' : 'Active',
                              statusClass: task.is_completed ? 'completed' : 'accepted',
                              fromLabel: 'Shared By',
                              fromValue: sharedByName,
                              toLabel: 'Shared With',
                              toValue: 'You (View-only)',
                              sentOrCreatedAt: task.created_at.slice(0, 10),
                              dueDate: task.due_date,
                              completedAt: task.completed_at ? task.completed_at.slice(0, 10) : null,
                            })
                          }
                          title="View complete task details"
                        >
                          <Eye size={13} /> Details
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      ) : (
        <>
          {/* 2A. Tasks I Assigned to Connections */}
          <section className="tc-panel">
            <div className="tc-panel-header">
              <h2 className="tc-panel-title">Tasks I Assigned ({assignedByMe.length})</h2>
              <span className="tc-panel-sub">
                Tasks created for your connections. These remain separate from your personal My Tasks list.
              </span>
            </div>

            {assignedByMe.length === 0 ? (
              <div className="tc-empty">
                {acceptedConnections.length === 0
                  ? 'Connect with a friend first to assign tasks.'
                  : 'You have not assigned any tasks yet.'}
              </div>
            ) : (
              <div className="tc-list">
                {assignedByMe.map((a) => {
                  const title = a.task?.title || a.task_title || 'Assigned Task';
                  const desc = a.task?.description ?? a.task_description ?? '';
                  const dueDate = a.due_date || a.task?.due_date || null;
                  const assigneeName = a.assignee?.display_name || 'Friend';

                  return (
                    <div
                      key={a.id}
                      className={`tc-task-card${a.status === 'completed' ? ' completed' : ''}`}
                    >
                      <div className="tc-task-body">
                        <div className="tc-task-top">
                          <span
                            className={`tc-task-title${
                              a.status === 'completed' ? ' done' : ''
                            }`}
                          >
                            {title}
                          </span>
                          <span className="tc-kind-badge assigned">Assigned by me</span>
                          <span className={`tc-status-badge ${a.status}`}>
                            {STATUS_LABELS[a.status]}
                          </span>
                        </div>

                        {desc && <p className="tc-task-desc">{desc}</p>}

                        <div className="tc-task-meta">
                          <span>
                            Assigned to <strong>{assigneeName}</strong>
                          </span>
                          <span>· Sent {formatEntryDate(a.assigned_at.slice(0, 10))}</span>
                          {dueDate && <span>· Due {formatEntryDate(dueDate)}</span>}
                          {a.completed_at && (
                            <span>
                              · Completed {formatEntryDate(a.completed_at.slice(0, 10))}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="tc-row-actions">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            setDetailTarget({
                              title,
                              description: desc,
                              kindLabel: 'Assigned Task',
                              statusLabel: STATUS_LABELS[a.status],
                              statusClass: a.status,
                              fromLabel: 'Assigned By',
                              fromValue: 'You',
                              toLabel: 'Assigned To',
                              toValue: assigneeName,
                              sentOrCreatedAt: a.assigned_at.slice(0, 10),
                              dueDate,
                              completedAt: a.completed_at ? a.completed_at.slice(0, 10) : null,
                            })
                          }
                          title="View complete task details"
                        >
                          <Eye size={13} /> Details
                        </button>

                        {a.task && (
                          <button
                            type="button"
                            className="btn-icon"
                            onClick={() => openEditCreatorTask(a.task!)}
                            title="Edit assigned task details"
                            aria-label="Edit assigned task details"
                          >
                            <Pencil size={14} />
                          </button>
                        )}

                        {a.status === 'completed' && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={busyId === a.id}
                            onClick={() =>
                              handleStatusChange(a.id, 'accepted', 'Assignment reopened')
                            }
                          >
                            <RotateCcw size={13} /> Reopen
                          </button>
                        )}

                        {['pending_acceptance', 'accepted', 'in_progress'].includes(a.status) && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm tc-danger-text"
                            onClick={() => setCancelTarget(a)}
                            title="Cancel assignment"
                          >
                            <Ban size={13} /> Cancel
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 2B. Personal Tasks I Shared */}
          <section className="tc-panel">
            <div className="tc-panel-header">
              <h2 className="tc-panel-title">
                Personal Tasks I Shared ({sharedPersonalByMe.length})
              </h2>
              <span className="tc-panel-sub">
                Personal tasks from your My Tasks list that selected friends can view. You stay in full control.
              </span>
            </div>

            {sharedPersonalByMe.length === 0 ? (
              <div className="tc-empty">
                None of your personal tasks are shared right now.
              </div>
            ) : (
              <div className="tc-list">
                {sharedPersonalByMe.map((task) => {
                  const recipientNames = (task.shares || [])
                    .map((s) => s.recipient?.display_name || 'Friend')
                    .join(', ');

                  return (
                    <div
                      key={task.id}
                      className={`tc-task-card${task.is_completed ? ' completed' : ''}`}
                    >
                      <div className="tc-task-body">
                        <div className="tc-task-top">
                          <span className={`tc-task-title${task.is_completed ? ' done' : ''}`}>
                            {task.title}
                          </span>
                          <span className="tc-vis-badge shared">
                            <Users size={11} /> Shared Personal
                          </span>
                          <span
                            className={`tc-status-badge ${
                              task.is_completed ? 'completed' : 'accepted'
                            }`}
                          >
                            {task.is_completed ? 'Completed' : 'Active'}
                          </span>
                        </div>
                        {task.description && (
                          <p className="tc-task-desc">{task.description}</p>
                        )}
                        <div className="tc-task-meta">
                          <span>
                            Shared with:{' '}
                            <strong>{recipientNames || 'Accepted connections'}</strong>
                          </span>
                          <span>· Added {formatEntryDate(task.created_at.slice(0, 10))}</span>
                          {task.due_date && <span>· Due {formatEntryDate(task.due_date)}</span>}
                          {task.completed_at && (
                            <span>
                              · Completed {formatEntryDate(task.completed_at.slice(0, 10))}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="tc-row-actions">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            setDetailTarget({
                              title: task.title,
                              description: task.description || '',
                              kindLabel: 'Shared Personal Task',
                              statusLabel: task.is_completed ? 'Completed' : 'Active',
                              statusClass: task.is_completed ? 'completed' : 'accepted',
                              fromLabel: 'Shared By',
                              fromValue: 'You',
                              toLabel: 'Shared With',
                              toValue: recipientNames || 'Accepted connections',
                              sentOrCreatedAt: task.created_at.slice(0, 10),
                              dueDate: task.due_date,
                              completedAt: task.completed_at ? task.completed_at.slice(0, 10) : null,
                            })
                          }
                          title="View complete task details"
                        >
                          <Eye size={13} /> Details
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busyId === task.id}
                          onClick={() => handleRevokePersonalShare(task)}
                          title="Stop sharing and make private"
                        >
                          <Lock size={13} /> Stop Sharing
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* Full Task Details Modal */}
      {activeDetailTarget && (
        <Modal title="Shared Task Details" onClose={closeDetailModal}>
          <div className="tc-task-detail-box">
            <div className="tc-task-top">
              <h3 className="tc-task-detail-title">{activeDetailTarget.title}</h3>
              <span className="tc-kind-badge assigned">{activeDetailTarget.kindLabel}</span>
              <span className={`tc-status-badge ${activeDetailTarget.statusClass}`}>
                {activeDetailTarget.statusLabel}
              </span>
            </div>

            {activeDetailTarget.description ? (
              <div className="tc-task-detail-desc">{activeDetailTarget.description}</div>
            ) : activeDetailTarget.missingDetailsHint ? (
              <div className="tc-task-detail-desc" style={{ color: 'var(--warning)' }}>
                Task details are currently restricted by an older database policy. Run{' '}
                <code>supabase/task_connect_shared_visibility_fix.sql</code> in Supabase SQL
                Editor to unlock full shared task details.
              </div>
            ) : (
              <div className="tc-task-detail-desc" style={{ color: 'var(--text-muted)' }}>
                No description was added to this task.
              </div>
            )}

            <div className="tc-task-detail-grid">
              <div>
                <strong>{activeDetailTarget.fromLabel}</strong>
                <span>{activeDetailTarget.fromValue}</span>
              </div>
              <div>
                <strong>{activeDetailTarget.toLabel}</strong>
                <span>{activeDetailTarget.toValue}</span>
              </div>
              <div>
                <strong>Created / Sent</strong>
                <span>{formatEntryDate(activeDetailTarget.sentOrCreatedAt)}</span>
              </div>
              <div>
                <strong>Due Date</strong>
                <span>
                  {activeDetailTarget.dueDate ? formatEntryDate(activeDetailTarget.dueDate) : 'No due date'}
                </span>
              </div>
              {activeDetailTarget.completedAt && (
                <div>
                  <strong>Completed</strong>
                  <span>{formatEntryDate(activeDetailTarget.completedAt)}</span>
                </div>
              )}
            </div>
          </div>

          <div className="modal-actions" style={{ marginTop: '1rem' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={closeDetailModal}
            >
              Close
            </button>
          </div>
        </Modal>
      )}

      {/* Edit Task Modal (Creator Only) */}
      {editingTask && (
        <Modal title="Edit Assigned Task" onClose={() => setEditingTask(null)}>
          <form onSubmit={handleSaveTaskEdits}>
            <div className="form-group">
              <label className="form-label" htmlFor="ed-asg-title">
                Title
              </label>
              <input
                id="ed-asg-title"
                type="text"
                className="form-input"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="ed-asg-desc">
                Description
              </label>
              <textarea
                id="ed-asg-desc"
                className="form-textarea"
                rows={3}
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="ed-asg-due">
                Due Date
              </label>
              <input
                id="ed-asg-due"
                type="date"
                className="form-input"
                value={editDue}
                onChange={(e) => setEditDue(e.target.value)}
              />
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setEditingTask(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busyId === editingTask.id}
              >
                {busyId === editingTask.id ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Cancel Assignment Confirmation */}
      {cancelTarget && (
        <Modal title="Cancel Assignment" onClose={() => setCancelTarget(null)}>
          <p className="tc-modal-copy">
            Cancel the assignment of <strong>"{cancelTarget.task?.title}"</strong> to{' '}
            <strong>{cancelTarget.assignee?.display_name}</strong>?
          </p>
          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setCancelTarget(null)}
            >
              Keep
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={handleConfirmCancel}
            >
              Cancel Assignment
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
