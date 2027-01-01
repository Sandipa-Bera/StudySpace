import React, { useEffect, useMemo, useState } from 'react';
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  format,
  getDay,
  getDaysInMonth,
  startOfMonth,
  subMonths,
} from 'date-fns';
import { Check, ChevronLeft, ChevronRight, RotateCcw, X } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { dayColorsService } from '../services/dayColors.service';
import { Modal } from '../components/ui/Modal';
import { LoadingState } from '../components/ui/LoadingState';
import { ConsistencyTrackerSection } from '../components/colours/ConsistencyTrackerSection';
import type { DayColour, DayColourEntry } from '../types';

const WEEKDAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEKDAYS_SINGLE = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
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

function mondayOffset(date: Date): number {
  // JS getDay(): 0 = Sun, 1 = Mon ... 6 = Sat -> convert to 0 = Mon ... 6 = Sun
  return (getDay(date) + 6) % 7;
}

function formatReadableISO(dateISO: string): string {
  try {
    const [y, m, d] = dateISO.split('-').map(Number);
    if (!y || !m || !d) return dateISO;
    return format(new Date(y, m - 1, d), 'EEEE, MMMM d, yyyy');
  } catch {
    return dateISO;
  }
}

export function DaysInColoursPage() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [todayDate] = useState<Date>(() => new Date());
  const todayISO = useMemo(() => format(todayDate, 'yyyy-MM-dd'), [todayDate]);
  const currentYear = todayDate.getFullYear();
  const currentMonthKey = useMemo(() => format(todayDate, 'yyyy-MM'), [todayDate]);

  const [entries, setEntries] = useState<DayColourEntry[]>(() =>
    user ? dayColorsService.getCachedEntries(user.id) : []
  );
  const [loading, setLoading] = useState(() =>
    user ? dayColorsService.getCachedEntries(user.id).length === 0 : true
  );
  const [setupWarning, setSetupWarning] = useState('');

  const [viewMode, setViewMode] = useState<'monthly' | 'yearly'>('monthly');
  const [monthAnchor, setMonthAnchor] = useState<Date>(() => startOfMonth(new Date()));
  const [selectedYear, setSelectedYear] = useState<number>(() => new Date().getFullYear());
  const [editingDateISO, setEditingDateISO] = useState<string | null>(null);
  const [savingDateISO, setSavingDateISO] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    dayColorsService
      .getAllEntries(user.id)
      .then(({ entries: loaded, setupWarning: warn }) => {
        if (!active) return;
        setEntries(loaded);
        setSetupWarning(warn);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user]);

  const colourByDate = useMemo(() => {
    const map = new Map<string, DayColour>();
    for (const item of entries) {
      map.set(item.entry_date, item.colour);
    }
    return map;
  }, [entries]);

  const handleSelectColour = async (dateISO: string, colour: DayColour) => {
    if (!user || savingDateISO === dateISO) return;
    setSavingDateISO(dateISO);

    // Immediate local UI update
    const now = new Date().toISOString();
    setEntries((prev) => {
      const idx = prev.findIndex((e) => e.entry_date === dateISO);
      if (idx >= 0) {
        return prev.map((e, i) => (i === idx ? { ...e, colour, updated_at: now } : e));
      }
      return [
        ...prev,
        {
          id: `temp_${dateISO}`,
          user_id: user.id,
          entry_date: dateISO,
          colour,
          created_at: now,
          updated_at: now,
        },
      ];
    });
    setEditingDateISO(null);

    try {
      const res = await dayColorsService.setDayColour(user.id, dateISO, colour);
      setEntries((prev) => prev.map((e) => (e.entry_date === dateISO ? res.entry : e)));
      if (res.warning) {
        setSetupWarning(res.warning);
      }
    } catch {
      showToast('Could not save colour right now.', 'error');
    } finally {
      setSavingDateISO(null);
    }
  };

  const handleClearDate = async (dateISO: string) => {
    if (!user || savingDateISO === dateISO) return;
    setSavingDateISO(dateISO);
    setEntries((prev) => prev.filter((e) => e.entry_date !== dateISO));
    setEditingDateISO(null);
    try {
      await dayColorsService.clearDayColour(user.id, dateISO);
    } catch {
      showToast('Could not clear selection.', 'error');
    } finally {
      setSavingDateISO(null);
    }
  };

  // Monthly calendar data & summary
  const activeMonthKey = format(monthAnchor, 'yyyy-MM');
  const activeMonthLabel = format(monthAnchor, 'MMMM yyyy');
  const isCurrentMonth = activeMonthKey === currentMonthKey;

  const monthDays = useMemo(() => {
    const start = startOfMonth(monthAnchor);
    const end = endOfMonth(monthAnchor);
    return eachDayOfInterval({ start, end });
  }, [monthAnchor]);

  const monthLeadingEmpty = useMemo(() => mondayOffset(startOfMonth(monthAnchor)), [monthAnchor]);

  const monthlySummary = useMemo(() => {
    let green = 0;
    let red = 0;
    const totalDays = getDaysInMonth(monthAnchor);
    for (const d of monthDays) {
      const c = colourByDate.get(format(d, 'yyyy-MM-dd'));
      if (c === 'green') green += 1;
      else if (c === 'red') red += 1;
    }
    return {
      green,
      red,
      unrecorded: Math.max(0, totalDays - green - red),
    };
  }, [monthAnchor, monthDays, colourByDate]);

  // Yearly summary & 12 months grid data
  const yearSummary = useMemo(() => {
    let green = 0;
    let red = 0;
    const prefix = `${selectedYear}-`;
    for (const item of entries) {
      if (!item.entry_date.startsWith(prefix)) continue;
      if (item.colour === 'green') green += 1;
      else if (item.colour === 'red') red += 1;
    }
    const recorded = green + red;
    return {
      green,
      red,
      recorded,
      greenPct: recorded > 0 ? Math.round((green / recorded) * 100) : 0,
    };
  }, [entries, selectedYear]);

  const yearMonthsData = useMemo(() => {
    return Array.from({ length: 12 }, (_, monthIdx) => {
      const start = new Date(selectedYear, monthIdx, 1);
      const end = endOfMonth(start);
      const days = eachDayOfInterval({ start, end });
      const offset = mondayOffset(start);
      let green = 0;
      let red = 0;

      const cells = days.map((d) => {
        const iso = format(d, 'yyyy-MM-dd');
        const colour = colourByDate.get(iso) || null;
        if (colour === 'green') green += 1;
        else if (colour === 'red') red += 1;
        return {
          iso,
          dayNum: d.getDate(),
          colour,
          isToday: iso === todayISO,
        };
      });

      return {
        monthIdx,
        name: MONTH_NAMES[monthIdx],
        shortName: MONTH_NAMES[monthIdx].slice(0, 3),
        offset,
        cells,
        green,
        red,
      };
    });
  }, [selectedYear, colourByDate, todayISO]);

  const todayColour = colourByDate.get(todayISO) || null;
  const modalSelectedColour = editingDateISO ? colourByDate.get(editingDateISO) || null : null;

  if (!user) return null;
  if (loading && entries.length === 0) {
    return <LoadingState message="Opening your colour calendar…" />;
  }

  return (
    <div className="ed-page-wrap dc-page">
      {/* ── Editorial Page Header ─────────────────────────────── */}
        <header className="ed-page-intro dc-page-header">
        <div>
          <span className="ed-eyebrow">Daily Colour &amp; Consistency Journal</span>
          <h1 className="ed-page-title">My Days in Colours</h1>
          <p className="ed-page-lead">
            Track your good &amp; bad days alongside your daily goal consistency — independently in one place.
          </p>
        </div>
      </header>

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

      {/* ── Quick Subsection Links ────────────────────────────── */}
      <nav className="dc-subsection-nav" aria-label="Color section subsections">
        <a href="#good-bad-days" className="dc-subnav-pill">
          A. Good Days / Bad Days
        </a>
        <a href="#consistency-tracker" className="dc-subnav-pill">
          B. Consistency Tracker
        </a>
      </nav>

      {/* ══ SUBSECTION A: GOOD DAYS / BAD DAYS ══════════════════ */}
      <section
        id="good-bad-days"
        className="dc-subsection-block"
        aria-label="Good Days and Bad Days"
      >
        <div className="dc-subsection-heading-row">
          <div>
            <span className="ed-eyebrow">Subsection A · Daily Mood</span>
            <h2 className="dc-subsection-title">Good Days / Bad Days</h2>
          </div>
          <div className="dc-legend" aria-label="Good and bad day colour legend">
            <span className="dc-legend-item">
              <span className="dc-swatch dc-swatch-green" aria-hidden="true" />
              <span>Green – Good Day</span>
            </span>
            <span className="dc-legend-item">
              <span className="dc-swatch dc-swatch-red" aria-hidden="true" />
              <span>Red – Not a Good Day</span>
            </span>
          </div>
        </div>

      {/* ── Today Quick Check-In Strip ────────────────────────── */}
      <section className="dc-today-strip" aria-label="Today's check-in">
        <div className="dc-today-info">
          <span className="dc-today-eyebrow">Today · {format(todayDate, 'EEE, MMM d')}</span>
          <span className="dc-today-prompt">
            {todayColour === 'green'
              ? 'Marked as a Good Day'
              : todayColour === 'red'
              ? 'Marked as Not a Good Day'
              : 'How was your day today?'}
          </span>
        </div>

        <div className="dc-today-actions">
          <button
            type="button"
            className={`dc-pick-btn dc-pick-green${todayColour === 'green' ? ' active' : ''}`}
            onClick={() => handleSelectColour(todayISO, 'green')}
            disabled={savingDateISO === todayISO}
          >
            <span className="dc-swatch dc-swatch-green" aria-hidden="true" />
            <span>Good Day</span>
            {todayColour === 'green' && <Check size={14} strokeWidth={2.5} />}
          </button>

          <button
            type="button"
            className={`dc-pick-btn dc-pick-red${todayColour === 'red' ? ' active' : ''}`}
            onClick={() => handleSelectColour(todayISO, 'red')}
            disabled={savingDateISO === todayISO}
          >
            <span className="dc-swatch dc-swatch-red" aria-hidden="true" />
            <span>Not a Good Day</span>
            {todayColour === 'red' && <Check size={14} strokeWidth={2.5} />}
          </button>

          {todayColour && (
            <button
              type="button"
              className="dc-clear-link"
              onClick={() => handleClearDate(todayISO)}
              disabled={savingDateISO === todayISO}
              title="Clear today's selection"
            >
              Clear
            </button>
          )}
        </div>
      </section>

      {/* ── Monthly / Yearly Segmented Tabs ───────────────────── */}
      <div className="dc-view-tabs-row">
        <div className="dc-view-tabs" role="tablist" aria-label="Calendar view">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'monthly'}
            className={`dc-view-tab${viewMode === 'monthly' ? ' active' : ''}`}
            onClick={() => setViewMode('monthly')}
          >
            Monthly Overview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'yearly'}
            className={`dc-view-tab${viewMode === 'yearly' ? ' active' : ''}`}
            onClick={() => setViewMode('yearly')}
          >
            Yearly Overview
          </button>
        </div>
      </div>

      {/* ── MONTHLY OVERVIEW ──────────────────────────────────── */}
      {viewMode === 'monthly' ? (
        <section className="dc-month-panel" aria-label={`Calendar for ${activeMonthLabel}`}>
          <div className="dc-nav-bar">
            <div className="dc-nav-controls">
              <button
                type="button"
                className="hb-nav-arrow"
                onClick={() => setMonthAnchor((prev) => subMonths(prev, 1))}
                aria-label="Previous month"
                title="Previous month"
              >
                <ChevronLeft size={16} />
              </button>

              <div className="dc-period-title-wrap">
                <h2 className="dc-period-title">{activeMonthLabel}</h2>
                {isCurrentMonth ? (
                  <span className="hb-current-tag">This month</span>
                ) : (
                  <button
                    type="button"
                    className="hb-jump-today-btn"
                    onClick={() => setMonthAnchor(startOfMonth(new Date()))}
                  >
                    <RotateCcw size={12} /> Current month
                  </button>
                )}
              </div>

              <button
                type="button"
                className="hb-nav-arrow"
                onClick={() => setMonthAnchor((prev) => addMonths(prev, 1))}
                aria-label="Next month"
                title="Next month"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            {/* Monthly Summary */}
            <div className="dc-summary-pills" aria-label="Monthly summary">
              <div className="dc-stat-pill dc-stat-green">
                <span className="dc-swatch dc-swatch-green" aria-hidden="true" />
                <strong>{monthlySummary.green}</strong>
                <span>Good</span>
              </div>
              <div className="dc-stat-pill dc-stat-red">
                <span className="dc-swatch dc-swatch-red" aria-hidden="true" />
                <strong>{monthlySummary.red}</strong>
                <span>Not good</span>
              </div>
              <div className="dc-stat-pill dc-stat-neutral">
                <span className="dc-swatch dc-swatch-neutral" aria-hidden="true" />
                <strong>{monthlySummary.unrecorded}</strong>
                <span>Unrecorded</span>
              </div>
            </div>
          </div>

          {/* 7-column Calendar Grid */}
          <div className="dc-calendar-grid-wrap">
            <div className="dc-weekdays-row" aria-hidden="true">
              {WEEKDAYS_SHORT.map((wd) => (
                <div key={wd} className="dc-weekday-label">
                  {wd}
                </div>
              ))}
            </div>

            <div className="dc-days-grid">
              {Array.from({ length: monthLeadingEmpty }).map((_, idx) => (
                <div key={`empty-${idx}`} className="dc-day-blank" aria-hidden="true" />
              ))}

              {monthDays.map((dateObj) => {
                const iso = format(dateObj, 'yyyy-MM-dd');
                const dayNum = dateObj.getDate();
                const colour = colourByDate.get(iso) || null;
                const isToday = iso === todayISO;

                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => setEditingDateISO(iso)}
                    className={[
                      'dc-day-cell',
                      colour === 'green'
                        ? 'is-green'
                        : colour === 'red'
                        ? 'is-red'
                        : 'is-empty',
                      isToday ? 'is-today' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    aria-label={`${format(dateObj, 'MMMM d, yyyy')}: ${
                      colour === 'green'
                        ? 'Good Day'
                        : colour === 'red'
                        ? 'Not a Good Day'
                        : 'Not recorded'
                    }`}
                  >
                    <span className="dc-day-number">{dayNum}</span>
                    {isToday && <span className="dc-today-dot" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>

          <p className="dc-calendar-hint">
            Tap any date to mark or update it as Green (Good Day) or Red (Not a Good Day).
          </p>
        </section>
      ) : (
        /* ── YEARLY OVERVIEW ──────────────────────────────────── */
        <section className="dc-year-panel" aria-label={`Yearly overview for ${selectedYear}`}>
          <div className="dc-nav-bar">
            <div className="dc-nav-controls">
              <button
                type="button"
                className="hb-nav-arrow"
                onClick={() => setSelectedYear((y) => y - 1)}
                aria-label="Previous year"
                title="Previous year"
              >
                <ChevronLeft size={16} />
              </button>

              <div className="dc-period-title-wrap">
                <h2 className="dc-period-title">{selectedYear}</h2>
                {selectedYear === currentYear ? (
                  <span className="hb-current-tag">This year</span>
                ) : (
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
                title="Next year"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            <div className="dc-summary-pills" aria-label="Yearly totals">
              <div className="dc-stat-pill dc-stat-green">
                <span className="dc-swatch dc-swatch-green" aria-hidden="true" />
                <strong>{yearSummary.green}</strong>
                <span>Good days</span>
              </div>
              <div className="dc-stat-pill dc-stat-red">
                <span className="dc-swatch dc-swatch-red" aria-hidden="true" />
                <strong>{yearSummary.red}</strong>
                <span>Not-so-good days</span>
              </div>
            </div>
          </div>

          {yearSummary.recorded > 0 && (
            <div className="dc-year-ratio-wrap" aria-hidden="true">
              <div className="dc-year-ratio-bar">
                <div
                  className="dc-year-ratio-green"
                  style={{ width: `${yearSummary.greenPct}%` }}
                />
                <div
                  className="dc-year-ratio-red"
                  style={{ width: `${100 - yearSummary.greenPct}%` }}
                />
              </div>
            </div>
          )}

          <div className="dc-year-grid">
            {yearMonthsData.map((m) => (
              <div key={m.monthIdx} className="dc-mini-month">
                <div className="dc-mini-month-header">
                  <button
                    type="button"
                    className="dc-mini-month-btn"
                    onClick={() => {
                      setMonthAnchor(new Date(selectedYear, m.monthIdx, 1));
                      setViewMode('monthly');
                    }}
                    title={`Open ${m.name} ${selectedYear} calendar`}
                  >
                    {m.name}
                  </button>
                  <span className="dc-mini-counts" aria-label={`${m.green} good, ${m.red} not good`}>
                    <span className="dc-mini-count-green">{m.green}</span>
                    <span className="dc-mini-count-sep">·</span>
                    <span className="dc-mini-count-red">{m.red}</span>
                  </span>
                </div>

                <div className="dc-mini-weekdays" aria-hidden="true">
                  {WEEKDAYS_SINGLE.map((w, idx) => (
                    <span key={idx}>{w}</span>
                  ))}
                </div>

                <div className="dc-mini-days-grid">
                  {Array.from({ length: m.offset }).map((_, idx) => (
                    <span key={`mblank-${idx}`} className="dc-mini-blank" aria-hidden="true" />
                  ))}

                  {m.cells.map((cell) => (
                    <button
                      key={cell.iso}
                      type="button"
                      onClick={() => setEditingDateISO(cell.iso)}
                      title={`${formatReadableISO(cell.iso)} — ${
                        cell.colour === 'green'
                          ? 'Good Day'
                          : cell.colour === 'red'
                          ? 'Not a Good Day'
                          : 'Not recorded'
                      }`}
                      aria-label={`${formatReadableISO(cell.iso)}: ${
                        cell.colour === 'green'
                          ? 'Good Day'
                          : cell.colour === 'red'
                          ? 'Not a Good Day'
                          : 'Not recorded'
                      }`}
                      className={[
                        'dc-mini-day',
                        cell.colour === 'green'
                          ? 'is-green'
                          : cell.colour === 'red'
                          ? 'is-red'
                          : 'is-empty',
                        cell.isToday ? 'is-today' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>

          <p className="dc-calendar-hint">
            Tap any square to mark a day, or click a month name to open its full calendar.
          </p>
        </section>
      )}

      </section>

      <hr className="dc-subsection-divider" />

      {/* ══ SUBSECTION B: CONSISTENCY TRACKER ═══════════════════ */}
      <ConsistencyTrackerSection />

      {/* ── Compact Date Colour Selection Modal ───────────────── */}
      {editingDateISO && (
        <Modal
          title={formatReadableISO(editingDateISO)}
          onClose={() => setEditingDateISO(null)}
        >
          <div className="dc-modal-body">
            <p className="dc-modal-sub">Choose how this day felt:</p>

            <div className="dc-modal-choices">
              <button
                type="button"
                className={`dc-modal-choice dc-pick-green${
                  modalSelectedColour === 'green' ? ' active' : ''
                }`}
                onClick={() => handleSelectColour(editingDateISO, 'green')}
              >
                <span className="dc-swatch dc-swatch-lg dc-swatch-green" aria-hidden="true" />
                <div className="dc-modal-choice-text">
                  <strong>Green — Good Day</strong>
                  <span>Calm, positive, or meaningful day</span>
                </div>
                {modalSelectedColour === 'green' && <Check size={16} strokeWidth={2.5} />}
              </button>

              <button
                type="button"
                className={`dc-modal-choice dc-pick-red${
                  modalSelectedColour === 'red' ? ' active' : ''
                }`}
                onClick={() => handleSelectColour(editingDateISO, 'red')}
              >
                <span className="dc-swatch dc-swatch-lg dc-swatch-red" aria-hidden="true" />
                <div className="dc-modal-choice-text">
                  <strong>Red — Not a Good Day</strong>
                  <span>Tough, draining, or off day</span>
                </div>
                {modalSelectedColour === 'red' && <Check size={16} strokeWidth={2.5} />}
              </button>
            </div>

            {modalSelectedColour && (
              <div className="dc-modal-footer-clear">
                <button
                  type="button"
                  className="dc-clear-link"
                  onClick={() => handleClearDate(editingDateISO)}
                >
                  Remove colour for this date
                </button>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
