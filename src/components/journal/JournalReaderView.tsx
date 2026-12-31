import React, { useRef, useState } from 'react';
import {
  Pencil,
  Trash2,
  Maximize2,
  X,
  Play,
  Pause,
  ExternalLink,
  Disc3,
} from 'lucide-react';
import { resolveMoodDisplay } from './moodConstants';
import { useResolvedMediaUrl } from './MediaScrapbook';
import { CuteAudioPlayer } from './VoiceRecorder';
import { getKawaiiStickerById } from './StickerKit';
import type { JournalEntry, JournalMediaItem, JournalMusic } from '../../types';

function formatFullDiaryDate(dateStr: string): string {
  try {
    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d) return dateStr;
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return dateStr;
  }
}

function splitParagraphs(content: string): string[] {
  const trimmed = (content || '').trim();
  if (!trimmed) return [];
  const byBlankLine = trimmed.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  if (byBlankLine.length >= 2) return byBlankLine;
  const byLine = trimmed.split('\n').map((p) => p.trim()).filter(Boolean);
  if (byLine.length >= 3) {
    // Group into 2 balanced chunks so alternating spreads feel natural
    const mid = Math.ceil(byLine.length / 2);
    return [byLine.slice(0, mid).join('\n'), byLine.slice(mid).join('\n')];
  }
  return [trimmed];
}

function NaturalMediaPiece({
  item,
  variant = 'right',
  tapeIndex = 0,
  onOpenLightbox,
}: {
  item: JournalMediaItem;
  variant?: 'right' | 'left' | 'collage';
  tapeIndex?: number;
  onOpenLightbox: (url: string, name: string) => void;
}) {
  const url = useResolvedMediaUrl(item);

  return (
    <figure className={`jr-media-piece jr-media-${variant}`}>
      <span className={`jr-tape jr-tape-${tapeIndex % 4}`} aria-hidden="true" />
      {!url ? (
        <div className="jr-media-loading">Loading memory…</div>
      ) : item.type === 'video' ? (
        <video
          src={url}
          controls
          preload="metadata"
          className="jr-natural-video"
        />
      ) : (
        <div className="jr-natural-photo-wrap">
          <img
            src={url}
            alt={item.name || 'Journal memory'}
            loading="lazy"
            decoding="async"
            className="jr-natural-photo"
            onClick={() => onOpenLightbox(url, item.name || 'Journal memory')}
          />
          <button
            type="button"
            className="jr-zoom-btn"
            onClick={() => onOpenLightbox(url, item.name || 'Journal memory')}
            aria-label="Open photo in larger view"
            title="View full photo"
          >
            <Maximize2 size={13} />
          </button>
        </div>
      )}
    </figure>
  );
}

function CompactMusicMemory({ music }: { music: JournalMusic }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);

  const togglePreview = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      try {
        await el.play();
        setPlaying(true);
      } catch {
        setPlaying(false);
      }
    }
  };

  return (
    <div className="jr-music-memory">
      {music.previewUrl && (
        <audio
          ref={audioRef}
          src={music.previewUrl}
          onEnded={() => setPlaying(false)}
        />
      )}

      <div className="jr-music-thumb">
        {music.artworkUrl ? (
          <img src={music.artworkUrl} alt={music.title} loading="lazy" />
        ) : (
          <Disc3 size={20} />
        )}
      </div>

      <div className="jr-music-meta">
        <span className="jr-music-kicker">Listening to</span>
        <div className="jr-music-song">
          <strong>{music.title}</strong>
          {music.artist && <span className="jr-music-artist"> — {music.artist}</span>}
        </div>
      </div>

      <div className="jr-music-actions">
        {music.previewUrl && (
          <button
            type="button"
            className="jr-music-chip-btn"
            onClick={togglePreview}
            aria-label={playing ? 'Pause preview' : 'Play preview'}
          >
            {playing ? <Pause size={12} /> : <Play size={12} />}
            <span>{playing ? 'Pause' : 'Preview'}</span>
          </button>
        )}
        {music.url && (
          <a
            href={music.url}
            target="_blank"
            rel="noopener noreferrer"
            className="jr-music-chip-btn link"
          >
            <ExternalLink size={12} />
            <span>Open</span>
          </a>
        )}
      </div>
    </div>
  );
}

