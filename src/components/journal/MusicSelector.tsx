import React, { useRef, useState } from 'react';
import {
  Music,
  Search,
  Link2,
  ExternalLink,
  Play,
  Pause,
  Trash2,
  Disc3,
  AlertCircle,
} from 'lucide-react';
import type { JournalMusic, MusicPlatform } from '../../types';

interface ITunesResult {
  trackId: number;
  trackName: string;
  artistName: string;
  artworkUrl100?: string;
  trackViewUrl?: string;
  previewUrl?: string;
}

function detectMusicPlatform(url: string): MusicPlatform {
  const lower = url.toLowerCase();
  if (lower.includes('youtube.com') || lower.includes('youtu.be')) return 'youtube';
  if (lower.includes('spotify.com')) return 'spotify';
  if (lower.includes('music.apple.com') || lower.includes('itunes.apple.com')) return 'apple_music';
  if (lower.includes('soundcloud.com')) return 'soundcloud';
  return 'other';
}

function getYouTubeVideoId(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes('youtu.be')) {
      return parsed.pathname.slice(1) || null;
    }
    if (parsed.hostname.includes('youtube.com')) {
      return parsed.searchParams.get('v') || null;
    }
  } catch {
    return null;
  }
  return null;
}

function getPlatformBadge(platform: MusicPlatform): { label: string; bg: string; color: string } {
  switch (platform) {
    case 'youtube':
      return { label: 'YouTube', bg: '#FFE4E6', color: '#BE123C' };
    case 'spotify':
      return { label: 'Spotify', bg: '#DCFCE7', color: '#15803D' };
    case 'apple_music':
    case 'itunes':
      return { label: 'Apple Music', bg: '#FCE7F3', color: '#BE185D' };
    case 'soundcloud':
      return { label: 'SoundCloud', bg: '#FFEDD5', color: '#C2410C' };
    default:
      return { label: 'Music Link', bg: '#E0E7FF', color: '#4338CA' };
  }
}

interface MusicDisplayCardProps {
  music: JournalMusic;
  editable?: boolean;
  onRemove?: () => void;
}

