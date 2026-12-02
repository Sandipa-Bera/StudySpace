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
  Share2,
} from 'lucide-react';
import { taskConnectService } from '../../services/taskConnect.service';
import { useToast } from '../../hooks/useToast';
import { Modal } from '../ui/Modal';
import { formatEntryDate } from '../../utils/date';
import type {
  TcConnection,
  TcTask,
  TcTaskForm,
  TcTaskVisibility,
} from '../../types';

interface TasksTabProps {
  currentUserId: string;
  ownTasks: TcTask[];
  acceptedConnections: TcConnection[];
  onRefresh: () => Promise<void>;
  onOpenAssignModal: (task: TcTask) => void;
}

export function TasksTab({
  currentUserId,
  ownTasks,
  acceptedConnections,
  onRefresh,
  onOpenAssignModal,
}: TasksTabProps) {
  const { showToast } = useToast();

  const [filter, setFilter] = useState<'all' | 'private' | 'shared'>('all');
  const [showModal, setShowModal] = useState(false);
  const [editingTask, setEditingTask] = useState<TcTask | null>(null);
  const [form, setForm] = useState<TcTaskForm>({
    title: '',
    description: '',
    visibility: 'private',
    due_date: '',
    shared_with_ids: [],
  });
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<TcTask | null>(null);

  // Quick Share Modal for managing selected connections on an existing personal task
  const [shareModalTask, setShareModalTask] = useState<TcTask | null>(null);
  const [selectedShareIds, setSelectedShareIds] = useState<string[]>([]);
  const [savingShares, setSavingShares] = useState(false);

  const openCreate = () => {
    setEditingTask(null);
    setForm({
      title: '',
      description: '',
      visibility: 'private',
      due_date: '',
      shared_with_ids: [],
    });
    setShowModal(true);
  };

  const openEdit = (task: TcTask) => {
    const currentShareIds = (task.shares || []).map((s) => s.shared_with_id);
    setEditingTask(task);
    setForm({
      title: task.title,
      description: task.description || '',
      visibility: currentShareIds.length > 0 ? 'shared' : 'private',
      due_date: task.due_date || '',
      shared_with_ids: currentShareIds,
    });
    setShowModal(true);
  };

  const toggleFormSharePeer = (peerId: string) => {
    setForm((prev) => {
      const current = prev.shared_with_ids || [];
      const exists = current.includes(peerId);
      const next = exists ? current.filter((id) => id !== peerId) : [...current, peerId];
      return {
        ...prev,
        shared_with_ids: next,
        visibility: next.length > 0 ? 'shared' : 'private',
      };
    });
  };

  const handleVisibilityModeChange = (nextVis: TcTaskVisibility) => {
    if (nextVis === 'private') {
      setForm((prev) => ({ ...prev, visibility: 'private', shared_with_ids: [] }));
    } else {
      setForm((prev) => ({ ...prev, visibility: 'shared' }));
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;

    const shareIds = form.visibility === 'shared' ? form.shared_with_ids || [] : [];
    if (form.visibility === 'shared' && shareIds.length === 0) {
      showToast('Select at least one connection or switch sharing to Private.', 'error');
      return;
    }

    setSaving(true);
    try {
      if (editingTask) {
        await taskConnectService.updateTask(editingTask.id, {
          title: form.title.trim(),
          description: form.description.trim(),
          visibility: shareIds.length > 0 ? 'shared' : 'private',
          due_date: form.due_date || null,
        });
        await taskConnectService.setTaskShares(editingTask.id, currentUserId, shareIds);
        showToast('Personal task updated');
      } else {
        await taskConnectService.createTask(
          currentUserId,
          {
            ...form,
            visibility: shareIds.length > 0 ? 'shared' : 'private',
            shared_with_ids: shareIds,
          },
          'personal'
        );
        showToast('Personal task created');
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

  const openShareManager = (task: TcTask) => {
    setShareModalTask(task);
    setSelectedShareIds((task.shares || []).map((s) => s.shared_with_id));
  };

  const toggleQuickSharePeer = (peerId: string) => {
    setSelectedShareIds((prev) =>
      prev.includes(peerId) ? prev.filter((id) => id !== peerId) : [...prev, peerId]
    );
  };

  const handleSaveQuickShares = async () => {
    if (!shareModalTask) return;
    setSavingShares(true);
    try {
      await taskConnectService.setTaskShares(
        shareModalTask.id,
        currentUserId,
        selectedShareIds
      );
      showToast(
        selectedShareIds.length > 0
          ? `Shared with ${selectedShareIds.length} connection(s)`
          : 'Task is now private'
      );
      setShareModalTask(null);
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update sharing', 'error');
    } finally {
      setSavingShares(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await taskConnectService.deleteTask(deleteTarget.id);
      showToast('Personal task deleted');
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete task', 'error');
    } finally {
      setSaving(false);
    }
  };

  const isTaskShared = (t: TcTask) =>
    (t.shares && t.shares.length > 0) || t.visibility === 'shared';

  const displayedOwn =
    filter === 'private'
      ? ownTasks.filter((t) => !isTaskShared(t))
      : filter === 'shared'
      ? ownTasks.filter((t) => isTaskShared(t))
      : ownTasks;

  const privateCount = ownTasks.filter((t) => !isTaskShared(t)).length;
  const sharedPersonalCount = ownTasks.filter((t) => isTaskShared(t)).length;

  return (
    <div className="tc-tab-stack">
      {/* Top Bar */}
      <div className="tc-toolbar">
        <div className="tc-filter-pills" role="group" aria-label="Filter my personal tasks">
          {[
            { key: 'all', label: `All My Tasks (${ownTasks.length})` },
            { key: 'private', label: `Private (${privateCount})` },
            { key: 'shared', label: `Shared (${sharedPersonalCount})` },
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
          <Plus size={14} /> New Personal Task
        </button>
      </div>

      {/* Personal Tasks List ONLY */}
      <section className="tc-panel">
        <div className="tc-panel-header">
          <h2 className="tc-panel-title">My Tasks</h2>
          <span className="tc-panel-sub">
            Your personal tasks are private by default. Optionally share selected ones with friends; tasks assigned to friends live in Shared Tasks.
          </span>
        </div>

        {displayedOwn.length === 0 ? (
          <div className="tc-empty">
            {filter === 'shared'
              ? 'None of your personal tasks are currently shared.'
              : 'No personal tasks yet. Create a private task for yourself.'}
          </div>
        ) : (
          <div className="tc-list">
            {displayedOwn.map((task) => {
              const shares = task.shares || [];
              const sharedNames = shares
                .map((s) => s.recipient?.display_name || 'Friend')
                .join(', ');
              const sharedFlag = isTaskShared(task);

              return (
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
                      <span className={`tc-vis-badge ${sharedFlag ? 'shared' : 'private'}`}>
                        {sharedFlag ? (
                          <>
                            <Users size={11} /> Shared Personal
                            {shares.length > 0 ? ` (${shares.length})` : ''}
                          </>
                        ) : (
                          <>
                            <Lock size={11} /> Private
                          </>
                        )}
                      </span>
                    </div>

                    {task.description && (
                      <p className="tc-task-desc">{task.description}</p>
                    )}

                    <div className="tc-task-meta">
                      <span>Personal</span>
                      {sharedNames && <span>· Shared with {sharedNames}</span>}
                      <span>· Added {formatEntryDate(task.created_at.slice(0, 10))}</span>
                      {task.due_date && <span>· Due {formatEntryDate(task.due_date)}</span>}
                      {task.completed_at && (
                        <span>· Completed {formatEntryDate(task.completed_at.slice(0, 10))}</span>
                      )}
                    </div>
                  </div>

                  <div className="tc-row-actions">
                    {acceptedConnections.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => openShareManager(task)}
                        title="Choose connections who can view this personal task"
                      >
                        <Share2 size={13} /> {sharedFlag ? 'Sharing' : 'Share'}
                      </button>
                    )}

                    {acceptedConnections.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onOpenAssignModal(task)}
                        title="Create an assigned copy for a connection"
                      >
                        <Send size={13} /> Assign
                      </button>
                    )}

                    <button
                      type="button"
                      className="btn-icon"
                      onClick={() => openEdit(task)}
                      title="Edit personal task"
                      aria-label="Edit personal task"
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
                      title="Delete personal task"
                      aria-label="Delete personal task"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Create / Edit Personal Task Modal */}
      {showModal && (
        <Modal
          title={editingTask ? 'Edit Personal Task' : 'New Personal Task'}
          onClose={() => !saving && setShowModal(false)}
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
                placeholder="e.g., Study for 2 hours"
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

            <div className="form-group">
              <label className="form-label">Sharing Setting</label>
              <div className="tc-share-mode-row">
                <label className="tc-share-radio">
                  <input
                    type="radio"
                    name="tc-vis-mode"
                    checked={form.visibility === 'private'}
                    onChange={() => handleVisibilityModeChange('private')}
                  />
                  <span>
                    <strong>Private</strong> (Only visible to you)
                  </span>
                </label>

                <label className="tc-share-radio">
                  <input
                    type="radio"
                    name="tc-vis-mode"
                    checked={form.visibility === 'shared'}
                    disabled={acceptedConnections.length === 0}
                    onChange={() => handleVisibilityModeChange('shared')}
                  />
                  <span>
                    <strong>Share with selected connections</strong>
                    {acceptedConnections.length === 0 && ' (connect with a friend first)'}
                  </span>
                </label>
              </div>

              {form.visibility === 'shared' && acceptedConnections.length > 0 && (
                <div className="tc-share-peer-list">
                  {acceptedConnections.map((conn) => {
                    const peerId = conn.peer?.id;
                    if (!peerId) return null;
                    const checked = (form.shared_with_ids || []).includes(peerId);
                    return (
                      <label key={conn.id} className="tc-share-peer-item">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleFormSharePeer(peerId)}
                        />
                        <span>{conn.peer?.display_name || conn.peer?.email || 'Friend'}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowModal(false)}
                disabled={saving}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving…' : editingTask ? 'Save Task' : 'Create Task'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Manage Personal Task Sharing Modal */}
      {shareModalTask && (
        <Modal
          title="Manage Task Sharing"
          onClose={() => !savingShares && setShareModalTask(null)}
        >
          <p className="tc-modal-copy">
            Choose which connected friends can view <strong>"{shareModalTask.title}"</strong> in
            their <strong>Shared with me</strong> view (view-only). Uncheck everyone to keep it
            completely Private.
          </p>

          <div className="tc-share-peer-list" style={{ marginBottom: '1rem' }}>
            {acceptedConnections.map((conn) => {
              const peerId = conn.peer?.id;
              if (!peerId) return null;
              return (
                <label key={conn.id} className="tc-share-peer-item">
                  <input
                    type="checkbox"
                    checked={selectedShareIds.includes(peerId)}
                    onChange={() => toggleQuickSharePeer(peerId)}
                  />
                  <span>
                    {conn.peer?.display_name}
                    {conn.peer?.email ? ` (${conn.peer.email})` : ''}
                  </span>
                </label>
              );
            })}
          </div>

          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setShareModalTask(null)}
              disabled={savingShares}
            >
              Cancel
            </button>
            {selectedShareIds.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={savingShares}
                onClick={() => setSelectedShareIds([])}
              >
                Unselect All
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleSaveQuickShares}
              disabled={savingShares}
            >
              {savingShares
                ? 'Saving…'
                : selectedShareIds.length === 0
                ? 'Keep Private'
                : 'Save Sharing'}
            </button>
          </div>
        </Modal>
      )}

      {/* Delete Task Confirmation */}
      {deleteTarget && (
        <Modal title="Delete Personal Task" onClose={() => !saving && setDeleteTarget(null)}>
          <p className="tc-modal-copy">
            Delete personal task <strong>"{deleteTarget.title}"</strong>? This removes it from your
            list and revokes any view access for friends.
          </p>
          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setDeleteTarget(null)}
              disabled={saving}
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
