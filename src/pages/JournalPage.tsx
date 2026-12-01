import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Plus,
  Pencil,
  Trash2,
  Calendar,
  LayoutGrid,
  ChevronLeft,
  ChevronRight,
  Eye,
  Mic,
  Music,
  Film,
  Sparkles,
  Heart,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import {
  createEmptyJournalForm,
  hasDraftContent,
  useJournal,
} from '../context/JournalContext';
import { Modal } from '../components/ui/Modal';
import { LoadingState } from '../components/ui/LoadingState';
import { EmptyState } from '../components/ui/EmptyState';
import { formatEntryDate, formatShortDate, todayISO } from '../utils/date';
import { MoodEnergyCircle } from '../components/journal/MoodEnergyCircle';
import { MediaScrapbook, useResolvedMediaUrl } from '../components/journal/MediaScrapbook';
import { VoiceRecorder } from '../components/journal/VoiceRecorder';
import { MusicSelector } from '../components/journal/MusicSelector';
import { StickerDrawer, getKawaiiStickerById } from '../components/journal/StickerKit';
import { JournalReaderView } from '../components/journal/JournalReaderView';
import {
  formatJournalMoodKey,
  resolveMoodDisplay,
} from '../components/journal/moodConstants';
import type {
  JournalEntry,
  JournalMediaItem,
  MoodCategoryKey,
} from '../types';

/** Small thumbnail loader for photo preview on main journal cards */
function CardPhotoPreview({ media, fallbackUrl }: { media?: JournalMediaItem; fallbackUrl?: string | null }) {
  const placeholderItem: JournalMediaItem = media || {
    id: 'fallback',
    type: 'photo',
    name: 'Memory',
    mimeType: 'image/*',
    size: 0,
    url: fallbackUrl || undefined,
    order: 0,
  };
  const src = useResolvedMediaUrl(placeholderItem);

  if (!src) return null;
  return (
    <div className="kj-card-thumb-wrap">
      <img
        src={src}
        alt="Journal memory preview"
        className="kj-card-thumb"
        loading="lazy"
        decoding="async"
      />
    </div>
  );
}

