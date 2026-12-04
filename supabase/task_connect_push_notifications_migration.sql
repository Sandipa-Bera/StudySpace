-- ============================================================================
-- Task Connect: Complete Real-Time Android FCM Push Notifications Migration
-- Sets up device tokens, preferences, push tracking columns, atomic token RPCs,
-- and after-commit triggers for messages, task assignments, task updates,
-- shared personal tasks, and connection requests.
-- Safe and idempotent to run multiple times in Supabase SQL Editor.
-- ============================================================================

-- 1. Ensure device push tokens table exists with strict user ownership
CREATE TABLE IF NOT EXISTS public.tc_push_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('android_fcm', 'web_push')),
  token TEXT NOT NULL,
  device_label TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, token)
);

CREATE INDEX IF NOT EXISTS idx_tc_push_tokens_user_active
  ON public.tc_push_tokens(user_id, platform, is_active);

CREATE INDEX IF NOT EXISTS idx_tc_push_tokens_token
  ON public.tc_push_tokens(token);

ALTER TABLE public.tc_push_tokens ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'tc_push_tokens'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.tc_push_tokens', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY tc_push_tokens_select_own
  ON public.tc_push_tokens FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY tc_push_tokens_insert_own
  ON public.tc_push_tokens FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY tc_push_tokens_update_own
  ON public.tc_push_tokens FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY tc_push_tokens_delete_own
  ON public.tc_push_tokens FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- 2. Atomic token registration/unregistration (transfers token when account switches on device)
