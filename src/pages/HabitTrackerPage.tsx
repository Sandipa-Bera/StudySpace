import React, { useEffect, useMemo, useState } from 'react';
import { addWeeks, subWeeks } from 'date-fns';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { useHabits } from '../context/HabitContext';
import {
  formatWeekRangeLabel,
  getMondayStart,
  getWeekDays,
  getWeekStartISO,
} from '../services/habit.service';
import { WeeklyProgressGraph } from '../components/habits/WeeklyProgressGraph';
import { Modal } from '../components/ui/Modal';
import { LoadingState } from '../components/ui/LoadingState';
import type { Habit, HabitFormData } from '../types';

const HABIT_ICONS = [
  '🌸',
  '☀️',
  '🧘',
  '🏃',
  '💧',
  '📚',
  '✅',
  '📖',
  '💻',
  '🍵',
  '✨',
  '🌙',
];

const HABIT_COLORS = [
  { hex: '#C47E79', label: 'Dusty Rose' },
  { hex: '#6B8E6B', label: 'Sage Green' },
  { hex: '#9B8FB8', label: 'Soft Lavender' },
  { hex: '#C89B5B', label: 'Honey Gold' },
  { hex: '#5B7FA8', label: 'Sky Blue' },
  { hex: '#D98A7A', label: 'Peach Blush' },
  { hex: '#7B5C3C', label: 'Warm Cocoa' },
];

const STARTER_SUGGESTIONS: HabitFormData[] = [
  { name: 'Wake up at 6 AM', icon: '☀️', color: '#C89B5B' },
  { name: 'Meditation for 5 minutes', icon: '🧘', color: '#9B8FB8' },
  { name: 'Exercise for 30 minutes', icon: '🏃', color: '#6B8E6B' },
  { name: 'Drink enough water', icon: '💧', color: '#5B7FA8' },
  { name: 'Study for 7 hours', icon: '📚', color: '#7B5C3C' },
  { name: 'Read a book', icon: '📖', color: '#C47E79' },
  { name: 'Practice coding', icon: '💻', color: '#D98A7A' },
];

