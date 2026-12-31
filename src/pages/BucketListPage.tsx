import React, { useEffect, useRef, useState } from 'react';
import {
  CalendarHeart,
  Sparkles,
  Plus,
  Pencil,
  Trash2,
  Repeat,
  Bell,
  Check,
  RotateCcw,
  ImagePlus,
  X,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { bucketService, getNextOccurrenceInfo } from '../services/bucket.service';
import { deleteMediaBlob, getMediaBlob, saveMediaBlob } from '../services/journalMedia.db';
import { Modal } from '../components/ui/Modal';
import { LoadingState } from '../components/ui/LoadingState';
import { formatEntryDate, todayISO } from '../utils/date';
import type {
  BucketCategory,
  BucketListForm,
  BucketListItem,
  ImportantDateCategory,
  ImportantDateForm,
  ImportantDateItem,
  ReminderOption,
} from '../types';

const DATE_CATEGORIES: { key: ImportantDateCategory; label: string; emoji: string; tint: string }[] = [
  { key: 'birthday', label: 'Birthday', emoji: '🎂', tint: '#FCE7F3' },
  { key: 'anniversary', label: 'Anniversary', emoji: '💕', tint: '#FFE4E6' },
  { key: 'event', label: 'Event', emoji: '✨', tint: '#FEF3C7' },
  { key: 'plan', label: 'Upcoming Plan', emoji: '🗓️', tint: '#E0F2FE' },
  { key: 'personal', label: 'Personal', emoji: '🌷', tint: '#DCFCE7' },
  { key: 'other', label: 'Other', emoji: '📌', tint: '#F3E8FF' },
];

const REMINDER_OPTIONS: { key: ReminderOption; label: string; daysBefore: number }[] = [
  { key: 'none', label: 'No reminder', daysBefore: -1 },
  { key: 'on_day', label: 'On the day', daysBefore: 0 },
  { key: '1_day', label: '1 day before', daysBefore: 1 },
  { key: '3_days', label: '3 days before', daysBefore: 3 },
  { key: '1_week', label: '1 week before', daysBefore: 7 },
];

const BUCKET_CATEGORIES: { key: BucketCategory; label: string; emoji: string }[] = [
  { key: 'travel', label: 'Visit & Travel', emoji: '🗺️' },
  { key: 'learn', label: 'Learn a Skill', emoji: '🎨' },
  { key: 'experience', label: 'New Experience', emoji: '🌅' },
  { key: 'books', label: 'Read & Watch', emoji: '📖' },
  { key: 'creative', label: 'Create', emoji: '🪡' },
  { key: 'personal', label: 'Personal Dream', emoji: '🌸' },
  { key: 'other', label: 'Other', emoji: '⭐' },
];

function BucketImagePreview({ item }: { item: BucketListItem }) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    if (item.image_url || !item.image_storage_key) return;
    let active = true;
    let obj: string | null = null;
    getMediaBlob(item.image_storage_key).then((b) => {
      if (!active || !b) return;
      obj = URL.createObjectURL(b);
      setBlobUrl(obj);
    });
    return () => {
      active = false;
      if (obj) URL.revokeObjectURL(obj);
    };
  }, [item.id, item.image_url, item.image_storage_key]);

  const src = item.image_url || blobUrl;
  if (!src) return null;

  return (
    <div className="ed-dream-thumb">
      <img src={src} alt={item.title} loading="lazy" decoding="async" />
    </div>
  );
}

