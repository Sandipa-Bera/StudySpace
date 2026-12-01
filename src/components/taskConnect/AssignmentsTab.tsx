import React, { useState } from 'react';
import { Check, X, Play, RotateCcw, Pencil, Ban, Plus } from 'lucide-react';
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

interface AssignmentsTabProps {
  mode: 'to_me' | 'by_me';
  assignments: TcTaskAssignment[];
  acceptedConnections: TcConnection[];
  onRefresh: () => Promise<void>;
  onOpenNewAssignModal: () => void;
}

export function AssignmentsTab({
  mode,
  assignments,
  acceptedConnections,
  onRefresh,
  onOpenNewAssignModal,
}: AssignmentsTabProps) {
  const { showToast } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<TcTaskAssignment | null>(null);
  const [editingTask, setEditingTask] = useState<TcTask | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editDue, setEditDue] = useState('');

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
      showToast('Task updated (active assignee notified)');
      setEditingTask(null);
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update task', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="tc-tab-stack">
      {mode === 'by_me' && (
        <div className="tc-toolbar">
          <div className="tc-panel-sub">
            Track tasks you assigned to your connected friends.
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
      )}

      <section className="tc-panel">
        {assignments.length === 0 ? (
          <div className="tc-empty">
            {mode === 'to_me'
              ? 'No tasks have been assigned to you yet.'
              : acceptedConnections.length === 0
              ? 'Connect with a friend first to assign tasks.'
              : 'You have not assigned any tasks yet.'}
          </div>
        ) : (
          <div className="tc-list">
            {assignments.map((a) => {
              const title = a.task?.title || 'Task';
              const desc = a.task?.description || '';
              const dueDate = a.due_date || a.task?.due_date;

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
                      <span className={`tc-status-badge ${a.status}`}>
                        {STATUS_LABELS[a.status]}
                      </span>
                    </div>

                    {desc && <p className="tc-task-desc">{desc}</p>}

                    <div className="tc-task-meta">
                      <span>
                        {mode === 'to_me'
                          ? `Assigned by ${a.assigner?.display_name || 'Friend'}`
                          : `Assigned to ${a.assignee?.display_name || 'Friend'}`}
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

                  {/* Actions based on role & current status */}
                  <div className="tc-row-actions">
                    {mode === 'to_me' && a.status === 'pending_acceptance' && (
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

                    {mode === 'to_me' && a.status === 'accepted' && (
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

                    {mode === 'to_me' && a.status === 'in_progress' && (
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

                    {mode === 'to_me' && a.status === 'completed' && (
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

                    {mode === 'by_me' && a.task && (
                      <button
                        type="button"
                        className="btn-icon"
                        onClick={() => openEditCreatorTask(a.task!)}
                        title="Edit task details"
                        aria-label="Edit task details"
                      >
                        <Pencil size={14} />
                      </button>
                    )}

                    {mode === 'by_me' && a.status === 'completed' && (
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

                    {mode === 'by_me' &&
                      ['pending_acceptance', 'accepted', 'in_progress'].includes(a.status) && (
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

      {/* Edit Task Modal (Creator Only) */}
      {editingTask && (
        <Modal title="Edit Assigned Task" onClose={() => setEditingTask(null)}>
          <form onSubmit={handleSaveTaskEdits}>
            <div className="form-group">
              <label className="form-label" htmlFor="ed-asg-title">Title</label>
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
              <label className="form-label" htmlFor="ed-asg-desc">Description</label>
              <textarea
                id="ed-asg-desc"
                className="form-textarea"
                rows={3}
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="ed-asg-due">Due Date</label>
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
