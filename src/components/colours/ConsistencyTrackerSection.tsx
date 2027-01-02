import React, { useEffect, useMemo, useState } from 'react';
import {
  addMonths,
  format,
  getDay,
  getDaysInMonth,
  startOfMonth,
  subMonths,
} from 'date-fns';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useToast } from '../../hooks/useToast';
import { consistencyService } from '../../services/consistency.service';
import { Modal } from '../ui/Modal';
import type {
  ConsistencyDailyLog,
  ConsistencyGoal,
  ConsistencyStatus,
} from '../../types';

const WEEKDAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEKDAYS_FULL = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

function mondayOffset(date: Date): number {
  // JS getDay(): 0 = Sun, 1 = Mon ... 6 = Sat -> convert to 0 = Mon ... 6 = Sun
  return (getDay(date) + 6) % 7;
}

function nextCycleStatus(current: ConsistencyStatus | null): ConsistencyStatus | null {
  if (current === null) return 'consistent';
  if (current === 'consistent') return 'inconsistent';
  return null;
}

interface CalendarSlot {
  key: string;
  weekdayIndex: number; // 0 = Mon .. 6 = Sun
  weekdayShort: string;
  weekdayFull: string;
  dayNum: number | null;
  iso: string | null;
  isToday: boolean;
  isWeekEnd: boolean;
}

