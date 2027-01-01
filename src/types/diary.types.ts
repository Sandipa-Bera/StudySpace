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
