-- Monthly Consistency Tracker Migration
-- Safe, idempotent, non-destructive. Keeps Good Days / Bad Days (public.day_colours) and all unrelated tables untouched.
-- Run in Supabase Dashboard -> SQL Editor.

BEGIN;

-- 1. Consistency Entries (persists indefinitely across all months until explicitly deleted)
CREATE TABLE IF NOT EXISTS public.consistency_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) > 0),
  target_year integer,
  target_month integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- If consistency_goals already existed from an earlier migration, make target_year/target_month optional
ALTER TABLE public.consistency_goals
  ALTER COLUMN target_year DROP NOT NULL,
  ALTER COLUMN target_month DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_consistency_goals_user_created
  ON public.consistency_goals (user_id, created_at ASC);

ALTER TABLE public.consistency_goals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own consistency goals" ON public.consistency_goals;
CREATE POLICY "Users can view own consistency goals"
  ON public.consistency_goals
  FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own consistency goals" ON public.consistency_goals;
CREATE POLICY "Users can insert own consistency goals"
  ON public.consistency_goals
  FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own consistency goals" ON public.consistency_goals;
CREATE POLICY "Users can update own consistency goals"
  ON public.consistency_goals
  FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own consistency goals" ON public.consistency_goals;
CREATE POLICY "Users can delete own consistency goals"
  ON public.consistency_goals
  FOR DELETE
  USING (auth.uid() = user_id);

-- 2. Daily Status Records ('consistent' = Green, 'inconsistent' = Red; unmarked = no row)
CREATE TABLE IF NOT EXISTS public.consistency_daily_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  goal_id uuid NOT NULL REFERENCES public.consistency_goals(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  entry_date date NOT NULL,
  status text NOT NULL CHECK (status IN ('consistent', 'inconsistent')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT consistency_daily_logs_goal_date_unique UNIQUE (goal_id, entry_date)
);

CREATE INDEX IF NOT EXISTS idx_consistency_daily_logs_user_date
  ON public.consistency_daily_logs (user_id, entry_date ASC);

CREATE INDEX IF NOT EXISTS idx_consistency_daily_logs_goal_date
  ON public.consistency_daily_logs (goal_id, entry_date ASC);

ALTER TABLE public.consistency_daily_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own consistency logs" ON public.consistency_daily_logs;
CREATE POLICY "Users can view own consistency logs"
  ON public.consistency_daily_logs
  FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own consistency logs" ON public.consistency_daily_logs;
CREATE POLICY "Users can insert own consistency logs"
  ON public.consistency_daily_logs
  FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.consistency_goals g
      WHERE g.id = goal_id AND g.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can update own consistency logs" ON public.consistency_daily_logs;
CREATE POLICY "Users can update own consistency logs"
  ON public.consistency_daily_logs
  FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.consistency_goals g
      WHERE g.id = goal_id AND g.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can delete own consistency logs" ON public.consistency_daily_logs;
CREATE POLICY "Users can delete own consistency logs"
  ON public.consistency_daily_logs
  FOR DELETE
  USING (auth.uid() = user_id);

-- 3. Auto-update updated_at trigger
CREATE OR REPLACE FUNCTION public.set_consistency_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_consistency_goals_updated_at ON public.consistency_goals;
CREATE TRIGGER trg_consistency_goals_updated_at
  BEFORE UPDATE ON public.consistency_goals
  FOR EACH ROW
  EXECUTE FUNCTION public.set_consistency_updated_at();

DROP TRIGGER IF EXISTS trg_consistency_daily_logs_updated_at ON public.consistency_daily_logs;
CREATE TRIGGER trg_consistency_daily_logs_updated_at
  BEFORE UPDATE ON public.consistency_daily_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.set_consistency_updated_at();

COMMIT;

NOTIFY pgrst, 'reload schema';