interface JournalReaderViewProps {
  entry: JournalEntry;
  onBack: () => void;
  onEdit: (entry: JournalEntry) => void;
  onDelete: (entry: JournalEntry) => void;
}

export function JournalReaderView({
  entry,
  onBack,
  onEdit,
  onDelete,
}: JournalReaderViewProps) {
  const [lightbox, setLightbox] = useState<{ url: string; name: string } | null>(null);

  const mood = resolveMoodDisplay(entry);
  const stickers = entry.stickers_data || [];
  const mediaList: JournalMediaItem[] =
    entry.media_items && entry.media_items.length > 0
      ? entry.media_items
      : entry.photo_url
      ? [
          {
            id: `legacy-${entry.id}`,
            type: 'photo',
            name: 'Journal photo',
            mimeType: 'image/*',
            size: 0,
            url: entry.photo_url,
            order: 0,
          },
        ]
      : [];

  const paragraphs = splitParagraphs(entry.content);
  const mediaCount = mediaList.length;

  const renderEditorialBody = () => {
    if (paragraphs.length === 0 && mediaCount === 0) {
      return (
        <p className="jr-empty-text">
          <em>No written words for this day.</em>
        </p>
      );
    }

    // 0 media: full readable diary column
    if (mediaCount === 0) {
      return (
        <div className="jr-prose-solo">
          {paragraphs.map((p, idx) => (
            <p key={idx} className="jr-paragraph">
              {p}
            </p>
          ))}
        </div>
      );
    }

    // 1 photo/video: beside opening paragraph on desktop, natural sequence on mobile
    if (mediaCount === 1) {
      const firstPara = paragraphs[0];
      const restParas = paragraphs.slice(1);
      return (
        <div className="jr-spread-flow">
          <div className="jr-split-pair right">
            {firstPara ? (
              <div className="jr-split-text">
                <p className="jr-paragraph">{firstPara}</p>
              </div>
            ) : null}
            <div className="jr-split-media">
              <NaturalMediaPiece
                item={mediaList[0]}
                variant="right"
                tapeIndex={0}
                onOpenLightbox={(url, name) => setLightbox({ url, name })}
              />
            </div>
          </div>
          {restParas.length > 0 && (
            <div className="jr-prose-continuation">
              {restParas.map((p, idx) => (
                <p key={idx} className="jr-paragraph">
                  {p}
                </p>
              ))}
            </div>
          )}
        </div>
      );
    }

    // 2 photos/videos: alternating sides (right beside para 1, left beside para 2 or staggered below)
    if (mediaCount === 2) {
      const para1 = paragraphs[0];
      const para2 = paragraphs[1];
      const rest = paragraphs.slice(2);
      return (
        <div className="jr-spread-flow">
          <div className="jr-split-pair right">
            {para1 ? (
              <div className="jr-split-text">
                <p className="jr-paragraph">{para1}</p>
              </div>
            ) : null}
            <div className="jr-split-media">
              <NaturalMediaPiece
                item={mediaList[0]}
                variant="right"
                tapeIndex={0}
                onOpenLightbox={(url, name) => setLightbox({ url, name })}
              />
            </div>
          </div>

          <div className="jr-split-pair left">
            <div className="jr-split-media">
              <NaturalMediaPiece
                item={mediaList[1]}
                variant="left"
                tapeIndex={1}
                onOpenLightbox={(url, name) => setLightbox({ url, name })}
              />
            </div>
            {para2 ? (
              <div className="jr-split-text">
                <p className="jr-paragraph">{para2}</p>
              </div>
            ) : null}
          </div>

          {rest.length > 0 && (
            <div className="jr-prose-continuation">
              {rest.map((p, idx) => (
                <p key={idx} className="jr-paragraph">
                  {p}
                </p>
              ))}
            </div>
          )}
        </div>
      );
    }

    // 3+ photos/videos: lead photo paired with opening text + rest of prose + organic masonry collage
    const leadPara = paragraphs[0];
    const remainingParas = paragraphs.slice(1);
    const collageItems = mediaList.slice(1);

    return (
      <div className="jr-spread-flow">
        <div className="jr-split-pair right">
          {leadPara ? (
            <div className="jr-split-text">
              <p className="jr-paragraph">{leadPara}</p>
            </div>
          ) : null}
          <div className="jr-split-media">
            <NaturalMediaPiece
              item={mediaList[0]}
              variant="right"
              tapeIndex={0}
              onOpenLightbox={(url, name) => setLightbox({ url, name })}
            />
          </div>
        </div>

        {remainingParas.length > 0 && (
          <div className="jr-prose-continuation">
            {remainingParas.map((p, idx) => (
              <p key={idx} className="jr-paragraph">
                {p}
              </p>
            ))}
          </div>
        )}

        <div className="jr-organic-collage">
          {collageItems.map((item, idx) => (
            <NaturalMediaPiece
              key={item.id}
              item={item}
              variant="collage"
              tapeIndex={idx + 1}
              onOpenLightbox={(url, name) => setLightbox({ url, name })}
            />
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="jr-page">
      {/* Top Action Bar */}
      <div className="jr-nav-bar">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
          ← Back
        </button>
        <div className="jr-nav-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => onEdit(entry)}
          >
            <Pencil size={13} /> Edit
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ color: 'var(--error)' }}
            onClick={() => onDelete(entry)}
          >
            <Trash2 size={13} /> Delete
          </button>
        </div>
      </div>

      {/* Diary Page Sheet */}
      <article className="jr-diary-page">
        {/* Decorative stickers placed safely in upper margin / header accents */}
        {stickers.length > 0 && (
          <div className="jr-sticker-margin" aria-label="Entry stickers">
            {stickers.map((item) => {
              const def = getKawaiiStickerById(item.stickerId);
              if (!def) return null;
              const px = item.size === 'lg' ? 48 : item.size === 'sm' ? 28 : 38;
              return (
                <span key={item.uid} className="jr-sticker-accent" title={def.label}>
                  {def.render(px)}
                </span>
              );
            })}
          </div>
        )}

        {/* A. Date & Title */}
        <header className="jr-header">
          <time className="jr-date" dateTime={entry.entry_date}>
            {formatFullDiaryDate(entry.entry_date)}
          </time>
          <h1 className="jr-title">{entry.title || 'Untitled Page'}</h1>
          <div className="jr-title-rule" aria-hidden="true" />
        </header>

        {/* B. Mood Section & C. Music Section (compact editorial strip) */}
        {(mood || entry.music_track) && (
          <div className="jr-atmosphere-strip">
            {mood && (
              <div
                className="jr-mood-badge"
                style={{
                  background: mood.softBg,
                  color: mood.textColor,
                  borderColor: mood.circleColor,
                }}
              >
                <span
                  className="jr-mood-dot"
                  style={{ background: mood.circleColor }}
                  aria-hidden="true"
                />
                <span className="jr-mood-emoji">{mood.emoji}</span>
                <span className="jr-mood-text">
                  <strong>{mood.moodName}</strong>
                  {mood.categoryMeta && (
                    <span className="jr-mood-category">
                      {' '}
                      · {mood.categoryMeta.title}
                    </span>
                  )}
                </span>
              </div>
            )}

            {entry.music_track && <CompactMusicMemory music={entry.music_track} />}
          </div>
        )}

        {/* D. Organic Text & Media Spread */}
        <div className="jr-body">{renderEditorialBody()}</div>

        {/* Voice Recording (only if saved) */}
        {entry.voice_recording && (
          <div className="jr-voice-strip">
            <CuteAudioPlayer recording={entry.voice_recording} />
          </div>
        )}
      </article>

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