export function BucketListPage() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [section, setSection] = useState<'dates' | 'bucket'>('dates');
  const [dates, setDates] = useState<ImportantDateItem[]>(() =>
    user ? bucketService.getCachedImportantDates(user.id) : []
  );
  const [bucketItems, setBucketItems] = useState<BucketListItem[]>(() =>
    user ? bucketService.getCachedBucketItems(user.id) : []
  );
  const [loading, setLoading] = useState(() =>
    user
      ? bucketService.getCachedImportantDates(user.id).length === 0 &&
        bucketService.getCachedBucketItems(user.id).length === 0
      : true
  );

  // Important Date modal
  const [showDateModal, setShowDateModal] = useState(false);
  const [editingDate, setEditingDate] = useState<ImportantDateItem | null>(null);
  const [dateForm, setDateForm] = useState<ImportantDateForm>({
    title: '',
    date: todayISO(),
    description: '',
    category: 'birthday',
    is_recurring: true,
    reminder: 'on_day',
  });

  // Bucket Item modal
  const [showBucketModal, setShowBucketModal] = useState(false);
  const [editingBucket, setEditingBucket] = useState<BucketListItem | null>(null);
  const [bucketForm, setBucketForm] = useState<BucketListForm>({
    title: '',
    description: '',
    category: 'travel',
    image_url: null,
    image_storage_key: null,
    is_completed: false,
    completion_date: null,
  });
  const [bucketPreviewUrl, setBucketPreviewUrl] = useState<string | null>(null);
  const bucketImgInputRef = useRef<HTMLInputElement>(null);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'date' | 'bucket';
    id: string;
    title: string;
  } | null>(null);

  const [saving, setSaving] = useState(false);

  const loadAll = async (force = false) => {
    if (!user) return;
    const cachedDates = bucketService.getCachedImportantDates(user.id);
    const cachedBucket = bucketService.getCachedBucketItems(user.id);
    if (cachedDates.length > 0) setDates(cachedDates);
    if (cachedBucket.length > 0) setBucketItems(cachedBucket);
    if (cachedDates.length === 0 && cachedBucket.length === 0) setLoading(true);
    try {
      const [dList, bList] = await Promise.all([
        bucketService.getImportantDates(user.id, force),
        bucketService.getBucketItems(user.id, force),
      ]);
      setDates(dList);
      setBucketItems(bList);
    } catch (err) {
      console.error('[BucketListPage] load failed:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) loadAll();
    else setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // ─── Important Dates Handlers ─────────────────────────────

  const openAddDate = () => {
    setEditingDate(null);
    setDateForm({
      title: '',
      date: todayISO(),
      description: '',
      category: 'birthday',
      is_recurring: true,
      reminder: 'on_day',
    });
    setShowDateModal(true);
  };

  const openEditDate = (item: ImportantDateItem) => {
    setEditingDate(item);
    setDateForm({
      title: item.title,
      date: item.date,
      description: item.description || '',
      category: item.category,
      is_recurring: item.is_recurring,
      reminder: item.reminder,
    });
    setShowDateModal(true);
  };

  const handleSaveDate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !dateForm.title.trim() || !dateForm.date) return;
    setSaving(true);
    try {
      if (editingDate) {
        await bucketService.updateImportantDate(user.id, editingDate.id, dateForm);
        showToast('Important date updated ✨');
      } else {
        await bucketService.createImportantDate(user.id, dateForm);
        showToast('Important date saved 📅');
      }
      setShowDateModal(false);
      await loadAll();
    } catch {
      showToast('Failed to save date', 'error');
    } finally {
      setSaving(false);
    }
  };

  // ─── Bucket List Handlers ─────────────────────────────────

  const openAddBucket = () => {
    setEditingBucket(null);
    setBucketPreviewUrl(null);
    setBucketForm({
      title: '',
      description: '',
      category: 'travel',
      image_url: null,
      image_storage_key: null,
      is_completed: false,
      completion_date: null,
    });
    setShowBucketModal(true);
  };

  const openEditBucket = async (item: BucketListItem) => {
    setEditingBucket(item);
    setBucketForm({
      title: item.title,
      description: item.description || '',
      category: item.category,
      image_url: item.image_url || null,
      image_storage_key: item.image_storage_key || null,
      is_completed: item.is_completed,
      completion_date: item.completion_date || null,
    });

    if (item.image_url) {
      setBucketPreviewUrl(item.image_url);
    } else if (item.image_storage_key) {
      const b = await getMediaBlob(item.image_storage_key);
      setBucketPreviewUrl(b ? URL.createObjectURL(b) : null);
    } else {
      setBucketPreviewUrl(null);
    }
    setShowBucketModal(true);
  };

  const handleBucketImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    try {
      if (bucketForm.image_storage_key) {
        await deleteMediaBlob(bucketForm.image_storage_key);
      }
      const key = `blob_bucket_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await saveMediaBlob(key, file);
      setBucketForm((prev) => ({
        ...prev,
        image_storage_key: key,
        image_url: null,
      }));
      setBucketPreviewUrl(URL.createObjectURL(file));
    } catch {
      showToast('Could not attach image', 'error');
    } finally {
      if (bucketImgInputRef.current) bucketImgInputRef.current.value = '';
    }
  };

  const handleRemoveBucketImage = async () => {
    if (bucketForm.image_storage_key) {
      await deleteMediaBlob(bucketForm.image_storage_key);
    }
    setBucketForm((prev) => ({ ...prev, image_storage_key: null, image_url: null }));
    setBucketPreviewUrl(null);
  };

  const handleSaveBucket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !bucketForm.title.trim()) return;
    setSaving(true);
    try {
      const payload: BucketListForm = {
        ...bucketForm,
        completion_date: bucketForm.is_completed
          ? bucketForm.completion_date || todayISO()
          : null,
      };
      if (editingBucket) {
        await bucketService.updateBucketItem(user.id, editingBucket.id, payload);
        showToast('Dream updated ✨');
      } else {
        await bucketService.createBucketItem(user.id, payload);
        showToast('Added to your Bucket List 🌸');
      }
      setShowBucketModal(false);
      await loadAll();
    } catch {
      showToast('Failed to save item', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleBucketComplete = async (item: BucketListItem) => {
    if (!user) return;
    const nextCompleted = !item.is_completed;
    await bucketService.updateBucketItem(user.id, item.id, {
      is_completed: nextCompleted,
      completion_date: nextCompleted ? todayISO() : null,
    });
    showToast(nextCompleted ? 'Dream fulfilled! ✨' : 'Moved back to your dream list 🌸');
    await loadAll();
  };

  const handleConfirmDelete = async () => {
    if (!user || !deleteTarget) return;
    setSaving(true);
    try {
      if (deleteTarget.kind === 'date') {
        await bucketService.deleteImportantDate(user.id, deleteTarget.id);
      } else {
        await bucketService.deleteBucketItem(user.id, deleteTarget.id);
      }
      showToast('Removed.');
      setDeleteTarget(null);
      await loadAll();
    } catch {
      showToast('Failed to delete item', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingState />;

  // Sort important dates chronologically by next upcoming occurrence
  const sortedDates = [...dates]
    .map((item) => ({ item, occ: getNextOccurrenceInfo(item) }))
    .sort((a, b) => {
      if (a.occ.isPast !== b.occ.isPast) return a.occ.isPast ? 1 : -1;
      return a.occ.daysUntil - b.occ.daysUntil;
    });

  const upcomingDates = sortedDates.filter((d) => !d.occ.isPast);
  const pastOneOffDates = sortedDates.filter((d) => d.occ.isPast);

  // Active reminders within window
  const activeReminders = upcomingDates.filter(({ item, occ }) => {
    const opt = REMINDER_OPTIONS.find((r) => r.key === item.reminder);
    if (!opt || opt.daysBefore < 0) return false;
    return occ.daysUntil <= opt.daysBefore;
  });

  const pendingDreams = bucketItems.filter((b) => !b.is_completed);
  const fulfilledDreams = bucketItems.filter((b) => b.is_completed);

  return (
    <div className="ed-page-wrap">
      {/* Editorial Intro */}
      <header className="ed-page-intro">
        <div>
          <span className="ed-eyebrow">Dates & Dreams</span>
          <h1 className="ed-page-title">Bucket List & Keepsake Dates</h1>
          <p className="ed-page-lead">
            Remember the days that matter and keep a gentle list of things you dream to experience.
          </p>
        </div>

        {/* Subsection Switcher */}
        <div className="ed-segmented-tabs" role="tablist" aria-label="Bucket List sections">
          <button
            type="button"
            role="tab"
            aria-selected={section === 'dates'}
            className={`ed-seg-tab${section === 'dates' ? ' active' : ''}`}
            onClick={() => setSection('dates')}
          >
            <CalendarHeart size={15} />
            <span>Important Dates</span>
            {upcomingDates.length > 0 && (
              <span className="ed-seg-count">{upcomingDates.length}</span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === 'bucket'}
            className={`ed-seg-tab${section === 'bucket' ? ' active' : ''}`}
            onClick={() => setSection('bucket')}
          >
            <Sparkles size={15} />
            <span>My Bucket List</span>
            {pendingDreams.length > 0 && (
              <span className="ed-seg-count">{pendingDreams.length}</span>
            )}
          </button>
        </div>
      </header>

      {/* ═══════════════════════════════════════════════════
          SUBSECTION A — IMPORTANT DATES
          ═══════════════════════════════════════════════════ */}
      {section === 'dates' && (
        <section className="ed-subsection">
          <div className="ed-subbar">
            <p className="ed-subbar-desc">
              Birthdays, anniversaries, and plans you never want to miss. Yearly events roll forward automatically.
            </p>
            <button type="button" className="ed-seal-btn" onClick={openAddDate}>
              <Plus size={15} /> Add Important Date
            </button>
          </div>

          {/* Gentle Reminder Strip */}
          {activeReminders.length > 0 && (
            <div className="ed-reminder-ribbon" role="status">
              <Bell size={15} />
              <div>
                <strong>Coming up soon:</strong>{' '}
                {activeReminders
                  .map(({ item, occ }) =>
                    occ.daysUntil === 0
                      ? `${item.title} is today!`
                      : `${item.title} in ${occ.daysUntil} day${occ.daysUntil === 1 ? '' : 's'}`
                  )
                  .join(' • ')}
              </div>
            </div>
          )}

          {dates.length === 0 ? (
            <div className="ed-empty-envelope">
              <div className="ed-wax-seal-demo">🎂</div>
              <p>No dates saved yet. Add a birthday, anniversary, or something lovely to look forward to.</p>
            </div>
          ) : (
            <div className="ed-dates-timeline">
              {upcomingDates.map(({ item, occ }) => {
                const cat = DATE_CATEGORIES.find((c) => c.key === item.category) || DATE_CATEGORIES[5];
                const countdownText =
                  occ.daysUntil === 0
                    ? 'Today!'
                    : occ.daysUntil === 1
                    ? 'Tomorrow'
                    : `In ${occ.daysUntil} days`;

                return (
                  <div key={item.id} className="ed-date-row">
                    <div
                      className="ed-date-stamp"
                      style={{ background: cat.tint }}
                    >
                      <span className="ed-date-stamp-emoji">{cat.emoji}</span>
                      <span className="ed-date-stamp-day">
                        {new Date(`${occ.nextDate}T00:00:00`).toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                    </div>

                    <div className="ed-date-row-body">
                      <div className="ed-date-row-top">
                        <h3 className="ed-date-row-title">{item.title}</h3>
                        <span
                          className={`ed-countdown-pill${occ.daysUntil <= 3 ? ' soon' : ''}`}
                        >
                          {countdownText}
                        </span>
                      </div>

                      <div className="ed-date-row-meta">
                        <span>{cat.label}</span>
                        <span>•</span>
                        <span>{formatEntryDate(occ.nextDate)}</span>
                        {item.is_recurring && (
                          <span className="ed-inline-tag">
                            <Repeat size={11} /> Yearly
                          </span>
                        )}
                        {item.reminder !== 'none' && (
                          <span className="ed-inline-tag">
                            <Bell size={11} />{' '}
                            {REMINDER_OPTIONS.find((r) => r.key === item.reminder)?.label}
                          </span>
                        )}
                      </div>

                      {item.description && (
                        <p className="ed-date-row-desc">{item.description}</p>
                      )}
                    </div>

                    <div className="ed-envelope-actions">
                      <button
                        type="button"
                        className="ed-icon-soft"
                        onClick={() => openEditDate(item)}
                        aria-label={`Edit ${item.title}`}
                        title="Edit"
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        className="ed-icon-soft danger"
                        onClick={() =>
                          setDeleteTarget({ kind: 'date', id: item.id, title: item.title })
                        }
                        aria-label={`Delete ${item.title}`}
                        title="Delete"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}

              {pastOneOffDates.length > 0 && (
                <div className="ed-past-dates-block">
                  <h4 className="ed-group-label">Earlier Moments ({pastOneOffDates.length})</h4>
                  <div className="ed-past-dates-grid">
                    {pastOneOffDates.map(({ item }) => {
                      const cat = DATE_CATEGORIES.find((c) => c.key === item.category) || DATE_CATEGORIES[5];
                      return (
                        <div key={item.id} className="ed-date-row past">
                          <div className="ed-date-stamp" style={{ background: '#F3F0F4' }}>
                            <span className="ed-date-stamp-emoji">{cat.emoji}</span>
                          </div>
                          <div className="ed-date-row-body">
                            <h3 className="ed-date-row-title">{item.title}</h3>
                            <div className="ed-date-row-meta">
                              <span>{formatEntryDate(item.date)}</span>
                              {item.description && <span>• {item.description}</span>}
                            </div>
                          </div>
                          <div className="ed-envelope-actions">
                            <button
                              type="button"
                              className="ed-icon-soft"
                              onClick={() => openEditDate(item)}
                              title="Edit"
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              className="ed-icon-soft danger"
                              onClick={() =>
                                setDeleteTarget({ kind: 'date', id: item.id, title: item.title })
                              }
                              title="Delete"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* ═══════════════════════════════════════════════════
          SUBSECTION B — MY BUCKET LIST
          ═══════════════════════════════════════════════════ */}
      {section === 'bucket' && (
        <section className="ed-subsection">
          <div className="ed-subbar">
            <p className="ed-subbar-desc">
              A quiet list of places to see, skills to try, and little dreams to live at your own pace.
            </p>
            <button type="button" className="ed-seal-btn" onClick={openAddBucket}>
              <Plus size={15} /> Add a Dream
            </button>
          </div>

          {bucketItems.length === 0 ? (
            <div className="ed-empty-envelope">
              <div className="ed-wax-seal-demo">🌙</div>
              <p>Your dream list is blank for now. Write down one place, book, or small adventure you hope to do.</p>
            </div>
          ) : (
            <div className="ed-bucket-columns">
              {/* Incomplete Dreams */}
              <div className="ed-bucket-group">
                <h3 className="ed-group-label">
                  ✨ Dreams to Chase ({pendingDreams.length})
                </h3>
                {pendingDreams.length === 0 ? (
                  <p className="ed-muted-note">Every dream on your list has been fulfilled so far 🌸</p>
                ) : (
                  <div className="ed-dream-notebook">
                    {pendingDreams.map((item) => {
                      const cat =
                        BUCKET_CATEGORIES.find((c) => c.key === item.category) ||
                        BUCKET_CATEGORIES[6];
                      return (
                        <div key={item.id} className="ed-dream-row">
                          <button
                            type="button"
                            className="ed-dream-check"
                            onClick={() => handleToggleBucketComplete(item)}
                            title="Mark as fulfilled"
                            aria-label={`Mark "${item.title}" as completed`}
                          />
                          <BucketImagePreview item={item} />
                          <div className="ed-dream-content">
                            <div className="ed-dream-title-line">
                              <span className="ed-dream-title">{item.title}</span>
                              <span className="ed-dream-cat-pill">
                                {cat.emoji} {cat.label}
                              </span>
                            </div>
                            {item.description && (
                              <p className="ed-dream-desc">{item.description}</p>
                            )}
                            <div className="ed-dream-meta">
                              Added {formatEntryDate(item.date_added)}
                            </div>
                          </div>
                          <div className="ed-envelope-actions">
                            <button
                              type="button"
                              className="ed-icon-soft"
                              onClick={() => openEditBucket(item)}
                              title="Edit dream"
                              aria-label="Edit dream"
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              className="ed-icon-soft danger"
                              onClick={() =>
                                setDeleteTarget({
                                  kind: 'bucket',
                                  id: item.id,
                                  title: item.title,
                                })
                              }
                              title="Delete dream"
                              aria-label="Delete dream"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Fulfilled Dreams */}
              {fulfilledDreams.length > 0 && (
                <div className="ed-bucket-group fulfilled">
                  <h3 className="ed-group-label">
                    🌸 Fulfilled Memories ({fulfilledDreams.length})
                  </h3>
                  <div className="ed-dream-notebook fulfilled">
                    {fulfilledDreams.map((item) => {
                      const cat =
                        BUCKET_CATEGORIES.find((c) => c.key === item.category) ||
                        BUCKET_CATEGORIES[6];
                      return (
                        <div key={item.id} className="ed-dream-row completed">
                          <button
                            type="button"
                            className="ed-dream-check checked"
                            onClick={() => handleToggleBucketComplete(item)}
                            title="Reopen dream"
                            aria-label={`Reopen "${item.title}"`}
                          >
                            <Check size={12} strokeWidth={3} />
                          </button>
                          <BucketImagePreview item={item} />
                          <div className="ed-dream-content">
                            <div className="ed-dream-title-line">
                              <span className="ed-dream-title done">{item.title}</span>
                              <span className="ed-dream-cat-pill muted">
                                {cat.emoji} {cat.label}
                              </span>
                            </div>
                            {item.description && (
                              <p className="ed-dream-desc">{item.description}</p>
                            )}
                            <div className="ed-dream-meta">
                              {item.completion_date
                                ? `Fulfilled on ${formatEntryDate(item.completion_date)}`
                                : `Added ${formatEntryDate(item.date_added)}`}
                            </div>
                          </div>
                          <div className="ed-envelope-actions">
                            <button
                              type="button"
                              className="ed-icon-soft"
                              onClick={() => handleToggleBucketComplete(item)}
                              title="Reopen"
                              aria-label="Reopen dream"
                            >
                              <RotateCcw size={13} />
                            </button>
                            <button
                              type="button"
                              className="ed-icon-soft"
                              onClick={() => openEditBucket(item)}
                              title="Edit"
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              className="ed-icon-soft danger"
                              onClick={() =>
                                setDeleteTarget({
                                  kind: 'bucket',
                                  id: item.id,
                                  title: item.title,
                                })
                              }
                              title="Delete"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* ─── Add/Edit Important Date Modal ─────────────────────── */}
      {showDateModal && (
        <Modal
          title={editingDate ? 'Edit Important Date' : 'Add Important Date'}
          onClose={() => setShowDateModal(false)}
        >
          <form onSubmit={handleSaveDate} className="ed-modal-form">
            <div className="form-group">
              <label className="form-label" htmlFor="id-title">Event Name</label>
              <input
                id="id-title"
                type="text"
                className="form-input"
                placeholder="e.g., Mom's Birthday, Trip to the Hills…"
                value={dateForm.title}
                onChange={(e) => setDateForm({ ...dateForm, title: e.target.value })}
                required
                autoFocus
              />
            </div>

            <div className="ed-two-col-form">
              <div className="form-group">
                <label className="form-label" htmlFor="id-date">Date</label>
                <input
                  id="id-date"
                  type="date"
                  className="form-input"
                  value={dateForm.date}
                  onChange={(e) => setDateForm({ ...dateForm, date: e.target.value })}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="id-category">Category</label>
                <select
                  id="id-category"
                  className="form-select"
                  value={dateForm.category}
                  onChange={(e) =>
                    setDateForm({
                      ...dateForm,
                      category: e.target.value as ImportantDateCategory,
                    })
                  }
                >
                  {DATE_CATEGORIES.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.emoji} {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="id-desc">Note / Description (optional)</label>
              <textarea
                id="id-desc"
                className="form-textarea"
                rows={2}
                placeholder="Gift ideas, little plans, or memories…"
                value={dateForm.description}
                onChange={(e) => setDateForm({ ...dateForm, description: e.target.value })}
              />
            </div>

            <div className="ed-two-col-form">
              <div className="form-group">
                <label className="form-label" htmlFor="id-rem">Reminder</label>
                <select
                  id="id-rem"
                  className="form-select"
                  value={dateForm.reminder}
                  onChange={(e) =>
                    setDateForm({ ...dateForm, reminder: e.target.value as ReminderOption })
                  }
                >
                  {REMINDER_OPTIONS.map((r) => (
                    <option key={r.key} value={r.key}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group" style={{ display: 'flex', alignItems: 'flex-end', paddingBottom: '0.45rem' }}>
                <label className="ed-checkbox-label">
                  <input
                    type="checkbox"
                    checked={dateForm.is_recurring}
                    onChange={(e) =>
                      setDateForm({ ...dateForm, is_recurring: e.target.checked })
                    }
                  />
                  <span>Repeat every year (birthdays & anniversaries)</span>
                </label>
              </div>
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowDateModal(false)}
              >
                Cancel
              </button>
              <button type="submit" className="ed-seal-btn" disabled={saving}>
                {saving ? 'Saving…' : editingDate ? 'Update Date' : 'Save Date'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ─── Add/Edit Bucket Item Modal ────────────────────────── */}
      {showBucketModal && (
        <Modal
          title={editingBucket ? 'Edit Dream' : 'Add to My Bucket List'}
          onClose={() => setShowBucketModal(false)}
        >
          <form onSubmit={handleSaveBucket} className="ed-modal-form">
            <div className="form-group">
              <label className="form-label" htmlFor="bl-title">What do you wish to do?</label>
              <input
                id="bl-title"
                type="text"
                className="form-input"
                placeholder="e.g., Watch cherry blossoms in person, bake sourdough…"
                value={bucketForm.title}
                onChange={(e) => setBucketForm({ ...bucketForm, title: e.target.value })}
                required
                autoFocus
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="bl-cat">Category</label>
              <select
                id="bl-cat"
                className="form-select"
                value={bucketForm.category}
                onChange={(e) =>
                  setBucketForm({ ...bucketForm, category: e.target.value as BucketCategory })
                }
              >
                {BUCKET_CATEGORIES.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.emoji} {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="bl-desc">Notes or inspiration (optional)</label>
              <textarea
                id="bl-desc"
                className="form-textarea"
                rows={2}
                placeholder="Why this means something to you…"
                value={bucketForm.description}
                onChange={(e) => setBucketForm({ ...bucketForm, description: e.target.value })}
              />
            </div>

            {/* Optional Dream Photo */}
            <div className="form-group">
              <label className="form-label">Inspiration Photo (optional)</label>
              <input
                ref={bucketImgInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={handleBucketImageSelect}
              />
              {bucketPreviewUrl ? (
                <div className="ed-bucket-img-preview">
                  <img src={bucketPreviewUrl} alt="Dream preview" />
                  <button
                    type="button"
                    className="ed-letter-photo-remove"
                    onClick={handleRemoveBucketImage}
                    aria-label="Remove image"
                  >
                    <X size={13} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="ed-upload-pill"
                  onClick={() => bucketImgInputRef.current?.click()}
                >
                  <ImagePlus size={15} /> Attach an image
                </button>
              )}
            </div>

            {/* Completion status & optional date */}
            <div className="ed-two-col-form">
              <div className="form-group" style={{ display: 'flex', alignItems: 'center' }}>
                <label className="ed-checkbox-label">
                  <input
                    type="checkbox"
                    checked={bucketForm.is_completed}
                    onChange={(e) =>
                      setBucketForm({
                        ...bucketForm,
                        is_completed: e.target.checked,
                        completion_date: e.target.checked
                          ? bucketForm.completion_date || todayISO()
                          : null,
                      })
                    }
                  />
                  <span>Already fulfilled!</span>
                </label>
              </div>

              {bucketForm.is_completed && (
                <div className="form-group">
                  <label className="form-label" htmlFor="bl-done-date">Completion Date</label>
                  <input
                    id="bl-done-date"
                    type="date"
                    className="form-input"
                    value={bucketForm.completion_date || todayISO()}
                    onChange={(e) =>
                      setBucketForm({ ...bucketForm, completion_date: e.target.value })
                    }
                  />
                </div>
              )}
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowBucketModal(false)}
              >
                Cancel
              </button>
              <button type="submit" className="ed-seal-btn" disabled={saving}>
                {saving ? 'Saving…' : editingBucket ? 'Update Dream' : 'Save Dream'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ─── Delete Confirmation Modal ─────────────────────────── */}
      {deleteTarget && (
        <Modal
          title={deleteTarget.kind === 'date' ? 'Delete Important Date' : 'Remove Dream'}
          onClose={() => setDeleteTarget(null)}
        >
          <div className="journal-delete-warning">
            <div className="delete-emoji">{deleteTarget.kind === 'date' ? '📅' : '🌙'}</div>
            <p>
              Are you sure you want to remove <strong>"{deleteTarget.title}"</strong>?
              <br />
              <span>This cannot be undone.</span>
            </p>
          </div>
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
              onClick={handleConfirmDelete}
              disabled={saving}
            >
              {saving ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
