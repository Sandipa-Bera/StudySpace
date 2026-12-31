import React, { useEffect, useRef, useState } from 'react';
import {
  Mail,
  Lock,
  MailOpen,
  Feather,
  Plus,
  Pencil,
  Trash2,
  Camera,
  X,
  ArrowLeft,
  Heart,
  Share2,
  Download,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useToast } from '../../hooks/useToast';
import { lettersService } from '../../services/letters.service';
import { deleteMediaBlob, saveMediaBlob } from '../../services/journalMedia.db';
import { useResolvedMediaUrl } from '../journal/MediaScrapbook';
import { StickerBoardDisplay, StickerDrawer } from '../journal/StickerKit';
import { Modal } from '../ui/Modal';
import { formatEntryDate, todayISO } from '../../utils/date';
import type { RenderedLetterPage } from '../../utils/letterImageRenderer';
import type {
  FriendLetter,
  FriendLetterForm,
  FutureLetter,
  FutureLetterForm,
  JournalMediaItem,
} from '../../types';

function daysBetweenISO(fromISO: string, toISO: string): number {
  const a = new Date(`${fromISO}T00:00:00`);
  const b = new Date(`${toISO}T00:00:00`);
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

function FriendPhotoThumb({
  item,
  editable,
  onRemove,
}: {
  item: JournalMediaItem;
  editable?: boolean;
  onRemove?: () => void;
}) {
  const url = useResolvedMediaUrl(item);
  if (!url) return null;

  return (
    <div className="ed-letter-photo-frame">
      <img src={url} alt={item.name || 'Letter photo'} loading="lazy" decoding="async" />
      {editable && onRemove && (
        <button
          type="button"
          className="ed-letter-photo-remove"
          onClick={onRemove}
          aria-label="Remove photo"
        >
          <X size={13} />
        </button>
      )}
    </div>
  );
}

interface LettersSectionProps {
  compact?: boolean;
  onSeeAllClick?: () => void;
}

type LetterTab = 'future' | 'friend';

export function LettersSection({ compact = false, onSeeAllClick }: LettersSectionProps) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<LetterTab>('future');
  const [futureLetters, setFutureLetters] = useState<FutureLetter[]>(() =>
    user ? lettersService.getCachedFutureLetters(user.id) : []
  );
  const [friendLetters, setFriendLetters] = useState<FriendLetter[]>(() =>
    user ? lettersService.getCachedFriendLetters(user.id) : []
  );
  const [loading, setLoading] = useState(() =>
    user
      ? lettersService.getCachedFutureLetters(user.id).length === 0 &&
        lettersService.getCachedFriendLetters(user.id).length === 0
      : true
  );

  // Future Me mode (permanently read-only after saving)
  const [futureMode, setFutureMode] = useState<'list' | 'write' | 'read'>('list');
  const [readingFuture, setReadingFuture] = useState<FutureLetter | null>(null);
  const [futureForm, setFutureForm] = useState<FutureLetterForm>({
    title: '',
    content: '',
    open_date: todayISO(),
  });

  // Friend Letter mode
  const [friendMode, setFriendMode] = useState<'list' | 'write' | 'edit' | 'read'>('list');
  const [editingFriend, setEditingFriend] = useState<FriendLetter | null>(null);
  const [readingFriend, setReadingFriend] = useState<FriendLetter | null>(null);
  const [friendForm, setFriendForm] = useState<FriendLetterForm>({
    recipient: '',
    sender: '',
    title: '',
    content: '',
    paper_style: 'cream',
    photos: [],
    stickers: [],
  });

  const [saving, setSaving] = useState(false);
  const [sharingLetterId, setSharingLetterId] = useState<string | null>(null);
  const [sharePreview, setSharePreview] = useState<{
    letter: FriendLetter;
    pages: RenderedLetterPage[];
  } | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<{
    kind: 'friend';
    id: string;
    title: string;
  } | null>(null);

  const photoInputRef = useRef<HTMLInputElement>(null);

  const buildShareTitle = (letter: FriendLetter) =>
    letter.title?.trim() || `Letter to ${letter.recipient || 'Friend'}`;

  const invokeNativeOrWebShare = async (
    letter: FriendLetter,
    pages: RenderedLetterPage[]
  ): Promise<'shared' | 'open_preview' | 'cancelled'> => {
    const shareTitle = buildShareTitle(letter);

    if (typeof window !== 'undefined' && window.AndroidBridge?.shareImages) {
      const launched = window.AndroidBridge.shareImages(
        JSON.stringify(pages.map((p) => p.dataUrl)),
        shareTitle
      );
      if (launched) {
        return 'shared';
      }
    }

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        const { dataUrlToPngFile } = await import('../../utils/letterImageRenderer');
        const files = await Promise.all(
          pages.map((p) => dataUrlToPngFile(p.dataUrl, p.fileName))
        );
        const canShareFiles =
          typeof navigator.canShare !== 'function' || navigator.canShare({ files });
        if (canShareFiles) {
          await navigator.share({
            files,
            title: shareTitle,
          });
          return 'shared';
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') {
          return 'cancelled';
        }
        // Fallback cleanly to preview modal if user activation expired or files share unsupported
      }
    }

    return 'open_preview';
  };

  const handleShareFriendLetter = async (letter: FriendLetter) => {
    if (sharingLetterId) return;
    setSharingLetterId(letter.id);
    try {
      const { renderFriendLetterImages } = await import('../../utils/letterImageRenderer');
      const rendered = await renderFriendLetterImages(letter);
      if (!rendered.pages.length) {
        showToast('Could not generate letter image.', 'error');
        return;
      }

      const outcome = await invokeNativeOrWebShare(letter, rendered.pages);
      if (outcome === 'shared') {
        showToast(
          rendered.pages.length > 1
            ? `Ready to share ${rendered.pages.length} letter pages 💌`
            : 'Opening share options 💌'
        );
      } else if (outcome === 'open_preview') {
        setSharePreview({ letter, pages: rendered.pages });
      }
    } catch {
      showToast('Failed to prepare letter image for sharing.', 'error');
    } finally {
      setSharingLetterId(null);
    }
  };

  const handleSaveShareImages = () => {
    if (!sharePreview) return;
    let savedNative = false;
    if (typeof window !== 'undefined' && window.AndroidBridge?.saveImageToDevice) {
      savedNative = sharePreview.pages.every((p) =>
        window.AndroidBridge!.saveImageToDevice!(p.dataUrl, p.fileName)
      );
    }

    if (!savedNative) {
      for (const page of sharePreview.pages) {
        const link = document.createElement('a');
        link.href = page.dataUrl;
        link.download = page.fileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
      }
    }

    showToast(
      sharePreview.pages.length > 1
        ? `Saved ${sharePreview.pages.length} letter images`
        : 'Letter image saved'
    );
  };

  const loadLetters = async (force = false) => {
    if (!user) return;
    const cachedFuture = lettersService.getCachedFutureLetters(user.id);
    const cachedFriend = lettersService.getCachedFriendLetters(user.id);
    if (cachedFuture.length > 0) setFutureLetters(cachedFuture);
    if (cachedFriend.length > 0) setFriendLetters(cachedFriend);
    if (cachedFuture.length === 0 && cachedFriend.length === 0) setLoading(true);
    try {
      const [fl, frl] = await Promise.all([
        lettersService.getFutureLetters(user.id, force),
        lettersService.getFriendLetters(user.id, force),
      ]);
      setFutureLetters(fl);
      setFriendLetters(frl);
    } catch (err) {
      console.error('[LettersSection] load failed:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) loadLetters();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const today = todayISO();

  const isLetterAvailable = (l: FutureLetter) => l.open_date <= today;

  // ─── Future Letter Actions ────────────────────────────────

  const openFutureWrite = () => {
    const nextMonth = new Date();
    nextMonth.setMonth(nextMonth.getMonth() + 1);
    const defaultOpen = nextMonth.toISOString().slice(0, 10);
    setFutureForm({ title: '', content: '', open_date: defaultOpen });
    setFutureMode('write');
  };

  const handleOpenSealedOrRead = async (letter: FutureLetter) => {
    if (!isLetterAvailable(letter)) {
      const days = daysBetweenISO(today, letter.open_date);
      showToast(`This letter stays sealed until ${formatEntryDate(letter.open_date)} (${days} day${days === 1 ? '' : 's'} left).`);
      return;
    }

    if (!letter.opened_at && user) {
      const updated = await lettersService.updateFutureLetter(user.id, letter.id, {
        opened_at: new Date().toISOString(),
      });
      setReadingFuture(updated);
      await loadLetters();
    } else {
      setReadingFuture(letter);
    }
    setFutureMode('read');
  };

  const handleSaveFuture = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!futureForm.title.trim() || !futureForm.content.trim() || !futureForm.open_date) {
      showToast('Please add a title, your letter, and an opening date.', 'error');
      return;
    }
    setSaving(true);
    try {
      await lettersService.createFutureLetter(user.id, futureForm);
      showToast('Letter sealed for your future self (read-only) 💌');
      await loadLetters();
      setFutureMode('list');
    } catch {
      showToast('Could not save letter', 'error');
    } finally {
      setSaving(false);
    }
  };

  // ─── Friend Letter Actions ────────────────────────────────

  const openFriendWrite = () => {
    const defaultSender =
      (user as { user_metadata?: { display_name?: string } } | null)?.user_metadata?.display_name ||
      '';
    setFriendForm({
      recipient: '',
      sender: defaultSender,
      title: '',
      content: '',
      paper_style: 'cream',
      photos: [],
      stickers: [],
    });
    setEditingFriend(null);
    setFriendMode('write');
  };

  const openFriendEdit = (letter: FriendLetter) => {
    setFriendForm({
      recipient: letter.recipient,
      sender: letter.sender,
      title: letter.title || '',
      content: letter.content,
      paper_style: letter.paper_style || 'cream',
      photos: letter.photos || [],
      stickers: letter.stickers || [],
    });
    setEditingFriend(letter);
    setFriendMode('edit');
  };

  const handleFriendPhotosSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    try {
      const added: JournalMediaItem[] = [];
      for (const file of files) {
        if (!file.type.startsWith('image/')) continue;
        const id = `lph_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const storageKey = `blob_${id}`;
        await saveMediaBlob(storageKey, file);
        added.push({
          id,
          type: 'photo',
          name: file.name,
          mimeType: file.type,
          size: file.size,
          storageKey,
          order: friendForm.photos.length + added.length,
        });
      }
      if (added.length > 0) {
        setFriendForm((prev) => ({
          ...prev,
          photos: [...prev.photos, ...added],
        }));
      }
    } catch {
      showToast('Could not attach photo', 'error');
    } finally {
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const handleRemoveFriendPhoto = async (idx: number) => {
    const target = friendForm.photos[idx];
    if (target?.storageKey) {
      await deleteMediaBlob(target.storageKey);
    }
    setFriendForm((prev) => ({
      ...prev,
      photos: prev.photos.filter((_, i) => i !== idx),
    }));
  };

  const handleSaveFriend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!friendForm.recipient.trim() || !friendForm.content.trim()) {
      showToast('Please write who the letter is To and your message.', 'error');
      return;
    }
    setSaving(true);
    try {
      if (friendMode === 'edit' && editingFriend) {
        await lettersService.updateFriendLetter(user.id, editingFriend.id, friendForm);
        showToast('Letter to friend updated 🌷');
      } else {
        await lettersService.createFriendLetter(user.id, friendForm);
        showToast('Letter saved 💌');
      }
      await loadLetters();
      setFriendMode('list');
      setEditingFriend(null);
    } catch {
      showToast('Could not save letter', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!user || !deleteConfirm) return;
    setSaving(true);
    try {
      await lettersService.deleteFriendLetter(user.id, deleteConfirm.id);
      if (readingFriend?.id === deleteConfirm.id) setFriendMode('list');
      showToast('Letter deleted.');
      setDeleteConfirm(null);
      await loadLetters();
    } catch {
      showToast('Failed to delete letter', 'error');
    } finally {
      setSaving(false);
    }
  };

  const sealedLetters = futureLetters.filter((l) => !isLetterAvailable(l));
  const readyOrOpenedLetters = futureLetters.filter((l) => isLetterAvailable(l));

  const visibleSealed = compact ? sealedLetters.slice(0, 3) : sealedLetters;
  const visibleReady = compact ? readyOrOpenedLetters.slice(0, 3) : readyOrOpenedLetters;
  const visibleFriends = compact ? friendLetters.slice(0, 4) : friendLetters;

  return (
    <section className="ed-letters-section">
      {/* Editorial Section Heading */}
      <div className="ed-section-header">
        <div>
          <span className="ed-eyebrow">Correspondence & Keepsakes</span>
          <h2 className="ed-section-title">The Letterbox</h2>
        </div>

        <div className="ed-letters-header-actions">
          <div className="ed-segmented-tabs" role="tablist" aria-label="Letter type">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'future'}
              className={`ed-seg-tab${activeTab === 'future' ? ' active' : ''}`}
              onClick={() => setActiveTab('future')}
            >
              <Mail size={14} />
              <span>Future Me</span>
              {futureLetters.length > 0 && (
                <span className="ed-seg-count">{futureLetters.length}</span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'friend'}
              className={`ed-seg-tab${activeTab === 'friend' ? ' active' : ''}`}
              onClick={() => setActiveTab('friend')}
            >
              <Feather size={14} />
              <span>To a Friend</span>
              {friendLetters.length > 0 && (
                <span className="ed-seg-count">{friendLetters.length}</span>
              )}
            </button>
          </div>

          {onSeeAllClick && (
            <button type="button" className="ed-text-link" onClick={onSeeAllClick}>
              Open full letterbox →
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="ed-muted-note">Opening the letterbox…</div>
      ) : activeTab === 'future' ? (
        /* ═══════════════════════════════════════════════════
           1. LETTER TO FUTURE ME
           ═══════════════════════════════════════════════════ */
        <div>
          {futureMode === 'write' && (
            <form onSubmit={handleSaveFuture} className="ed-stationery-sheet cream">
              <div className="ed-sheet-topbar">
                <button
                  type="button"
                  className="ed-text-link"
                  onClick={() => setFutureMode('list')}
                >
                  <ArrowLeft size={14} /> Back to envelopes
                </button>
                <span className="ed-sheet-tag">Letter to Future Me</span>
              </div>

              <div className="ed-form-stack">
                <div>
                  <label className="ed-field-label" htmlFor="fl-title">
                    Letter Title
                  </label>
                  <input
                    id="fl-title"
                    type="text"
                    className="ed-line-input"
                    placeholder="e.g., Read when winter turns to spring…"
                    value={futureForm.title}
                    onChange={(e) => setFutureForm({ ...futureForm, title: e.target.value })}
                    required
                  />
                </div>

                <div>
                  <label className="ed-field-label" htmlFor="fl-open-date">
                    Opening Date
                  </label>
                  <input
                    id="fl-open-date"
                    type="date"
                    className="ed-date-box"
                    value={futureForm.open_date}
                    onChange={(e) => setFutureForm({ ...futureForm, open_date: e.target.value })}
                    required
                  />
                  <span className="ed-field-hint">
                    This letter stays sealed until this date arrives, and becomes permanently read-only once sealed.
                  </span>
                </div>

                <div>
                  <label className="ed-field-label" htmlFor="fl-body">
                    Dear Future Me,
                  </label>
                  <textarea
                    id="fl-body"
                    className="ed-letter-textarea"
                    placeholder="What do you hope you remember about right now? Leave yourself warmth, honesty, and gentle encouragement…"
                    value={futureForm.content}
                    onChange={(e) => setFutureForm({ ...futureForm, content: e.target.value })}
                    required
                  />
                </div>

                <div className="ed-form-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setFutureMode('list')}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="ed-seal-btn" disabled={saving}>
                    <Lock size={14} />
                    <span>{saving ? 'Sealing…' : 'Seal Envelope'}</span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {futureMode === 'read' && readingFuture && (
            <div className="ed-stationery-sheet cream">
              <div className="ed-sheet-topbar">
                <button
                  type="button"
                  className="ed-text-link"
                  onClick={() => {
                    setFutureMode('list');
                    setReadingFuture(null);
                  }}
                >
                  <ArrowLeft size={14} /> Back to envelopes
                </button>
                <span className="ed-sheet-tag" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                  <Lock size={12} /> Read-only keepsake
                </span>
              </div>

              <div className="ed-unsealed-banner">
                <MailOpen size={15} />
                <span>
                  Written {formatEntryDate(readingFuture.written_date)} • Unsealed{' '}
                  {formatEntryDate(readingFuture.open_date)}
                </span>
              </div>

              <h3 className="ed-letter-read-title">{readingFuture.title}</h3>
              <div className="ed-letter-read-body">{readingFuture.content}</div>
            </div>
          )}

          {futureMode === 'list' && (
            <div>
              <div className="ed-subbar">
                <p className="ed-subbar-desc">
                  Seal a note to yourself for a future date. Letters become permanently read-only keepsakes once sealed and open when their date arrives.
                </p>
                <button type="button" className="ed-seal-btn" onClick={openFutureWrite}>
                  <Plus size={15} /> Write to Future Me
                </button>
              </div>

              {futureLetters.length === 0 ? (
                <div className="ed-empty-envelope">
                  <div className="ed-wax-seal-demo">✉️</div>
                  <p>No letters to your future self yet. Seal one for next month or next year.</p>
                </div>
              ) : (
                <div className="ed-envelope-columns">
                  {/* Sealed envelopes */}
                  {visibleSealed.length > 0 && (
                    <div className="ed-envelope-group">
                      <h3 className="ed-group-label">
                        <Lock size={13} /> Sealed & Waiting ({sealedLetters.length})
                      </h3>
                      <div className="ed-envelope-stack">
                        {visibleSealed.map((letter) => {
                          const days = daysBetweenISO(today, letter.open_date);
                          return (
                            <div
                              key={letter.id}
                              className="ed-envelope sealed"
                              onClick={() => handleOpenSealedOrRead(letter)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => e.key === 'Enter' && handleOpenSealedOrRead(letter)}
                            >
                              <div className="ed-envelope-flap" aria-hidden="true" />
                              <div className="ed-wax-dot" title="Sealed" aria-hidden="true">
                                <Heart size={10} fill="currentColor" />
                              </div>

                              <div className="ed-envelope-body">
                                <div className="ed-envelope-title">{letter.title}</div>
                                <div className="ed-envelope-dates">
                                  <span>Written {formatEntryDate(letter.written_date)}</span>
                                  <span>•</span>
                                  <strong className="ed-open-date-tag">
                                    Opens {formatEntryDate(letter.open_date)} ({days}d left)
                                  </strong>
                                </div>
                              </div>

                              <div className="ed-envelope-actions">
                                <span
                                  className="ed-status-pill"
                                  title="Sealed letters are read-only keepsakes"
                                >
                                  <Lock size={11} /> Sealed
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Ready to open & previously opened */}
                  {visibleReady.length > 0 && (
                    <div className="ed-envelope-group">
                      <h3 className="ed-group-label">
                        <MailOpen size={13} /> Ready & Opened ({readyOrOpenedLetters.length})
                      </h3>
                      <div className="ed-envelope-stack">
                        {visibleReady.map((letter) => {
                          const isNewlyAvailable = !letter.opened_at;
                          return (
                            <div
                              key={letter.id}
                              className={`ed-envelope ${isNewlyAvailable ? 'ready' : 'opened'}`}
                              onClick={() => handleOpenSealedOrRead(letter)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => e.key === 'Enter' && handleOpenSealedOrRead(letter)}
                            >
                              <div className="ed-envelope-body">
                                <div className="ed-envelope-title-row">
                                  <span className="ed-envelope-title">{letter.title}</span>
                                  <span className={`ed-status-pill ${isNewlyAvailable ? 'ready' : 'opened'}`}>
                                    {isNewlyAvailable ? '✨ Ready to open' : 'Opened'}
                                  </span>
                                </div>
                                <div className="ed-envelope-dates">
                                  <span>Written {formatEntryDate(letter.written_date)}</span>
                                  <span>•</span>
                                  <span>Opened on {formatEntryDate(letter.open_date)}</span>
                                </div>
                              </div>

                              <div
                                className="ed-envelope-actions"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  className="ed-read-pill-btn"
                                  onClick={() => handleOpenSealedOrRead(letter)}
                                >
                                  {isNewlyAvailable ? 'Unseal & Read' : 'Read'}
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
            </div>
          )}
        </div>
      ) : (
        /* ═══════════════════════════════════════════════════
           2. LETTER TO A FRIEND
           ═══════════════════════════════════════════════════ */
        <div>
          {(friendMode === 'write' || friendMode === 'edit') && (
            <form
              onSubmit={handleSaveFriend}
              className={`ed-stationery-sheet ${friendForm.paper_style}`}
            >
              <div className="ed-sheet-topbar">
                <button
                  type="button"
                  className="ed-text-link"
                  onClick={() => setFriendMode('list')}
                >
                  <ArrowLeft size={14} /> Back to letters
                </button>

                <div className="ed-paper-style-picker" aria-label="Stationery paper tint">
                  {(['cream', 'blush', 'lavender', 'sage'] as const).map((tint) => (
                    <button
                      key={tint}
                      type="button"
                      className={`ed-paper-swatch ${tint}${friendForm.paper_style === tint ? ' active' : ''}`}
                      onClick={() => setFriendForm({ ...friendForm, paper_style: tint })}
                      title={`${tint} paper`}
                      aria-label={`${tint} stationery`}
                    />
                  ))}
                </div>
              </div>

              <div className="ed-form-stack">
                <div className="ed-to-from-grid">
                  <div>
                    <label className="ed-field-label" htmlFor="fr-to">
                      To
                    </label>
                    <input
                      id="fr-to"
                      type="text"
                      className="ed-line-input"
                      placeholder="Friend's name…"
                      value={friendForm.recipient}
                      onChange={(e) =>
                        setFriendForm({ ...friendForm, recipient: e.target.value })
                      }
                      required
                    />
                  </div>
                  <div>
                    <label className="ed-field-label" htmlFor="fr-from">
                      From
                    </label>
                    <input
                      id="fr-from"
                      type="text"
                      className="ed-line-input"
                      placeholder="Your name…"
                      value={friendForm.sender}
                      onChange={(e) =>
                        setFriendForm({ ...friendForm, sender: e.target.value })
                      }
                    />
                  </div>
                </div>

                <div>
                  <label className="ed-field-label" htmlFor="fr-title">
                    Title (optional)
                  </label>
                  <input
                    id="fr-title"
                    type="text"
                    className="ed-line-input"
                    placeholder="A little note for you…"
                    value={friendForm.title}
                    onChange={(e) => setFriendForm({ ...friendForm, title: e.target.value })}
                  />
                </div>

                <div>
                  <label className="ed-field-label" htmlFor="fr-body">
                    Your Letter
                  </label>
                  <textarea
                    id="fr-body"
                    className="ed-letter-textarea"
                    placeholder="Write from the heart — little memories, gratitude, or things you wish you could say in person…"
                    value={friendForm.content}
                    onChange={(e) =>
                      setFriendForm({ ...friendForm, content: e.target.value })
                    }
                    required
                  />
                </div>

                {/* Multiple Photos */}
                <div>
                  <div className="ed-field-label">Pictures & Keepsakes</div>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    style={{ display: 'none' }}
                    onChange={handleFriendPhotosSelect}
                  />
                  <div className="ed-letter-photos-row">
                    {friendForm.photos.map((photo, idx) => (
                      <FriendPhotoThumb
                        key={photo.id}
                        item={photo}
                        editable
                        onRemove={() => handleRemoveFriendPhoto(idx)}
                      />
                    ))}
                    <button
                      type="button"
                      className="ed-add-photo-tile"
                      onClick={() => photoInputRef.current?.click()}
                    >
                      <Camera size={18} />
                      <span>Add Photos</span>
                    </button>
                  </div>
                </div>

                {/* Cute Stickers (reused) */}
                <div>
                  <div className="ed-field-label">Decorate with Stickers (optional)</div>
                  <StickerDrawer
                    stickers={friendForm.stickers}
                    onChange={(next) => setFriendForm({ ...friendForm, stickers: next })}
                  />
                </div>

                <div className="ed-form-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setFriendMode('list')}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="ed-seal-btn" disabled={saving}>
                    <Feather size={14} />
                    <span>{saving ? 'Saving…' : friendMode === 'edit' ? 'Update Letter' : 'Save Letter'}</span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {friendMode === 'read' && readingFriend && (
            <div className={`ed-stationery-sheet ${readingFriend.paper_style || 'cream'}`}>
              <div className="ed-sheet-topbar">
                <button
                  type="button"
                  className="ed-text-link"
                  onClick={() => {
                    setFriendMode('list');
                    setReadingFriend(null);
                  }}
                >
                  <ArrowLeft size={14} /> Back to letters
                </button>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="ed-read-pill-btn"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                    onClick={() => handleShareFriendLetter(readingFriend)}
                    disabled={sharingLetterId === readingFriend.id}
                    title="Share to a Friend as image"
                  >
                    <Share2 size={13} />
                    <span>
                      {sharingLetterId === readingFriend.id ? 'Preparing…' : 'Share to a Friend'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="ed-icon-soft"
                    onClick={() => openFriendEdit(readingFriend)}
                    title="Edit letter"
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    type="button"
                    className="ed-icon-soft danger"
                    onClick={() =>
                      setDeleteConfirm({
                        kind: 'friend',
                        id: readingFriend.id,
                        title: readingFriend.title || `Letter to ${readingFriend.recipient}`,
                      })
                    }
                    title="Delete letter"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>

              {readingFriend.stickers?.length > 0 && (
                <div style={{ marginBottom: '1rem' }}>
                  <StickerBoardDisplay stickers={readingFriend.stickers} />
                </div>
              )}

              <div className="ed-letter-address">
                <div>
                  <span className="ed-addr-label">To:</span>{' '}
                  <strong>{readingFriend.recipient}</strong>
                </div>
                {readingFriend.sender && (
                  <div>
                    <span className="ed-addr-label">From:</span>{' '}
                    <span>{readingFriend.sender}</span>
                  </div>
                )}
              </div>

              {readingFriend.title && (
                <h3 className="ed-letter-read-title">{readingFriend.title}</h3>
              )}

              <div className="ed-letter-read-body">{readingFriend.content}</div>

              {readingFriend.photos?.length > 0 && (
                <div className="ed-letter-photos-row" style={{ marginTop: '1.35rem' }}>
                  {readingFriend.photos.map((photo) => (
                    <FriendPhotoThumb key={photo.id} item={photo} />
                  ))}
                </div>
              )}
            </div>
          )}

          {friendMode === 'list' && (
            <div>
              <div className="ed-subbar">
                <p className="ed-subbar-desc">
                  Keep heartfelt letters, thank-you notes, and unsent thoughts for the people you care about.
                </p>
                <button type="button" className="ed-seal-btn" onClick={openFriendWrite}>
                  <Plus size={15} /> Write to a Friend
                </button>
              </div>

              {friendLetters.length === 0 ? (
                <div className="ed-empty-envelope">
                  <div className="ed-wax-seal-demo">🌷</div>
                  <p>No letters to friends yet. Write one on pastel stationery with photos & stickers.</p>
                </div>
              ) : (
                <div className="ed-friend-letter-list">
                  {visibleFriends.map((letter) => (
                    <div
                      key={letter.id}
                      className={`ed-friend-note-row ${letter.paper_style || 'cream'}`}
                      onClick={() => {
                        setReadingFriend(letter);
                        setFriendMode('read');
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          setReadingFriend(letter);
                          setFriendMode('read');
                        }
                      }}
                    >
                      <div className="ed-friend-card-header">
                        <div className="ed-friend-note-top">
                          <span className="ed-friend-to">To {letter.recipient}</span>
                          {letter.sender && (
                            <span className="ed-friend-from">from {letter.sender}</span>
                          )}
                        </div>
                        <span className="ed-friend-date">
                          {formatEntryDate(letter.created_at.slice(0, 10))}
                        </span>
                      </div>

                      <div className="ed-friend-note-main">
                        {letter.title && (
                          <div className="ed-friend-title">{letter.title}</div>
                        )}
                        <p className="ed-friend-excerpt">{letter.content}</p>
                      </div>

                      <div className="ed-friend-card-footer">
                        <div className="ed-friend-tags">
                          {letter.photos?.length > 0 && (
                            <span>
                              📷 {letter.photos.length} photo
                              {letter.photos.length === 1 ? '' : 's'}
                            </span>
                          )}
                          {letter.stickers?.length > 0 && (
                            <span>
                              ✨ {letter.stickers.length} sticker
                              {letter.stickers.length === 1 ? '' : 's'}
                            </span>
                          )}
                          {!(letter.photos?.length > 0) && !(letter.stickers?.length > 0) && (
                            <span className="ed-friend-paper-label">
                              {(letter.paper_style || 'cream').replace(/^./, (c) =>
                                c.toUpperCase()
                              )}{' '}
                              stationery
                            </span>
                          )}
                        </div>

                        <div
                          className="ed-envelope-actions"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            className="ed-icon-soft"
                            onClick={() => handleShareFriendLetter(letter)}
                            disabled={sharingLetterId === letter.id}
                            title="Share to a Friend"
                            aria-label="Share friend letter as image"
                          >
                            <Share2 size={13} />
                          </button>
                          <button
                            type="button"
                            className="ed-icon-soft"
                            onClick={() => openFriendEdit(letter)}
                            title="Edit letter"
                            aria-label="Edit friend letter"
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            className="ed-icon-soft danger"
                            onClick={() =>
                              setDeleteConfirm({
                                kind: 'friend',
                                id: letter.id,
                                title: letter.title || `Letter to ${letter.recipient}`,
                              })
                            }
                            title="Delete letter"
                            aria-label="Delete friend letter"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Share Friend Letter Preview Modal (browser / fallback) */}
      {sharePreview && (
        <Modal
          title="Share Letter to a Friend"
          onClose={() => setSharePreview(null)}
        >
          <p className="tc-modal-copy" style={{ marginTop: 0 }}>
            {sharePreview.pages.length > 1
              ? `Your letter spans ${sharePreview.pages.length} stationery pages so nothing gets cut off.`
              : 'Your letter is ready as a keepsake image.'}
          </p>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
              maxHeight: '52dvh',
              overflowY: 'auto',
              marginBottom: '1rem',
              paddingRight: '0.2rem',
            }}
          >
            {sharePreview.pages.map((page, index) => (
              <div key={page.fileName} style={{ textAlign: 'center' }}>
                {sharePreview.pages.length > 1 && (
                  <div
                    style={{
                      fontSize: '0.74rem',
                      color: 'var(--text-muted)',
                      marginBottom: '0.3rem',
                      fontWeight: 600,
                    }}
                  >
                    Page {index + 1} of {sharePreview.pages.length}
                  </div>
                )}
                <img
                  src={page.dataUrl}
                  alt={`Letter page ${index + 1}`}
                  style={{
                    width: '100%',
                    height: 'auto',
                    borderRadius: '12px',
                    border: '1px solid var(--border)',
                    display: 'block',
                  }}
                />
              </div>
            ))}
          </div>

          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setSharePreview(null)}
            >
              Close
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleSaveShareImages}
            >
              <Download size={14} /> Save Image{sharePreview.pages.length > 1 ? 's' : ''}
            </button>
            {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={async () => {
                  const outcome = await invokeNativeOrWebShare(
                    sharePreview.letter,
                    sharePreview.pages
                  );
                  if (outcome === 'shared') {
                    setSharePreview(null);
                    showToast('Letter shared 💌');
                  } else if (outcome === 'open_preview') {
                    showToast('Use Save Image to download and share this letter.', 'error');
                  }
                }}
              >
                <Share2 size={14} /> Share
              </button>
            )}
          </div>
        </Modal>
      )}

      {/* Delete confirmation */}
      {deleteConfirm && (
        <Modal title="Delete Letter" onClose={() => setDeleteConfirm(null)}>
          <div className="journal-delete-warning">
            <div className="delete-emoji">✉️</div>
            <p>
              Are you sure you want to delete <strong>"{deleteConfirm.title}"</strong>?
              <br />
              <span>This cannot be undone.</span>
            </p>
          </div>
          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setDeleteConfirm(null)}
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
    </section>
  );
}