export function ConsistencyTrackerSection() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [today] = useState<Date>(() => new Date());
  const todayISO = useMemo(() => format(today, 'yyyy-MM-dd'), [today]);
  const currentMonthKey = useMemo(() => format(today, 'yyyy-MM'), [today]);

  const initialCached = user
    ? consistencyService.getCachedData(user.id)
    : { goals: [], logs: [] };

  const [entries, setEntries] = useState<ConsistencyGoal[]>(initialCached.goals);
  const [logs, setLogs] = useState<ConsistencyDailyLog[]>(initialCached.logs);
  const [setupWarning, setSetupWarning] = useState('');

  // Month selector (starts at current month)
  const [monthAnchor, setMonthAnchor] = useState<Date>(() => startOfMonth(new Date()));

  // Simple inline Add Entry input (entry name only)
  const [newEntryName, setNewEntryName] = useState('');
  const [addingEntry, setAddingEntry] = useState(false);

  // Inline entry rename
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [savingRename, setSavingRename] = useState(false);

  // Delete confirmation modal
  const [deletingEntry, setDeletingEntry] = useState<ConsistencyGoal | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!user) return;
    let active = true;
    consistencyService
      .getAllData(user.id)
      .then((res) => {
        if (!active) return;
        setEntries(res.goals);
        setLogs(res.logs);
        setSetupWarning(res.setupWarning);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user]);

  const activeMonthKey = format(monthAnchor, 'yyyy-MM');
  const activeMonthLabel = format(monthAnchor, 'MMMM yyyy');
  const isCurrentMonth = activeMonthKey === currentMonthKey;

  // Build Monday-first calendar slots covering day 1 to last day of the month
  const calendarSlots = useMemo<CalendarSlot[]>(() => {
    const monthStart = startOfMonth(monthAnchor);
    const year = monthStart.getFullYear();
    const monthIndex = monthStart.getMonth();
    const daysCount = getDaysInMonth(monthStart);
    const leadingBlanks = mondayOffset(monthStart);
    const totalNeeded = leadingBlanks + daysCount;
    const totalWeeksSlots = Math.ceil(totalNeeded / 7) * 7;

    const slots: CalendarSlot[] = [];
    for (let i = 0; i < totalWeeksSlots; i += 1) {
      const weekdayIndex = i % 7;
      const dayNumber = i - leadingBlanks + 1;
      const inMonth = dayNumber >= 1 && dayNumber <= daysCount;
      const iso = inMonth
        ? `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(dayNumber).padStart(
            2,
            '0'
          )}`
        : null;

      slots.push({
        key: `${activeMonthKey}-slot-${i}`,
        weekdayIndex,
        weekdayShort: WEEKDAYS_SHORT[weekdayIndex],
        weekdayFull: WEEKDAYS_FULL[weekdayIndex],
        dayNum: inMonth ? dayNumber : null,
        iso,
        isToday: iso === todayISO,
        isWeekEnd: weekdayIndex === 6 && i < totalWeeksSlots - 1,
      });
    }
    return slots;
  }, [monthAnchor, activeMonthKey, todayISO]);

  // Lookup Map `${entryId}:${YYYY-MM-DD}` -> ConsistencyStatus
  const statusMap = useMemo(() => {
    const map = new Map<string, ConsistencyStatus>();
    for (const row of logs) {
      map.set(`${row.goal_id}:${row.entry_date}`, row.status);
    }
    return map;
  }, [logs]);

  const handleAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || addingEntry) return;
    const clean = newEntryName.trim();
    if (!clean) {
      showToast('Please enter an entry name.', 'error');
      return;
    }

    if (entries.some((item) => item.name.trim().toLowerCase() === clean.toLowerCase())) {
      showToast(`"${clean}" is already in your list.`);
      return;
    }

    setAddingEntry(true);
    try {
      const res = await consistencyService.createEntry(user.id, clean);
      setEntries((prev) => [...prev, res.goal]);
      if (res.warning) setSetupWarning(res.warning);
      setNewEntryName('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to add entry.', 'error');
    } finally {
      setAddingEntry(false);
    }
  };

  const startEditing = (entry: ConsistencyGoal) => {
    setEditingEntryId(entry.id);
    setEditingName(entry.name);
  };

  const cancelEditing = () => {
    setEditingEntryId(null);
    setEditingName('');
  };

  const handleSaveRename = async (entryId: string) => {
    if (!user || savingRename) return;
    const clean = editingName.trim();
    if (!clean) {
      showToast('Entry name cannot be empty.', 'error');
      return;
    }

    setSavingRename(true);
    try {
      const updated = await consistencyService.renameEntry(user.id, entryId, clean);
      setEntries((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
      setEditingEntryId(null);
      setEditingName('');
      showToast('Entry name updated');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update entry name.', 'error');
    } finally {
      setSavingRename(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!user || !deletingEntry) return;
    setDeleting(true);
    try {
      await consistencyService.deleteEntry(user.id, deletingEntry.id);
      setEntries((prev) => prev.filter((g) => g.id !== deletingEntry.id));
      setLogs((prev) => prev.filter((l) => l.goal_id !== deletingEntry.id));
      setDeletingEntry(null);
      showToast('Entry and its records deleted');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete entry.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleToggleCell = async (entry: ConsistencyGoal, dateISO: string) => {
    if (!user) return;
    const key = `${entry.id}:${dateISO}`;
    const current = statusMap.get(key) || null;
    const nextStatus = nextCycleStatus(current);

    // Immediate optimistic update (independent per entry & date)
    const now = new Date().toISOString();
    setLogs((prev) => {
      if (nextStatus === null) {
        return prev.filter((l) => !(l.goal_id === entry.id && l.entry_date === dateISO));
      }
      const idx = prev.findIndex((l) => l.goal_id === entry.id && l.entry_date === dateISO);
      if (idx >= 0) {
        return prev.map((l, i) => (i === idx ? { ...l, status: nextStatus, updated_at: now } : l));
      }
      return [
        ...prev,
        {
          id: `temp_${entry.id}_${dateISO}`,
          goal_id: entry.id,
          user_id: user.id,
          entry_date: dateISO,
          status: nextStatus,
          created_at: now,
          updated_at: now,
        },
      ];
    });

    try {
      const res = await consistencyService.setDayStatus(user.id, entry.id, dateISO, nextStatus);
      if (res.warning) setSetupWarning(res.warning);
      if (res.log) {
        setLogs((prev) =>
          prev.map((l) =>
            l.goal_id === entry.id && l.entry_date === dateISO ? res.log! : l
          )
        );
      }
    } catch {
      showToast('Could not save status.', 'error');
    }
  };

  if (!user) return null;

  return (
    <section
      id="consistency-tracker"
      className="ct-section"
      aria-label="Monthly Consistency Tracker"
    >
      {/* ── Subsection Header & Month Navigation ────────────────── */}
      <div className="ct-header-row">
        <div>
          <span className="ed-eyebrow">Subsection B · Monthly Sheet</span>
          <h2 className="ct-section-title">Consistency Tracker</h2>
          <p className="ct-section-lead">
            Track each daily routine across the month — entries carry forward into every new month automatically.
          </p>
        </div>

        <div className="dc-nav-controls" aria-label="Consistency month navigation">
          <button
            type="button"
            className="hb-nav-arrow"
            onClick={() => setMonthAnchor((m) => subMonths(m, 1))}
            aria-label="Previous month"
          >
            <ChevronLeft size={16} />
          </button>

          <div className="dc-period-title-wrap">
            <span className="ct-period-label">{activeMonthLabel}</span>
            {isCurrentMonth ? (
              <span className="hb-current-tag">This month</span>
            ) : (
              <button
                type="button"
                className="hb-jump-today-btn"
                onClick={() => setMonthAnchor(startOfMonth(today))}
              >
                <RotateCcw size={12} /> Current
              </button>
            )}
          </div>

          <button
            type="button"
            className="hb-nav-arrow"
            onClick={() => setMonthAnchor((m) => addMonths(m, 1))}
            aria-label="Next month"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      {setupWarning && (
        <div className="dc-notice-banner" role="status">
          <span>{setupWarning}</span>
          <button
            type="button"
            className="dc-notice-close"
            onClick={() => setSetupWarning('')}
            aria-label="Dismiss notice"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* ── Simple Inline Add Entry Bar + Legend ──────────────── */}
      <div className="ct-toolbar-row">
        <form className="ct-add-form" onSubmit={handleAddEntry}>
          <input
            type="text"
            className="form-input ct-add-input"
            placeholder="Add entry (e.g. Walking, Face Massage, Reading)…"
            aria-label="New consistency entry name"
            value={newEntryName}
            onChange={(e) => setNewEntryName(e.target.value)}
          />
          <button type="submit" className="btn btn-primary ct-add-btn" disabled={addingEntry}>
            <Plus size={15} /> Add Entry
          </button>
        </form>

        <div className="ct-legend-bar" aria-label="Consistency colour legend">
          <span className="ct-legend-item">
            <span className="ct-box-dot is-consistent" aria-hidden="true" />
            <span>Consistent</span>
          </span>
          <span className="ct-legend-item">
            <span className="ct-box-dot is-inconsistent" aria-hidden="true" />
            <span>Not consistent</span>
          </span>
          <span className="ct-legend-item">
            <span className="ct-box-dot is-unmarked" aria-hidden="true" />
            <span>Not marked</span>
          </span>
        </div>
      </div>

      {/* ── Spreadsheet Monthly Calendar Grid ─────────────────── */}
      <div className="ct-sheet-card">
        <div className="ct-sheet-scroll">
          <table className="ct-sheet-table" aria-label={`${activeMonthLabel} consistency sheet`}>
            <thead>
              {/* Row 1: Days of the Week (Monday -> Sunday) */}
              <tr className="ct-row-weekdays">
                <th scope="col" className="ct-sticky-col ct-corner-head" rowSpan={2}>
                  <span>Entries</span>
                  <small>{entries.length}</small>
                </th>
                {calendarSlots.map((slot) => (
                  <th
                    key={`${slot.key}-wd`}
                    scope="col"
                    className={`ct-wd-cell${slot.isWeekEnd ? ' ct-week-sep' : ''}`}
                    title={slot.weekdayFull}
                  >
                    {slot.weekdayShort}
                  </th>
                ))}
              </tr>

              {/* Row 2: Dates in Actual Weekday Positions */}
              <tr className="ct-row-dates">
                {calendarSlots.map((slot) => (
                  <th
                    key={`${slot.key}-dt`}
                    scope="col"
                    className={[
                      'ct-date-cell',
                      slot.dayNum === null ? 'is-pad' : '',
                      slot.isToday ? 'is-today' : '',
                      slot.isWeekEnd ? 'ct-week-sep' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    {slot.dayNum !== null ? slot.dayNum : ''}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {entries.length === 0 ? (
                <tr>
                  <td
                    colSpan={calendarSlots.length + 1}
                    className="ct-empty-row"
                  >
                    No entries yet — type an entry name above (such as Walking, Face Massage, or Reading) and press <strong>Add Entry</strong>.
                  </td>
                </tr>
              ) : (
                entries.map((entry) => {
                  const isEditing = editingEntryId === entry.id;

                  return (
                    <tr key={entry.id} className="ct-entry-row">
                      <th scope="row" className="ct-sticky-col ct-entry-cell">
                        {isEditing ? (
                          <div className="ct-inline-edit">
                            <input
                              type="text"
                              className="ct-inline-edit-input"
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleSaveRename(entry.id);
                                } else if (e.key === 'Escape') {
                                  cancelEditing();
                                }
                              }}
                              aria-label="Edit entry name"
                              autoFocus
                            />
                            <button
                              type="button"
                              className="btn-icon ct-mini-action"
                              onClick={() => handleSaveRename(entry.id)}
                              disabled={savingRename}
                              aria-label="Save name"
                              title="Save"
                            >
                              <Check size={13} />
                            </button>
                            <button
                              type="button"
                              className="btn-icon ct-mini-action"
                              onClick={cancelEditing}
                              aria-label="Cancel rename"
                              title="Cancel"
                            >
                              <X size={13} />
                            </button>
                          </div>
                        ) : (
                          <div className="ct-entry-label-wrap">
                            <span className="ct-entry-title" title={entry.name}>
                              {entry.name}
                            </span>
                            <div className="ct-entry-actions">
                              <button
                                type="button"
                                className="btn-icon ct-mini-action"
                                onClick={() => startEditing(entry)}
                                aria-label={`Edit ${entry.name}`}
                                title="Edit entry name"
                              >
                                <Pencil size={12} />
                              </button>
                              <button
                                type="button"
                                className="btn-icon ct-mini-action"
                                onClick={() => setDeletingEntry(entry)}
                                aria-label={`Delete ${entry.name}`}
                                title="Delete entry"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </div>
                        )}
                      </th>

                      {calendarSlots.map((slot) => {
                        if (!slot.iso || slot.dayNum === null) {
                          return (
                            <td
                              key={`${entry.id}-${slot.key}`}
                              className={`ct-grid-td is-pad${
                                slot.isWeekEnd ? ' ct-week-sep' : ''
                              }`}
                              aria-hidden="true"
                            />
                          );
                        }

                        const status = statusMap.get(`${entry.id}:${slot.iso}`) || null;

                        return (
                          <td
                            key={`${entry.id}-${slot.iso}`}
                            className={`ct-grid-td${slot.isToday ? ' is-today' : ''}${
                              slot.isWeekEnd ? ' ct-week-sep' : ''
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleToggleCell(entry, slot.iso!)}
                              className={[
                                'ct-cell-square',
                                status === 'consistent'
                                  ? 'is-consistent'
                                  : status === 'inconsistent'
                                  ? 'is-inconsistent'
                                  : 'is-unmarked',
                                slot.isToday ? 'is-today' : '',
                              ]
                                .filter(Boolean)
                                .join(' ')}
                              aria-label={`${entry.name}, ${slot.weekdayFull} ${activeMonthLabel.split(' ')[0]} ${slot.dayNum}: ${
                                status === 'consistent'
                                  ? 'Completed / Consistent'
                                  : status === 'inconsistent'
                                  ? 'Not completed / Not consistent'
                                  : 'Not marked yet'
                              }`}
                              title={`${entry.name} · ${slot.weekdayShort} ${slot.dayNum}: ${
                                status === 'consistent'
                                  ? 'Completed / Consistent'
                                  : status === 'inconsistent'
                                  ? 'Not completed'
                                  : 'Click to mark'
                              }`}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <p className="ct-sheet-hint">
          Tap any square to cycle: Neutral → Green (Completed) → Red (Not completed) → Neutral. Scroll horizontally to view the full month.
        </p>
      </div>

      {/* ── Delete Entry Confirmation Modal ─────────────────────── */}
      {deletingEntry && (
        <Modal title="Delete Consistency Entry" onClose={() => setDeletingEntry(null)}>
          <div className="ct-modal-form">
            <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--text)' }}>
              Delete <strong>{deletingEntry.name}</strong>? This permanently removes the entry
              and all of its daily tracking records across every month.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setDeletingEntry(null)}
                disabled={deleting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn ct-danger-btn"
                onClick={handleConfirmDelete}
                disabled={deleting}
              >
                {deleting ? 'Deleting…' : 'Delete Entry'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
