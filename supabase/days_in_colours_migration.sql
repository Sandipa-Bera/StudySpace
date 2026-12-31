-- My Days in Colours Migration
-- Stores one binary colour entry ('green' = Good Day, 'red' = Not a Good Day)
-- per authenticated user per calendar date.
-- Safe, idempotent, non-destructive. Run in Supabase SQL Editor.

BEGIN;

CREATE TABLE IF NOT EXISTS public.day_colours (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  entry_date date NOT NULL,
  colour text NOT NULL CHECK (colour IN ('green', 'red')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT day_colours_user_date_unique UNIQUE (user_id, entry_date)
);

CREATE INDEX IF NOT EXISTS idx_day_colours_user_date
  ON public.day_colours (user_id, entry_date ASC);

ALTER TABLE public.day_colours ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own day colours" ON public.day_colours;
CREATE POLICY "Users can view own day colours"
  ON public.day_colours
  FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own day colours" ON public.day_colours;
CREATE POLICY "Users can insert own day colours"
  ON public.day_colours
  FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own day colours" ON public.day_colours;
CREATE POLICY "Users can update own day colours"
  ON public.day_colours
  FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own day colours" ON public.day_colours;
CREATE POLICY "Users can delete own day colours"
  ON public.day_colours
  FOR DELETE
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.set_day_colours_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_day_colours_updated_at ON public.day_colours;
CREATE TRIGGER trg_day_colours_updated_at
  BEFORE UPDATE ON public.day_colours
  FOR EACH ROW
  EXECUTE FUNCTION public.set_day_colours_updated_at();

COMMIT;

NOTIFY pgrst, 'reload schema';
