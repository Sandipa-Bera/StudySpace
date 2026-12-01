import React, { useState, useEffect } from 'react';
import { Check, Sparkles, X } from 'lucide-react';
import {
  MOOD_CATEGORIES,
  MOOD_CATEGORY_LIST,
  formatJournalMoodKey,
  resolveMoodDisplay,
} from './moodConstants';
import type { MoodCategoryKey } from '../../types';

interface MoodEnergyCircleProps {
  selectedMood: string;
  selectedCategory: MoodCategoryKey | null;
  selectedStickerEmoji: string;
  onChange: (moodKey: string, category: MoodCategoryKey | null, emoji: string) => void;
}

export function MoodEnergyCircle({
  selectedMood,
  selectedCategory,
  selectedStickerEmoji,
  onChange,
}: MoodEnergyCircleProps) {
  const resolved = resolveMoodDisplay({
    mood: selectedMood || null,
    mood_category: selectedCategory,
    sticker: selectedStickerEmoji || null,
  });

  const [activeQuadrant, setActiveQuadrant] = useState<MoodCategoryKey>(
    resolved?.categoryKey || selectedCategory || 'pleasant_high'
  );

  useEffect(() => {
    if (selectedCategory) {
      setActiveQuadrant(selectedCategory);
    } else if (resolved?.categoryKey) {
      setActiveQuadrant(resolved.categoryKey);
    }
  }, [selectedCategory, resolved?.categoryKey]);

  const currentCategory = MOOD_CATEGORIES[activeQuadrant];

  const handleQuadrantClick = (catKey: MoodCategoryKey) => {
    setActiveQuadrant(catKey);
    // If no specific mood from this quadrant is chosen yet, let user pick one right below,
    // or if they already had a mood from a different quadrant, keep quadrant open for them to pick.
  };

  const handleMoodPick = (catKey: MoodCategoryKey, moodName: string, emoji: string) => {
    const moodKey = formatJournalMoodKey(moodName);
    if (selectedMood === moodKey && selectedCategory === catKey) {
      onChange('', null, '');
    } else {
      onChange(moodKey, catKey, emoji);
    }
  };

  const handleClear = () => {
    onChange('', null, '');
  };

  return (
    <div className="kj-mood-circle-wrap">
      {/* Top Axis Label */}
      <div className="kj-axis-label kj-axis-top">
        <span>⚡ High Energy</span>
      </div>

      <div className="kj-circle-middle-row">
        {/* Left Axis Label */}
        <div className="kj-axis-side kj-axis-left" aria-hidden="true">
          <span>🌧️ Unpleasant</span>
        </div>

        {/* 4-Quadrant Interactive Circle */}
        <div
          className="kj-quadrant-circle"
          role="group"
          aria-label="Mood and Energy Quadrants"
        >
          {MOOD_CATEGORY_LIST.map((cat) => {
            const isSelectedQuadrant = activeQuadrant === cat.key;
            const hasChosenMoodHere =
              resolved?.categoryKey === cat.key && Boolean(selectedMood);

            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => handleQuadrantClick(cat.key)}
                className={`kj-quadrant-btn kj-quadrant-${cat.key}${
                  isSelectedQuadrant ? ' active' : ''
                }${hasChosenMoodHere ? ' has-selection' : ''}`}
                style={{
                  background: isSelectedQuadrant ? cat.softBg : undefined,
                  borderColor: isSelectedQuadrant ? cat.circleColor : undefined,
                  color: cat.textColor,
                }}
                aria-pressed={isSelectedQuadrant}
                aria-label={`${cat.title}: ${cat.quadrantLabel}`}
              >
                <span className="kj-q-emoji">{cat.badgeEmoji}</span>
                <span className="kj-q-title">{cat.valence}</span>
                <span className="kj-q-sub">{cat.energy}</span>
                {hasChosenMoodHere && (
                  <span
                    className="kj-q-check"
                    style={{ background: cat.circleColor }}
                    title="Mood selected in this quadrant"
                  >
                    <Check size={10} strokeWidth={3} />
                  </span>
                )}
              </button>
            );
          })}

          {/* Cute Center Hub */}
          <div
            className="kj-circle-center"
            style={{
              background: resolved ? resolved.softBg : '#FFFDF9',
              borderColor: resolved ? resolved.circleColor : '#F3D5E0',
            }}
          >
            {resolved ? (
              <>
                <span
                  className="kj-center-dot"
                  style={{ background: resolved.circleColor }}
                />
                <span className="kj-center-emoji">{resolved.emoji}</span>
                <span className="kj-center-label" style={{ color: resolved.textColor }}>
                  {resolved.moodName}
                </span>
              </>
            ) : (
              <>
                <Sparkles size={16} style={{ color: '#D982A6' }} />
                <span className="kj-center-placeholder">Pick Mood</span>
              </>
            )}
          </div>
        </div>

        {/* Right Axis Label */}
        <div className="kj-axis-side kj-axis-right" aria-hidden="true">
          <span>☀️ Pleasant</span>
        </div>
      </div>

      {/* Bottom Axis Label */}
      <div className="kj-axis-label kj-axis-bottom">
        <span>🌙 Low Energy</span>
      </div>

      {/* Accessible Mobile Axis Hint */}
      <div className="kj-axis-mobile-hint">
        <span>🌧️ Left: Unpleasant</span>
        <span>•</span>
        <span>Right: Pleasant ☀️</span>
      </div>

      {/* Specific Mood Choices for Selected Quadrant */}
      <div
        className="kj-mood-picker-panel"
        style={{
          background: currentCategory.softBg,
          borderColor: currentCategory.borderColor,
        }}
      >
        <div className="kj-mood-picker-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span
              className="kj-mood-color-dot"
              style={{ background: currentCategory.circleColor }}
            />
            <span style={{ fontWeight: 700, fontSize: '0.85rem', color: currentCategory.textColor }}>
              {currentCategory.badgeEmoji} {currentCategory.title}
            </span>
          </div>
          <span style={{ fontSize: '0.75rem', color: currentCategory.textColor, opacity: 0.85 }}>
            Choose how you feel:
          </span>
        </div>

        <div className="kj-mood-pills">
          {currentCategory.moods.map((m) => {
            const moodKey = formatJournalMoodKey(m.name);
            const isSelected =
              resolved?.moodName.toLowerCase() === m.name.toLowerCase() ||
              selectedMood === moodKey;

            return (
              <button
                key={m.name}
                type="button"
                onClick={() => handleMoodPick(currentCategory.key, m.name, m.emoji)}
                className={`kj-mood-pill${isSelected ? ' selected' : ''}`}
                style={{
                  borderColor: isSelected ? currentCategory.circleColor : currentCategory.borderColor,
                  background: isSelected ? currentCategory.circleColor : '#FFFFFF',
                  color: isSelected ? '#FFFFFF' : currentCategory.textColor,
                }}
                aria-pressed={isSelected}
              >
                <span>{m.emoji}</span>
                <span>{m.name}</span>
              </button>
            );
          })}
        </div>

        {/* Selected Mood Summary */}
        {resolved && (
          <div className="kj-selected-mood-bar">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span
                className="kj-mood-color-dot"
                style={{ background: resolved.circleColor, width: 12, height: 12 }}
              />
              <span style={{ fontSize: '0.82rem', color: '#4A3B47' }}>
                Selected Mood:{' '}
                <strong>
                  {resolved.emoji} {resolved.moodName}
                </strong>
                {resolved.categoryMeta && (
                  <span style={{ opacity: 0.78 }}> ({resolved.categoryMeta.title})</span>
                )}
              </span>
            </div>
            <button
              type="button"
              onClick={handleClear}
              className="kj-clear-mood-btn"
              title="Clear mood"
            >
              <X size={13} /> Clear
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
