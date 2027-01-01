import React, { useEffect, useMemo, useState } from 'react';
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  format,
  getDay,
  startOfMonth,
  subMonths,
} from 'date-fns';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Film,
  Lock,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { videoJournalService } from '../services/videoJournal.service';
import { AddVideoModal } from '../components/videoJournal/AddVideoModal';
import { Modal } from '../components/ui/Modal';
import { LoadingState } from '../components/ui/LoadingState';
import type { AddVideoJournalInput, VideoJournalEntry } from '../types';

const WEEKDAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function mondayOffset(date: Date): number {
  return (getDay(date) + 6) % 7;
}

function formatDuration(seconds: number | null): string {
  if (!seconds || seconds <= 0) return '';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatReadableDate(dateISO: string): string {
  try {
    const [y, m, d] = dateISO.split('-').map(Number);
    if (!y || !m || !d) return dateISO;
    return format(new Date(y, m - 1, d), 'MMMM d, yyyy');
  } catch {
    return dateISO;
  }
}

export function VideoJournalPage() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [todayDate] = useState<Date>(() => new Date());
  const todayISO = useMemo(() => format(todayDate, 'yyyy-MM-dd'), [todayDate]);
  const currentMonthKey = useMemo(() => format(todayDate, 'yyyy-MM'), [todayDate]);

  const [entries, setEntries] = useState<VideoJournalEntry[]>(() =>
    user ? videoJournalService.getCachedEntries(user.id) : []
  );
  const [thumbnailUrls, setThumbnailUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(() =>
    user ? videoJournalService.getCachedEntries(user.id).length === 0 : true
  );
  const [setupWarning, setSetupWarning] = useState('');

  // Calendar & filter state
  const [monthAnchor, setMonthAnchor] = useState<Date>(() => startOfMonth(new Date()));
  const [selectedDateISO, setSelectedDateISO] = useState<string | null>(null);
  const [galleryScope, setGalleryScope] = useState<'month' | 'all'>('month');

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [addDefaultDate, setAddDefaultDate] = useState<string>(() =>
    format(new Date(), 'yyyy-MM-dd')
  );

  const [playingEntry, setPlayingEntry] = useState<VideoJournalEntry | null>(null);
  const [playbackUrl, setPlaybackUrl] = useState<string | null>(null);
  const [loadingVideo, setLoadingVideo] = useState(false);

  const [editingEntry, setEditingEntry] = useState<VideoJournalEntry | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDate, setEditDate] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [deletingEntry, setDeletingEntry] = useState<VideoJournalEntry | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!user) return;
    let active = true;

    videoJournalService
      .getAllEntries(user.id)
      .then(({ entries: loaded, setupWarning: warn }) => {
        if (!active) return;
        setEntries(loaded);
        setSetupWarning(warn);
      })
      .catch((err) => {
        if (!active) return;
        showToast(err instanceof Error ? err.message : 'Failed to load videos.', 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user, showToast]);

  // Batch-sign private thumbnail URLs whenever entries update
  useEffect(() => {
    if (entries.length === 0) return;
    let active = true;
    videoJournalService
      .getSignedThumbnailUrls(entries)
      .then((urls) => {
        if (!active || Object.keys(urls).length === 0) return;
        setThumbnailUrls((prev) => ({ ...prev, ...urls }));
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [entries]);

  // Group entries by date string (YYYY-MM-DD)
  const entriesByDate = useMemo(() => {
    const map = new Map<string, VideoJournalEntry[]>();
    for (const item of entries) {
      const list = map.get(item.entry_date);
      if (list) list.push(item);
      else map.set(item.entry_date, [item]);
    }
    return map;
  }, [entries]);

  // Calendar grid for monthAnchor
  const activeMonthKey = format(monthAnchor, 'yyyy-MM');
  const activeMonthLabel = format(monthAnchor, 'MMMM yyyy');
  const isCurrentMonth = activeMonthKey === currentMonthKey;

  const monthDays = useMemo(() => {
    return eachDayOfInterval({
      start: startOfMonth(monthAnchor),
      end: endOfMonth(monthAnchor),
    });
  }, [monthAnchor]);

  const monthLeadingEmpty = useMemo(() => mondayOffset(startOfMonth(monthAnchor)), [monthAnchor]);

  // Filtered entries for the date-based gallery
  const visibleEntries = useMemo(() => {
    if (selectedDateISO) {
      return entriesByDate.get(selectedDateISO) || [];
    }
    if (galleryScope === 'month') {
      return entries.filter((e) => e.entry_date.startsWith(`${activeMonthKey}-`));
    }
    return entries;
  }, [entries, entriesByDate, selectedDateISO, galleryScope, activeMonthKey]);

  const groupedGallery = useMemo(() => {
    const groups: { dateISO: string; items: VideoJournalEntry[] }[] = [];
    const byDate = new Map<string, VideoJournalEntry[]>();

    for (const item of visibleEntries) {
      const existing = byDate.get(item.entry_date);
      if (existing) {
        existing.push(item);
      } else {
        const list = [item];
        byDate.set(item.entry_date, list);
        groups.push({ dateISO: item.entry_date, items: list });
      }
    }
    return groups;
  }, [visibleEntries]);

  const openAddVideo = (dateOverride?: string) => {
    setAddDefaultDate(dateOverride || selectedDateISO || todayISO);
    setShowAddModal(true);
  };

  const handleSaveNewVideo = async (input: AddVideoJournalInput) => {
    if (!user) return;
    const created = await videoJournalService.addVideoEntry(user.id, input);
    setEntries((prev) =>
      [created, ...prev].sort(
        (a, b) => b.entry_date.localeCompare(a.entry_date) || b.created_at.localeCompare(a.created_at)
      )
    );

    // Jump calendar cleanly to the uploaded video's month so user sees it highlighted immediately
    const [y, m] = created.entry_date.split('-').map(Number);
    if (y && m) {
      setMonthAnchor(new Date(y, m - 1, 1));
    }
    setSelectedDateISO(created.entry_date);
    showToast('Video saved to your Video Journal');
  };

  const handlePlayVideo = async (entry: VideoJournalEntry) => {
    setPlayingEntry(entry);
    setPlaybackUrl(null);
    setLoadingVideo(true);
    try {
      const url = await videoJournalService.getSignedVideoUrl(entry.video_path);
      setPlaybackUrl(url);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Unable to play this video.',
        'error'
      );
      setPlayingEntry(null);
    } finally {
      setLoadingVideo(false);
    }
  };

  const openEditModal = (entry: VideoJournalEntry) => {
    setEditingEntry(entry);
    setEditTitle(entry.title);
    setEditDate(entry.entry_date);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !editingEntry) return;
    if (!editTitle.trim()) {
      showToast('Please enter a video title.', 'error');
      return;
    }
    setSavingEdit(true);
    try {
      const updated = await videoJournalService.updateVideoEntry(user.id, editingEntry.id, {
        title: editTitle,
        entry_date: editDate,
      });
      setEntries((prev) =>
        prev
          .map((item) => (item.id === updated.id ? updated : item))
          .sort(
            (a, b) =>
              b.entry_date.localeCompare(a.entry_date) ||
              b.created_at.localeCompare(a.created_at)
          )
      );
      if (selectedDateISO && updated.entry_date !== selectedDateISO) {
        setSelectedDateISO(updated.entry_date);
        const [y, m] = updated.entry_date.split('-').map(Number);
        if (y && m) setMonthAnchor(new Date(y, m - 1, 1));
      }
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
      await videoJournalService.deleteVideoEntry(user.id, deletingEntry);
      setEntries((prev) => prev.filter((item) => item.id !== deletingEntry.id));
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

  const handleCalendarDateClick = (dateISO: string) => {
    setSelectedDateISO((prev) => (prev === dateISO ? null : dateISO));
  };

  if (!user) return null;
  if (loading && entries.length === 0) {
    return <LoadingState message="Opening your Video Journal…" />;
  }

  return (
    <div className="ed-page-wrap vj-page">
      {/* ── Header ────────────────────────────────────────────── */}
      <header className="ed-page-intro vj-page-header">
        <div>
          <span className="ed-eyebrow">Memory Collection</span>
          <h1 className="ed-page-title">Video Journal</h1>
          <p className="ed-page-lead">
            Save favourite clips from your device gallery and revisit your memories by date.
          </p>
        </div>

        <div className="vj-header-actions">
          <span className="vj-privacy-pill">
            <Lock size={13} /> Private
          </span>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => openAddVideo()}
          >
            <Plus size={15} /> Add Video
          </button>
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

      {/* ── Main Responsive Grid: Monthly Calendar + Date Gallery ─ */}
      <div className="vj-layout-grid">
        {/* Left: Monthly Calendar Overview */}
        <section className="vj-calendar-card" aria-label={`Calendar for ${activeMonthLabel}`}>
          <div className="vj-cal-head">
            <button
              type="button"
              className="hb-nav-arrow"
              onClick={() => {
                setMonthAnchor((m) => subMonths(m, 1));
                setSelectedDateISO(null);
              }}
              aria-label="Previous month"
            >
              <ChevronLeft size={16} />
            </button>

            <div className="vj-cal-title-wrap">
              <h2 className="vj-cal-title">{activeMonthLabel}</h2>
              {!isCurrentMonth && (
                <button
                  type="button"
                  className="hb-jump-today-btn"
                  onClick={() => {
                    setMonthAnchor(startOfMonth(todayDate));
                    setSelectedDateISO(null);
                  }}
                >
                  <RotateCcw size={12} /> Today
                </button>
              )}
            </div>

            <button
              type="button"
              className="hb-nav-arrow"
              onClick={() => {
                setMonthAnchor((m) => addMonths(m, 1));
                setSelectedDateISO(null);
              }}
              aria-label="Next month"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <div className="vj-weekdays-row" aria-hidden="true">
            {WEEKDAYS_SHORT.map((wd) => (
              <span key={wd}>{wd}</span>
            ))}
          </div>

          <div className="vj-cal-grid">
            {Array.from({ length: monthLeadingEmpty }).map((_, idx) => (
              <span key={`vblank-${idx}`} className="vj-cal-blank" aria-hidden="true" />
            ))}

            {monthDays.map((dateObj) => {
              const iso = format(dateObj, 'yyyy-MM-dd');
              const count = entriesByDate.get(iso)?.length || 0;
              const isSelected = selectedDateISO === iso;
              const isToday = iso === todayISO;

              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => handleCalendarDateClick(iso)}
                  className={[
                    'vj-cal-day',
                    count > 0 ? 'has-videos' : '',
                    isSelected ? 'is-selected' : '',
                    isToday ? 'is-today' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  aria-label={`${format(dateObj, 'MMMM d, yyyy')}: ${
                    count === 0
                      ? 'no videos'
                      : `${count} saved ${count === 1 ? 'video' : 'videos'}`
                  }`}
                >
                  <span className="vj-cal-num">{dateObj.getDate()}</span>
                  {count > 0 && (
                    <span className="vj-cal-count" aria-hidden="true">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <p className="vj-cal-hint">
            Highlighted dates contain saved videos. Click a date to view its memories.
          </p>
        </section>

        {/* Right: Date-Organised Video Gallery */}
        <section className="vj-gallery-panel" aria-label="Saved videos">
          <div className="vj-gallery-toolbar">
            {selectedDateISO ? (
              <div className="vj-selected-banner">
                <div>
                  <span className="vj-selected-label">Showing memories from</span>
                  <h2 className="vj-gallery-heading">{formatReadableDate(selectedDateISO)}</h2>
                </div>
                <div className="vj-selected-actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => openAddVideo(selectedDateISO)}
                  >
                    <Plus size={14} /> Add on this date
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => setSelectedDateISO(null)}
                  >
                    Show all in month
                  </button>
                </div>
              </div>
            ) : (
              <div className="vj-scope-bar">
                <div className="dc-view-tabs" role="tablist" aria-label="Gallery filter">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={galleryScope === 'month'}
                    className={`dc-view-tab${galleryScope === 'month' ? ' active' : ''}`}
                    onClick={() => setGalleryScope('month')}
                  >
                    {format(monthAnchor, 'MMMM')} ({visibleEntries.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={galleryScope === 'all'}
                    className={`dc-view-tab${galleryScope === 'all' ? ' active' : ''}`}
                    onClick={() => setGalleryScope('all')}
                  >
                    All Memories ({entries.length})
                  </button>
                </div>
              </div>
            )}
          </div>

          {groupedGallery.length === 0 ? (
            <div className="vj-empty-state">
              <Film size={28} />
              <h3>
                {selectedDateISO
                  ? `No videos saved for ${formatReadableDate(selectedDateISO)}`
                  : galleryScope === 'month'
                  ? `No videos saved in ${activeMonthLabel} yet`
                  : 'Your Video Journal is waiting for its first memory'}
              </h3>
              <p>
                Tap <strong>Add Video</strong> to pick a favourite clip from your phone gallery or device.
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => openAddVideo(selectedDateISO || todayISO)}
              >
                <Plus size={15} /> Add Video
              </button>
            </div>
          ) : (
            <div className="vj-date-groups">
              {groupedGallery.map((group) => (
                <div key={group.dateISO} className="vj-date-group">
                  <div className="vj-date-group-head">
                    <span className="vj-date-group-title">
                      <Calendar size={14} /> {formatReadableDate(group.dateISO)}
                    </span>
                    <span className="vj-date-group-count">
                      {group.items.length} {group.items.length === 1 ? 'video' : 'videos'}
                    </span>
                  </div>

                  <div className="vj-cards-grid">
                    {group.items.map((item) => {
                      const thumbUrl = item.thumbnail_path
                        ? thumbnailUrls[item.thumbnail_path]
                        : undefined;
                      const dur = formatDuration(item.duration_seconds);

                      return (
                        <article key={item.id} className="vj-video-card">
                          <button
                            type="button"
                            className="vj-thumb-btn"
                            onClick={() => handlePlayVideo(item)}
                            aria-label={`Play ${item.title}`}
                          >
                            {thumbUrl ? (
                              <img
                                src={thumbUrl}
                                alt={item.title}
                                loading="lazy"
                                decoding="async"
                              />
                            ) : (
                              <div className="vj-thumb-fallback">
                                <Film size={24} />
                              </div>
                            )}
                            <span className="vj-play-circle">
                              <Play size={16} fill="currentColor" />
                            </span>
                            {dur && <span className="vj-dur-pill">{dur}</span>}
                          </button>

                          <div className="vj-card-body">
                            <h3 className="vj-card-title">{item.title}</h3>
                            <div className="vj-card-footer">
                              <span className="vj-card-date">
                                {formatReadableDate(item.entry_date)}
                              </span>
                              <div className="vj-card-actions">
                                <button
                                  type="button"
                                  className="btn-icon"
                                  onClick={() => handlePlayVideo(item)}
                                  aria-label={`Play ${item.title}`}
                                  title="Play video"
                                >
                                  <Play size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="btn-icon"
                                  onClick={() => openEditModal(item)}
                                  aria-label={`Edit ${item.title}`}
                                  title="Edit title or date"
                                >
                                  <Pencil size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="btn-icon"
                                  onClick={() => setDeletingEntry(item)}
                                  aria-label={`Delete ${item.title}`}
                                  title="Delete video"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* ── Add Video Modal ───────────────────────────────────── */}
      {showAddModal && (
        <AddVideoModal
          defaultDate={addDefaultDate}
          onClose={() => setShowAddModal(false)}
          onSave={handleSaveNewVideo}
        />
      )}

      {/* ── Video Playback Modal ──────────────────────────────── */}
      {playingEntry && (
        <Modal title={playingEntry.title} onClose={() => setPlayingEntry(null)}>
          <div className="vj-player-modal">
            <div className="vj-player-meta">
              <span>{formatReadableDate(playingEntry.entry_date)}</span>
              {playingEntry.duration_seconds ? (
                <span>{formatDuration(playingEntry.duration_seconds)}</span>
              ) : null}
            </div>

            {loadingVideo ? (
              <div className="vj-player-loading">Loading your video…</div>
            ) : playbackUrl ? (
              <video
                src={playbackUrl}
                controls
                autoPlay
                playsInline
                poster={
                  playingEntry.thumbnail_path
                    ? thumbnailUrls[playingEntry.thumbnail_path]
                    : undefined
                }
                className="vj-player-video"
              />
            ) : null}
          </div>
        </Modal>
      )}

      {/* ── Edit Video Title & Date Modal ─────────────────────── */}
      {editingEntry && (
        <Modal title="Edit Video Details" onClose={() => setEditingEntry(null)}>
          <form className="vj-modal-form" onSubmit={handleSaveEdit}>
            <div className="form-group">
              <label className="form-label" htmlFor="vj-edit-title">
                Title
              </label>
              <input
                id="vj-edit-title"
                type="text"
                className="form-input"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="vj-edit-date">
                Date
              </label>
              <input
                id="vj-edit-date"
                type="date"
                className="form-input"
                value={editDate}
                onChange={(e) => setEditDate(e.target.value)}
                required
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
        <Modal title="Delete Video" onClose={() => setDeletingEntry(null)}>
          <div className="vj-modal-form">
            <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--text)' }}>
              Delete <strong>{deletingEntry.title}</strong> ({formatReadableDate(deletingEntry.entry_date)})?
              This permanently removes the video and thumbnail from private storage.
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
                className="btn vj-delete-confirm-btn"
                onClick={handleConfirmDelete}
                disabled={deleting}
              >
                {deleting ? 'Deleting…' : 'Delete Video'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
