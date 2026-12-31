import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Film,
  Lock,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { videoDiaryService } from '../services/videoDiary.service';
import { VideoRecorderModal } from '../components/videoDiary/VideoRecorderModal';
import { Modal } from '../components/ui/Modal';
import { LoadingState } from '../components/ui/LoadingState';
import type {
  CreateVideoEntryInput,
  VideoDiaryEntry,
  VideoDiaryReflection,
  VideoEntryCategory,
} from '../types';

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

const REFLECTION_PROMPTS = [
  'How was this month overall?',
  'What was the best thing that happened?',
  'What was the biggest challenge?',
  'Did I step outside my comfort zone?',
  'Did I try something new?',
  'What am I proud of?',
  'What do I want to do differently next month?',
];

function formatDurationBadge(seconds: number | null): string {
  if (!seconds || seconds <= 0) return '';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatReadableDate(dateStr: string): string {
  try {
    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d) return dateStr;
    return new Date(y, m - 1, d).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return dateStr;
  }
}

export function VideoDiaryPage() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [today] = useState<Date>(() => new Date());
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth() + 1;

  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedMonth, setSelectedMonth] = useState<number>(currentMonth);
  const [viewMode, setViewMode] = useState<'monthly' | 'timeline'>('monthly');

  const initialCache = user
    ? videoDiaryService.getCachedYearData(user.id, currentYear)
    : { entries: [], reflections: [] };

  const [entries, setEntries] = useState<VideoDiaryEntry[]>(initialCache.entries);
  const [reflections, setReflections] = useState<VideoDiaryReflection[]>(
    initialCache.reflections
  );
  const [loading, setLoading] = useState(
    Boolean(user) &&
      initialCache.entries.length === 0 &&
      initialCache.reflections.length === 0
  );
  const [setupWarning, setSetupWarning] = useState('');

  // Reflection editor draft keyed by YYYY-MM so unsaved notes persist across month switches
  const [reflectionDrafts, setReflectionDrafts] = useState<Record<string, string>>({});
  const [savingReflection, setSavingReflection] = useState(false);

  // Modals
  const [recorderTarget, setRecorderTarget] = useState<{
    year: number;
    month: number;
    category: VideoEntryCategory;
  } | null>(null);

  const [playingEntry, setPlayingEntry] = useState<VideoDiaryEntry | null>(null);
  const [playbackUrl, setPlaybackUrl] = useState<string | null>(null);
  const [loadingPlayback, setLoadingPlayback] = useState(false);
  const [playbackPaused, setPlaybackPaused] = useState(false);
  const playerRef = useRef<HTMLVideoElement | null>(null);

  const [editingEntry, setEditingEntry] = useState<VideoDiaryEntry | null>(null);
  const [editForm, setEditForm] = useState<{
    title: string;
    description: string;
    recorded_date: string;
    category: VideoEntryCategory;
  }>({
    title: '',
    description: '',
    recorded_date: '',
    category: 'beginning',
  });
  const [savingEdit, setSavingEdit] = useState(false);

  const [deletingEntry, setDeletingEntry] = useState<VideoDiaryEntry | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const cached = videoDiaryService.getCachedYearData(user.id, selectedYear);

    videoDiaryService
      .getYearData(user.id, selectedYear)
      .then((res) => {
        if (!active) return;
        setEntries(res.entries);
        setReflections(res.reflections);
        setSetupWarning(res.setupWarning);
      })
      .catch((err) => {
        if (!active) return;
        if (cached.entries.length > 0 || cached.reflections.length > 0) {
          setEntries(cached.entries);
          setReflections(cached.reflections);
        }
        showToast(err instanceof Error ? err.message : 'Failed to load Video Diary.', 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user, selectedYear, showToast]);

  const draftKey = `${selectedYear}-${selectedMonth}`;

  const savedReflectionForMonth = useMemo(() => {
    return (
      reflections.find(
        (r) => r.entry_year === selectedYear && r.entry_month === selectedMonth
      )?.content || ''
    );
  }, [reflections, selectedYear, selectedMonth]);

  const reflectionDraft = reflectionDrafts[draftKey] ?? savedReflectionForMonth;

  const setReflectionDraftForActive = (updater: string | ((prev: string) => string)) => {
    setReflectionDrafts((prev) => {
      const current = prev[draftKey] ?? savedReflectionForMonth;
      const nextVal = typeof updater === 'function' ? updater(current) : updater;
      return { ...prev, [draftKey]: nextVal };
    });
  };

  const entriesByMonth = useMemo(() => {
    const map = new Map<
      number,
      { beginning: VideoDiaryEntry[]; end: VideoDiaryEntry[] }
    >();
    for (let m = 1; m <= 12; m += 1) {
      map.set(m, { beginning: [], end: [] });
    }
    for (const item of entries) {
      if (item.entry_year !== selectedYear) continue;
      const bucket = map.get(item.entry_month);
      if (!bucket) continue;
      if (item.category === 'beginning') bucket.beginning.push(item);
      else bucket.end.push(item);
    }
    return map;
  }, [entries, selectedYear]);

  const reflectionMonthsSet = useMemo(() => {
    const set = new Set<number>();
    for (const r of reflections) {
      if (r.entry_year === selectedYear && r.content.trim().length > 0) {
        set.add(r.entry_month);
      }
    }
    return set;
  }, [reflections, selectedYear]);

  const yearlyStats = useMemo(() => {
    let total = 0;
    let beginningCount = 0;
    let endCount = 0;
    const monthsWithVideos = new Set<number>();

    for (const item of entries) {
      if (item.entry_year !== selectedYear) continue;
      total += 1;
      if (item.category === 'beginning') beginningCount += 1;
      else endCount += 1;
      monthsWithVideos.add(item.entry_month);
    }

    return {
      total,
      monthsDocumented: monthsWithVideos.size,
      beginningCount,
      endCount,
    };
  }, [entries, selectedYear]);

  const activeMonthEntries = entriesByMonth.get(selectedMonth) || {
    beginning: [],
    end: [],
  };
  const activeMonthName = MONTH_NAMES[selectedMonth - 1];
  const reflectionDirty = reflectionDraft !== savedReflectionForMonth;

  const handleSaveNewVideo = async (input: CreateVideoEntryInput) => {
    if (!user) return;
    const created = await videoDiaryService.createVideoEntry(user.id, input);
    if (created.entry_year === selectedYear) {
      setEntries((prev) => [created, ...prev]);
    } else {
      setSelectedYear(created.entry_year);
      setSelectedMonth(created.entry_month);
    }
    showToast('Video saved privately to your diary');
  };

  const openPlayback = async (entry: VideoDiaryEntry) => {
    setPlayingEntry(entry);
    setPlaybackUrl(null);
    setLoadingPlayback(true);
    setPlaybackPaused(false);
    try {
      const signed = await videoDiaryService.getSignedPlaybackUrl(entry.storage_path);
      setPlaybackUrl(signed);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Could not load private video.',
        'error'
      );
      setPlayingEntry(null);
    } finally {
      setLoadingPlayback(false);
    }
  };

  const togglePlayPause = () => {
    const el = playerRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
      setPlaybackPaused(false);
    } else {
      el.pause();
      setPlaybackPaused(true);
    }
  };

  const handleReplay = () => {
    const el = playerRef.current;
    if (!el) return;
    el.currentTime = 0;
    el.play().catch(() => {});
    setPlaybackPaused(false);
  };

  const openEditModal = (entry: VideoDiaryEntry) => {
    setEditingEntry(entry);
    setEditForm({
      title: entry.title,
      description: entry.description,
      recorded_date: entry.recorded_date,
      category: entry.category,
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !editingEntry) return;
    setSavingEdit(true);
    try {
      const updated = await videoDiaryService.updateVideoEntry(
        user.id,
        editingEntry.id,
        editForm
      );
      setEntries((prev) =>
        updated.entry_year === selectedYear
          ? prev.map((item) => (item.id === updated.id ? updated : item))
          : prev.filter((item) => item.id !== updated.id)
      );
      setEditingEntry(null);
      showToast('Video details updated');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update video.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!user || !deletingEntry) return;
    setDeleting(true);
    try {
      await videoDiaryService.deleteVideoEntry(user.id, deletingEntry);
      setEntries((prev) => prev.filter((e) => e.id !== deletingEntry.id));
      if (playingEntry?.id === deletingEntry.id) {
        setPlayingEntry(null);
      }
      setDeletingEntry(null);
      showToast('Video deleted');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete video.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleSaveReflection = async () => {
    if (!user || savingReflection) return;
    setSavingReflection(true);
    try {
      const saved = await videoDiaryService.saveReflection(
        user.id,
        selectedYear,
        selectedMonth,
        reflectionDraft
      );
      setReflections((prev) => {
        const idx = prev.findIndex((r) => r.entry_month === selectedMonth);
        return idx >= 0
          ? prev.map((r, i) => (i === idx ? saved : r))
          : [...prev, saved];
      });
      setReflectionDrafts((prev) => {
        const copy = { ...prev };
        delete copy[draftKey];
        return copy;
      });
      showToast('Monthly reflection saved');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to save reflection.',
        'error'
      );
    } finally {
      setSavingReflection(false);
    }
  };

  const appendPromptToReflection = (prompt: string) => {
    setReflectionDraftForActive((prev) => {
      const trimmed = prev.trimEnd();
      if (!trimmed) return `${prompt}\n`;
      return `${trimmed}\n\n${prompt}\n`;
    });
  };

  const renderVideoSlotCard = (entry: VideoDiaryEntry) => {
    const dur = formatDurationBadge(entry.duration_seconds);
    return (
      <article key={entry.id} className="vd-video-card">
        <button
          type="button"
          className="vd-thumb-btn"
          onClick={() => openPlayback(entry)}
          aria-label={`Play ${entry.title || 'video entry'}`}
        >
          {entry.thumbnail_data ? (
            <img
              src={entry.thumbnail_data}
              alt={entry.title || 'Video thumbnail'}
              loading="lazy"
              decoding="async"
            />
          ) : (
            <div className="vd-thumb-fallback">
              <Film size={24} />
            </div>
          )}
          <span className="vd-play-badge">
            <Play size={16} fill="currentColor" />
          </span>
          {dur && <span className="vd-dur-badge">{dur}</span>}
        </button>

        <div className="vd-video-body">
          <div className="vd-video-meta-row">
            <span className="vd-video-date">{formatReadableDate(entry.recorded_date)}</span>
            <div className="vd-video-actions">
              <button
                type="button"
                className="btn-icon"
                onClick={() => openEditModal(entry)}
                aria-label="Edit video details"
                title="Edit title, description & date"
              >
                <Pencil size={14} />
              </button>
              <button
                type="button"
                className="btn-icon"
                onClick={() => setDeletingEntry(entry)}
                aria-label="Delete video"
                title="Delete video"
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>

          <h4 className="vd-video-title">
            {entry.title ||
              (entry.category === 'beginning'
                ? 'Beginning of the Month Check-in'
                : 'End of the Month Reflection')}
          </h4>

          {entry.description && (
            <p className="vd-video-desc">{entry.description}</p>
          )}
        </div>
      </article>
    );
  };

  if (!user) return null;
  if (loading && entries.length === 0 && reflections.length === 0) {
    return <LoadingState message="Opening your private video diary…" />;
  }

  return (
    <div className="ed-page-wrap vd-page">
      {/* ── Editorial Page Header ─────────────────────────────── */}
      <header className="ed-page-intro vd-page-header">
        <div>
          <span className="ed-eyebrow">Private Video Journal</span>
          <h1 className="ed-page-title">Video Diary</h1>
          <p className="ed-page-lead">
            A calm, judgement-free space to speak freely and watch your story unfold month by month.
          </p>
        </div>

        <div className="vd-privacy-pill">
          <Lock size={13} />
          <span>Private to you only</span>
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

      {/* ── Year Switcher & View Tabs ─────────────────────────── */}
      <div className="vd-toolbar">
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
            <h2 className="dc-period-title">{selectedYear}</h2>
            {selectedYear === currentYear ? (
              <span className="hb-current-tag">This year</span>
            ) : (
              <button
                type="button"
                className="hb-jump-today-btn"
                onClick={() => {
                  setSelectedYear(currentYear);
                  setSelectedMonth(currentMonth);
                }}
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

        <div className="dc-view-tabs" role="tablist" aria-label="Video Diary view">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'monthly'}
            className={`dc-view-tab${viewMode === 'monthly' ? ' active' : ''}`}
            onClick={() => setViewMode('monthly')}
          >
            Monthly Diary
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'timeline'}
            className={`dc-view-tab${viewMode === 'timeline' ? ' active' : ''}`}
            onClick={() => setViewMode('timeline')}
          >
            Yearly Timeline
          </button>
        </div>
      </div>

      {/* ── MONTHLY DIARY VIEW ────────────────────────────────── */}
      {viewMode === 'monthly' ? (
        <div className="vd-monthly-view">
          {/* 12-Month Strip */}
          <nav className="vd-month-strip" aria-label="Select month">
            {MONTH_NAMES.map((mName, idx) => {
              const mNum = idx + 1;
              const bucket = entriesByMonth.get(mNum);
              const hasBeg = (bucket?.beginning.length || 0) > 0;
              const hasEnd = (bucket?.end.length || 0) > 0;
              const hasRefl = reflectionMonthsSet.has(mNum);
              const isActive = mNum === selectedMonth;

              return (
                <button
                  key={mName}
                  type="button"
                  onClick={() => setSelectedMonth(mNum)}
                  className={`vd-month-pill${isActive ? ' active' : ''}`}
                >
                  <span>{mName.slice(0, 3)}</span>
                  {(hasBeg || hasEnd || hasRefl) && (
                    <span className="vd-month-dots" aria-hidden="true">
                      {hasBeg && <i className="dot-beg" />}
                      {hasEnd && <i className="dot-end" />}
                      {hasRefl && <i className="dot-refl" />}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Monthly Workspace Card */}
          <section className="vd-month-card" aria-label={`${activeMonthName} ${selectedYear}`}>
            <div className="vd-month-card-head">
              <div>
                <h2 className="vd-month-heading">
                  {activeMonthName} {selectedYear}
                </h2>
                <p className="vd-month-sub">
                  Record when you begin the month, when you close it, or whenever you feel ready to talk.
                </p>
              </div>
              <div className="vd-slot-indicators">
                <span className="vd-badge vd-badge-beg">Beginning</span>
                <span className="vd-badge vd-badge-end">End of Month</span>
              </div>
            </div>

            {/* Two Recording Categories Side-by-Side */}
            <div className="vd-categories-grid">
              {/* A. Beginning of the Month */}
              <div className="vd-category-col">
                <div className="vd-col-header">
                  <div>
                    <span className="vd-badge vd-badge-beg">Beginning of Month</span>
                    <p className="vd-col-guide">
                      Share your current thoughts, expectations, goals, feelings, and hopes for {activeMonthName}.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary vd-add-btn"
                    onClick={() =>
                      setRecorderTarget({
                        year: selectedYear,
                        month: selectedMonth,
                        category: 'beginning',
                      })
                    }
                  >
                    <Plus size={14} /> Add Video
                  </button>
                </div>

                {activeMonthEntries.beginning.length === 0 ? (
                  <button
                    type="button"
                    className="vd-empty-slot"
                    onClick={() =>
                      setRecorderTarget({
                        year: selectedYear,
                        month: selectedMonth,
                        category: 'beginning',
                      })
                    }
                  >
                    <Video size={20} />
                    <strong>Record or upload a Beginning-of-Month video</strong>
                    <span>Optional — speak freely with no pressure</span>
                  </button>
                ) : (
                  <div className="vd-video-list">
                    {activeMonthEntries.beginning.map(renderVideoSlotCard)}
                  </div>
                )}
              </div>

              {/* B. End of the Month */}
              <div className="vd-category-col">
                <div className="vd-col-header">
                  <div>
                    <span className="vd-badge vd-badge-end">End of Month</span>
                    <p className="vd-col-guide">
                      Look back at what changed, what you learned, unexpected moments, and what to try next month.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary vd-add-btn"
                    onClick={() =>
                      setRecorderTarget({
                        year: selectedYear,
                        month: selectedMonth,
                        category: 'end',
                      })
                    }
                  >
                    <Plus size={14} /> Add Video
                  </button>
                </div>

                {activeMonthEntries.end.length === 0 ? (
                  <button
                    type="button"
                    className="vd-empty-slot"
                    onClick={() =>
                      setRecorderTarget({
                        year: selectedYear,
                        month: selectedMonth,
                        category: 'end',
                      })
                    }
                  >
                    <Video size={20} />
                    <strong>Record or upload an End-of-Month video</strong>
                    <span>Optional — celebrate progress and lessons learned</span>
                  </button>
                ) : (
                  <div className="vd-video-list">
                    {activeMonthEntries.end.map(renderVideoSlotCard)}
                  </div>
                )}
              </div>
            </div>

            {/* Monthly Written Reflection */}
            <div className="vd-reflection-box">
              <div className="vd-reflection-head">
                <div>
                  <h3 className="vd-reflection-title">
                    <Sparkles size={15} /> {activeMonthName} Written Reflection (Optional)
                  </h3>
                  <p className="vd-reflection-sub">
                    Tap any prompt below to add it, or simply write whatever is on your mind.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary vd-save-refl-btn"
                  onClick={handleSaveReflection}
                  disabled={savingReflection || !reflectionDirty}
                >
                  <Save size={14} />
                  {savingReflection
                    ? 'Saving…'
                    : reflectionDirty
                    ? 'Save Reflection'
                    : 'Saved'}
                </button>
              </div>

              <div className="vd-prompt-chips">
                {REFLECTION_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="vd-prompt-chip"
                    onClick={() => appendPromptToReflection(prompt)}
                  >
                    + {prompt}
                  </button>
                ))}
              </div>

              <textarea
                className="form-textarea vd-reflection-textarea"
                rows={5}
                placeholder={`Write freely about ${activeMonthName} — wins, challenges, surprises, or anything you want to remember…`}
                value={reflectionDraft}
                onChange={(e) => setReflectionDraftForActive(e.target.value)}
              />
            </div>
          </section>
        </div>
      ) : (
        /* ── YEARLY VIDEO TIMELINE ────────────────────────────── */
        <section className="vd-timeline-view" aria-label={`${selectedYear} Video Timeline`}>
          {/* Yearly Overview Summary */}
          <div className="vd-year-stats">
            <div className="vd-year-stat-card">
              <span className="vd-stat-num">{yearlyStats.total}</span>
              <span className="vd-stat-label">Total Videos</span>
            </div>
            <div className="vd-year-stat-card">
              <span className="vd-stat-num">{yearlyStats.monthsDocumented} / 12</span>
              <span className="vd-stat-label">Months Documented</span>
            </div>
            <div className="vd-year-stat-card vd-stat-beg">
              <span className="vd-stat-num">{yearlyStats.beginningCount}</span>
              <span className="vd-stat-label">Beginning of Month</span>
            </div>
            <div className="vd-year-stat-card vd-stat-end">
              <span className="vd-stat-num">{yearlyStats.endCount}</span>
              <span className="vd-stat-label">End of Month</span>
            </div>
          </div>

          {/* 12-Month Timeline List */}
          <div className="vd-timeline-list">
            {MONTH_NAMES.map((mName, idx) => {
              const mNum = idx + 1;
              const bucket = entriesByMonth.get(mNum) || { beginning: [], end: [] };
              const hasReflection = reflectionMonthsSet.has(mNum);
              const isNow = selectedYear === currentYear && mNum === currentMonth;

              return (
                <div key={mName} className={`vd-timeline-row${isNow ? ' is-current' : ''}`}>
                  <div className="vd-timeline-month-col">
                    <button
                      type="button"
                      className="vd-timeline-month-btn"
                      onClick={() => {
                        setSelectedMonth(mNum);
                        setViewMode('monthly');
                      }}
                    >
                      <span>{mName}</span>
                      {isNow && <span className="hb-current-tag">Now</span>}
                    </button>
                    {hasReflection && (
                      <span className="vd-refl-indicator">Written reflection</span>
                    )}
                  </div>

                  <div className="vd-timeline-slots">
                    {/* Beginning slot */}
                    <div className="vd-timeline-slot">
                      <span className="vd-badge vd-badge-beg">Beginning</span>
                      {bucket.beginning.length > 0 ? (
                        <div className="vd-timeline-chips">
                          {bucket.beginning.map((entry) => (
                            <button
                              key={entry.id}
                              type="button"
                              className="vd-timeline-video-chip"
                              onClick={() => openPlayback(entry)}
                            >
                              {entry.thumbnail_data ? (
                                <img
                                  src={entry.thumbnail_data}
                                  alt=""
                                  loading="lazy"
                                  decoding="async"
                                />
                              ) : (
                                <Play size={12} />
                              )}
                              <span>{entry.title || formatReadableDate(entry.recorded_date)}</span>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="vd-timeline-add"
                          onClick={() =>
                            setRecorderTarget({
                              year: selectedYear,
                              month: mNum,
                              category: 'beginning',
                            })
                          }
                        >
                          + Add video
                        </button>
                      )}
                    </div>

                    {/* Ending slot */}
                    <div className="vd-timeline-slot">
                      <span className="vd-badge vd-badge-end">Ending</span>
                      {bucket.end.length > 0 ? (
                        <div className="vd-timeline-chips">
                          {bucket.end.map((entry) => (
                            <button
                              key={entry.id}
                              type="button"
                              className="vd-timeline-video-chip"
                              onClick={() => openPlayback(entry)}
                            >
                              {entry.thumbnail_data ? (
                                <img
                                  src={entry.thumbnail_data}
                                  alt=""
                                  loading="lazy"
                                  decoding="async"
                                />
                              ) : (
                                <Play size={12} />
                              )}
                              <span>{entry.title || formatReadableDate(entry.recorded_date)}</span>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="vd-timeline-add"
                          onClick={() =>
                            setRecorderTarget({
                              year: selectedYear,
                              month: mNum,
                              category: 'end',
                            })
                          }
                        >
                          + Add video
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ── Record / Upload Modal ─────────────────────────────── */}
      {recorderTarget && (
        <VideoRecorderModal
          year={recorderTarget.year}
          month={recorderTarget.month}
          monthName={MONTH_NAMES[recorderTarget.month - 1]}
          initialCategory={recorderTarget.category}
          onClose={() => setRecorderTarget(null)}
          onSave={handleSaveNewVideo}
        />
      )}

      {/* ── Clean Video Playback Modal ────────────────────────── */}
      {playingEntry && (
        <Modal
          title={
            playingEntry.title ||
            `${MONTH_NAMES[playingEntry.entry_month - 1]} ${playingEntry.entry_year} · ${
              playingEntry.category === 'beginning' ? 'Beginning of Month' : 'End of Month'
            }`
          }
          onClose={() => setPlayingEntry(null)}
        >
          <div className="vd-player-modal">
            <div className="vd-player-badges">
              <span
                className={`vd-badge ${
                  playingEntry.category === 'beginning' ? 'vd-badge-beg' : 'vd-badge-end'
                }`}
              >
                {playingEntry.category === 'beginning'
                  ? 'Beginning of Month'
                  : 'End of Month'}
              </span>
              <span className="vd-video-date">
                {formatReadableDate(playingEntry.recorded_date)}
              </span>
            </div>

            {loadingPlayback ? (
              <div className="vd-player-loading">Preparing private video…</div>
            ) : playbackUrl ? (
              <>
                <video
                  ref={playerRef}
                  src={playbackUrl}
                  controls
                  autoPlay
                  playsInline
                  poster={playingEntry.thumbnail_data || undefined}
                  onPlay={() => setPlaybackPaused(false)}
                  onPause={() => setPlaybackPaused(true)}
                  onEnded={() => setPlaybackPaused(true)}
                  className="vd-player-video"
                />
                <div className="vd-player-controls">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={togglePlayPause}
                  >
                    {playbackPaused ? <Play size={14} /> : <Pause size={14} />}
                    {playbackPaused ? 'Play' : 'Pause'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleReplay}
                  >
                    <RotateCcw size={14} /> Replay
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      const target = playingEntry;
                      setPlayingEntry(null);
                      openEditModal(target);
                    }}
                  >
                    <Pencil size={14} /> Edit details
                  </button>
                </div>
              </>
            ) : null}

            {playingEntry.description && (
              <p className="vd-player-desc">{playingEntry.description}</p>
            )}
          </div>
        </Modal>
      )}

      {/* ── Edit Metadata Modal ───────────────────────────────── */}
      {editingEntry && (
        <Modal title="Edit Video Details" onClose={() => setEditingEntry(null)}>
          <form className="vd-modal-form" onSubmit={handleSaveEdit}>
            <div className="form-group">
              <label className="form-label">Check-in Moment</label>
              <div className="vd-cat-switch">
                <button
                  type="button"
                  className={`vd-cat-btn vd-cat-beginning${
                    editForm.category === 'beginning' ? ' active' : ''
                  }`}
                  onClick={() => setEditForm((f) => ({ ...f, category: 'beginning' }))}
                >
                  Beginning of Month
                </button>
                <button
                  type="button"
                  className={`vd-cat-btn vd-cat-end${
                    editForm.category === 'end' ? ' active' : ''
                  }`}
                  onClick={() => setEditForm((f) => ({ ...f, category: 'end' }))}
                >
                  End of Month
                </button>
              </div>
            </div>

            <div className="vd-fields-grid">
              <div className="form-group">
                <label className="form-label" htmlFor="vd-edit-title">
                  Title
                </label>
                <input
                  id="vd-edit-title"
                  type="text"
                  className="form-input"
                  value={editForm.title}
                  onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="Optional title"
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="vd-edit-date">
                  Date
                </label>
                <input
                  id="vd-edit-date"
                  type="date"
                  className="form-input"
                  value={editForm.recorded_date}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, recorded_date: e.target.value }))
                  }
                  required
                />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="vd-edit-desc">
                Description
              </label>
              <textarea
                id="vd-edit-desc"
                className="form-textarea"
                rows={3}
                value={editForm.description}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, description: e.target.value }))
                }
                placeholder="Optional note or reflection"
              />
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setEditingEntry(null)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingEdit}>
                {savingEdit ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ── Delete Confirmation Modal ─────────────────────────── */}
      {deletingEntry && (
        <Modal title="Delete Video Entry" onClose={() => setDeletingEntry(null)}>
          <div className="vd-modal-form">
            <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--text)' }}>
              Delete{' '}
              <strong>
                {deletingEntry.title ||
                  `${MONTH_NAMES[deletingEntry.entry_month - 1]} ${deletingEntry.entry_year} video`}
              </strong>
              ? This permanently removes the video file from private storage.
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
                className="btn vd-stop-btn"
                onClick={handleConfirmDelete}
                disabled={deleting}
              >
                {deleting ? 'Deleting…' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
