import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Film,
  ArrowLeft,
  ArrowRight,
  Trash2,
  Maximize2,
  X,
  Plus,
} from 'lucide-react';
import {
  blobToDataUrl,
  deleteMediaBlob,
  getMediaBlob,
  saveMediaBlob,
} from '../../services/journalMedia.db';
import type { JournalMediaItem } from '../../types';

/** Resolves a media item's URL (IndexedDB blob -> object URL, or inline url) */
export function useResolvedMediaUrl(item: JournalMediaItem): string | null {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    if (item.url || !item.storageKey) return;

    let active = true;
    let objectUrlToRevoke: string | null = null;

    getMediaBlob(item.storageKey).then((blob) => {
      if (!active || !blob) return;
      const objUrl = URL.createObjectURL(blob);
      objectUrlToRevoke = objUrl;
      setBlobUrl(objUrl);
    });

    return () => {
      active = false;
      if (objectUrlToRevoke) {
        URL.revokeObjectURL(objectUrlToRevoke);
      }
    };
  }, [item.id, item.url, item.storageKey]);

  return item.url || blobUrl;
}

interface MediaTileProps {
  item: JournalMediaItem;
  index: number;
  total: number;
  editable: boolean;
  onMoveLeft?: () => void;
  onMoveRight?: () => void;
  onRemove?: () => void;
  onOpenLightbox: (url: string, item: JournalMediaItem) => void;
}

