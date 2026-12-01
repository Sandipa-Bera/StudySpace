import type { JournalEntry, MoodCategoryKey } from '../../types';

export interface MoodCategoryMeta {
  key: MoodCategoryKey;
  title: string;
  valence: 'Pleasant' | 'Unpleasant';
  energy: 'High Energy' | 'Low Energy';
  quadrantLabel: string;
  badgeEmoji: string;
  /** Primary mood circle color */
  circleColor: string;
  /** Soft pastel background for quadrant / pills */
  softBg: string;
  /** Pastel border */
  borderColor: string;
  /** Accessible dark text on softBg */
  textColor: string;
  moods: { name: string; emoji: string }[];
}

export const MOOD_CATEGORIES: Record<MoodCategoryKey, MoodCategoryMeta> = {
  pleasant_high: {
    key: 'pleasant_high',
    title: 'Pleasant + High Energy',
    valence: 'Pleasant',
    energy: 'High Energy',
    quadrantLabel: 'Bright & Energized',
    badgeEmoji: '☀️',
    circleColor: '#F59E0B',
    softBg: '#FEF3C7',
    borderColor: '#FCD34D',
    textColor: '#92400E',
    moods: [
      { name: 'Happy', emoji: '😊' },
      { name: 'Excited', emoji: '🤩' },
      { name: 'Motivated', emoji: '✨' },
      { name: 'Enthusiastic', emoji: '🌟' },
    ],
  },
  pleasant_low: {
    key: 'pleasant_low',
    title: 'Pleasant + Low Energy',
    valence: 'Pleasant',
    energy: 'Low Energy',
    quadrantLabel: 'Calm & Cozy',
    badgeEmoji: '🌿',
    circleColor: '#34D399',
    softBg: '#DCFCE7',
    borderColor: '#86EFAC',
    textColor: '#166534',
    moods: [
      { name: 'Calm', emoji: '😌' },
      { name: 'Peaceful', emoji: '🕊️' },
      { name: 'Relaxed', emoji: '🍵' },
      { name: 'Content', emoji: '🌷' },
    ],
  },
  unpleasant_high: {
    key: 'unpleasant_high',
    title: 'Unpleasant + High Energy',
    valence: 'Unpleasant',
    energy: 'High Energy',
    quadrantLabel: 'Tense & Restless',
    badgeEmoji: '🌧️',
    circleColor: '#FB7185',
    softBg: '#FFE4E6',
    borderColor: '#FDA4AF',
    textColor: '#9F1239',
    moods: [
      { name: 'Anxious', emoji: '😰' },
      { name: 'Frustrated', emoji: '😣' },
      { name: 'Nervous', emoji: '💓' },
      { name: 'Overwhelmed', emoji: '😵‍💫' },
    ],
  },
  unpleasant_low: {
    key: 'unpleasant_low',
    title: 'Unpleasant + Low Energy',
    valence: 'Unpleasant',
    energy: 'Low Energy',
    quadrantLabel: 'Low & Tired',
    badgeEmoji: '🌙',
    circleColor: '#818CF8',
    softBg: '#E0E7FF',
    borderColor: '#A5B4FC',
    textColor: '#3730A3',
    moods: [
      { name: 'Exhausted', emoji: '🫠' },
      { name: 'Drained', emoji: '🌧️' },
      { name: 'Discouraged', emoji: '😔' },
      { name: 'Low', emoji: '🫂' },
    ],
  },
};

export const MOOD_CATEGORY_LIST: MoodCategoryMeta[] = [
  MOOD_CATEGORIES.unpleasant_high, // Top-Left
  MOOD_CATEGORIES.pleasant_high,   // Top-Right
  MOOD_CATEGORIES.unpleasant_low,  // Bottom-Left
  MOOD_CATEGORIES.pleasant_low,    // Bottom-Right
];