export function MusicDisplayCard({ music, editable = false, onRemove }: MusicDisplayCardProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingPreview, setPlayingPreview] = useState(false);

  const badge = getPlatformBadge(music.platform);

  const togglePreview = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (playingPreview) {
      el.pause();
      setPlayingPreview(false);
    } else {
      try {
        await el.play();
        setPlayingPreview(true);
      } catch {
        setPlayingPreview(false);
      }
    }
  };

  return (
    <div className="kj-music-selected-card">
      {music.previewUrl && (
        <audio
          ref={audioRef}
          src={music.previewUrl}
          onEnded={() => setPlayingPreview(false)}
        />
      )}

      <div className="kj-music-art">
        {music.artworkUrl ? (
          <img src={music.artworkUrl} alt={music.title} loading="lazy" decoding="async" />
        ) : (
          <Disc3 size={28} className="kj-vinyl-icon" />
        )}
      </div>

      <div className="kj-music-info">
        <div className="kj-music-badges">
          <span
            className="kj-music-platform-pill"
            style={{ background: badge.bg, color: badge.color }}
          >
            🎵 {badge.label}
          </span>
        </div>
        <div className="kj-music-title">{music.title || 'Attached Song'}</div>
        {music.artist && <div className="kj-music-artist">{music.artist}</div>}
      </div>

      <div className="kj-music-card-actions">
        {music.previewUrl && (
          <button
            type="button"
            className="kj-music-btn"
            onClick={togglePreview}
            title={playingPreview ? 'Pause 30s preview' : 'Play 30s preview'}
          >
            {playingPreview ? <Pause size={14} /> : <Play size={14} />}
            <span>{playingPreview ? 'Pause' : 'Preview'}</span>
          </button>
        )}

        {music.url && (
          <a
            href={music.url}
            target="_blank"
            rel="noopener noreferrer"
            className="kj-music-btn link"
          >
            <ExternalLink size={14} />
            <span>Open</span>
          </a>
        )}

        {editable && onRemove && (
          <button
            type="button"
            className="kj-music-btn danger"
            onClick={onRemove}
            title="Remove song"
            aria-label="Remove song"
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

interface MusicSelectorProps {
  music: JournalMusic | null;
  onChange: (next: JournalMusic | null) => void;
}

export function MusicSelector({ music, onChange }: MusicSelectorProps) {
  const [tab, setTab] = useState<'search' | 'link'>('search');
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<ITunesResult[]>([]);
  const [searchError, setSearchError] = useState('');
  const [hasSearched, setHasSearched] = useState(false);

  // Link form
  const [linkUrl, setLinkUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [linkArtist, setLinkArtist] = useState('');
  const [linkError, setLinkError] = useState('');
  const [fetchingMeta, setFetchingMeta] = useState(false);

  const handleSearch = async () => {
    const trimmed = query.trim();
    if (!trimmed) return;
    setSearching(true);
    setSearchError('');
    setHasSearched(true);
    try {
      const res = await fetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(trimmed)}&media=music&entity=song&limit=8`
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      setSearchResults((json.results || []) as ITunesResult[]);
    } catch {
      setSearchResults([]);
      setSearchError(
        'Could not reach the free iTunes music catalog right now (offline or blocked). You can paste any YouTube or Spotify link in the "Add Music Link" tab instead!'
      );
    } finally {
      setSearching(false);
    }
  };

  const handleSelectSearchResult = (track: ITunesResult) => {
    onChange({
      mode: 'search',
      platform: 'itunes',
      title: track.trackName,
      artist: track.artistName,
      artworkUrl: track.artworkUrl100,
      url: track.trackViewUrl || '',
      previewUrl: track.previewUrl,
    });
  };

  const handleUrlBlurOrLookup = async (rawUrl: string) => {
    const trimmed = rawUrl.trim();
    if (!trimmed) return;
    const ytId = getYouTubeVideoId(trimmed);
    if (ytId && !linkTitle.trim()) {
      setFetchingMeta(true);
      try {
        const res = await fetch(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(trimmed)}&format=json`
        );
        if (res.ok) {
          const data = await res.json();
          if (data.title && !linkTitle.trim()) setLinkTitle(data.title);
          if (data.author_name && !linkArtist.trim()) setLinkArtist(data.author_name);
        }
      } catch {
        // Optional lookup; ignore failures
      } finally {
        setFetchingMeta(false);
      }
    }
  };

  const handleSaveLink = async () => {
    setLinkError('');
    const trimmed = linkUrl.trim();
    if (!trimmed) {
      setLinkError('Please paste a music link first.');
      return;
    }

    let validUrl = trimmed;
    if (!/^https?:\/\//i.test(validUrl)) {
      validUrl = `https://${validUrl}`;
    }

    try {
      new URL(validUrl);
    } catch {
      setLinkError('Please enter a valid URL (e.g., https://open.spotify.com/... or https://youtu.be/...).');
      return;
    }

    const platform = detectMusicPlatform(validUrl);
    const ytId = getYouTubeVideoId(validUrl);
    const artworkUrl = ytId
      ? `https://img.youtube.com/vi/${ytId}/mqdefault.jpg`
      : undefined;

    let finalTitle = linkTitle.trim();
    let finalArtist = linkArtist.trim();

    if (ytId && !finalTitle) {
      setFetchingMeta(true);
      try {
        const res = await fetch(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(validUrl)}&format=json`
        );
        if (res.ok) {
          const data = await res.json();
          if (data.title) finalTitle = data.title;
          if (data.author_name && !finalArtist) finalArtist = data.author_name;
        }
      } catch {
        // Ignore oEmbed failure
      } finally {
        setFetchingMeta(false);
      }
    }

    onChange({
      mode: 'link',
      platform,
      title: finalTitle || `${getPlatformBadge(platform).label} Song`,
      artist: finalArtist || undefined,
      url: validUrl,
      artworkUrl,
    });

    setLinkUrl('');
    setLinkTitle('');
    setLinkArtist('');
  };

  return (
    <div className="kj-music-box">
      {music && (
        <div style={{ marginBottom: '0.85rem' }}>
          <MusicDisplayCard music={music} editable onRemove={() => onChange(null)} />
        </div>
      )}

      {/* Mode Switcher */}
      <div className="kj-music-tabs">
        <button
          type="button"
          className={`kj-music-tab${tab === 'search' ? ' active' : ''}`}
          onClick={() => setTab('search')}
        >
          <Search size={14} /> Search Song
        </button>
        <button
          type="button"
          className={`kj-music-tab${tab === 'link' ? ' active' : ''}`}
          onClick={() => setTab('link')}
        >
          <Link2 size={14} /> Add Music Link
        </button>
      </div>

      {tab === 'search' ? (
        <div>
          <div className="kj-music-search-row">
            <input
              type="text"
              className="kj-input"
              placeholder="Search by song title or artist…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSearch();
                }
              }}
            />
            <button
              type="button"
              className="kj-search-btn"
              onClick={handleSearch}
              disabled={searching || !query.trim()}
            >
              {searching ? 'Searching…' : 'Search'}
            </button>
          </div>

          {searchError && (
            <div className="kj-voice-error" style={{ marginTop: '0.65rem' }}>
              <AlertCircle size={15} style={{ flexShrink: 0 }} />
              <span>{searchError}</span>
            </div>
          )}

          {!searching && hasSearched && !searchError && searchResults.length === 0 && (
            <p style={{ fontSize: '0.82rem', color: '#8A6F7D', margin: '0.75rem 0 0' }}>
              No matching songs found. Try another query or paste a link in "Add Music Link".
            </p>
          )}

          {searchResults.length > 0 && (
            <div className="kj-music-results">
              {searchResults.map((track) => {
                const isSelected =
                  music?.url && track.trackViewUrl && music.url === track.trackViewUrl;
                return (
                  <div
                    key={track.trackId}
                    className={`kj-music-result-row${isSelected ? ' selected' : ''}`}
                  >
                    {track.artworkUrl100 ? (
                      <img src={track.artworkUrl100} alt={track.trackName} loading="lazy" decoding="async" />
                    ) : (
                      <div className="kj-result-art-fallback">
                        <Music size={16} />
                      </div>
                    )}
                    <div className="kj-result-meta">
                      <div className="kj-result-name">{track.trackName}</div>
                      <div className="kj-result-artist">{track.artistName}</div>
                    </div>
                    <button
                      type="button"
                      className="kj-result-pick-btn"
                      onClick={() => handleSelectSearchResult(track)}
                    >
                      {isSelected ? 'Selected ✓' : 'Select'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="kj-music-link-form">
          <input
            type="url"
            className="kj-input"
            placeholder="Paste YouTube, Spotify, Apple Music, or SoundCloud URL…"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onBlur={(e) => handleUrlBlurOrLookup(e.target.value)}
          />
          <div className="kj-link-meta-inputs">
            <input
              type="text"
              className="kj-input"
              placeholder={fetchingMeta ? 'Fetching title…' : 'Song title (optional)'}
              value={linkTitle}
              onChange={(e) => setLinkTitle(e.target.value)}
            />
            <input
              type="text"
              className="kj-input"
              placeholder="Artist (optional)"
              value={linkArtist}
              onChange={(e) => setLinkArtist(e.target.value)}
            />
          </div>
          {linkError && (
            <div className="kj-voice-error">
              <AlertCircle size={14} />
              <span>{linkError}</span>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="kj-search-btn"
              onClick={handleSaveLink}
              disabled={fetchingMeta || !linkUrl.trim()}
            >
              {fetchingMeta ? 'Attaching…' : 'Attach Music Link'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