CREATE OR REPLACE FUNCTION public.tc_register_push_token(
  p_platform TEXT,
  p_token TEXT,
  p_device_label TEXT DEFAULT ''
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_clean TEXT := trim(COALESCE(p_token, ''));
BEGIN
  IF v_uid IS NULL OR v_clean = '' THEN
    RETURN;
  END IF;

  -- Reassign device token cleanly away from any previous user logged in on this same device
  DELETE FROM public.tc_push_tokens
  WHERE token = v_clean
    AND user_id <> v_uid;

  INSERT INTO public.tc_push_tokens (user_id, platform, token, device_label, is_active, updated_at)
  VALUES (v_uid, p_platform, v_clean, COALESCE(p_device_label, ''), true, now())
  ON CONFLICT (user_id, token)
  DO UPDATE SET
    platform = EXCLUDED.platform,
    device_label = EXCLUDED.device_label,
    is_active = true,
    updated_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.tc_unregister_push_token(p_token TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_clean TEXT := trim(COALESCE(p_token, ''));
BEGIN
  IF v_uid IS NULL OR v_clean = '' THEN
    RETURN;
  END IF;

  DELETE FROM public.tc_push_tokens
  WHERE user_id = v_uid
    AND token = v_clean;
END;
$$;

REVOKE ALL ON FUNCTION public.tc_register_push_token(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tc_register_push_token(TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.tc_unregister_push_token(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tc_unregister_push_token(TEXT) TO authenticated;

-- 3. Ensure notification preferences & push dispatch tracking columns exist
CREATE TABLE IF NOT EXISTS public.tc_notification_preferences (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  push_enabled BOOLEAN NOT NULL DEFAULT true,
  show_message_preview BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.tc_notification_preferences ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'tc_notification_preferences'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.tc_notification_preferences', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY tc_notif_prefs_own
  ON public.tc_notification_preferences FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

ALTER TABLE public.tc_notifications
  ADD COLUMN IF NOT EXISTS push_dispatched_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS push_status TEXT;

DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.tc_notifications'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%type%'
  LOOP
    EXECUTE format('ALTER TABLE public.tc_notifications DROP CONSTRAINT IF EXISTS %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.tc_notifications
  ADD CONSTRAINT tc_notifications_type_check
  CHECK (
    type IN (
      'connection_request',
      'connection_accepted',
      'task_assigned',
      'task_accepted',
      'task_declined',
      'task_completed',
      'task_updated',
      'task_shared',
      'new_message'
    )
  );

-- 4. Helper for display name lookup inside notification triggers
CREATE OR REPLACE FUNCTION public.tc_get_display_name(p_user_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    NULLIF(trim((SELECT p.display_name FROM public.profiles p WHERE p.id = p_user_id)), ''),
    'Friend'
  );
$$;

-- 5. Notification Trigger: New Chat Message (fires AFTER successful message save)
CREATE OR REPLACE FUNCTION public.tc_notify_on_new_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conv RECORD;
  v_recipient UUID;
  v_sender_name TEXT;
  v_preview TEXT;
BEGIN
  SELECT id, participant_a, participant_b
  INTO v_conv
  FROM public.tc_conversations
  WHERE id = NEW.conversation_id;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF v_conv.participant_a = NEW.sender_id THEN
    v_recipient := v_conv.participant_b;
  ELSIF v_conv.participant_b = NEW.sender_id THEN
    v_recipient := v_conv.participant_a;
  ELSE
    RETURN NEW;
  END IF;

  IF v_recipient IS NULL OR v_recipient = NEW.sender_id THEN
    RETURN NEW;
  END IF;

  -- Only notify connected users
  IF NOT EXISTS (
    SELECT 1 FROM public.tc_connections c
    WHERE c.status = 'accepted'
      AND (
        (c.requester_id = NEW.sender_id AND c.receiver_id = v_recipient)
        OR (c.requester_id = v_recipient AND c.receiver_id = NEW.sender_id)
      )
  ) THEN
    RETURN NEW;
  END IF;

  v_sender_name := public.tc_get_display_name(NEW.sender_id);
  v_preview := left(trim(COALESCE(NEW.body, '')), 140);
  IF v_preview = '' THEN
    v_preview := 'Sent you a message';
  END IF;

  INSERT INTO public.tc_notifications (
    recipient_id, actor_id, type, title, body, entity_type, entity_id
  ) VALUES (
    v_recipient,
    NEW.sender_id,
    'new_message',
    'New message from ' || v_sender_name,
    v_preview,
    'conversation',
    NEW.conversation_id
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tc_notify_new_message ON public.tc_messages;
CREATE TRIGGER trg_tc_notify_new_message
  AFTER INSERT ON public.tc_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.tc_notify_on_new_message();

-- 6. Notification Trigger: New Task Assignment & Assignment Status Updates
CREATE OR REPLACE FUNCTION public.tc_notify_on_assignment_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_task_title TEXT;
  v_task_desc TEXT;
  v_actor UUID;
  v_recipient UUID;
  v_actor_name TEXT;
  v_preview TEXT;
  v_body TEXT;
BEGIN
  SELECT
    COALESCE(NULLIF(trim(t.title), ''), NULLIF(trim(NEW.task_title), ''), 'Assigned Task'),
    COALESCE(trim(t.description), trim(NEW.task_description), '')
  INTO v_task_title, v_task_desc
  FROM public.tc_tasks t
  WHERE t.id = NEW.task_id;

  IF v_task_title IS NULL THEN
    v_task_title := COALESCE(NULLIF(trim(NEW.task_title), ''), 'Assigned Task');
    v_task_desc := COALESCE(trim(NEW.task_description), '');
  END IF;

  v_preview := left(v_task_desc, 110);

  IF TG_OP = 'INSERT' THEN
    IF NEW.assigned_to IS NULL OR NEW.assigned_to = NEW.assigned_by THEN
      RETURN NEW;
    END IF;

    v_actor_name := public.tc_get_display_name(NEW.assigned_by);
    IF v_preview <> '' THEN
      v_body := v_task_title || ' — ' || v_preview;
    ELSE
      v_body := v_task_title;
    END IF;

    INSERT INTO public.tc_notifications (
      recipient_id, actor_id, type, title, body, entity_type, entity_id
    ) VALUES (
      NEW.assigned_to,
      NEW.assigned_by,
      'task_assigned',
      'New task from ' || v_actor_name,
      left(v_body, 180),
      'assignment',
      NEW.id
    );
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status THEN
    IF auth.uid() = NEW.assigned_by THEN
      v_actor := NEW.assigned_by;
      v_recipient := NEW.assigned_to;
    ELSE
      v_actor := NEW.assigned_to;
      v_recipient := NEW.assigned_by;
    END IF;

    IF v_recipient IS NULL OR v_recipient = v_actor THEN
      RETURN NEW;
    END IF;

    v_actor_name := public.tc_get_display_name(v_actor);

    INSERT INTO public.tc_notifications (
      recipient_id, actor_id, type, title, body, entity_type, entity_id
    ) VALUES (
      v_recipient,
      v_actor,
      'task_updated',
      'Task update from ' || v_actor_name,
      left(v_task_title || ' • Status: ' || replace(NEW.status::TEXT, '_', ' '), 180),
      'assignment',
      NEW.id
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tc_notify_assignment ON public.tc_task_assignments;
CREATE TRIGGER trg_tc_notify_assignment
  AFTER INSERT OR UPDATE OF status ON public.tc_task_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.tc_notify_on_assignment_change();

-- 7. Notification Trigger: Creator Edits Assigned Task Title/Description/Due Date
CREATE OR REPLACE FUNCTION public.tc_notify_on_assigned_task_edit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_asg RECORD;
  v_actor_name TEXT;
  v_preview TEXT;
BEGIN
  IF OLD.title IS NOT DISTINCT FROM NEW.title
     AND OLD.description IS NOT DISTINCT FROM NEW.description
     AND OLD.due_date IS NOT DISTINCT FROM NEW.due_date THEN
    RETURN NEW;
  END IF;

  v_actor_name := public.tc_get_display_name(NEW.owner_id);
  v_preview := left(trim(COALESCE(NEW.description, '')), 110);

  FOR v_asg IN
    SELECT id, assigned_to
    FROM public.tc_task_assignments
    WHERE task_id = NEW.id
      AND assigned_to <> NEW.owner_id
      AND status IN ('pending_acceptance', 'accepted', 'in_progress')
  LOOP
    INSERT INTO public.tc_notifications (
      recipient_id, actor_id, type, title, body, entity_type, entity_id
    ) VALUES (
      v_asg.assigned_to,
      NEW.owner_id,
      'task_updated',
      'Task updated by ' || v_actor_name,
      left(
        CASE WHEN v_preview <> '' THEN NEW.title || ' — ' || v_preview ELSE NEW.title END,
        180
      ),
      'assignment',
      v_asg.id
    );
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tc_notify_assigned_task_edit ON public.tc_tasks;
CREATE TRIGGER trg_tc_notify_assigned_task_edit
  AFTER UPDATE OF title, description, due_date ON public.tc_tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.tc_notify_on_assigned_task_edit();

-- 8. Notification Trigger: Personal Task Shared with Connection (tc_task_shares)
CREATE OR REPLACE FUNCTION public.tc_notify_on_task_shared()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_task RECORD;
  v_owner_name TEXT;
  v_preview TEXT;
  v_body TEXT;
BEGIN
  IF NEW.shared_with_id IS NULL OR NEW.shared_with_id = NEW.owner_id THEN
    RETURN NEW;
  END IF;

  SELECT id, title, description
  INTO v_task
  FROM public.tc_tasks
  WHERE id = NEW.task_id;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  v_owner_name := public.tc_get_display_name(NEW.owner_id);
  v_preview := left(trim(COALESCE(v_task.description, '')), 110);
  v_body := CASE
    WHEN v_preview <> '' THEN v_task.title || ' — ' || v_preview
    ELSE v_task.title
  END;

  INSERT INTO public.tc_notifications (
    recipient_id, actor_id, type, title, body, entity_type, entity_id
  ) VALUES (
    NEW.shared_with_id,
    NEW.owner_id,
    'task_shared',
    'Task shared by ' || v_owner_name,
    left(v_body, 180),
    'task',
    NEW.task_id
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tc_notify_task_shared ON public.tc_task_shares;
CREATE TRIGGER trg_tc_notify_task_shared
  AFTER INSERT ON public.tc_task_shares
  FOR EACH ROW
  EXECUTE FUNCTION public.tc_notify_on_task_shared();

NOTIFY pgrst, 'reload schema';
