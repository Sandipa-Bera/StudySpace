-- ============================================================================
-- Task Connect: Shared & Assigned Task Visibility Fix
-- Fixes recipient visibility of complete task details (title, description,
-- dates, creator, and sharing/assignment metadata) without leaking private tasks.
-- Safe and idempotent to run multiple times in Supabase SQL Editor.
-- ============================================================================

-- 1. Ensure tc_tasks separation column exists and legacy assigned tasks are tagged
ALTER TABLE public.tc_tasks
  ADD COLUMN IF NOT EXISTS task_kind TEXT NOT NULL DEFAULT 'personal';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'tc_tasks_task_kind_check'
  ) THEN
    ALTER TABLE public.tc_tasks
      ADD CONSTRAINT tc_tasks_task_kind_check
      CHECK (task_kind IN ('personal', 'assigned'));
  END IF;
END $$;

UPDATE public.tc_tasks t
SET task_kind = 'assigned'
WHERE t.task_kind <> 'assigned'
  AND EXISTS (
    SELECT 1
    FROM public.tc_task_assignments a
    WHERE a.task_id = t.id
      AND a.assigned_by = t.owner_id
  );

-- 2. Ensure tc_task_shares exists for selective personal task sharing
CREATE TABLE IF NOT EXISTS public.tc_task_shares (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES public.tc_tasks(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  shared_with_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (task_id, shared_with_id)
);

CREATE INDEX IF NOT EXISTS idx_tc_task_shares_task_id ON public.tc_task_shares(task_id);
CREATE INDEX IF NOT EXISTS idx_tc_task_shares_shared_with ON public.tc_task_shares(shared_with_id);

-- 3. Add assignment snapshot columns so recipients always receive title & description
ALTER TABLE public.tc_task_assignments
  ADD COLUMN IF NOT EXISTS task_title TEXT,
  ADD COLUMN IF NOT EXISTS task_description TEXT;

UPDATE public.tc_task_assignments a
SET
  task_title = COALESCE(NULLIF(a.task_title, ''), t.title),
  task_description = COALESCE(a.task_description, t.description)
FROM public.tc_tasks t
WHERE t.id = a.task_id
  AND (a.task_title IS NULL OR a.task_title = '' OR a.task_description IS NULL);

CREATE OR REPLACE FUNCTION public.tc_sync_assignment_task_snapshot()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_TABLE_NAME = 'tc_task_assignments' THEN
    SELECT t.title, t.description
    INTO NEW.task_title, NEW.task_description
    FROM public.tc_tasks t
    WHERE t.id = NEW.task_id;
    RETURN NEW;
  ELSIF TG_TABLE_NAME = 'tc_tasks' THEN
    UPDATE public.tc_task_assignments
    SET
      task_title = NEW.title,
      task_description = NEW.description,
      due_date = COALESCE(NEW.due_date, due_date),
      updated_at = now()
    WHERE task_id = NEW.id;
    RETURN NEW;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tc_assignment_snapshot_insert ON public.tc_task_assignments;
CREATE TRIGGER trg_tc_assignment_snapshot_insert
  BEFORE INSERT ON public.tc_task_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.tc_sync_assignment_task_snapshot();

DROP TRIGGER IF EXISTS trg_tc_task_snapshot_update ON public.tc_tasks;
CREATE TRIGGER trg_tc_task_snapshot_update
  AFTER UPDATE OF title, description, due_date ON public.tc_tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.tc_sync_assignment_task_snapshot();

-- 4. SECURITY DEFINER visibility helpers (distinct names avoid parameter-rename conflicts)
CREATE OR REPLACE FUNCTION public.tc_users_connected(uid_a UUID, uid_b UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tc_connections c
    WHERE c.status = 'accepted'
      AND (
        (c.requester_id = uid_a AND c.receiver_id = uid_b)
        OR
        (c.requester_id = uid_b AND c.receiver_id = uid_a)
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.tc_can_view_task(target_task_id UUID, viewer_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tc_tasks t
    WHERE t.id = target_task_id
      AND (
        t.owner_id = viewer_id
        OR EXISTS (
          SELECT 1
          FROM public.tc_task_assignments a
          WHERE a.task_id = t.id
            AND (a.assigned_to = viewer_id OR a.assigned_by = viewer_id)
        )
        OR (
          t.task_kind = 'personal'
          AND public.tc_users_connected(t.owner_id, viewer_id)
          AND (
            EXISTS (
              SELECT 1
              FROM public.tc_task_shares s
              WHERE s.task_id = t.id
                AND s.shared_with_id = viewer_id
            )
            OR (
              t.visibility = 'shared'
              AND NOT EXISTS (
                SELECT 1
                FROM public.tc_task_shares s2
                WHERE s2.task_id = t.id
              )
            )
          )
        )
      )
  );
$$;

-- 5. Clean RLS policies for tc_tasks, tc_task_shares, and tc_task_assignments
ALTER TABLE public.tc_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tc_task_shares ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tc_task_assignments ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname, tablename
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('tc_tasks', 'tc_task_shares', 'tc_task_assignments')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, pol.tablename);
  END LOOP;
END $$;

-- tc_tasks policies
CREATE POLICY tc_tasks_select_authorized
  ON public.tc_tasks
  FOR SELECT
  TO authenticated
  USING (public.tc_can_view_task(id, auth.uid()));

CREATE POLICY tc_tasks_insert_own
  ON public.tc_tasks
  FOR INSERT
  TO authenticated
  WITH CHECK (owner_id = auth.uid());

CREATE POLICY tc_tasks_update_own
  ON public.tc_tasks
  FOR UPDATE
  TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

CREATE POLICY tc_tasks_delete_own
  ON public.tc_tasks
  FOR DELETE
  TO authenticated
  USING (owner_id = auth.uid());

-- tc_task_shares policies
CREATE POLICY tc_task_shares_select_participants
  ON public.tc_task_shares
  FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid() OR shared_with_id = auth.uid());

CREATE POLICY tc_task_shares_insert_owner
  ON public.tc_task_shares
  FOR INSERT
  TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND public.tc_users_connected(auth.uid(), shared_with_id)
  );

