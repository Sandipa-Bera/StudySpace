import React, { useEffect, useMemo, useState } from 'react';
import {
  eachDayOfInterval,
  endOfMonth,
  format,
  getDay,
  getDaysInMonth,
  startOfMonth,
} from 'date-fns';
import {
  Award,
  BarChart3,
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

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function mondayOffset(date: Date): number {
  return (getDay(date) + 6) % 7;
}

function formatPct(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}

function nextCycleStatus(current: ConsistencyStatus | null): ConsistencyStatus | null {
  if (current === null) return 'consistent';
  if (current === 'consistent') return 'inconsistent';
  return null;
}

export function ConsistencyTrackerSection() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [today] = useState<Date>(() => new Date());
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth() + 1;
  const todayISO = useMemo(() => format(today, 'yyyy-MM-dd'), [today]);

  const initialCached = user
    ? consistencyService.getCachedData(user.id)
    : { goals: [], logs: [] };

  const [goals, setGoals] = useState<ConsistencyGoal[]>(initialCached.goals);
  const [logs, setLogs] = useState<ConsistencyDailyLog[]>(initialCached.logs);
  const [setupWarning, setSetupWarning] = useState('');

  const [viewMode, setViewMode] = useState<'monthly' | 'yearly'>('monthly');
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedMonth, setSelectedMonth] = useState<number>(currentMonth);
  const [selectedYearlyGoalKey, setSelectedYearlyGoalKey] = useState<string>('');

  // Add Goal modal (only Goal Name + Month/Year)
  const [showAddModal, setShowAddModal] = useState(false);
  const [newGoalName, setNewGoalName] = useState('');
  const [newGoalMonth, setNewGoalMonth] = useState<number>(currentMonth);
  const [newGoalYear, setNewGoalYear] = useState<number>(currentYear);
  const [savingGoal, setSavingGoal] = useState(false);

  // Edit goal name modal
  const [editingGoal, setEditingGoal] = useState<ConsistencyGoal | null>(null);
  const [editGoalName, setEditGoalName] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete goal confirm modal
  const [deletingGoal, setDeletingGoal] = useState<ConsistencyGoal | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!user) return;
    let active = true;
    consistencyService
      .getAllData(user.id)
      .then((res) => {
        if (!active) return;
        setGoals(res.goals);
        setLogs(res.logs);
        setSetupWarning(res.setupWarning);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user]);

  // Map `${goalId}:${YYYY-MM-DD}` -> ConsistencyStatus
  const statusByGoalAndDate = useMemo(() => {
    const map = new Map<string, ConsistencyStatus>();
    for (const row of logs) {
      map.set(`${row.goal_id}:${row.entry_date}`, row.status);
    }
    return map;
  }, [logs]);

  // Goals matching the selected month & year
  const activeMonthGoals = useMemo(() => {
    return goals.filter(
      (g) => g.target_year === selectedYear && g.target_month === selectedMonth
    );
  }, [goals, selectedYear, selectedMonth]);

  // Distinct goal names across history for quick carry-over & yearly overview
  const distinctGoalGroups = useMemo(() => {
    const groups = new Map<string, { key: string; displayName: string; goalIds: Set<string> }>();
    for (const g of goals) {
      const key = g.name.trim().toLowerCase();
      if (!key) continue;
      const existing = groups.get(key);
      if (existing) {
        existing.goalIds.add(g.id);
      } else {
        groups.set(key, {
          key,
          displayName: g.name.trim(),
          goalIds: new Set([g.id]),
        });
      }
    }
    return Array.from(groups.values());
  }, [goals]);

  // Goals existing in other months that could be continued in the currently selected month
  const carryOverCandidates = useMemo(() => {
    const activeKeys = new Set(activeMonthGoals.map((g) => g.name.trim().toLowerCase()));
    return distinctGoalGroups.filter((grp) => !activeKeys.has(grp.key));
  }, [activeMonthGoals, distinctGoalGroups]);

  const effectiveYearlyGoalKey = useMemo(() => {
    if (
      selectedYearlyGoalKey &&
      distinctGoalGroups.some((g) => g.key === selectedYearlyGoalKey)
    ) {
      return selectedYearlyGoalKey;
    }
    return distinctGoalGroups[0]?.key || '';
  }, [selectedYearlyGoalKey, distinctGoalGroups]);

  const activeYearlyGroup = useMemo(() => {
    return distinctGoalGroups.find((g) => g.key === effectiveYearlyGoalKey) || null;
  }, [distinctGoalGroups, effectiveYearlyGoalKey]);

  // Month calendar interval & days count
  const monthStartDate = useMemo(
    () => startOfMonth(new Date(selectedYear, selectedMonth - 1, 1)),
    [selectedYear, selectedMonth]
  );
  const monthDays = useMemo(
    () => eachDayOfInterval({ start: monthStartDate, end: endOfMonth(monthStartDate) }),
    [monthStartDate]
  );
  const totalDaysInSelectedMonth = useMemo(
    () => getDaysInMonth(monthStartDate),
    [monthStartDate]
  );
  const leadingEmptyCount = useMemo(() => mondayOffset(monthStartDate), [monthStartDate]);

  const handleToggleDay = async (goal: ConsistencyGoal, dateISO: string) => {
    if (!user) return;
    const key = `${goal.id}:${dateISO}`;
    const current = statusByGoalAndDate.get(key) || null;
    const nextStatus = nextCycleStatus(current);

    // Immediate optimistic update
    const now = new Date().toISOString();
    setLogs((prev) => {
      if (nextStatus === null) {
        return prev.filter((l) => !(l.goal_id === goal.id && l.entry_date === dateISO));
      }
      const idx = prev.findIndex((l) => l.goal_id === goal.id && l.entry_date === dateISO);
      if (idx >= 0) {
        return prev.map((l, i) => (i === idx ? { ...l, status: nextStatus, updated_at: now } : l));
      }
      return [
        ...prev,
        {
          id: `temp_${goal.id}_${dateISO}`,
          goal_id: goal.id,
          user_id: user.id,
          entry_date: dateISO,
          status: nextStatus,
          created_at: now,
          updated_at: now,
        },
      ];
    });

    try {
      const res = await consistencyService.setDayStatus(user.id, goal.id, dateISO, nextStatus);
      if (res.warning) setSetupWarning(res.warning);
      if (res.log) {
        setLogs((prev) =>
          prev.map((l) =>
            l.goal_id === goal.id && l.entry_date === dateISO ? res.log! : l
          )
        );
      }
    } catch {
      showToast('Could not save consistency status.', 'error');
    }
  };

  const openAddGoalModal = () => {
    setNewGoalName('');
    setNewGoalMonth(selectedMonth);
    setNewGoalYear(selectedYear);
    setShowAddModal(true);
  };

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const clean = newGoalName.trim();
    if (!clean) {
      showToast('Please enter a goal or habit name.', 'error');
      return;
    }

    // Prevent exact duplicate goal in the same month & year
    const duplicate = goals.find(
      (g) =>
        g.target_year === newGoalYear &&
        g.target_month === newGoalMonth &&
        g.name.trim().toLowerCase() === clean.toLowerCase()
    );
    if (duplicate) {
      setSelectedYear(newGoalYear);
      setSelectedMonth(newGoalMonth);
      setViewMode('monthly');
      setShowAddModal(false);
      showToast(`"${duplicate.name}" is already in ${MONTH_NAMES[newGoalMonth - 1]} ${newGoalYear}.`);
      return;
    }

    setSavingGoal(true);
    try {
      const res = await consistencyService.createGoal(user.id, clean, newGoalYear, newGoalMonth);
      setGoals((prev) => [...prev, res.goal]);
      if (res.warning) setSetupWarning(res.warning);
      setSelectedYear(newGoalYear);
      setSelectedMonth(newGoalMonth);
      setViewMode('monthly');
      setSelectedYearlyGoalKey(clean.toLowerCase());
      setShowAddModal(false);
      showToast(`Added "${res.goal.name}" for ${MONTH_NAMES[newGoalMonth - 1]} ${newGoalYear}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create goal.', 'error');
    } finally {
      setSavingGoal(false);
    }
  };

  const handleCarryOverGoal = async (goalName: string) => {
    if (!user) return;
    try {
      const res = await consistencyService.createGoal(
        user.id,
        goalName,
        selectedYear,
        selectedMonth
      );
      setGoals((prev) => [...prev, res.goal]);
      if (res.warning) setSetupWarning(res.warning);
      showToast(`Added "${goalName}" to ${MONTH_NAMES[selectedMonth - 1]} ${selectedYear}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to add goal.', 'error');
    }
  };

  const handleSaveGoalRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !editingGoal) return;
    const clean = editGoalName.trim();
    if (!clean) {
      showToast('Goal name cannot be empty.', 'error');
      return;
    }
    setSavingEdit(true);
    try {
      const updated = await consistencyService.renameGoal(user.id, editingGoal.id, clean);
      setGoals((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
      setEditingGoal(null);
      showToast('Goal name updated');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to rename goal.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDeleteGoal = async () => {
    if (!user || !deletingGoal) return;
    setDeleting(true);
    try {
      await consistencyService.deleteGoal(user.id, deletingGoal.id);
      setGoals((prev) => prev.filter((g) => g.id !== deletingGoal.id));
      setLogs((prev) => prev.filter((l) => l.goal_id !== deletingGoal.id));
      setDeletingGoal(null);
      showToast('Goal deleted');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete goal.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const stepMonth = (delta: number) => {
    const dt = new Date(selectedYear, selectedMonth - 1 + delta, 1);
    setSelectedYear(dt.getFullYear());
    setSelectedMonth(dt.getMonth() + 1);
  };

  // Yearly statistics for activeYearlyGroup across all 12 months of selectedYear
  const yearlyOverview = useMemo(() => {
    const emptyMonths = MONTH_NAMES.map((name, idx) => ({
      monthNum: idx + 1,
      name,
      shortName: name.slice(0, 3),
      daysInMonth: getDaysInMonth(new Date(selectedYear, idx, 1)),
      consistent: 0,
      inconsistent: 0,
      pct: 0,
    }));

    if (!activeYearlyGroup) {
      const totalDaysInYear = emptyMonths.reduce((acc, m) => acc + m.daysInMonth, 0);
      return {
        months: emptyMonths,
        totalConsistent: 0,
        totalInconsistent: 0,
        totalDaysInYear,
        overallPct: 0,
        bestMonth: null as (typeof emptyMonths)[number] | null,
      };
    }

    const prefix = `${selectedYear}-`;
    // Track per-date status for the goal group (deduplicated across date if ever split)
    const dedupByDate = new Map<string, ConsistencyStatus>();
    for (const row of logs) {
      if (!activeYearlyGroup.goalIds.has(row.goal_id)) continue;
      if (!row.entry_date.startsWith(prefix)) continue;
      const prev = dedupByDate.get(row.entry_date);
      if (prev !== 'consistent') {
        dedupByDate.set(row.entry_date, row.status);
      }
    }

    for (const [dateStr, status] of dedupByDate.entries()) {
      const mIdx = Number(dateStr.slice(5, 7)) - 1;
      const bucket = emptyMonths[mIdx];
      if (!bucket) continue;
      if (status === 'consistent') bucket.consistent += 1;
      else if (status === 'inconsistent') bucket.inconsistent += 1;
    }

    let totalConsistent = 0;
    let totalInconsistent = 0;
    let totalDaysInYear = 0;
    let bestMonth: (typeof emptyMonths)[number] | null = null;

    for (const m of emptyMonths) {
      m.pct = (m.consistent / m.daysInMonth) * 100;
      totalConsistent += m.consistent;
      totalInconsistent += m.inconsistent;
      totalDaysInYear += m.daysInMonth;

      if (m.consistent > 0) {
        if (
          !bestMonth ||
          m.pct > bestMonth.pct ||
          (m.pct === bestMonth.pct && m.consistent > bestMonth.consistent)
        ) {
          bestMonth = m;
        }
      }
    }

    const overallPct =
      totalDaysInYear > 0 ? (totalConsistent / totalDaysInYear) * 100 : 0;

    return {
      months: emptyMonths,
      totalConsistent,
      totalInconsistent,
      totalDaysInYear,
      overallPct,
      bestMonth,
    };
  }, [activeYearlyGroup, logs, selectedYear]);

  const yearOptions = useMemo(() => {
    const base = new Set<number>([currentYear - 1, currentYear, currentYear + 1, selectedYear]);
    for (const g of goals) base.add(g.target_year);
    return Array.from(base).sort((a, b) => a - b);
  }, [currentYear, selectedYear, goals]);

  if (!user) return null;

  return (
    <section
      id="consistency-tracker"
      className="ct-section"
      aria-label="Consistency Tracker"
    >
      {/* ── Subsection B Header ───────────────────────────────── */}
      <div className="ct-section-head">
        <div>
          <span className="ed-eyebrow">Subsection B · Goal Tracking</span>
          <h2 className="ct-section-title">Consistency Tracker</h2>
          <p className="ct-section-lead">
            Track daily consistency for your personal goals month by month and compare across the whole year.
          </p>
        </div>

        <button type="button" className="btn btn-primary" onClick={openAddGoalModal}>
          <Plus size={15} /> Add Goal
        </button>
      </div>

      {/* Independent Consistency Legend (strictly Consistent / Not Consistent / Unmarked) */}
      <div className="ct-legend-bar" aria-label="Consistency colour legend">
        <span className="ct-legend-item">
          <span className="ct-box-dot is-consistent" aria-hidden="true" />
          <span>Green – Consistent (Yes)</span>
        </span>
        <span className="ct-legend-item">
          <span className="ct-box-dot is-inconsistent" aria-hidden="true" />
          <span>Red – Not Consistent (No)</span>
        </span>
        <span className="ct-legend-item">
          <span className="ct-box-dot is-unmarked" aria-hidden="true" />
          <span>Neutral – Not Marked Yet</span>
        </span>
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

      {/* ── View Switcher + Period Controls ───────────────────── */}
      <div className="ct-controls-bar">
        <div className="dc-view-tabs" role="tablist" aria-label="Consistency view mode">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'monthly'}
            className={`dc-view-tab${viewMode === 'monthly' ? ' active' : ''}`}
            onClick={() => setViewMode('monthly')}
          >
            Monthly Tracker
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'yearly'}
            className={`dc-view-tab${viewMode === 'yearly' ? ' active' : ''}`}
            onClick={() => setViewMode('yearly')}
          >
            <BarChart3 size={14} /> Yearly Overview
          </button>
        </div>

        {viewMode === 'monthly' ? (
          <div className="dc-nav-controls">
            <button
              type="button"
              className="hb-nav-arrow"
              onClick={() => stepMonth(-1)}
              aria-label="Previous month"
            >
              <ChevronLeft size={16} />
            </button>

            <div className="dc-period-title-wrap">
              <span className="ct-period-label">
                {MONTH_NAMES[selectedMonth - 1]} {selectedYear}
              </span>
              {selectedYear === currentYear && selectedMonth === currentMonth ? (
                <span className="hb-current-tag">Current</span>
              ) : (
                <button
                  type="button"
                  className="hb-jump-today-btn"
                  onClick={() => {
                    setSelectedYear(currentYear);
                    setSelectedMonth(currentMonth);
                  }}
                >
                  <RotateCcw size={12} /> Today
                </button>
              )}
            </div>

            <button
              type="button"
              className="hb-nav-arrow"
              onClick={() => stepMonth(1)}
              aria-label="Next month"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        ) : (
          <div className="dc-nav-controls">
            <button
              type="button"
              className="hb-nav-arrow"
              onClick={() => setSelectedYear((y) => y - 1)}
              aria-label="Previous year"
            >
              <ChevronLeft size={16} />
            </button>
            <div className="dc-period-title-wrap">
              <span className="ct-period-label">{selectedYear}</span>
              {selectedYear !== currentYear && (
                <button
                  type="button"
                  className="hb-jump-today-btn"
                  onClick={() => setSelectedYear(currentYear)}
                >
                  <RotateCcw size={12} /> {currentYear}
                </button>
              )}
            </div>
            <button
              type="button"
              className="hb-nav-arrow"
              onClick={() => setSelectedYear((y) => y + 1)}
              aria-label="Next year"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </div>

      {/* ── MONTHLY CONSISTENCY VIEW ──────────────────────────── */}
      {viewMode === 'monthly' ? (
        <div className="ct-monthly-wrap">
          {activeMonthGoals.length === 0 ? (
            <div className="ct-empty-card">
              <p className="ct-empty-title">
                No consistency goals added for {MONTH_NAMES[selectedMonth - 1]} {selectedYear} yet.
              </p>
              <p className="ct-empty-sub">
                Add a goal (for example: Study 2 hours, Exercise, or Reading) to generate its{' '}
                {totalDaysInSelectedMonth}-day calendar tracker.
              </p>
              <button type="button" className="btn btn-primary" onClick={openAddGoalModal}>
                <Plus size={15} /> Add Goal for {MONTH_NAMES[selectedMonth - 1]}
              </button>

              {carryOverCandidates.length > 0 && (
                <div className="ct-carryover-wrap">
                  <span className="ct-carryover-label">
                    Or track a goal from another month here:
                  </span>
                  <div className="ct-carryover-pills">
                    {carryOverCandidates.map((grp) => (
                      <button
                        key={grp.key}
                        type="button"
                        className="ct-carryover-btn"
                        onClick={() => handleCarryOverGoal(grp.displayName)}
                      >
                        + {grp.displayName}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="ct-goals-list">
              {activeMonthGoals.map((goal) => {
                let consistentCount = 0;
                let inconsistentCount = 0;

                for (const d of monthDays) {
                  const iso = format(d, 'yyyy-MM-dd');
                  const st = statusByGoalAndDate.get(`${goal.id}:${iso}`);
                  if (st === 'consistent') consistentCount += 1;
                  else if (st === 'inconsistent') inconsistentCount += 1;
                }

                const unmarkedCount = Math.max(
                  0,
                  totalDaysInSelectedMonth - consistentCount - inconsistentCount
                );
                const consistencyPct =
                  totalDaysInSelectedMonth > 0
                    ? (consistentCount / totalDaysInSelectedMonth) * 100
                    : 0;
                const consistentWidth =
                  totalDaysInSelectedMonth > 0
                    ? (consistentCount / totalDaysInSelectedMonth) * 100
                    : 0;
                const inconsistentWidth =
                  totalDaysInSelectedMonth > 0
                    ? (inconsistentCount / totalDaysInSelectedMonth) * 100
                    : 0;
                const unmarkedWidth = Math.max(0, 100 - consistentWidth - inconsistentWidth);

                return (
                  <article key={goal.id} className="ct-goal-card">
                    <div className="ct-goal-head">
                      <div>
                        <h3 className="ct-goal-name">{goal.name}</h3>
                        <span className="ct-goal-meta">
                          {MONTH_NAMES[selectedMonth - 1]} {selectedYear} · {totalDaysInSelectedMonth}{' '}
                          days
                        </span>
                      </div>

                      <div className="ct-goal-actions">
                        <span className="ct-pct-pill" title="Consistent days / Total days in month">
                          {formatPct(consistencyPct)} consistent
                        </span>
                        <button
                          type="button"
                          className="btn-icon"
                          onClick={() => {
                            setEditingGoal(goal);
                            setEditGoalName(goal.name);
                          }}
                          aria-label={`Edit ${goal.name}`}
                          title="Rename goal"
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          className="btn-icon"
                          onClick={() => setDeletingGoal(goal)}
                          aria-label={`Delete ${goal.name}`}
                          title="Delete goal"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <p className="ct-tap-hint">
                      Click any day box to cycle: Neutral (Unmarked) → Green (Consistent) → Red (Not Consistent) → Neutral
                    </p>

                    {/* Calendar-style 7-column Daily Tracking Boxes */}
                    <div className="ct-calendar-wrap">
                      <div className="ct-weekdays-row" aria-hidden="true">
                        {WEEKDAYS_SHORT.map((wd) => (
                          <span key={wd}>{wd}</span>
                        ))}
                      </div>

                      <div className="ct-days-grid">
                        {Array.from({ length: leadingEmptyCount }).map((_, idx) => (
                          <span
                            key={`cblank-${idx}`}
                            className="ct-day-blank"
                            aria-hidden="true"
                          />
                        ))}

                        {monthDays.map((dateObj) => {
                          const iso = format(dateObj, 'yyyy-MM-dd');
                          const dayNum = dateObj.getDate();
                          const status =
                            statusByGoalAndDate.get(`${goal.id}:${iso}`) || null;
                          const isToday = iso === todayISO;

                          return (
                            <button
                              key={iso}
                              type="button"
                              onClick={() => handleToggleDay(goal, iso)}
                              className={[
                                'ct-day-box',
                                status === 'consistent'
                                  ? 'is-consistent'
                                  : status === 'inconsistent'
                                  ? 'is-inconsistent'
                                  : 'is-unmarked',
                                isToday ? 'is-today' : '',
                              ]
                                .filter(Boolean)
                                .join(' ')}
                              aria-label={`${goal.name}, ${format(
                                dateObj,
                                'MMMM d, yyyy'
                              )}: ${
                                status === 'consistent'
                                  ? 'Consistent'
                                  : status === 'inconsistent'
                                  ? 'Not consistent'
                                  : 'Not marked yet'
                              }`}
                              title={`${format(dateObj, 'MMM d')}: ${
                                status === 'consistent'
                                  ? 'Consistent (Yes)'
                                  : status === 'inconsistent'
                                  ? 'Not Consistent (No)'
                                  : 'Not marked yet'
                              }`}
                            >
                              {dayNum}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Monthly Statistics & Visual Graph */}
                    <div className="ct-month-stats-panel">
                      <div className="ct-stats-row">
                        <div className="ct-stat-chip is-consistent">
                          <strong>{consistentCount}</strong>
                          <span>Consistent</span>
                        </div>
                        <div className="ct-stat-chip is-inconsistent">
                          <strong>{inconsistentCount}</strong>
                          <span>Inconsistent</span>
                        </div>
                        <div className="ct-stat-chip is-unmarked">
                          <strong>{unmarkedCount}</strong>
                          <span>Unmarked</span>
                        </div>
                        <div className="ct-stat-chip ct-stat-pct">
                          <strong>{formatPct(consistencyPct)}</strong>
                          <span>Consistency</span>
                        </div>
                      </div>

                      <div
                        className="ct-month-graph"
                        aria-label={`Monthly breakdown graph for ${goal.name}: ${consistentCount} consistent, ${inconsistentCount} inconsistent, ${unmarkedCount} unmarked`}
                      >
                        <div className="ct-stacked-bar">
                          {consistentCount > 0 && (
                            <div
                              className="ct-bar-seg is-consistent"
                              style={{ width: `${consistentWidth}%` }}
                              title={`Consistent: ${consistentCount} days`}
                            />
                          )}
                          {inconsistentCount > 0 && (
                            <div
                              className="ct-bar-seg is-inconsistent"
                              style={{ width: `${inconsistentWidth}%` }}
                              title={`Inconsistent: ${inconsistentCount} days`}
                            />
                          )}
                          {unmarkedCount > 0 && (
                            <div
                              className="ct-bar-seg is-unmarked"
                              style={{ width: `${unmarkedWidth}%` }}
                              title={`Unmarked: ${unmarkedCount} days`}
                            />
                          )}
                        </div>

                        <div className="ct-bars-breakdown">
                          <div className="ct-bar-row">
                            <span className="ct-bar-label">Consistent</span>
                            <div className="ct-bar-track">
                              <div
                                className="ct-bar-fill is-consistent"
                                style={{ width: `${consistentWidth}%` }}
                              />
                            </div>
                            <span className="ct-bar-val">{consistentCount}d</span>
                          </div>
                          <div className="ct-bar-row">
                            <span className="ct-bar-label">Inconsistent</span>
                            <div className="ct-bar-track">
                              <div
                                className="ct-bar-fill is-inconsistent"
                                style={{ width: `${inconsistentWidth}%` }}
                              />
                            </div>
                            <span className="ct-bar-val">{inconsistentCount}d</span>
                          </div>
                          <div className="ct-bar-row">
                            <span className="ct-bar-label">Unmarked</span>
                            <div className="ct-bar-track">
                              <div
                                className="ct-bar-fill is-unmarked"
                                style={{ width: `${unmarkedWidth}%` }}
                              />
                            </div>
                            <span className="ct-bar-val">{unmarkedCount}d</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}

              {carryOverCandidates.length > 0 && (
                <div className="ct-carryover-inline">
                  <span>Continue another goal in {MONTH_NAMES[selectedMonth - 1]}:</span>
                  {carryOverCandidates.map((grp) => (
                    <button
                      key={grp.key}
                      type="button"
                      className="ct-carryover-btn"
                      onClick={() => handleCarryOverGoal(grp.displayName)}
                    >
                      + {grp.displayName}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* ── YEARLY CONSISTENCY OVERVIEW ───────────────────────── */
        <div className="ct-yearly-wrap">
          {distinctGoalGroups.length === 0 ? (
            <div className="ct-empty-card">
              <p className="ct-empty-title">No consistency goals recorded yet.</p>
              <p className="ct-empty-sub">
                Add a consistency goal first to view its 12-month progress and comparison graph.
              </p>
              <button type="button" className="btn btn-primary" onClick={openAddGoalModal}>
                <Plus size={15} /> Add Goal
              </button>
            </div>
          ) : (
            <div className="ct-yearly-card">
              {/* Goal Selector Tabs for Yearly Overview */}
              <div className="ct-yearly-goal-selector" aria-label="Select goal for yearly overview">
                <span className="ct-selector-label">Goal:</span>
                <div className="ct-goal-pills">
                  {distinctGoalGroups.map((grp) => (
                    <button
                      key={grp.key}
                      type="button"
                      className={`ct-goal-pill${
                        activeYearlyGroup?.key === grp.key ? ' active' : ''
                      }`}
                      onClick={() => setSelectedYearlyGoalKey(grp.key)}
                    >
                      {grp.displayName}
                    </button>
                  ))}
                </div>
              </div>

              {/* 4 Yearly Overview Stat Cards */}
              <div className="ct-yearly-metrics">
                <div className="ct-yearly-metric">
                  <span className="ct-metric-num is-consistent-text">
                    {yearlyOverview.totalConsistent}
                  </span>
                  <span className="ct-metric-label">Consistent Days ({selectedYear})</span>
                </div>
                <div className="ct-yearly-metric">
                  <span className="ct-metric-num is-inconsistent-text">
                    {yearlyOverview.totalInconsistent}
                  </span>
                  <span className="ct-metric-label">Inconsistent Days ({selectedYear})</span>
                </div>
                <div className="ct-yearly-metric">
                  <span className="ct-metric-num">{formatPct(yearlyOverview.overallPct)}</span>
                  <span className="ct-metric-label">Overall Yearly Consistency</span>
                </div>
                <div className="ct-yearly-metric">
                  <span className="ct-metric-num ct-best-month">
                    {yearlyOverview.bestMonth ? (
                      <>
                        <Award size={15} /> {yearlyOverview.bestMonth.shortName} (
                        {formatPct(yearlyOverview.bestMonth.pct)})
                      </>
                    ) : (
                      '—'
                    )}
                  </span>
                  <span className="ct-metric-label">Best-Performing Month</span>
                </div>
              </div>

              {/* 12-Month Yearly Comparison Bar Graph */}
              <div
                className="ct-yearly-chart"
                aria-label={`Yearly consistency comparison graph for ${
                  activeYearlyGroup?.displayName || 'goal'
                } in ${selectedYear}`}
              >
                {yearlyOverview.months.map((m) => {
                  const isBest =
                    yearlyOverview.bestMonth?.monthNum === m.monthNum && m.consistent > 0;
                  const barHeightPct = m.consistent > 0 ? Math.max(6, Math.round(m.pct)) : 0;

                  return (
                    <button
                      key={m.monthNum}
                      type="button"
                      className={`ct-chart-col${isBest ? ' is-best' : ''}`}
                      onClick={() => {
                        setSelectedMonth(m.monthNum);
                        setViewMode('monthly');
                      }}
                      title={`${m.name} ${selectedYear}: ${formatPct(m.pct)} (${
                        m.consistent
                      } consistent, ${m.inconsistent} inconsistent out of ${m.daysInMonth} days)`}
                    >
                      <span className="ct-chart-pct">
                        {m.consistent > 0 ? formatPct(m.pct) : '0%'}
                      </span>
                      <div className="ct-chart-track">
                        <div
                          className="ct-chart-fill"
                          style={{ height: `${barHeightPct}%` }}
                        />
                      </div>
                      <span className="ct-chart-month">{m.shortName}</span>
                      <span className="ct-chart-counts">
                        <em className="is-consistent-text">{m.consistent}</em>
                        <span>/</span>
                        <em className="is-inconsistent-text">{m.inconsistent}</em>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Add Goal Modal (Strictly Goal Name + Month only) ───── */}
      {showAddModal && (
        <Modal title="Add Consistency Goal" onClose={() => setShowAddModal(false)}>
          <form className="ct-modal-form" onSubmit={handleCreateGoal}>
            <div className="form-group">
              <label className="form-label" htmlFor="ct-goal-name">
                Goal / Habit Name
              </label>
              <input
                id="ct-goal-name"
                type="text"
                className="form-input"
                placeholder="e.g. Morning Study, Reading, Exercise…"
                value={newGoalName}
                onChange={(e) => setNewGoalName(e.target.value)}
                autoFocus
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="ct-goal-month">
                Month
              </label>
              <div className="ct-month-select-pair">
                <select
                  id="ct-goal-month"
                  className="form-select"
                  value={newGoalMonth}
                  onChange={(e) => setNewGoalMonth(Number(e.target.value))}
                >
                  {MONTH_NAMES.map((mName, idx) => (
                    <option key={mName} value={idx + 1}>
                      {mName}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Year"
                  className="form-select"
                  value={newGoalYear}
                  onChange={(e) => setNewGoalYear(Number(e.target.value))}
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
              <span className="ct-field-note">
                Generates{' '}
                {getDaysInMonth(new Date(newGoalYear, newGoalMonth - 1, 1))} daily
                boxes automatically for {MONTH_NAMES[newGoalMonth - 1]} {newGoalYear}.
              </span>
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowAddModal(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingGoal}>
                {savingGoal ? 'Adding…' : 'Create Goal'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ── Edit Goal Name Modal ───────────────────────────────── */}
      {editingGoal && (
        <Modal title="Edit Goal Name" onClose={() => setEditingGoal(null)}>
          <form className="ct-modal-form" onSubmit={handleSaveGoalRename}>
            <div className="form-group">
              <label className="form-label" htmlFor="ct-edit-goal-name">
                Goal / Habit Name
              </label>
              <input
                id="ct-edit-goal-name"
                type="text"
                className="form-input"
                value={editGoalName}
                onChange={(e) => setEditGoalName(e.target.value)}
                autoFocus
                required
              />
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setEditingGoal(null)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingEdit}>
                {savingEdit ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ── Delete Goal Confirmation Modal ─────────────────────── */}
      {deletingGoal && (
        <Modal title="Delete Goal" onClose={() => setDeletingGoal(null)}>
          <div className="ct-modal-form">
            <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--text)' }}>
              Delete <strong>{deletingGoal.name}</strong> for{' '}
              {MONTH_NAMES[deletingGoal.target_month - 1]} {deletingGoal.target_year}? This
              removes its daily consistency records for that month.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setDeletingGoal(null)}
                disabled={deleting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn ct-danger-btn"
                onClick={handleConfirmDeleteGoal}
                disabled={deleting}
              >
                {deleting ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