export function JournalPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const {
    entries,
    loading,
    isRefreshing,
    refreshEntries,
    createEntry,
    updateEntry,
    deleteEntry,
    pageView,
    setPageView,
    listMode,
    setListMode,
    currentMonth,
    setCurrentMonth,
    viewEntryId,
    setViewEntryId,
    editEntryId,
    setEditEntryId,
    selectedDateIds,
    setSelectedDateIds,
    selectedDateLabel,
    setSelectedDateLabel,
    form,
    setForm,
    draftRecovered,
    dismissDraftNotice,
    clearDraft,
    getListScrollTop,
    setListScrollTop,
    getDetailScrollTop,
    setDetailScrollTop,
  } = useJournal();

  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<JournalEntry | null>(null);

  const viewEntry = viewEntryId ? entries.find((e) => e.id === viewEntryId) || null : null;
  const editEntry = editEntryId ? entries.find((e) => e.id === editEntryId) || null : null;
  const selectedDateEntries = selectedDateIds
    .map((id) => entries.find((e) => e.id === id))
    .filter((e): e is JournalEntry => Boolean(e));

  // Handle explicit deep links (?new=1 or ?entry=<id>) without discarding drafts unexpectedly
  useEffect(() => {
    const entryParam = searchParams.get('entry');
    const newParam = searchParams.get('new');

    if (newParam === '1') {
      if (!(pageView === 'new' && hasDraftContent(form))) {
        setForm(createEmptyJournalForm());
        setEditEntryId(null);
        setPageView('new');
      }
      setSearchParams({}, { replace: true });
    } else if (entryParam) {
      setViewEntryId(entryParam);
      setPageView('detail');
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams, pageView, form, setForm, setEditEntryId, setPageView, setViewEntryId]);

  // Preserve & restore scroll position of .main-content across route switches
  useEffect(() => {
    const mainEl = document.querySelector('.main-content') as HTMLElement | null;
    if (!mainEl) return;

    const targetY = pageView === 'detail' ? getDetailScrollTop() : getListScrollTop();
    const rafId = requestAnimationFrame(() => {
      mainEl.scrollTop = targetY;
    });

    const handleScroll = () => {
      if (pageView === 'detail') {
        setDetailScrollTop(mainEl.scrollTop);
      } else if (pageView === 'list' || pageView === 'date-entries') {
        setListScrollTop(mainEl.scrollTop);
      }
    };

    mainEl.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      cancelAnimationFrame(rafId);
      handleScroll();
      mainEl.removeEventListener('scroll', handleScroll);
    };
  }, [pageView, getListScrollTop, getDetailScrollTop, setListScrollTop, setDetailScrollTop]);

  /* ─── Navigation helpers ──────────────────────────────────── */
  const goToNew = () => {
    clearDraft();
    setForm(createEmptyJournalForm());
    setEditEntryId(null);
    setPageView('new');
  };

  const goToEdit = (entry: JournalEntry) => {
    const resolvedMood = resolveMoodDisplay(entry);
    const existingMedia: JournalMediaItem[] =
      entry.media_items && entry.media_items.length > 0
        ? entry.media_items
        : entry.photo_url
        ? [
            {
              id: `legacy-${entry.id}`,
              type: 'photo',
              name: 'Attached photo',
              mimeType: 'image/*',
              size: 0,
              url: entry.photo_url,
              order: 0,
            },
          ]
        : [];

    clearDraft();
    setForm({
      title: entry.title || '',
      content: entry.content || '',
      mood: entry.mood || (resolvedMood ? formatJournalMoodKey(resolvedMood.moodName) : ''),
      mood_category: entry.mood_category ?? resolvedMood?.categoryKey ?? null,
      sticker: entry.sticker || resolvedMood?.emoji || '',
      photo_url: entry.photo_url || '',
      media_items: existingMedia,
      voice_recording: entry.voice_recording || null,
      music_track: entry.music_track || null,
      stickers_data: entry.stickers_data || [],
      entry_date: entry.entry_date || todayISO(),
    });
    setEditEntryId(entry.id);
    setPageView('edit');
  };

  const goToDetail = (entry: JournalEntry) => {
    setDetailScrollTop(0);
    setViewEntryId(entry.id);
    setPageView('detail');
  };

  const goBack = () => {
    setPageView('list');
    setViewEntryId(null);
    setEditEntryId(null);
    setSelectedDateIds([]);
    setSelectedDateLabel('');
  };

  const cancelEditor = () => {
    clearDraft();
    setForm(createEmptyJournalForm());
    if (editEntryId && viewEntryId === editEntryId) {
      setEditEntryId(null);
      setPageView('detail');
    } else {
      goBack();
    }
  };

  const goBackToDate = () => {
    setPageView('date-entries');
    setViewEntryId(null);
    setEditEntryId(null);
  };

  /* ─── Save, Refresh & Delete handlers ─────────────────────── */
  const hasEntryPayload = hasDraftContent(form);

  const handleSave = async () => {
    if (!user) return;
    if (!hasEntryPayload) {
      showToast('Add some words, a mood, or a memory before saving 🌸', 'error');
      return;
    }
    setSaving(true);
    try {
      if (pageView === 'new') {
        await createEntry(form);
        showToast('Memory saved to your diary ✨');
      } else if (pageView === 'edit' && editEntry) {
        await updateEntry(editEntry.id, form);
        showToast('Diary entry updated 🌸');
      }
      setForm(createEmptyJournalForm());
      goBack();
    } catch (err) {
      console.error('[JournalPage] save failed:', err);
      showToast('Failed to save entry', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleManualRefresh = async () => {
    try {
      await refreshEntries();
      showToast('Journal synced ✨');
    } catch {
      showToast('Could not refresh right now', 'error');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      const deletedId = deleteTarget.id;
      await deleteEntry(deletedId);
      showToast('Journal entry deleted.');
      setDeleteTarget(null);
      if (pageView === 'detail') {
        if (selectedDateIds.length > 0) {
          const remaining = selectedDateIds.filter((id) => id !== deletedId);
          setSelectedDateIds(remaining);
          if (remaining.length === 0) goBack();
          else goBackToDate();
        } else {
          goBack();
        }
      } else if (pageView === 'date-entries') {
        const remaining = selectedDateIds.filter((id) => id !== deletedId);
        setSelectedDateIds(remaining);
        if (remaining.length === 0) goBack();
      }
    } catch {
      showToast('Failed to delete entry', 'error');
    } finally {
      setSaving(false);
    }
  };

  /* ─── Calendar helpers ──────────────────────────────────── */
  const getDaysInMonth = (date: Date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();
    const startDayOfWeek = firstDay.getDay();
    const days: (Date | null)[] = [];
    for (let i = 0; i < startDayOfWeek; i++) days.push(null);
    for (let i = 1; i <= daysInMonth; i++) days.push(new Date(year, month, i));
    return days;
  };

  const getEntriesForDate = (date: Date) => {
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    const dateStr = `${yyyy}-${mm}-${dd}`;
    return entries.filter((entry) => entry.entry_date === dateStr);
  };

  const goToDateEntries = (date: Date) => {
    const dateEntries = getEntriesForDate(date);
    if (dateEntries.length === 0) return;
    const label = date.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
    setSelectedDateIds(dateEntries.map((e) => e.id));
    setSelectedDateLabel(label);
    setPageView('date-entries');
  };

  const navigateMonth = (direction: 'prev' | 'next') => {
    setCurrentMonth((prev) => {
      const next = new Date(prev);
      next.setMonth(next.getMonth() + (direction === 'prev' ? -1 : 1));
      return next;
    });
  };

  /* ─── Render Card ────────────────────────────────────────── */
  const renderEntryCard = (entry: JournalEntry) => {
    const mood = resolveMoodDisplay(entry);
    const mediaList = entry.media_items || [];
    const firstPhoto = mediaList.find((m) => m.type === 'photo');
    const photoCount =
      mediaList.filter((m) => m.type === 'photo').length +
      (!mediaList.length && entry.photo_url ? 1 : 0);
    const videoCount = mediaList.filter((m) => m.type === 'video').length;
    const stickers = entry.stickers_data || [];
    const previewStickerDef = stickers[0]
      ? getKawaiiStickerById(stickers[0].stickerId)
      : null;

    return (
      <article
        key={entry.id}
        className="kj-entry-card"
        onClick={() => goToDetail(entry)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && goToDetail(entry)}
        aria-label={`Open journal entry: ${entry.title || 'Untitled memory'}`}
      >
        <div className="kj-card-top-row">
          <div className="kj-card-date-pill">
            <span>📅</span>
            <span>{formatShortDate(entry.entry_date)}</span>
          </div>

          <div className="kj-card-mood-wrap">
            {mood ? (
              <span
                className="kj-card-mood-badge"
                style={{ background: mood.softBg, color: mood.textColor }}
                title={`Mood: ${mood.moodName}`}
              >
                <span
                  className="kj-mood-dot-circle"
                  style={{ background: mood.circleColor }}
                  aria-hidden="true"
                />
                <span>{mood.moodName}</span>
              </span>
            ) : (
              <span className="kj-card-mood-badge neutral">
                <span className="kj-mood-dot-circle neutral" aria-hidden="true" />
                <span>No mood</span>
              </span>
            )}
          </div>
        </div>

        {(firstPhoto || entry.photo_url) && (
          <CardPhotoPreview media={firstPhoto} fallbackUrl={entry.photo_url} />
        )}

        <div className="kj-card-content-area">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.5rem',
            }}
          >
            <h3 className="kj-card-title">{entry.title || 'Little Memory ✨'}</h3>
            {previewStickerDef && (
              <span className="kj-card-corner-sticker" title={previewStickerDef.label}>
                {previewStickerDef.render(26)}
              </span>
            )}
          </div>

          {entry.content && <p className="kj-card-preview">{entry.content}</p>}
        </div>

        <div className="kj-card-footer">
          <div className="kj-card-attachments">
            {photoCount > 0 && (
              <span className="kj-attach-chip" title={`${photoCount} photo(s)`}>
                📷 {photoCount}
              </span>
            )}
            {videoCount > 0 && (
              <span className="kj-attach-chip" title={`${videoCount} video(s)`}>
                <Film size={11} /> {videoCount}
              </span>
            )}
            {entry.voice_recording && (
              <span className="kj-attach-chip" title="Voice recording attached">
                <Mic size={11} /> Voice
              </span>
            )}
            {entry.music_track && (
              <span className="kj-attach-chip" title={entry.music_track.title}>
                <Music size={11} /> Song
              </span>
            )}
            {stickers.length > 0 && (
              <span className="kj-attach-chip" title={`${stickers.length} sticker(s)`}>
                <Sparkles size={11} /> {stickers.length}
              </span>
            )}
          </div>

          <div className="kj-card-actions" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="kj-icon-action"
              onClick={() => goToDetail(entry)}
              title="View entry"
              aria-label="View entry"
            >
              <Eye size={14} />
            </button>
            <button
              type="button"
              className="kj-icon-action"
              onClick={() => goToEdit(entry)}
              title="Edit entry"
              aria-label="Edit entry"
            >
              <Pencil size={14} />
            </button>
            <button
              type="button"
              className="kj-icon-action danger"
              onClick={() => setDeleteTarget(entry)}
              title="Delete entry"
              aria-label="Delete entry"
            >
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      </article>
    );
  };

  // Only show loading spinner if there are genuinely NO cached entries yet
  if (loading && entries.length === 0) return <LoadingState />;

  /* ═══════════════════════════════════════════════════════════
     CREATE / EDIT JOURNAL PAGE (Editor preserved intact + Draft Recovery)
     ═══════════════════════════════════════════════════════════ */
  if (pageView === 'new' || pageView === 'edit') {
    const isEdit = pageView === 'edit';

    return (
      <div className="kj-editor-page">
        <div className="kj-editor-topbar">
          <button type="button" className="btn btn-ghost btn-sm" onClick={cancelEditor}>
            ← Back to Diary
          </button>
          <div className="kj-topbar-badge">
            <span>🌸</span>
            <span>{isEdit ? 'Edit Diary Page' : 'New Diary Page'}</span>
          </div>
          <button
            type="button"
            className="kj-write-btn sm"
            onClick={handleSave}
            disabled={saving || !hasEntryPayload}
          >
            {saving ? 'Saving…' : isEdit ? 'Update ✨' : 'Save ✨'}
          </button>
        </div>

        {draftRecovered && (
          <div className="jr-draft-banner" role="status">
            <span>✨ Unfinished draft restored automatically so you won’t lose your words.</span>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                type="button"
                className="ed-text-link"
                onClick={dismissDraftNotice}
              >
                Keep editing
              </button>
              <button
                type="button"
                className="ed-text-link"
                style={{ color: '#BE123C' }}
                onClick={cancelEditor}
              >
                Discard
              </button>
            </div>
          </div>
        )}

        <div className="kj-diary-sheet">
          <div className="kj-sheet-doodles" aria-hidden="true">
            <span>☁️</span>
            <span>🌷</span>
            <span>⭐</span>
          </div>

          {/* A. Date */}
          <section className="kj-editor-block">
            <div className="kj-block-label">📅 Date</div>
            <div className="kj-date-row">
              <div className="kj-date-display">{formatEntryDate(form.entry_date)}</div>
              <label className="kj-date-picker-label">
                <span>Change date:</span>
                <input
                  type="date"
                  className="kj-date-input"
                  value={form.entry_date}
                  onChange={(e) =>
                    setForm({ ...form, entry_date: e.target.value || todayISO() })
                  }
                />
              </label>
            </div>
          </section>

          {/* B. Journal Title */}
          <section className="kj-editor-block">
            <div className="kj-block-label">🏷️ Journal Title</div>
            <input
              type="text"
              className="kj-title-input"
              placeholder="Give today a little title..."
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              autoFocus={!isEdit}
            />
          </section>

          {/* C. How Was Today? */}
          <section className="kj-editor-block">
            <div className="kj-block-label">✍️ How Was Today?</div>
            <div className="kj-paper-writing-wrap">
              <textarea
                className="kj-diary-textarea"
                placeholder="Write about your day, your thoughts, little moments or anything you want to remember..."
                value={form.content}
                onChange={(e) => setForm({ ...form, content: e.target.value })}
              />
            </div>
          </section>

          {/* D. Today's Mood — Mood & Energy Circle */}
          <section className="kj-editor-block">
            <div className="kj-block-label">
              🌈 Today's Mood — Mood &amp; Energy Circle
            </div>
            <MoodEnergyCircle
              selectedMood={form.mood}
              selectedCategory={form.mood_category}
              selectedStickerEmoji={form.sticker}
              onChange={(moodKey, category: MoodCategoryKey | null, emoji) =>
                setForm({
                  ...form,
                  mood: moodKey,
                  mood_category: category,
                  sticker: emoji,
                })
              }
            />
          </section>

          {/* 4. Photos & Videos — Memories */}
          <section className="kj-editor-block">
            <div className="kj-block-label">📸 Photos &amp; Videos — Memories</div>
            <MediaScrapbook
              items={form.media_items}
              editable
              onChange={(nextItems, legacyPhotoUrl) =>
                setForm({
                  ...form,
                  media_items: nextItems,
                  photo_url: legacyPhotoUrl,
                })
              }
              onError={(msg) => showToast(msg, 'error')}
            />
          </section>

          {/* 5. Voice Recording */}
          <section className="kj-editor-block">
            <div className="kj-block-label">🎙️ Voice Recording</div>
            <VoiceRecorder
              recording={form.voice_recording}
              onChange={(nextVoice) => setForm({ ...form, voice_recording: nextVoice })}
            />
          </section>

          {/* 6. Music for the Day */}
          <section className="kj-editor-block">
            <div className="kj-block-label">🎵 Music for the Day</div>
            <MusicSelector
              music={form.music_track}
              onChange={(nextMusic) => setForm({ ...form, music_track: nextMusic })}
            />
          </section>

          {/* 7. Stickers */}
          <section className="kj-editor-block">
            <div className="kj-block-label">🧸 Cute Stickers</div>
            <StickerDrawer
              stickers={form.stickers_data}
              onChange={(nextStickers) =>
                setForm({ ...form, stickers_data: nextStickers })
              }
            />
          </section>

          <div className="kj-editor-footer">
            <button type="button" className="btn btn-ghost" onClick={cancelEditor}>
              Cancel
            </button>
            <button
              type="button"
              className="kj-write-btn"
              onClick={handleSave}
              disabled={saving || !hasEntryPayload}
            >
              <Heart size={15} />
              <span>
                {saving
                  ? 'Saving…'
                  : isEdit
                  ? 'Save Changes'
                  : 'Save to Journal'}
              </span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ═══════════════════════════════════════════════════════════
     DETAIL — Organic Editorial Diary Reading Layout
     ═══════════════════════════════════════════════════════════ */
  if (pageView === 'detail' && viewEntry) {
    const backFromDetail = selectedDateIds.length > 0 ? goBackToDate : goBack;
    return (
      <>
        <JournalReaderView
          entry={viewEntry}
          onBack={backFromDetail}
          onEdit={goToEdit}
          onDelete={setDeleteTarget}
        />

        {deleteTarget && (
          <Modal title="Delete Memory" onClose={() => setDeleteTarget(null)}>
            <div className="journal-delete-warning">
              <div className="delete-emoji">🧸</div>
              <p>
                Are you sure you want to delete this journal entry?
                {deleteTarget.title && (
                  <>
                    <br />
                    <strong>"{deleteTarget.title}"</strong>
                  </>
                )}
                <br />
                <span>This cannot be undone.</span>
              </p>
            </div>
            <div className="modal-actions">
              <button className="btn btn-ghost" onClick={() => setDeleteTarget(null)}>
                Cancel
              </button>
              <button className="btn btn-danger" onClick={handleDelete} disabled={saving}>
                {saving ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </Modal>
        )}
      </>
    );
  }

  /* ═══════════════════════════════════════════════════════════
     DATE ENTRIES — All entries for a selected calendar date
     ═══════════════════════════════════════════════════════════ */
  if (pageView === 'date-entries') {
    return (
      <div className="kj-main-page">
        <div className="journal-detail-nav" style={{ marginBottom: '1.25rem' }}>
          <button className="btn btn-ghost btn-sm" onClick={goBack}>
            ← Back
          </button>
          <button className="kj-write-btn sm" onClick={goToNew}>
            <Plus size={14} /> Write a Journal
          </button>
        </div>

        <div style={{ marginBottom: '1.25rem' }}>
          <h1 className="kj-page-heading">📅 {selectedDateLabel}</h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', margin: '0.25rem 0 0' }}>
            {selectedDateEntries.length}{' '}
            {selectedDateEntries.length === 1 ? 'memory' : 'memories'} on this day
          </p>
        </div>

        <div className="kj-cards-grid">{selectedDateEntries.map(renderEntryCard)}</div>

        {deleteTarget && (
          <Modal title="Delete Memory" onClose={() => setDeleteTarget(null)}>
            <div className="journal-delete-warning">
              <div className="delete-emoji">🧸</div>
              <p>
                Are you sure you want to delete this journal entry?
                {deleteTarget.title && (
                  <>
                    <br />
                    <strong>"{deleteTarget.title}"</strong>
                  </>
                )}
                <br />
                <span style={{ fontSize: '0.8rem' }}>This cannot be undone.</span>
              </p>
            </div>
            <div className="modal-actions">
              <button className="btn btn-ghost" onClick={() => setDeleteTarget(null)}>
                Cancel
              </button>
              <button className="btn btn-danger" onClick={handleDelete} disabled={saving}>
                {saving ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </Modal>
        )}
      </div>
    );
  }

  /* ═══════════════════════════════════════════════════════════
     MAIN JOURNAL PAGE (Card Grid + Mood Calendar)
     ═══════════════════════════════════════════════════════════ */
  const renderCalendar = () => {
    const days = getDaysInMonth(currentMonth);
    const monthName = currentMonth.toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
    });

    return (
      <div className="kj-calendar-card">
        <div className="kj-cal-header">
          <button className="btn btn-ghost btn-sm" onClick={() => navigateMonth('prev')}>
            <ChevronLeft size={16} />
          </button>
          <h2 className="kj-cal-month-title">{monthName}</h2>
          <button className="btn btn-ghost btn-sm" onClick={() => navigateMonth('next')}>
            <ChevronRight size={16} />
          </button>
        </div>

        <div className="kj-cal-weekdays">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
            <div key={day}>{day}</div>
          ))}
        </div>

        <div className="kj-cal-days-grid">
          {days.map((date, index) => {
            if (!date) return <div key={`empty-${index}`} style={{ aspectRatio: 1 }} />;

            const dateEntries = getEntriesForDate(date);
            const hasEntries = dateEntries.length > 0;
            const isToday = date.toDateString() === new Date().toDateString();
            const firstMood =
              dateEntries.length > 0 ? resolveMoodDisplay(dateEntries[0]) : null;
            const hasMultiple = dateEntries.length > 1;

            return (
              <button
                key={date.toISOString()}
                type="button"
                className={`kj-cal-cell${hasEntries ? ' has-entry' : ''}${isToday ? ' is-today' : ''}`}
                onClick={() => goToDateEntries(date)}
                disabled={!hasEntries}
                style={
                  firstMood
                    ? {
                        background: firstMood.softBg,
                        borderColor: firstMood.circleColor,
                      }
                    : undefined
                }
                title={
                  hasEntries
                    ? `${dateEntries.length} ${dateEntries.length === 1 ? 'entry' : 'entries'}${
                        firstMood ? ` • ${firstMood.moodName}` : ''
                      }`
                    : undefined
                }
              >
                <span>{date.getDate()}</span>
                {hasEntries && (
                  <span
                    className="kj-cal-mood-circle"
                    style={{ background: firstMood?.circleColor || '#F4A5B9' }}
                  />
                )}
                {hasMultiple && (
                  <span className="kj-cal-count-badge">{dateEntries.length}</span>
                )}
              </button>
            );
          })}
        </div>

        <div className="kj-cal-legend">
          <span>
            <i style={{ background: '#F59E0B' }} /> Bright &amp; Energized
          </span>
          <span>
            <i style={{ background: '#34D399' }} /> Calm &amp; Cozy
          </span>
          <span>
            <i style={{ background: '#FB7185' }} /> Tense &amp; Restless
          </span>
          <span>
            <i style={{ background: '#818CF8' }} /> Low &amp; Tired
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="kj-main-page">
      <div className="kj-hero-header">
        <div>
          <div className="kj-hero-pill">✨ Personal Diary &amp; Scrapbook</div>
          <h1 className="kj-page-heading">My Cozy Journal 🌸</h1>
          <p className="kj-page-subtitle">
            Save your days, gentle moods, photos, voice notes &amp; favorite songs.
          </p>
        </div>

        <div className="kj-hero-controls">
          <button
            type="button"
            className={`jr-refresh-btn${isRefreshing ? ' spinning' : ''}`}
            onClick={handleManualRefresh}
            disabled={isRefreshing}
            title="Refresh journal entries"
            aria-label="Refresh journal entries"
          >
            <RefreshCw size={14} />
          </button>

          <div className="kj-view-switcher" role="group" aria-label="View mode">
            <button
              type="button"
              className={`kj-view-tab${listMode === 'grid' ? ' active' : ''}`}
              onClick={() => setListMode('grid')}
              aria-label="Cards view"
              title="Cards view"
            >
              <LayoutGrid size={15} />
              <span>Memories</span>
            </button>
            <button
              type="button"
              className={`kj-view-tab${listMode === 'calendar' ? ' active' : ''}`}
              onClick={() => setListMode('calendar')}
              aria-label="Calendar view"
              title="Calendar view"
            >
              <Calendar size={15} />
              <span>Calendar</span>
            </button>
          </div>

          <button type="button" className="kj-write-btn" onClick={goToNew}>
            <Plus size={16} />
            <span>Write a Journal</span>
          </button>
        </div>
      </div>

      {entries.length === 0 ? (
        <div className="kj-empty-card">
          <EmptyState
            icon="🌷"
            title="Your diary is waiting for its first page"
            description="Write down a sweet moment, pick your mood on the circle, attach photos, a voice note, or your song of the day."
            action={
              <button type="button" className="kj-write-btn" onClick={goToNew}>
                <Plus size={16} />
                <span>Write a Journal</span>
              </button>
            }
          />
        </div>
      ) : listMode === 'grid' ? (
        <div className="kj-cards-grid">{entries.map(renderEntryCard)}</div>
      ) : (
        renderCalendar()
      )}

      {deleteTarget && (
        <Modal title="Delete Memory" onClose={() => setDeleteTarget(null)}>
          <div className="journal-delete-warning">
            <div className="delete-emoji">🧸</div>
            <p>
              Are you sure you want to delete this journal entry?
              {deleteTarget.title && (
                <>
                  <br />
                  <strong>"{deleteTarget.title}"</strong>
                </>
              )}
              <br />
              <span style={{ fontSize: '0.8rem' }}>This cannot be undone.</span>
            </p>
          </div>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setDeleteTarget(null)}>
              Cancel
            </button>
            <button className="btn btn-danger" onClick={handleDelete} disabled={saving}>
              {saving ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