export function HabitTrackerPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const {
    habits,
    completionsByWeek,
    loadingHabits,
    loadingWeekKey,
    setupError,
    ensureHabitsLoaded,
    ensureWeekLoaded,
    refreshAll,
    createHabit,
    updateHabit,
    deleteHabit,
    toggleCompletion,
  } = useHabits();

  const [weekAnchor, setWeekAnchor] = useState<Date>(() => getMondayStart(new Date()));

  // Add / Edit modal state
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingHabit, setEditingHabit] = useState<Habit | null>(null);
  const [form, setForm] = useState<HabitFormData>({
    name: '',
    icon: '🌸',
    color: '#C47E79',
  });
  const [savingHabit, setSavingHabit] = useState(false);

  // Delete confirmation modal state
  const [habitToDelete, setHabitToDelete] = useState<Habit | null>(null);
  const [deletingHabit, setDeletingHabit] = useState(false);

  const weekStartISO = getWeekStartISO(weekAnchor);
  const currentWeekStartISO = getWeekStartISO(new Date());
  const isCurrentWeek = weekStartISO === currentWeekStartISO;
  const weekDays = useMemo(() => getWeekDays(weekAnchor), [weekAnchor]);
  const weekRangeLabel = useMemo(() => formatWeekRangeLabel(weekAnchor), [weekAnchor]);

  useEffect(() => {
    if (user) {
      ensureHabitsLoaded();
      ensureWeekLoaded(weekStartISO);
    }
  }, [user, weekStartISO, ensureHabitsLoaded, ensureWeekLoaded]);

  const weekCompletions = useMemo(
    () => completionsByWeek[weekStartISO] || [],
    [completionsByWeek, weekStartISO]
  );

  // Fast lookup Set<"habitId:YYYY-MM-DD">
  const completionKeys = useMemo(() => {
    const set = new Set<string>();
    for (const c of weekCompletions) {
      set.add(`${c.habit_id}:${c.completed_date}`);
    }
    return set;
  }, [weekCompletions]);

  // Show all active habits + any archived habit that has recorded completions in this week
  // so deleting a habit never erases historical week records or charts.
  const visibleHabits = useMemo(() => {
    const habitIdsWithWeekHistory = new Set(weekCompletions.map((c) => c.habit_id));
    return habits.filter((h) => !h.is_archived || habitIdsWithWeekHistory.has(h.id));
  }, [habits, weekCompletions]);

  const visibleHabitIds = useMemo(
    () => new Set(visibleHabits.map((h) => h.id)),
    [visibleHabits]
  );

  // Overall weekly percentage & counts computed cleanly from visible rows + week completions
  const { totalCompleted, totalPossible, overallPct } = useMemo(() => {
    const possible = visibleHabits.length * 7;
    if (possible === 0) {
      return { totalCompleted: 0, totalPossible: 0, overallPct: 0 };
    }
    const daySet = new Set(weekDays.map((d) => d.iso));
    const uniqueChecked = new Set<string>();
    for (const c of weekCompletions) {
      if (visibleHabitIds.has(c.habit_id) && daySet.has(c.completed_date)) {
        uniqueChecked.add(`${c.habit_id}:${c.completed_date}`);
      }
    }
    const done = uniqueChecked.size;
    return {
      totalCompleted: done,
      totalPossible: possible,
      overallPct: Math.round((done / possible) * 100),
    };
  }, [visibleHabits, visibleHabitIds, weekCompletions, weekDays]);

  const openCreateModal = (prefill?: HabitFormData) => {
    setEditingHabit(null);
    setForm(
      prefill || {
        name: '',
        icon: '🌸',
        color: '#C47E79',
      }
    );
    setShowFormModal(true);
  };

  const openEditModal = (habit: Habit) => {
    setEditingHabit(habit);
    setForm({
      name: habit.name,
      icon: habit.icon || '🌸',
      color: habit.color || '#C47E79',
    });
    setShowFormModal(true);
  };

  const handleSaveHabit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      showToast('Please enter a habit name.', 'error');
      return;
    }

    setSavingHabit(true);
    try {
      if (editingHabit) {
        await updateHabit(editingHabit.id, form);
        showToast('Habit updated');
      } else {
        await createHabit(form);
        showToast('Habit added to your tracker');
      }
      setShowFormModal(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save habit', 'error');
    } finally {
      setSavingHabit(false);
    }
  };

  const handleQuickAddSuggestion = async (suggestion: HabitFormData) => {
    try {
      await createHabit(suggestion);
      showToast(`Added "${suggestion.name}"`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add habit', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!habitToDelete) return;
    setDeletingHabit(true);
    try {
      const res = await deleteHabit(habitToDelete.id);
      showToast(
        res.archived
          ? 'Habit removed from active weeks (past records preserved).'
          : 'Habit deleted.'
      );
      setHabitToDelete(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete habit', 'error');
    } finally {
      setDeletingHabit(false);
    }
  };

  const handleToggleDay = async (habitId: string, dateISO: string) => {
    try {
      await toggleCompletion(weekStartISO, habitId, dateISO);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Could not update completion',
        'error'
      );
    }
  };

  if (!user) return null;
  if (loadingHabits && habits.length === 0) {
    return <LoadingState message="Opening your habit journal…" />;
  }

  return (
    <div className="ed-page-wrap hb-page">
      {/* ── Editorial Page Header ─────────────────────────────── */}
      <header className="ed-page-intro">
        <div>
          <span className="ed-eyebrow">Weekly Habit Journal</span>
          <h1 className="ed-page-title">My Habits</h1>
          <p className="ed-page-lead">
            Gentle daily rituals tracked week by week — check off what you kept today.
          </p>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={() => openCreateModal()}
        >
          <Plus size={16} />
          <span>Add Habit</span>
        </button>
      </header>

      {setupError && (
        <div className="tc-error-panel" style={{ marginBottom: '1.25rem' }}>
          <h3>Habit Tracker Setup Needed</h3>
          <p>{setupError}</p>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => refreshAll(weekStartISO)}
          >
            Retry
          </button>
        </div>
      )}

      {/* ── Week Navigation & Weekly Progress Strip ───────────── */}
      <div className="hb-week-bar">
        <div className="hb-week-nav">
          <button
            type="button"
            className="btn-icon hb-nav-arrow"
            onClick={() => setWeekAnchor((d) => subWeeks(d, 1))}
            aria-label="Previous week"
            title="Previous week"
          >
            <ChevronLeft size={17} />
          </button>

          <div className="hb-week-title-group">
            <span className="hb-week-range">{weekRangeLabel}</span>
            {isCurrentWeek ? (
              <span className="hb-current-tag">This Week</span>
            ) : (
              <button
                type="button"
                className="hb-jump-today-btn"
                onClick={() => setWeekAnchor(getMondayStart(new Date()))}
              >
                <RotateCcw size={11} /> Back to This Week
              </button>
            )}
          </div>

          <button
            type="button"
            className="btn-icon hb-nav-arrow"
            onClick={() => setWeekAnchor((d) => addWeeks(d, 1))}
            aria-label="Next week"
            title="Next week"
          >
            <ChevronRight size={17} />
          </button>
        </div>

        <div className="hb-week-progress-meta">
          <div className="hb-week-pct-row">
            <span className="hb-week-pct-num">{overallPct}%</span>
            <span className="hb-week-fraction">
              {totalCompleted}/{totalPossible} done
            </span>
          </div>
          <div
            className="hb-progress-track"
            role="progressbar"
            aria-valuenow={overallPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Overall weekly habit completion"
          >
            <div
              className="hb-progress-fill"
              style={{ width: `${overallPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* ── Journal Notebook Weekly Grid ──────────────────────── */}
      <section className="hb-sheet" aria-label="Weekly Habit List">
        {loadingWeekKey === weekStartISO && weekCompletions.length === 0 && (
          <div className="hb-sync-note">Syncing week records…</div>
        )}

        {visibleHabits.length === 0 ? (
          <div className="hb-empty-journal">
            <div className="hb-empty-title">Your habit page is blank for this week</div>
            <p className="hb-empty-copy">
              Create the habits you want to nurture — or pick a starter idea below to begin.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => openCreateModal()}
            >
              <Plus size={15} /> Create Custom Habit
            </button>

            <div className="hb-suggestions-block">
              <div className="hb-suggestions-label">Optional starter ideas</div>
              <div className="hb-suggestions-list">
                {STARTER_SUGGESTIONS.map((s) => (
                  <button
                    key={s.name}
                    type="button"
                    className="hb-suggestion-chip"
                    onClick={() => handleQuickAddSuggestion(s)}
                  >
                    <span>{s.icon}</span>
                    <span>{s.name}</span>
                    <Plus size={12} />
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="hb-grid-scroll">
              <table className="hb-grid-table">
                <thead>
                  <tr>
                    <th scope="col" className="hb-col-habit">
                      Habit
                    </th>
                    {weekDays.map((day) => (
                      <th
                        key={day.iso}
                        scope="col"
                        className={`hb-col-day${day.isToday ? ' today' : ''}`}
                        title={day.dayFull}
                      >
                        <span className="hb-day-name">{day.dayShort}</span>
                        <span className="hb-day-num">{day.dayNumber}</span>
                      </th>
                    ))}
                    <th scope="col" className="hb-col-actions">
                      Week
                    </th>
                  </tr>
                </thead>

                <tbody>
                  {visibleHabits.map((habit) => {
                    const accent = habit.color || '#C47E79';
                    const rowCompleted = weekDays.reduce(
                      (cnt, d) =>
                        completionKeys.has(`${habit.id}:${d.iso}`) ? cnt + 1 : cnt,
                      0
                    );

                    return (
                      <tr
                        key={habit.id}
                        className={`hb-row${habit.is_archived ? ' archived' : ''}`}
                      >
                        <td className="hb-cell-habit">
                          <div className="hb-habit-label">
                            <span
                              className="hb-color-dot"
                              style={{ backgroundColor: accent }}
                              aria-hidden="true"
                            />
                            {habit.icon && (
                              <span className="hb-habit-icon" aria-hidden="true">
                                {habit.icon}
                              </span>
                            )}
                            <span className="hb-habit-name">{habit.name}</span>
                            {habit.is_archived && (
                              <span className="hb-archived-tag">archived</span>
                            )}
                          </div>
                        </td>

                        {weekDays.map((day) => {
                          const checked = completionKeys.has(`${habit.id}:${day.iso}`);
                          return (
                            <td
                              key={day.iso}
                              className={`hb-cell-check${day.isToday ? ' today' : ''}`}
                            >
                              <button
                                type="button"
                                className={`hb-checkbox${checked ? ' checked' : ''}`}
                                style={
                                  checked
                                    ? {
                                        backgroundColor: accent,
                                        borderColor: accent,
                                      }
                                    : undefined
                                }
                                aria-pressed={checked}
                                aria-label={`${
                                  checked ? 'Undo' : 'Mark'
                                } ${habit.name} for ${day.dayFull}, ${day.iso}`}
                                onClick={() => handleToggleDay(habit.id, day.iso)}
                              >
                                {checked && <Check size={14} strokeWidth={2.75} />}
                              </button>
                            </td>
                          );
                        })}

                        <td className="hb-cell-actions">
                          <div className="hb-row-right">
                            <span className="hb-row-tally">{rowCompleted}/7</span>
                            {!habit.is_archived && (
                              <div className="hb-row-btns">
                                <button
                                  type="button"
                                  className="hb-icon-btn"
                                  onClick={() => openEditModal(habit)}
                                  aria-label={`Edit ${habit.name}`}
                                  title="Edit habit"
                                >
                                  <Pencil size={13} />
                                </button>
                                <button
                                  type="button"
                                  className="hb-icon-btn danger"
                                  onClick={() => setHabitToDelete(habit)}
                                  aria-label={`Delete ${habit.name}`}
                                  title="Delete habit"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Compact 7-column card list on small mobile screens (no horizontal scroll) */}
            <div className="hb-mobile-list">
              {visibleHabits.map((habit) => {
                const accent = habit.color || '#C47E79';
                const rowCompleted = weekDays.reduce(
                  (cnt, d) =>
                    completionKeys.has(`${habit.id}:${d.iso}`) ? cnt + 1 : cnt,
                  0
                );

                return (
                  <div
                    key={habit.id}
                    className={`hb-mobile-card${habit.is_archived ? ' archived' : ''}`}
                  >
                    <div className="hb-mobile-card-top">
                      <div className="hb-habit-label">
                        <span
                          className="hb-color-dot"
                          style={{ backgroundColor: accent }}
                          aria-hidden="true"
                        />
                        {habit.icon && (
                          <span className="hb-habit-icon" aria-hidden="true">
                            {habit.icon}
                          </span>
                        )}
                        <span className="hb-habit-name">{habit.name}</span>
                        {habit.is_archived && (
                          <span className="hb-archived-tag">archived</span>
                        )}
                      </div>

                      <div className="hb-row-right">
                        <span className="hb-row-tally">{rowCompleted}/7</span>
                        {!habit.is_archived && (
                          <div className="hb-row-btns">
                            <button
                              type="button"
                              className="hb-icon-btn"
                              onClick={() => openEditModal(habit)}
                              aria-label={`Edit ${habit.name}`}
                              title="Edit habit"
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              className="hb-icon-btn danger"
                              onClick={() => setHabitToDelete(habit)}
                              aria-label={`Delete ${habit.name}`}
                              title="Delete habit"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="hb-mobile-days">
                      {weekDays.map((day) => {
                        const checked = completionKeys.has(`${habit.id}:${day.iso}`);
                        return (
                          <button
                            key={day.iso}
                            type="button"
                            className={`hb-mobile-day-btn${day.isToday ? ' today' : ''}${
                              checked ? ' checked' : ''
                            }`}
                            style={
                              checked
                                ? {
                                    backgroundColor: accent,
                                    borderColor: accent,
                                  }
                                : undefined
                            }
                            aria-pressed={checked}
                            aria-label={`${
                              checked ? 'Undo' : 'Mark'
                            } ${habit.name} for ${day.dayFull}, ${day.iso}`}
                            onClick={() => handleToggleDay(habit.id, day.iso)}
                          >
                            <span className="hb-mobile-day-lbl">{day.dayShort.slice(0, 1)}</span>
                            <span className="hb-mobile-day-num">
                              {checked ? <Check size={12} strokeWidth={2.75} /> : day.dayNumber}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* ── Weekly Progress Graph Directly Below Tracker ──────── */}
      <WeeklyProgressGraph
        days={weekDays}
        visibleHabits={visibleHabits}
        completions={weekCompletions}
      />

      {/* ── Add / Edit Habit Modal ────────────────────────────── */}
      {showFormModal && (
        <Modal
          title={editingHabit ? 'Edit Habit' : 'New Habit'}
          onClose={() => !savingHabit && setShowFormModal(false)}
        >
          <form onSubmit={handleSaveHabit}>
            <div className="form-group">
              <label className="form-label" htmlFor="habit-name-input">
                Habit name
              </label>
              <input
                id="habit-name-input"
                type="text"
                className="form-input"
                placeholder="e.g., Read a book for 20 minutes"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                maxLength={120}
                required
                autoFocus
              />
            </div>

            <div className="form-group">
              <label className="form-label">Icon (optional)</label>
              <div className="hb-picker-row">
                <button
                  type="button"
                  className={`hb-icon-choice${!form.icon ? ' active' : ''}`}
                  onClick={() => setForm((f) => ({ ...f, icon: '' }))}
                  title="No icon"
                >
                  None
                </button>
                {HABIT_ICONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    className={`hb-icon-choice${form.icon === emoji ? ' active' : ''}`}
                    onClick={() => setForm((f) => ({ ...f, icon: emoji }))}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Soft Color</label>
              <div className="hb-color-row">
                {HABIT_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    className={`hb-color-swatch${form.color === c.hex ? ' active' : ''}`}
                    style={{ backgroundColor: c.hex }}
                    aria-label={c.label}
                    title={c.label}
                    onClick={() => setForm((f) => ({ ...f, color: c.hex }))}
                  />
                ))}
              </div>
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowFormModal(false)}
                disabled={savingHabit}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={savingHabit || !form.name.trim()}
              >
                {savingHabit
                  ? 'Saving…'
                  : editingHabit
                  ? 'Save Changes'
                  : 'Add Habit'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ── Delete Habit Confirmation Modal ───────────────────── */}
      {habitToDelete && (
        <Modal
          title="Remove Habit"
          onClose={() => !deletingHabit && setHabitToDelete(null)}
        >
          <p className="tc-modal-copy">
            Remove <strong>{habitToDelete.name}</strong> from your active habit list? If this
            habit already has completed days in earlier weeks, those historical records and
            weekly progress graphs will remain safely preserved.
          </p>
          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setHabitToDelete(null)}
              disabled={deletingHabit}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={handleConfirmDelete}
              disabled={deletingHabit}
            >
              {deletingHabit ? 'Removing…' : 'Remove Habit'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