const LEGACY_MOOD_MAP: Record<string, { category: MoodCategoryKey; label: string; emoji: string }> = {
  happy: { category: 'pleasant_high', label: 'Happy', emoji: '😊' },
  excited: { category: 'pleasant_high', label: 'Excited', emoji: '🤩' },
  motivated: { category: 'pleasant_high', label: 'Motivated', emoji: '✨' },
  enthusiastic: { category: 'pleasant_high', label: 'Enthusiastic', emoji: '🌟' },
  loved: { category: 'pleasant_high', label: 'Loved', emoji: '🥰' },
  silly: { category: 'pleasant_high', label: 'Silly', emoji: '🤭' },
  grateful: { category: 'pleasant_low', label: 'Grateful', emoji: '🫶' },
  calm: { category: 'pleasant_low', label: 'Calm', emoji: '😌' },
  peaceful: { category: 'pleasant_low', label: 'Peaceful', emoji: '🕊️' },
  at_peace: { category: 'pleasant_low', label: 'At Peace', emoji: '😌' },
  relaxed: { category: 'pleasant_low', label: 'Relaxed', emoji: '🍵' },
  content: { category: 'pleasant_low', label: 'Content', emoji: '🌷' },
  anxious: { category: 'unpleasant_high', label: 'Anxious', emoji: '😰' },
  frustrated: { category: 'unpleasant_high', label: 'Frustrated', emoji: '😣' },
  nervous: { category: 'unpleasant_high', label: 'Nervous', emoji: '💓' },
  overwhelmed: { category: 'unpleasant_high', label: 'Overwhelmed', emoji: '😵‍💫' },
  angry: { category: 'unpleasant_high', label: 'Angry', emoji: '😡' },
  too_much: { category: 'unpleasant_high', label: 'Too Much', emoji: '😵‍💫' },
  exhausted: { category: 'unpleasant_low', label: 'Exhausted', emoji: '🫠' },
  drained: { category: 'unpleasant_low', label: 'Drained', emoji: '🌧️' },
  discouraged: { category: 'unpleasant_low', label: 'Discouraged', emoji: '😔' },
  low: { category: 'unpleasant_low', label: 'Low', emoji: '🫂' },
  not_okay: { category: 'unpleasant_low', label: 'Not Okay', emoji: '😭' },
  heavy_heart: { category: 'unpleasant_low', label: 'Heavy Heart', emoji: '😔' },
  numb: { category: 'unpleasant_low', label: 'Numb', emoji: '😐' },
};

export interface ResolvedMoodDisplay {
  categoryKey: MoodCategoryKey | null;
  categoryMeta: MoodCategoryMeta | null;
  moodName: string;
  emoji: string;
  circleColor: string;
  softBg: string;
  textColor: string;
}

export function resolveMoodDisplay(entry: Pick<JournalEntry, 'mood' | 'mood_category' | 'sticker'>): ResolvedMoodDisplay | null {
  const rawMood = (entry.mood || '').trim();
  const normalizedKey = rawMood.toLowerCase().replace(/\s+/g, '_');

  let categoryKey: MoodCategoryKey | null = entry.mood_category ?? null;
  let moodName = rawMood;
  let emoji = entry.sticker || '';

  const mapped = LEGACY_MOOD_MAP[normalizedKey];
  if (mapped) {
    if (!categoryKey) categoryKey = mapped.category;
    moodName = mapped.label;
    if (!emoji) emoji = mapped.emoji;
  } else if (categoryKey && MOOD_CATEGORIES[categoryKey]) {
    const foundInCat = MOOD_CATEGORIES[categoryKey].moods.find(
      (m) => m.name.toLowerCase() === rawMood.toLowerCase()
    );
    if (foundInCat) {
      moodName = foundInCat.name;
      if (!emoji) emoji = foundInCat.emoji;
    }
  } else if (rawMood) {
    // Search all categories by name
    for (const cat of Object.values(MOOD_CATEGORIES)) {
      const match = cat.moods.find((m) => m.name.toLowerCase() === rawMood.toLowerCase());
      if (match) {
        categoryKey = cat.key;
        moodName = match.name;
        if (!emoji) emoji = match.emoji;
        break;
      }
    }
  }

  if (!moodName && !categoryKey && !emoji) return null;

  const categoryMeta = categoryKey ? MOOD_CATEGORIES[categoryKey] : null;
  return {
    categoryKey,
    categoryMeta,
    moodName: moodName || categoryMeta?.quadrantLabel || 'Mood',
    emoji: emoji || categoryMeta?.badgeEmoji || '💭',
    circleColor: categoryMeta?.circleColor || '#F4A5B9',
    softBg: categoryMeta?.softBg || '#FFF0F5',
    textColor: categoryMeta?.textColor || '#6B4E57',
  };
}

export function formatJournalMoodKey(moodName: string): string {
  return moodName.trim().toLowerCase().replace(/\s+/g, '_');
}
