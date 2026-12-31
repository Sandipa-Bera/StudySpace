-- StudySpace Video Diary Migration
-- Creates private database tables + private Supabase Storage bucket ('video-diary')
-- with strict per-user Row Level Security.
-- Safe, idempotent, non-destructive. Run in Supabase SQL Editor.

BEGIN;

-- 1. Metadata table for personal video entries (Beginning / End of Month)
CREATE TABLE IF NOT EXISTS public.video_diary_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  entry_year integer NOT NULL CHECK (entry_year BETWEEN 2000 AND 2100),
  entry_month integer NOT NULL CHECK (entry_month BETWEEN 1 AND 12),
  category text NOT NULL CHECK (category IN ('beginning', 'end')),
  title text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  recorded_date date NOT NULL DEFAULT CURRENT_DATE,
  storage_path text NOT NULL,
  mime_type text NOT NULL DEFAULT 'video/mp4',
  file_size bigint NOT NULL DEFAULT 0,
  duration_seconds integer,
  thumbnail_data text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_video_diary_entries_user_year_month
  ON public.video_diary_entries (user_id, entry_year DESC, entry_month ASC, created_at DESC);

ALTER TABLE public.video_diary_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own video entries" ON public.video_diary_entries;
CREATE POLICY "Users can view own video entries"
  ON public.video_diary_entries
  FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own video entries" ON public.video_diary_entries;
CREATE POLICY "Users can insert own video entries"
  ON public.video_diary_entries
  FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own video entries" ON public.video_diary_entries;
CREATE POLICY "Users can update own video entries"
  ON public.video_diary_entries
  FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own video entries" ON public.video_diary_entries;
CREATE POLICY "Users can delete own video entries"
  ON public.video_diary_entries
  FOR DELETE
  USING (auth.uid() = user_id);

-- 2. Monthly written reflection table (one optional entry per month per user)
CREATE TABLE IF NOT EXISTS public.video_diary_reflections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  entry_year integer NOT NULL CHECK (entry_year BETWEEN 2000 AND 2100),
  entry_month integer NOT NULL CHECK (entry_month BETWEEN 1 AND 12),
  content text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT video_diary_reflections_unique UNIQUE (user_id, entry_year, entry_month)
);

CREATE INDEX IF NOT EXISTS idx_video_diary_reflections_user_year
  ON public.video_diary_reflections (user_id, entry_year DESC, entry_month ASC);

ALTER TABLE public.video_diary_reflections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own video reflections" ON public.video_diary_reflections;
CREATE POLICY "Users can view own video reflections"
  ON public.video_diary_reflections
  FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own video reflections" ON public.video_diary_reflections;
CREATE POLICY "Users can insert own video reflections"
  ON public.video_diary_reflections
  FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own video reflections" ON public.video_diary_reflections;
CREATE POLICY "Users can update own video reflections"
  ON public.video_diary_reflections
  FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own video reflections" ON public.video_diary_reflections;
CREATE POLICY "Users can delete own video reflections"
  ON public.video_diary_reflections
  FOR DELETE
  USING (auth.uid() = user_id);

-- 3. Auto-update updated_at trigger
CREATE OR REPLACE FUNCTION public.set_video_diary_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_video_diary_entries_updated_at ON public.video_diary_entries;
CREATE TRIGGER trg_video_diary_entries_updated_at
  BEFORE UPDATE ON public.video_diary_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.set_video_diary_updated_at();

DROP TRIGGER IF EXISTS trg_video_diary_reflections_updated_at ON public.video_diary_reflections;
CREATE TRIGGER trg_video_diary_reflections_updated_at
  BEFORE UPDATE ON public.video_diary_reflections
  FOR EACH ROW
  EXECUTE FUNCTION public.set_video_diary_updated_at();

-- 4. Private Storage Bucket for Videos (never publicly accessible)
INSERT INTO storage.buckets (id, name, public, allowed_mime_types)
VALUES (
  'video-diary',
  'video-diary',
  false,
  ARRAY[
    'video/mp4',
    'video/quicktime',
    'video/webm',
    'video/x-m4v',
    'video/3gpp',
    'video/ogg'
  ]
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Storage RLS policies: each user may only read/upload/update/delete inside their own folder (<user_id>/...)
DROP POLICY IF EXISTS "Video diary objects select own" ON storage.objects;
CREATE POLICY "Video diary objects select own"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'video-diary'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Video diary objects insert own" ON storage.objects;
CREATE POLICY "Video diary objects insert own"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'video-diary'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Video diary objects update own" ON storage.objects;
CREATE POLICY "Video diary objects update own"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'video-diary'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'video-diary'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Video diary objects delete own" ON storage.objects;
CREATE POLICY "Video diary objects delete own"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'video-diary'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

COMMIT;

NOTIFY pgrst, 'reload schema';
