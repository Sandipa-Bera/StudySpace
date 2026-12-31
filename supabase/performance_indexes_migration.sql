-- StudySpace Performance Indexes Migration
-- Safe, idempotent, non-destructive: only creates indexes if the target table and columns exist.
-- Run in Supabase Dashboard -> SQL Editor.

BEGIN;

CREATE OR REPLACE FUNCTION public._ss_create_index_if_cols_exist(
  p_index_name text,
  p_table_name text,
  p_required_cols text[],
  p_index_def text
)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_col text;
  v_exists boolean;
BEGIN
  IF to_regclass('public.' || p_table_name) IS NULL THEN
    RETURN;
  END IF;

  FOREACH v_col IN ARRAY p_required_cols LOOP
    SELECT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = p_table_name
        AND column_name = v_col
    ) INTO v_exists;

    IF NOT v_exists THEN
      RETURN;
    END IF;
  END LOOP;

  EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I %s', p_index_name, p_table_name, p_index_def);
END;
$$;

-- Journal entries (Dashboard highlights & Journal list sorted by entry_date DESC, created_at DESC)
SELECT public._ss_create_index_if_cols_exist(
  'idx_journal_entries_user_date_created',
  'journal_entries',
  ARRAY['user_id', 'entry_date', 'created_at'],
  '(user_id, entry_date DESC, created_at DESC)'
);

-- Habit Tracker
SELECT public._ss_create_index_if_cols_exist(
  'idx_habits_user_sort_created',
  'habits',
  ARRAY['user_id', 'sort_order', 'created_at'],
  '(user_id, sort_order ASC, created_at ASC)'
);

SELECT public._ss_create_index_if_cols_exist(
  'idx_habit_completions_user_date',
  'habit_completions',
  ARRAY['user_id', 'completed_date'],
  '(user_id, completed_date)'
);

-- Important Dates & Bucket List
SELECT public._ss_create_index_if_cols_exist(
  'idx_important_dates_user_date',
  'important_dates',
  ARRAY['user_id', 'date'],
  '(user_id, date ASC)'
);

SELECT public._ss_create_index_if_cols_exist(
  'idx_bucket_list_items_user_created',
  'bucket_list_items',
  ARRAY['user_id', 'created_at'],
  '(user_id, created_at DESC)'
);

-- Letters (Future Me & To a Friend)
SELECT public._ss_create_index_if_cols_exist(
  'idx_future_letters_user_open_date',
  'future_letters',
  ARRAY['user_id', 'open_date'],
  '(user_id, open_date ASC)'
);

SELECT public._ss_create_index_if_cols_exist(
  'idx_friend_letters_user_created',
  'friend_letters',
  ARRAY['user_id', 'created_at'],
  '(user_id, created_at DESC)'
);

-- Activity Log
SELECT public._ss_create_index_if_cols_exist(
  'idx_activity_log_user_created',
  'activity_log',
  ARRAY['user_id', 'created_at'],
  '(user_id, created_at DESC)'
);

SELECT public._ss_create_index_if_cols_exist(
  'idx_activity_log_user_entity_created',
  'activity_log',
  ARRAY['user_id', 'entity_type', 'entity_id', 'created_at'],
  '(user_id, entity_type, entity_id, created_at DESC)'
);

-- Task Connect: Connections, Tasks, Shares, Assignments
SELECT public._ss_create_index_if_cols_exist(
  'idx_tc_connections_requester_updated',
  'tc_connections',
  ARRAY['requester_id', 'updated_at'],
  '(requester_id, updated_at DESC)'
);

SELECT public._ss_create_index_if_cols_exist(
  'idx_tc_connections_receiver_updated',
  'tc_connections',
  ARRAY['receiver_id', 'updated_at'],
  '(receiver_id, updated_at DESC)'
);

SELECT public._ss_create_index_if_cols_exist(
  'idx_tc_tasks_owner_created',
  'tc_tasks',
  ARRAY['owner_id', 'created_at'],
  '(owner_id, created_at DESC)'
);

SELECT public._ss_create_index_if_cols_exist(
  'idx_tc_task_shares_shared_with',
  'tc_task_shares',
  ARRAY['shared_with_id', 'task_id'],
  '(shared_with_id, task_id)'
);

SELECT public._ss_create_index_if_cols_exist(
  'idx_tc_task_shares_owner_task',
  'tc_task_shares',
  ARRAY['owner_id', 'task_id'],
  '(owner_id, task_id)'
);

SELECT public._ss_create_index_if_cols_exist(
  'idx_tc_task_assignments_to_assigned',
  'tc_task_assignments',
  ARRAY['assigned_to', 'assigned_at'],
  '(assigned_to, assigned_at DESC)'
);

SELECT public._ss_create_index_if_cols_exist(
  'idx_tc_task_assignments_by_assigned',
  'tc_task_assignments',
  ARRAY['assigned_by', 'assigned_at'],
  '(assigned_by, assigned_at DESC)'
);

-- Task Connect: Messenger & Unread Count (covers partial index for instant unread counts)
SELECT public._ss_create_index_if_cols_exist(
  'idx_tc_conversations_part_a_last_msg',
  'tc_conversations',
  ARRAY['participant_a', 'last_message_at'],
  '(participant_a, last_message_at DESC)'
);

SELECT public._ss_create_index_if_cols_exist(
  'idx_tc_conversations_part_b_last_msg',
  'tc_conversations',
  ARRAY['participant_b', 'last_message_at'],
  '(participant_b, last_message_at DESC)'
);

SELECT public._ss_create_index_if_cols_exist(
  'idx_tc_messages_conv_created',
  'tc_messages',
  ARRAY['conversation_id', 'created_at'],
  '(conversation_id, created_at DESC)'
);

SELECT public._ss_create_index_if_cols_exist(
  'idx_tc_messages_unread_partial',
  'tc_messages',
  ARRAY['conversation_id', 'sender_id', 'read_at'],
  '(conversation_id, sender_id) WHERE read_at IS NULL'
);

-- Task Connect: Notifications & Push Tokens
SELECT public._ss_create_index_if_cols_exist(
  'idx_tc_notifications_recipient_created',
  'tc_notifications',
  ARRAY['recipient_id', 'created_at'],
  '(recipient_id, created_at DESC)'
);

SELECT public._ss_create_index_if_cols_exist(
  'idx_tc_notifications_unread_partial',
  'tc_notifications',
  ARRAY['recipient_id', 'is_read'],
  '(recipient_id) WHERE is_read = false'
);

SELECT public._ss_create_index_if_cols_exist(
  'idx_tc_push_tokens_user_id',
  'tc_push_tokens',
  ARRAY['user_id'],
  '(user_id)'
);

DROP FUNCTION public._ss_create_index_if_cols_exist(text, text, text[], text);

COMMIT;