function MediaTile({
  item,
  index,
  total,
  editable,
  onMoveLeft,
  onMoveRight,
  onRemove,
  onOpenLightbox,
}: MediaTileProps) {
  const url = useResolvedMediaUrl(item);

  return (
    <div
      className={`kj-scrapbook-polaroid kj-tilt-${index % 3}`}
    >
      {/* Decorative pastel washi tape */}
      <div className={`kj-washi-tape kj-washi-${index % 4}`} aria-hidden="true" />

      <div className="kj-scrapbook-media-frame">
        {!url ? (
          <div className="kj-media-placeholder">Loading memory…</div>
        ) : item.type === 'video' ? (
          <video
            src={url}
            controls
            preload="metadata"
            className="kj-scrapbook-video"
          />
        ) : (
          <img
            src={url}
            alt={item.name || 'Journal memory'}
            className="kj-scrapbook-img"
            loading="lazy"
            decoding="async"
            onClick={() => onOpenLightbox(url, item)}
          />
        )}

        {item.type === 'photo' && url && (
          <button
            type="button"
            className="kj-media-zoom-btn"
            onClick={() => onOpenLightbox(url, item)}
            title="View full photo"
            aria-label="View full photo"
          >
            <Maximize2 size={13} />
          </button>
        )}
      </div>

      <div className="kj-scrapbook-caption">
        <span className="kj-scrapbook-filename" title={item.name}>
          {item.type === 'video' ? '🎬 ' : '📷 '}
          {item.name || 'Memory'}
        </span>

        {editable && (
          <div className="kj-scrapbook-controls">
            <button
              type="button"
              onClick={onMoveLeft}
              disabled={index === 0}
              title="Move left"
              aria-label="Move attachment left"
            >
              <ArrowLeft size={12} />
            </button>
            <button
              type="button"
              onClick={onMoveRight}
              disabled={index === total - 1}
              title="Move right"
              aria-label="Move attachment right"
            >
              <ArrowRight size={12} />
            </button>
            <button
              type="button"
              className="danger"
              onClick={onRemove}
              title="Remove memory"
              aria-label="Remove attachment"
            >
              <Trash2 size={12} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

interface MediaScrapbookProps {
  items: JournalMediaItem[];
  editable?: boolean;
  onChange?: (nextItems: JournalMediaItem[], legacyPhotoUrl: string) => void;
  onError?: (msg: string) => void;
}

export function MediaScrapbook({
  items,
  editable = false,
  onChange,
  onError,
}: MediaScrapbookProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [lightbox, setLightbox] = useState<{ url: string; name: string } | null>(null);

  const computeLegacyPhotoUrl = async (list: JournalMediaItem[]): Promise<string> => {
    const firstPhoto = list.find((m) => m.type === 'photo');
    if (!firstPhoto) return '';
    if (firstPhoto.url && firstPhoto.url.length < 1_800_000) return firstPhoto.url;
    if (firstPhoto.storageKey && firstPhoto.size <= 1_200_000) {
      const blob = await getMediaBlob(firstPhoto.storageKey);
      if (blob) {
        return await blobToDataUrl(blob);
      }
    }
    return '';
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0 || !onChange) return;

    setUploading(true);
    try {
      const added: JournalMediaItem[] = [];

      for (const file of files) {
        const isImage = file.type.startsWith('image/');
        const isVideo = file.type.startsWith('video/');

        if (!isImage && !isVideo) {
          onError?.(`Skipped "${file.name}" — please select photo or video files.`);
          continue;
        }

        // Preserve original file without compression in IndexedDB
        const id = `med_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const storageKey = `blob_${id}`;
        await saveMediaBlob(storageKey, file);

        added.push({
          id,
          type: isVideo ? 'video' : 'photo',
          name: file.name,
          mimeType: file.type,
          size: file.size,
          storageKey,
          order: items.length + added.length,
        });
      }

      if (added.length > 0) {
        const nextList = [...items, ...added].map((m, idx) => ({ ...m, order: idx }));
        const legacyUrl = await computeLegacyPhotoUrl(nextList);
        onChange(nextList, legacyUrl);
      }
    } catch (err) {
      console.error('[MediaScrapbook] upload error:', err);
      onError?.('Could not attach media file. Your browser storage might be full.');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleMove = async (index: number, delta: -1 | 1) => {
    if (!onChange) return;
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    const copy = [...items];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    const reordered = copy.map((m, idx) => ({ ...m, order: idx }));
    const legacyUrl = await computeLegacyPhotoUrl(reordered);
    onChange(reordered, legacyUrl);
  };

  const handleRemove = async (index: number) => {
    if (!onChange) return;
    const target = items[index];
    if (target?.storageKey) {
      await deleteMediaBlob(target.storageKey);
    }
    const nextList = items
      .filter((_, idx) => idx !== index)
      .map((m, idx) => ({ ...m, order: idx }));
    const legacyUrl = await computeLegacyPhotoUrl(nextList);
    onChange(nextList, legacyUrl);
  };

  const photoCount = items.filter((m) => m.type === 'photo').length;
  const gridClass =
    items.length === 1
      ? 'kj-scrapbook-grid single'
      : items.length === 2
      ? 'kj-scrapbook-grid two'
      : 'kj-scrapbook-grid collage';

  return (
    <div>
      {editable && (
        <>
          <input
            ref={inputRef}
            type="file"
            accept="image/*,video/*"
            multiple
            style={{ display: 'none' }}
            onChange={handleFilesSelected}
          />
          <button
            type="button"
            className="kj-media-dropzone"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
          >
            <div className="kj-dropzone-icons">
              <span><Camera size={20} /></span>
              <span><Film size={20} /></span>
            </div>
            <div className="kj-dropzone-title">
              {uploading ? 'Saving memories…' : 'Add Photos & Videos to Your Scrapbook'}
            </div>
            <div className="kj-dropzone-sub">
              Pick one or multiple photos & videos • Saved at original quality ✨
            </div>
            <span className="kj-dropzone-pill">
              <Plus size={14} /> Choose Files
            </span>
          </button>
        </>
      )}

      {items.length > 0 && (
        <div style={{ marginTop: editable ? '1rem' : 0 }}>
          {photoCount >= 2 && (
            <div className="kj-collage-badge">
              ✨ Scrapbook Collage ({items.length} {items.length === 1 ? 'memory' : 'memories'})
            </div>
          )}
          <div className={gridClass}>
            {items.map((item, idx) => (
              <MediaTile
                key={item.id}
                item={item}
                index={idx}
                total={items.length}
                editable={editable}
                onMoveLeft={() => handleMove(idx, -1)}
                onMoveRight={() => handleMove(idx, 1)}
                onRemove={() => handleRemove(idx)}
                onOpenLightbox={(url, media) =>
                  setLightbox({ url, name: media.name || 'Journal Photo' })
                }
              />
            ))}
          </div>
        </div>
      )}

      {/* Photo Lightbox */}
      {lightbox && (
        <div
          className="kj-lightbox-overlay"
          onClick={() => setLightbox(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Photo preview"
        >
          <div className="kj-lightbox-content" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="kj-lightbox-close"
              onClick={() => setLightbox(null)}
              aria-label="Close preview"
            >
              <X size={18} />
            </button>
            <img src={lightbox.url} alt={lightbox.name} loading="lazy" decoding="async" />
            <div className="kj-lightbox-caption">{lightbox.name}</div>
          </div>
        </div>
      )}
    </div>
  );
}
