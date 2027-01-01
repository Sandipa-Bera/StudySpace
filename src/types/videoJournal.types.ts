export interface VideoJournalEntry {
  id: string;
  user_id: string;
  title: string;
  video_path: string;
  thumbnail_path: string | null;
  entry_date: string; // YYYY-MM-DD
  mime_type: string;
  file_size: number;
  duration_seconds: number | null;
  created_at: string;
  updated_at: string;
}

export interface AddVideoJournalInput {
  title: string;
  entry_date: string;
  file: File | Blob;
  fileName: string;
  mimeType: string;
  durationSeconds: number | null;
  thumbnailBlob: Blob | null;
}
