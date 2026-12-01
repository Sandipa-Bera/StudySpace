import React, { useState } from 'react';
import { Sparkles, X, Maximize2, Move } from 'lucide-react';
import type { JournalStickerPlacement } from '../../types';

export interface KawaiiStickerDef {
  id: string;
  label: string;
  category: 'hearts' | 'nature' | 'critters' | 'food' | 'doodles';
  render: (size?: number) => React.ReactNode;
}

export const KAWAII_STICKERS: KawaiiStickerDef[] = [
  {
    id: 'blush_heart',
    label: 'Blush Heart',
    category: 'hearts',
    render: (size = 38) => (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
        <path
          d="M32 55C32 55 8 40 8 22C8 14 14 8 21.5 8C26.2 8 30.2 10.6 32 14.3C33.8 10.6 37.8 8 42.5 8C50 8 56 14 56 22C56 40 32 55 32 55Z"
          fill="#FF9EB5"
          stroke="#E06C88"
          strokeWidth="2.5"
        />
        <circle cx="23" cy="24" r="2.2" fill="#5A3342" />
        <circle cx="41" cy="24" r="2.2" fill="#5A3342" />
        <ellipse cx="19" cy="28" rx="3.2" ry="1.8" fill="#FF6F91" opacity="0.6" />
        <ellipse cx="45" cy="28" rx="3.2" ry="1.8" fill="#FF6F91" opacity="0.6" />
        <path d="M29 27.5C30.5 29.5 33.5 29.5 35 27.5" stroke="#5A3342" strokeWidth="2" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'twinkle_star',
    label: 'Twinkle Star',
    category: 'doodles',
    render: (size = 38) => (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
        <path
          d="M32 6L39.2 21.5L56 23.6L43.6 35.3L46.8 52L32 43.8L17.2 52L20.4 35.3L8 23.6L24.8 21.5L32 6Z"
          fill="#FFE082"
          stroke="#E6A832"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        <circle cx="27" cy="29" r="2" fill="#6B4F1D" />
        <circle cx="37" cy="29" r="2" fill="#6B4F1D" />
        <path d="M30 33C31.3 34.4 32.7 34.4 34 33" stroke="#6B4F1D" strokeWidth="2" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'sakura_flower',
    label: 'Sakura Blossom',
    category: 'nature',
    render: (size = 38) => (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
        <circle cx="32" cy="18" r="10" fill="#FFD1DC" stroke="#E88CA5" strokeWidth="2" />
        <circle cx="45" cy="28" r="10" fill="#FFD1DC" stroke="#E88CA5" strokeWidth="2" />
        <circle cx="40" cy="43" r="10" fill="#FFD1DC" stroke="#E88CA5" strokeWidth="2" />
        <circle cx="24" cy="43" r="10" fill="#FFD1DC" stroke="#E88CA5" strokeWidth="2" />
        <circle cx="19" cy="28" r="10" fill="#FFD1DC" stroke="#E88CA5" strokeWidth="2" />
        <circle cx="32" cy="32" r="8" fill="#FFF3B0" stroke="#E6B84C" strokeWidth="2" />
        <circle cx="29.5" cy="31" r="1.4" fill="#6B4E3D" />
        <circle cx="34.5" cy="31" r="1.4" fill="#6B4E3D" />
        <path d="M30.5 34C31.5 35 32.5 35 33.5 34" stroke="#6B4E3D" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'fluffy_cloud',
    label: 'Cozy Cloud',
    category: 'nature',
    render: (size = 38) => (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
        <path
          d="M18 46H47C52.5 46 57 41.5 57 36C57 31.1 53.4 27 48.7 26.2C47.3 18.7 40.7 13 32.8 13C24.5 13 17.7 19.2 16.7 27.2C11.8 28.2 8 32.5 8 37.8C8 42.3 12.5 46 18 46Z"
          fill="#E0F2FE"
          stroke="#7DD3FC"
          strokeWidth="2.5"
        />
        <circle cx="26" cy="33" r="2" fill="#475569" />
        <circle cx="38" cy="33" r="2" fill="#475569" />
        <ellipse cx="22" cy="36" rx="2.8" ry="1.6" fill="#FDA4AF" />
        <ellipse cx="42" cy="36" rx="2.8" ry="1.6" fill="#FDA4AF" />
        <path d="M30 36C31.2 37.5 32.8 37.5 34 36" stroke="#475569" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'pastel_bunny',
    label: 'Mochi Bunny',
    category: 'critters',
    render: (size = 38) => (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
        <ellipse cx="23" cy="18" rx="6" ry="13" fill="#FFF5F7" stroke="#E2B4C2" strokeWidth="2.2" />
        <ellipse cx="41" cy="18" rx="6" ry="13" fill="#FFF5F7" stroke="#E2B4C2" strokeWidth="2.2" />
        <ellipse cx="23" cy="18" rx="3" ry="8" fill="#FFB8CB" />
        <ellipse cx="41" cy="18" rx="3" ry="8" fill="#FFB8CB" />
        <ellipse cx="32" cy="39" rx="19" ry="16" fill="#FFF5F7" stroke="#E2B4C2" strokeWidth="2.2" />
        <circle cx="25" cy="37" r="2.2" fill="#5B444E" />
        <circle cx="39" cy="37" r="2.2" fill="#5B444E" />
        <ellipse cx="20" cy="41" rx="3.2" ry="1.8" fill="#FFA6C1" />
        <ellipse cx="44" cy="41" rx="3.2" ry="1.8" fill="#FFA6C1" />
        <path d="M30 40L32 42L34 40" stroke="#E8809B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    id: 'cozy_bear',
    label: 'Teddy Bear',
    category: 'critters',
    render: (size = 38) => (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
        <circle cx="17" cy="20" r="7" fill="#E6C29F" stroke="#B68960" strokeWidth="2.2" />
        <circle cx="47" cy="20" r="7" fill="#E6C29F" stroke="#B68960" strokeWidth="2.2" />
        <circle cx="17" cy="20" r="3.5" fill="#F7DFC9" />
        <circle cx="47" cy="20" r="3.5" fill="#F7DFC9" />
        <ellipse cx="32" cy="36" rx="19" ry="17" fill="#E6C29F" stroke="#B68960" strokeWidth="2.2" />
        <ellipse cx="32" cy="40" rx="8" ry="6.5" fill="#FFF4E8" />
        <circle cx="24" cy="33" r="2.2" fill="#4A3222" />
        <circle cx="40" cy="33" r="2.2" fill="#4A3222" />
        <ellipse cx="32" cy="38" rx="2.6" ry="1.8" fill="#5C3D2E" />
        <path d="M29.5 41.5C31 43 33 43 34.5 41.5" stroke="#5C3D2E" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'strawberry_milk',
    label: 'Sweet Berry',
    category: 'food',
    render: (size = 38) => (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
        <path d="M22 17C26 12 38 12 42 17L35 21H29L22 17Z" fill="#86EFAC" stroke="#34A853" strokeWidth="2" />
        <path
          d="M17 26C17 19 47 19 47 26C47 40 37 54 32 54C27 54 17 40 17 26Z"
          fill="#FF8FA3"
          stroke="#E15B78"
          strokeWidth="2.3"
        />
        <circle cx="26" cy="33" r="2" fill="#4A2530" />
        <circle cx="38" cy="33" r="2" fill="#4A2530" />
        <path d="M30 37C31.3 38.4 32.7 38.4 34 37" stroke="#4A2530" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="24" cy="43" r="1.4" fill="#FFF0F3" />
        <circle cx="39" cy="42" r="1.4" fill="#FFF0F3" />
        <circle cx="32" cy="47" r="1.4" fill="#FFF0F3" />
      </svg>
    ),
  },
  {
    id: 'boba_tea',
    label: 'Boba Cup',
    category: 'food',
    render: (size = 38) => (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
        <path d="M36 8L32 22" stroke="#F472B6" strokeWidth="4" strokeLinecap="round" />
        <path d="M19 23H45L41 53H23L19 23Z" fill="#FDE6C4" stroke="#C09266" strokeWidth="2.3" strokeLinejoin="round" />
        <ellipse cx="32" cy="23" rx="14" ry="3.5" fill="#FFFDF9" stroke="#C09266" strokeWidth="2" />
        <circle cx="27" cy="33" r="1.8" fill="#4A3525" />
        <circle cx="37" cy="33" r="1.8" fill="#4A3525" />
        <path d="M30.5 36C31.5 37 32.5 37 33.5 36" stroke="#4A3525" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="26" cy="46" r="2.6" fill="#5A3D31" />
        <circle cx="32" cy="48" r="2.6" fill="#5A3D31" />
        <circle cx="38" cy="46" r="2.6" fill="#5A3D31" />
      </svg>
    ),
  },
  {
    id: 'cupcake',
    label: 'Pastel Cupcake',
    category: 'food',
    render: (size = 38) => (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
        <path d="M18 35H46L42 53H22L18 35Z" fill="#BAE6FD" stroke="#60A5FA" strokeWidth="2.2" strokeLinejoin="round" />
        <path
          d="M15 35C15 27 21 24 26 24C26 18 38 18 38 24C43 24 49 27 49 35H15Z"
          fill="#FBCFE8"
          stroke="#EC4899"
          strokeWidth="2.2"
        />
        <circle cx="32" cy="15" r="4" fill="#FB7185" stroke="#E11D48" strokeWidth="1.8" />
        <circle cx="27" cy="42" r="1.6" fill="#1E3A8A" />
        <circle cx="37" cy="42" r="1.6" fill="#1E3A8A" />
        <path d="M30.5 45C31.5 46 32.5 46 33.5 45" stroke="#1E3A8A" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'sun_smiley',
    label: 'Sunny Smile',
    category: 'doodles',
    render: (size = 38) => (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
        <circle cx="32" cy="32" r="19" fill="#FEF08A" stroke="#EAB308" strokeWidth="2.5" />
        <circle cx="25" cy="29" r="2.3" fill="#713F12" />
        <circle cx="39" cy="29" r="2.3" fill="#713F12" />
        <ellipse cx="21" cy="34" rx="3" ry="1.8" fill="#FCA5A5" />
        <ellipse cx="43" cy="34" rx="3" ry="1.8" fill="#FCA5A5" />
        <path d="M27 35C29.5 39 34.5 39 37 35" stroke="#713F12" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'pastel_rainbow',
    label: 'Rainbow',
    category: 'nature',
    render: (size = 38) => (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
        <path d="M12 44C12 28 21 18 32 18C43 18 52 28 52 44" stroke="#FDA4AF" strokeWidth="5" strokeLinecap="round" />
        <path d="M18 44C18 31 24 24 32 24C40 24 46 31 46 44" stroke="#FDE68A" strokeWidth="5" strokeLinecap="round" />
        <path d="M24 44C24 34 27.5 30 32 30C36.5 30 40 34 40 44" stroke="#A7F3D0" strokeWidth="5" strokeLinecap="round" />
        <circle cx="15" cy="45" r="6" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="2" />
        <circle cx="49" cy="45" r="6" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="2" />
      </svg>
    ),
  },
  {
    id: 'ribbon_bow',
    label: 'Coquette Bow',
    category: 'doodles',
    render: (size = 38) => (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
        <path d="M32 31L13 18C10 24 10 36 13 42L32 31Z" fill="#F9A8D4" stroke="#DB2777" strokeWidth="2.2" strokeLinejoin="round" />
        <path d="M32 31L51 18C54 24 54 36 51 42L32 31Z" fill="#F9A8D4" stroke="#DB2777" strokeWidth="2.2" strokeLinejoin="round" />
        <path d="M30 34L22 51" stroke="#DB2777" strokeWidth="3.5" strokeLinecap="round" />
        <path d="M34 34L42 51" stroke="#DB2777" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="32" cy="31" r="5" fill="#F472B6" stroke="#DB2777" strokeWidth="2" />
      </svg>
    ),
  },
  {
    id: 'crescent_moon',
    label: 'Sleepy Moon',
    category: 'nature',
    render: (size = 38) => (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
        <path
          d="M42 14C31 15 23 24 24 35C25 45 34 52 44 50C36 56 22 53 16 43C10 33 14 20 24 14C30 11 37 11 42 14Z"
          fill="#DDD6FE"
          stroke="#8B5CF6"
          strokeWidth="2.3"
          strokeLinejoin="round"
        />
        <path d="M47 18L49 22L53 24L49 26L47 30L45 26L41 24L45 22L47 18Z" fill="#FDE68A" stroke="#EAB308" strokeWidth="1.5" />
      </svg>
    ),
  },
  {
    id: 'love_letter',
    label: 'Tiny Letter',
    category: 'hearts',
    render: (size = 38) => (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
        <rect x="10" y="18" width="44" height="30" rx="6" fill="#FFFDF7" stroke="#E2B4C2" strokeWidth="2.3" />
        <path d="M12 20L32 36L52 20" stroke="#E2B4C2" strokeWidth="2.2" strokeLinecap="round" />
        <path
          d="M32 42C32 42 24 36.5 24 31.5C24 28.8 26.2 27 28.5 27C30.1 27 31.4 28 32 29.2C32.6 28 33.9 27 35.5 27C37.8 27 40 28.8 40 31.5C40 36.5 32 42 32 42Z"
          fill="#FB7185"
        />
      </svg>
    ),
  },
  {
    id: 'sparkle_tulip',
    label: 'Tulip Sprout',
    category: 'nature',
    render: (size = 38) => (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
        <path d="M32 34V54" stroke="#6EE7B7" strokeWidth="3.5" strokeLinecap="round" />
        <path d="M32 46C25 46 21 41 21 37C26 37 31 40 32 46Z" fill="#86EFAC" stroke="#34D399" strokeWidth="2" />
        <path
          d="M21 16C21 28 24 35 32 35C40 35 43 28 43 16L37 22L32 14L27 22L21 16Z"
          fill="#FDBA74"
          stroke="#F97316"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    id: 'double_hearts',
    label: 'Twin Hearts',
    category: 'hearts',
    render: (size = 38) => (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
        <path
          d="M24 44C24 44 10 35 10 24C10 19 14 15 18.5 15C21.2 15 23.2 16.5 24 18.5C24.8 16.5 26.8 15 29.5 15C34 15 38 19 38 24C38 35 24 44 24 44Z"
          fill="#F9A8D4"
          stroke="#EC4899"
          strokeWidth="2.2"
        />
        <path
          d="M42 51C42 51 32 44.5 32 37C32 33.5 34.8 31 38 31C40 31 41.3 32 42 33.5C42.7 32 44 31 46 31C49.2 31 52 33.5 52 37C52 44.5 42 51 42 51Z"
          fill="#C4B5FD"
          stroke="#8B5CF6"
          strokeWidth="2"
        />
      </svg>
    ),
  },
];

export function getKawaiiStickerById(id: string): KawaiiStickerDef | undefined {
  return KAWAII_STICKERS.find((s) => s.id === id);
}

const SIZE_PX: Record<'sm' | 'md' | 'lg', number> = {
  sm: 32,
  md: 46,
  lg: 62,
};

interface StickerDrawerProps {
  stickers: JournalStickerPlacement[];
  onChange: (next: JournalStickerPlacement[]) => void;
}

export function StickerDrawer({ stickers, onChange }: StickerDrawerProps) {
  const [filter, setFilter] = useState<'all' | KawaiiStickerDef['category']>('all');

  const filtered =
    filter === 'all'
      ? KAWAII_STICKERS
      : KAWAII_STICKERS.filter((s) => s.category === filter);

  const handleAddSticker = (stickerId: string) => {
    // Stagger default positions nicely across the top/edges of the scrapbook card
    const idx = stickers.length;
    const col = idx % 4;
    const row = Math.floor(idx / 4) % 2;
    const x = 10 + col * 22;
    const y = 12 + row * 42;

    const next: JournalStickerPlacement = {
      uid: `stk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      stickerId,
      x,
      y,
      size: 'md',
    };
    onChange([...stickers, next]);
  };

  const handleRemove = (uid: string) => {
    onChange(stickers.filter((s) => s.uid !== uid));
  };

  const handleCycleSize = (uid: string) => {
    const order: ('sm' | 'md' | 'lg')[] = ['sm', 'md', 'lg'];
    onChange(
      stickers.map((s) => {
        if (s.uid !== uid) return s;
        const nextSize = order[(order.indexOf(s.size) + 1) % order.length];
        return { ...s, size: nextSize };
      })
    );
  };

  const handleNudge = (uid: string, dx: number, dy: number) => {
    onChange(
      stickers.map((s) =>
        s.uid === uid
          ? {
              ...s,
              x: Math.max(0, Math.min(86, s.x + dx)),
              y: Math.max(0, Math.min(72, s.y + dy)),
            }
          : s
      )
    );
  };

  return (
    <div className="kj-sticker-section">
      {/* Category Tabs */}
      <div className="kj-sticker-tabs">
        {[
          { key: 'all', label: 'All ✨' },
          { key: 'hearts', label: 'Hearts 💖' },
          { key: 'nature', label: 'Nature 🌸' },
          { key: 'critters', label: 'Friends 🐰' },
          { key: 'food', label: 'Treats 🍓' },
          { key: 'doodles', label: 'Doodles ⭐' },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            className={`kj-sticker-tab${filter === tab.key ? ' active' : ''}`}
            onClick={() => setFilter(tab.key as typeof filter)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Built-in Sticker Grid */}
      <div className="kj-sticker-grid">
        {filtered.map((s) => (
          <button
            key={s.id}
            type="button"
            className="kj-sticker-pick-btn"
            onClick={() => handleAddSticker(s.id)}
            title={`Add ${s.label}`}
            aria-label={`Add ${s.label} sticker`}
          >
            {s.render(34)}
            <span className="kj-sticker-pick-name">{s.label}</span>
          </button>
        ))}
      </div>

      {/* Placed Stickers Board & Controls */}
      {stickers.length > 0 && (
        <div className="kj-placed-stickers-box">
          <div className="kj-placed-stickers-title">
            <Sparkles size={14} />
            <span>Stickers on this diary page ({stickers.length})</span>
          </div>

          {/* Mini Interactive Scrapbook Strip Preview */}
          <div className="kj-sticker-preview-canvas">
            <div className="kj-sticker-canvas-hint">
              Preview strip • Use arrows or S/M/L below to adjust
            </div>
            {stickers.map((item) => {
              const def = getKawaiiStickerById(item.stickerId);
              if (!def) return null;
              return (
                <div
                  key={item.uid}
                  className="kj-placed-sticker-floating"
                  style={{
                    left: `${item.x}%`,
                    top: `${item.y}%`,
                  }}
                >
                  {def.render(SIZE_PX[item.size])}
                </div>
              );
            })}
          </div>

          {/* Individual Sticker Controls */}
          <div className="kj-sticker-manage-list">
            {stickers.map((item) => {
              const def = getKawaiiStickerById(item.stickerId);
              if (!def) return null;
              return (
                <div key={item.uid} className="kj-sticker-manage-chip">
                  <span style={{ display: 'inline-flex', alignItems: 'center' }}>
                    {def.render(22)}
                  </span>
                  <span className="kj-sticker-chip-name">{def.label}</span>

                  <button
                    type="button"
                    className="kj-sticker-mini-btn"
                    onClick={() => handleCycleSize(item.uid)}
                    title="Resize sticker (S / M / L)"
                  >
                    <Maximize2 size={11} />
                    <span>{item.size.toUpperCase()}</span>
                  </button>

                  <div className="kj-sticker-nudge-group" title="Position sticker">
                    <Move size={11} style={{ opacity: 0.6 }} />
                    <button type="button" onClick={() => handleNudge(item.uid, -8, 0)} aria-label="Move left">◀</button>
                    <button type="button" onClick={() => handleNudge(item.uid, 8, 0)} aria-label="Move right">▶</button>
                    <button type="button" onClick={() => handleNudge(item.uid, 0, -10)} aria-label="Move up">▲</button>
                    <button type="button" onClick={() => handleNudge(item.uid, 0, 10)} aria-label="Move down">▼</button>
                  </div>

                  <button
                    type="button"
                    className="kj-sticker-remove-btn"
                    onClick={() => handleRemove(item.uid)}
                    aria-label={`Remove ${def.label}`}
                    title="Remove sticker"
                  >
                    <X size={13} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

interface StickerBoardDisplayProps {
  stickers: JournalStickerPlacement[];
}

export function StickerBoardDisplay({ stickers }: StickerBoardDisplayProps) {
  if (!stickers || stickers.length === 0) return null;

  return (
    <div className="kj-sticker-detail-board" aria-label="Entry stickers">
      {stickers.map((item) => {
        const def = getKawaiiStickerById(item.stickerId);
        if (!def) return null;
        return (
          <div
            key={item.uid}
            className="kj-placed-sticker-floating"
            style={{
              left: `${item.x}%`,
              top: `${item.y}%`,
            }}
            title={def.label}
          >
            {def.render(SIZE_PX[item.size])}
          </div>
        );
      })}
    </div>
  );
}
