import type { JournalMediaItem, JournalStickerPlacement } from './journal.types';

export interface FutureLetter {
  id: string;
  user_id: string;
  title: string;
  content: string;
  written_date: string; // YYYY-MM-DD
  open_date: string;    // YYYY-MM-DD
  opened_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface FutureLetterForm {
  title: string;
  content: string;
  open_date: string;
}

export interface FriendLetter {
  id: string;
  user_id: string;
  recipient: string;
  sender: string;
  title: string;
  content: string;
  paper_style?: 'cream' | 'blush' | 'lavender' | 'sage';
  photos: JournalMediaItem[];
  stickers: JournalStickerPlacement[];
  created_at: string;
  updated_at: string;
}

export interface FriendLetterForm {
  recipient: string;
  sender: string;
  title: string;
  content: string;
  paper_style: 'cream' | 'blush' | 'lavender' | 'sage';
  photos: JournalMediaItem[];
  stickers: JournalStickerPlacement[];
}

export type ImportantDateCategory =
  | 'birthday'
  | 'anniversary'
  | 'event'
  | 'plan'
  | 'personal'
  | 'other';

export type ReminderOption = 'none' | 'on_day' | '1_day' | '3_days' | '1_week';

export interface ImportantDateItem {
  id: string;
  user_id: string;
  title: string;
  date: string; // YYYY-MM-DD
  description: string;
  category: ImportantDateCategory;
  is_recurring: boolean; // repeats yearly
  reminder: ReminderOption;
  created_at: string;
  updated_at: string;
}

export interface ImportantDateForm {
  title: string;
  date: string;
  description: string;
  category: ImportantDateCategory;
  is_recurring: boolean;
  reminder: ReminderOption;
}

export type BucketCategory =
  | 'travel'
  | 'learn'
  | 'experience'
  | 'books'
  | 'creative'
  | 'personal'
  | 'other';

export interface BucketListItem {
  id: string;
  user_id: string;
  title: string;
  description: string;
  category: BucketCategory;
  image_url?: string | null;
  image_storage_key?: string | null;
  date_added: string; // YYYY-MM-DD
  is_completed: boolean;
  completion_date: string | null; // YYYY-MM-DD
  created_at: string;
  updated_at: string;
}

export interface BucketListForm {
  title: string;
  description: string;
  category: BucketCategory;
  image_url?: string | null;
  image_storage_key?: string | null;
  is_completed: boolean;
  completion_date: string | null;
}