CREATE POLICY tc_task_shares_delete_owner
  ON public.tc_task_shares
  FOR DELETE
  TO authenticated
  USING (owner_id = auth.uid());

-- tc_task_assignments policies
CREATE POLICY tc_task_assignments_select_participants
  ON public.tc_task_assignments
  FOR SELECT
  TO authenticated
  USING (assigned_by = auth.uid() OR assigned_to = auth.uid());

CREATE POLICY tc_task_assignments_insert_creator
  ON public.tc_task_assignments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    assigned_by = auth.uid()
    AND assigned_to <> auth.uid()
    AND public.tc_users_connected(auth.uid(), assigned_to)
  );

CREATE POLICY tc_task_assignments_update_participants
  ON public.tc_task_assignments
  FOR UPDATE
  TO authenticated
  USING (assigned_by = auth.uid() OR assigned_to = auth.uid())
  WITH CHECK (assigned_by = auth.uid() OR assigned_to = auth.uid());

-- 6. SECURITY DEFINER RPCs for fetching assigned & shared tasks with complete details
DROP FUNCTION IF EXISTS public.tc_get_my_assignments();
CREATE OR REPLACE FUNCTION public.tc_get_my_assignments()
RETURNS TABLE (
  id UUID,
  task_id UUID,
  assigned_by UUID,
  assigned_to UUID,
  status TEXT,
  due_date TEXT,
  assigned_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  task_title TEXT,
  task_description TEXT,
  task_due_date TEXT,
  task_is_completed BOOLEAN,
  task_completed_at TIMESTAMPTZ,
  task_created_at TIMESTAMPTZ,
  task_updated_at TIMESTAMPTZ,
  task_owner_id UUID
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    a.id,
    a.task_id,
    a.assigned_by,
    a.assigned_to,
    a.status::TEXT,
    a.due_date::TEXT,
    a.assigned_at,
    a.completed_at,
    a.updated_at,
    COALESCE(NULLIF(t.title::TEXT, ''), NULLIF(a.task_title::TEXT, ''), 'Assigned Task') AS task_title,
    COALESCE(t.description::TEXT, a.task_description::TEXT, '') AS task_description,
    t.due_date::TEXT AS task_due_date,
    COALESCE(t.is_completed, (a.status::TEXT = 'completed')) AS task_is_completed,
    t.completed_at AS task_completed_at,
    COALESCE(t.created_at, a.assigned_at) AS task_created_at,
    COALESCE(t.updated_at, a.updated_at) AS task_updated_at,
    COALESCE(t.owner_id, a.assigned_by) AS task_owner_id
  FROM public.tc_task_assignments a
  LEFT JOIN public.tc_tasks t ON t.id = a.task_id
  WHERE a.assigned_by = auth.uid()
     OR a.assigned_to = auth.uid()
  ORDER BY a.assigned_at DESC;
$$;

DROP FUNCTION IF EXISTS public.tc_get_shared_with_me_tasks();
CREATE OR REPLACE FUNCTION public.tc_get_shared_with_me_tasks()
RETURNS TABLE (
  id UUID,
  owner_id UUID,
  task_kind TEXT,
  title TEXT,
  description TEXT,
  visibility TEXT,
  is_completed BOOLEAN,
  due_date TEXT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    t.id,
    t.owner_id,
    t.task_kind::TEXT,
    t.title::TEXT,
    COALESCE(t.description::TEXT, '') AS description,
    t.visibility::TEXT,
    t.is_completed,
    t.due_date::TEXT,
    t.completed_at,
    t.created_at,
    t.updated_at
  FROM public.tc_tasks t
  WHERE t.owner_id <> auth.uid()
    AND t.task_kind = 'personal'
    AND public.tc_users_connected(t.owner_id, auth.uid())
    AND (
      EXISTS (
        SELECT 1
        FROM public.tc_task_shares s
        WHERE s.task_id = t.id
          AND s.shared_with_id = auth.uid()
      )
      OR (
        t.visibility::TEXT = 'shared'
        AND NOT EXISTS (
          SELECT 1
          FROM public.tc_task_shares s2
          WHERE s2.task_id = t.id
        )
      )
    )
  ORDER BY t.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.tc_get_my_assignments() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tc_get_my_assignments() TO authenticated;

REVOKE ALL ON FUNCTION public.tc_get_shared_with_me_tasks() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tc_get_shared_with_me_tasks() TO authenticated;

GRANT EXECUTE ON FUNCTION public.tc_users_connected(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tc_can_view_task(UUID, UUID) TO authenticated;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.tc_tasks;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.tc_task_shares;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.tc_task_assignments;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

NOTIFY pgrst, 'reload schema';
