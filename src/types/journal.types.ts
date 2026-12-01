export type MoodCategoryKey =
  | 'pleasant_high'
  | 'pleasant_low'
  | 'unpleasant_high'
  | 'unpleasant_low';

export interface JournalMediaItem {
  id: string;
  type: 'photo' | 'video';
  name: string;
  mimeType: string;
  size: number;
  /** Optional inline data URL or remote URL (e.g. legacy photo_url) */
  url?: string;
  /** IndexedDB blob storage key for full original uncompressed media */
  storageKey?: string;
  order: number;
}

export interface JournalVoiceRecording {
  id: string;
  mimeType: string;
  durationSeconds: number;
  url?: string;
  storageKey?: string;
  createdAt: string;
}

export type MusicPlatform =
  | 'itunes'
  | 'youtube'
  | 'spotify'
  | 'apple_music'
  | 'soundcloud'
  | 'other';

export interface JournalMusic {
  mode: 'search' | 'link';
  platform: MusicPlatform;
  title: string;
  artist?: string;
  url: string;
  artworkUrl?: string;
  previewUrl?: string;
}

export interface JournalStickerPlacement {
  uid: string;
  stickerId: string;
  /** Percentage X coordinate inside scrapbook header/canvas (0-90) */
  x: number;
  /** Percentage Y coordinate inside scrapbook header/canvas (0-80) */
  y: number;
  size: 'sm' | 'md' | 'lg';
}

export interface JournalEntry {
  id: string;
  user_id: string;
  title: string;
  content: string;
  mood: string | null;
  mood_category?: MoodCategoryKey | null;
  sticker: string | null;
  photo_url: string | null;
  media_items?: JournalMediaItem[];
  voice_recording?: JournalVoiceRecording | null;
  music_track?: JournalMusic | null;
  stickers_data?: JournalStickerPlacement[];
  entry_date: string;
  created_at: string;
  updated_at: string;
}

export interface JournalFormData {
  title: string;
  content: string;
  mood: string;
  mood_category: MoodCategoryKey | null;
  sticker: string;
  photo_url: string;
  media_items: JournalMediaItem[];
  voice_recording: JournalVoiceRecording | null;
  music_track: JournalMusic | null;
  stickers_data: JournalStickerPlacement[];
  entry_date: string;
}
