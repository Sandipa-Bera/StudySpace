export type VideoEntryCategory = 'beginning' | 'end';

export interface VideoDiaryEntry {
  id: string;
  user_id: string;
  entry_year: number;
  entry_month: number; // 1..12
  category: VideoEntryCategory;
  title: string;
  description: string;
  recorded_date: string; // YYYY-MM-DD
  storage_path: string;
  mime_type: string;
  file_size: number;
  duration_seconds: number | null;
  thumbnail_data: string | null;
  created_at: string;
  updated_at: string;
}

export interface VideoDiaryReflection {
  id: string;
  user_id: string;
  entry_year: number;
  entry_month: number; // 1..12
  content: string;
  created_at: string;
  updated_at: string;
}

export interface CreateVideoEntryInput {
  entry_year: number;
  entry_month: number;
  category: VideoEntryCategory;
  title: string;
  description: string;
  recorded_date: string;
  file: Blob;
  fileName: string;
  mimeType: string;
  durationSeconds: number | null;
  thumbnailData: string | null;
}
