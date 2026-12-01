import React, { useState } from 'react';
import {
  Plus,
  Lock,
  Users,
  Check,
  RotateCcw,
  Pencil,
  Trash2,
  Send,
} from 'lucide-react';
import { taskConnectService } from '../../services/taskConnect.service';
import { useToast } from '../../hooks/useToast';
import { Modal } from '../ui/Modal';
import { formatEntryDate } from '../../utils/date';
import type {
  TcConnection,
  TcTask,
  TcTaskAssignment,
  TcTaskForm,
  TcTaskVisibility,
} from '../../types';

interface TasksTabProps {
  currentUserId: string;
  ownTasks: TcTask[];
  friendSharedTasks: TcTask[];
  acceptedConnections: TcConnection[];
  assignmentsByMe: TcTaskAssignment[];
  onRefresh: () => Promise<void>;
  onOpenAssignModal: (task: TcTask) => void;
}

export function TasksTab({
  currentUserId,
  ownTasks,
  friendSharedTasks,
  acceptedConnections,
  assignmentsByMe,
  onRefresh,
  onOpenAssignModal,
}: TasksTabProps) {
  const { showToast } = useToast();

  const [filter, setFilter] = useState<'all' | 'private' | 'shared' | 'friends'>('all');
  const [showModal, setShowModal] = useState(false);
  const [editingTask, setEditingTask] = useState<TcTask | null>(null);
  const [form, setForm] = useState<TcTaskForm>({
    title: '',
    description: '',
    visibility: 'private',
    due_date: '',
  });
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<TcTask | null>(null);
  const [visibilityConfirm, setVisibilityConfirm] = useState<{
    task: TcTask;
    nextVisibility: TcTaskVisibility;
  } | null>(null);

  const openCreate = () => {
    setEditingTask(null);
    setForm({ title: '', description: '', visibility: 'private', due_date: '' });
    setShowModal(true);
  };

  const openEdit = (task: TcTask) => {
    setEditingTask(task);
    setForm({
      title: task.title,
      description: task.description || '',
      visibility: task.visibility,
      due_date: task.due_date || '',
    });
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    setSaving(true);
    try {
      if (editingTask) {
        await taskConnectService.updateTask(editingTask.id, {
          title: form.title.trim(),
          description: form.description.trim(),
          visibility: form.visibility,
          due_date: form.due_date || null,
        });
        showToast('Task updated');
      } else {
        await taskConnectService.createTask(currentUserId, form);
        showToast('Task created');
      }
      setShowModal(false);
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save task', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleComplete = async (task: TcTask) => {
    try {
      await taskConnectService.toggleTaskCompletion(task);
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update task', 'error');
    }
  };

  const requestVisibilityChange = (task: TcTask) => {
    const nextVisibility: TcTaskVisibility =
      task.visibility === 'private' ? 'shared' : 'private';

    const hasActiveAssignment = assignmentsByMe.some(
      (a) =>
        a.task_id === task.id &&
        ['pending_acceptance', 'accepted', 'in_progress'].includes(a.status)
    );

    if (nextVisibility === 'private' && hasActiveAssignment) {
      setVisibilityConfirm({ task, nextVisibility });
      return;
    }

    applyVisibilityChange(task, nextVisibility);
  };

  const applyVisibilityChange = async (
    task: TcTask,
    nextVisibility: TcTaskVisibility
  ) => {
    try {
      await taskConnectService.changeTaskVisibility(task.id, nextVisibility);
      showToast(
        nextVisibility === 'shared'
          ? 'Task is now visible to accepted connections'
          : 'Task set to Private'
      );
      setVisibilityConfirm(null);
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update visibility', 'error');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await taskConnectService.deleteTask(deleteTarget.id);
      showToast('Task deleted');
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete task', 'error');
    } finally {
      setSaving(false);
    }
  };

  const displayedOwn =
    filter === 'private'
      ? ownTasks.filter((t) => t.visibility === 'private')
      : filter === 'shared'
      ? ownTasks.filter((t) => t.visibility === 'shared')
      : filter === 'all'
      ? ownTasks
      : [];

  return (
    <div className="tc-tab-stack">
      {/* Top Bar */}
      <div className="tc-toolbar">
        <div className="tc-filter-pills" role="group" aria-label="Filter tasks">
          {[
            { key: 'all', label: `My Tasks (${ownTasks.length})` },
            {
              key: 'private',
              label: `Private (${ownTasks.filter((t) => t.visibility === 'private').length})`,
            },
            {
              key: 'shared',
              label: `Shared (${ownTasks.filter((t) => t.visibility === 'shared').length})`,
            },
            { key: 'friends', label: `Friends' Shared (${friendSharedTasks.length})` },
          ].map((f) => (
            <button
              key={f.key}
              type="button"
              className={`tc-pill${filter === f.key ? ' active' : ''}`}
              onClick={() => setFilter(f.key as typeof filter)}
            >
              {f.label}
            </button>
          ))}
        </div>

        <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
          <Plus size={14} /> New Task
        </button>
      </div>

      {/* Own Tasks List */}
      {filter !== 'friends' && (
        <section className="tc-panel">
          {displayedOwn.length === 0 ? (
            <div className="tc-empty">
              No tasks here yet. Create a private task or share one with your connected friends.
            </div>
          ) : (
            <div className="tc-list">
              {displayedOwn.map((task) => (
                <div
                  key={task.id}
                  className={`tc-task-card${task.is_completed ? ' completed' : ''}`}
                >
                  <button
                    type="button"
                    className={`tc-check-circle${task.is_completed ? ' checked' : ''}`}
                    onClick={() => handleToggleComplete(task)}
                    aria-label={task.is_completed ? 'Reopen task' : 'Complete task'}
                    title={task.is_completed ? 'Reopen task' : 'Mark completed'}
                  >
                    {task.is_completed && <Check size={12} strokeWidth={3} />}
                  </button>

                  <div className="tc-task-body">
                    <div className="tc-task-top">
                      <span className={`tc-task-title${task.is_completed ? ' done' : ''}`}>
                        {task.title}
                      </span>
                      <span className={`tc-vis-badge ${task.visibility}`}>
                        {task.visibility === 'private' ? (
                          <>
                            <Lock size={11} /> Private
                          </>
                        ) : (
                          <>
                            <Users size={11} /> Shared
                          </>
                        )}
                      </span>
                    </div>

                    {task.description && (
                      <p className="tc-task-desc">{task.description}</p>
                    )}

                    <div className="tc-task-meta">
                      <span>Added {formatEntryDate(task.created_at.slice(0, 10))}</span>
                      {task.due_date && <span>· Due {formatEntryDate(task.due_date)}</span>}
                      {task.completed_at && (
                        <span>· Completed {formatEntryDate(task.completed_at.slice(0, 10))}</span>
                      )}
                    </div>
                  </div>

                  <div className="tc-row-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => requestVisibilityChange(task)}
                      title={
                        task.visibility === 'private'
                          ? 'Share with accepted connections'
                          : 'Make private'
                      }
                    >
                      {task.visibility === 'private' ? 'Share' : 'Make Private'}
                    </button>

                    {acceptedConnections.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onOpenAssignModal(task)}
                        title="Assign to a connection"
                      >
                        <Send size={13} /> Assign
                      </button>
                    )}

                    <button
                      type="button"
                      className="btn-icon"
                      onClick={() => openEdit(task)}
                      title="Edit task"
                      aria-label="Edit task"
                    >
                      <Pencil size={14} />
                    </button>

                    {task.is_completed && (
                      <button
                        type="button"
                        className="btn-icon"
                        onClick={() => handleToggleComplete(task)}
                        title="Reopen task"
                        aria-label="Reopen task"
                      >
                        <RotateCcw size={14} />
                      </button>
                    )}

                    <button
                      type="button"
                      className="btn-icon tc-danger-text"
                      onClick={() => setDeleteTarget(task)}
                      title="Delete task"
                      aria-label="Delete task"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Friends' Shared Tasks */}
      {(filter === 'friends' || (filter === 'all' && friendSharedTasks.length > 0)) && (
        <section className="tc-panel">
          <div className="tc-panel-header">
            <h2 className="tc-panel-title">Shared by Connected Friends</h2>
            <span className="tc-panel-sub">
              Only tasks your connections explicitly chose to share appear here.
            </span>
          </div>

          {friendSharedTasks.length === 0 ? (
            <div className="tc-empty">None of your connections have shared tasks yet.</div>
          ) : (
            <div className="tc-list">
              {friendSharedTasks.map((task) => (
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
                        Shared by {task.owner_profile?.display_name || 'Friend'}
                      </span>
                      <span className={`tc-status-badge ${task.is_completed ? 'accepted' : 'pending'}`}>
                        {task.is_completed ? 'Completed' : 'Active'}
                      </span>
                    </div>
                    {task.description && (
                      <p className="tc-task-desc">{task.description}</p>
                    )}
                    <div className="tc-task-meta">
                      <span>Created {formatEntryDate(task.created_at.slice(0, 10))}</span>
                      {task.due_date && <span>· Due {formatEntryDate(task.due_date)}</span>}
                      {task.completed_at && (
                        <span>· Completed {formatEntryDate(task.completed_at.slice(0, 10))}</span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Create / Edit Task Modal */}
      {showModal && (
        <Modal
          title={editingTask ? 'Edit Task' : 'New Task'}
          onClose={() => setShowModal(false)}
        >
          <form onSubmit={handleSave}>
            <div className="form-group">
              <label className="form-label" htmlFor="tc-task-title">
                Task Title
              </label>
              <input
                id="tc-task-title"
                type="text"
                className="form-input"
                placeholder="What needs to be done?"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                required
                autoFocus
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="tc-task-desc">
                Description (optional)
              </label>
              <textarea
                id="tc-task-desc"
                className="form-textarea"
                rows={3}
                placeholder="Notes or details…"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>

            <div className="ed-two-col-form">
              <div className="form-group">
                <label className="form-label" htmlFor="tc-task-vis">
                  Visibility
                </label>
                <select
                  id="tc-task-vis"
                  className="form-select"
                  value={form.visibility}
                  onChange={(e) =>
                    setForm({ ...form, visibility: e.target.value as TcTaskVisibility })
                  }
                >
                  <option value="private">Private (Only me)</option>
                  <option value="shared">Shared (Accepted connections)</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="tc-task-due">
                  Due Date (optional)
                </label>
                <input
                  id="tc-task-due"
                  type="date"
                  className="form-input"
                  value={form.due_date}
                  onChange={(e) => setForm({ ...form, due_date: e.target.value })}
                />
              </div>
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowModal(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving…' : editingTask ? 'Update Task' : 'Create Task'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Visibility Confirmation Modal */}
      {visibilityConfirm && (
        <Modal
          title="Change Task Visibility"
          onClose={() => setVisibilityConfirm(null)}
        >
          <p className="tc-modal-copy">
            <strong>"{visibilityConfirm.task.title}"</strong> has already been assigned to a
            connection. Switching general visibility to <strong>Private</strong> stops other
            connections from seeing it in Shared Tasks, while existing assignees can still view
            their assignment unless you cancel it. Continue?
          </p>
          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setVisibilityConfirm(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() =>
                applyVisibilityChange(
                  visibilityConfirm.task,
                  visibilityConfirm.nextVisibility
                )
              }
            >
              Make Private
            </button>
          </div>
        </Modal>
      )}

      {/* Delete Task Confirmation */}
      {deleteTarget && (
        <Modal title="Delete Task" onClose={() => setDeleteTarget(null)}>
          <p className="tc-modal-copy">
            Delete <strong>"{deleteTarget.title}"</strong>? Any linked assignments will also be
            removed. This cannot be undone.
          </p>
          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={handleDelete}
              disabled={saving}
            >
              {saving ? 'Deleting…' : 'Delete Task'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
