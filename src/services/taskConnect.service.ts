import { supabase } from '../lib/supabase';
import type {
  TcAssignmentStatus,
  TcConnection,
  TcConversation,
  TcMessage,
  TcNotification,
  TcTask,
  TcTaskAssignment,
  TcTaskForm,
  TcTaskVisibility,
  TcUserProfile,
} from '../types';

function formatTcError(err: unknown, fallback: string): Error {
  const e = err as { code?: string; message?: string };
  const msg = e?.message || '';
  if (e?.code === '42P01' || e?.code === 'PGRST205' || msg.includes('schema cache')) {
    return new Error(
      'Task Connect database tables are not set up yet. Please run supabase/task_connect_migration.sql in your Supabase SQL Editor.'
    );
  }
  if (e?.code === '23505') {
    return new Error('A request or connection already exists with this user.');
  }
  return new Error(msg || fallback);
}

async function fetchProfilesMap(userIds: string[]): Promise<Map<string, TcUserProfile>> {
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  const map = new Map<string, TcUserProfile>();
  if (unique.length === 0) return map;

  const { data, error } = await supabase.rpc('tc_get_related_profiles', {
    target_ids: unique,
  });

  if (!error && Array.isArray(data)) {
    for (const row of data as TcUserProfile[]) {
      map.set(row.id, row);
    }
  }
  return map;
}

export const taskConnectService = {
  // ─── 1. Connections & Exact Email Lookup ───────────────────

  async findUserByEmail(email: string): Promise<TcUserProfile | null> {
    const trimmed = email.trim().toLowerCase();
    if (!trimmed) return null;

    const { data, error } = await supabase.rpc('tc_find_user_by_email', {
      search_email: trimmed,
    });
    if (error) throw formatTcError(error, 'Failed to look up user by email.');
    const rows = (data || []) as TcUserProfile[];
    return rows[0] || null;
  },

  async getConnections(userId: string): Promise<TcConnection[]> {
    const { data, error } = await supabase
      .from('tc_connections')
      .select('*')
      .or(`requester_id.eq.${userId},receiver_id.eq.${userId}`)
      .order('updated_at', { ascending: false });

    if (error) throw formatTcError(error, 'Failed to load connections.');
    const rows = (data || []) as TcConnection[];

    const peerIds = rows.map((r) =>
      r.requester_id === userId ? r.receiver_id : r.requester_id
    );
    const profiles = await fetchProfilesMap(peerIds);

    return rows.map((r) => {
      const peerId = r.requester_id === userId ? r.receiver_id : r.requester_id;
      return {
        ...r,
        peer: profiles.get(peerId) || {
          id: peerId,
          display_name: 'Connected User',
          email: '',
        },
      };
    });
  },

  async sendConnectionRequest(requesterId: string, receiverId: string): Promise<void> {
    if (requesterId === receiverId) {
      throw new Error('You cannot connect to yourself.');
    }

    // Check existing active/pending row in either direction
    const { data: existing } = await supabase
      .from('tc_connections')
      .select('id, status')
      .or(
        `and(requester_id.eq.${requesterId},receiver_id.eq.${receiverId}),and(requester_id.eq.${receiverId},receiver_id.eq.${requesterId})`
      )
      .in('status', ['pending', 'accepted'])
      .limit(1);

    if (existing && existing.length > 0) {
      const st = (existing[0] as { status: string }).status;
      throw new Error(
        st === 'accepted'
          ? 'You are already connected with this user.'
          : 'A connection request is already pending with this user.'
      );
    }

    const { error } = await supabase.from('tc_connections').insert({
      requester_id: requesterId,
      receiver_id: receiverId,
      status: 'pending',
    });

    if (error) throw formatTcError(error, 'Failed to send connection request.');
  },

  async respondToConnectionRequest(
    connectionId: string,
    decision: 'accepted' | 'rejected'
  ): Promise<void> {
    const { error } = await supabase
      .from('tc_connections')
      .update({ status: decision, updated_at: new Date().toISOString() })
      .eq('id', connectionId);

    if (error) throw formatTcError(error, 'Failed to update connection request.');
  },

  async cancelConnectionRequest(connectionId: string): Promise<void> {
    const { error } = await supabase
      .from('tc_connections')
      .update({ status: 'cancelled', updated_at: new Date().toISOString() })
      .eq('id', connectionId);

    if (error) throw formatTcError(error, 'Failed to cancel connection request.');
  },

  async removeConnection(connectionId: string): Promise<void> {
    const { error } = await supabase
      .from('tc_connections')
      .delete()
      .eq('id', connectionId);

    if (error) throw formatTcError(error, 'Failed to remove connection.');
  },

  // ─── 2. Private & Shared Tasks ─────────────────────────────

  async getTasks(userId: string): Promise<{ ownTasks: TcTask[]; friendSharedTasks: TcTask[] }> {
    const { data, error } = await supabase
      .from('tc_tasks')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) throw formatTcError(error, 'Failed to load tasks.');
    const rows = (data || []) as TcTask[];

    const ownerIds = rows.map((t) => t.owner_id);
    const profiles = await fetchProfilesMap(ownerIds);

    const enriched = rows.map((t) => ({
      ...t,
      owner_profile: profiles.get(t.owner_id),
    }));

    return {
      ownTasks: enriched.filter((t) => t.owner_id === userId),
      friendSharedTasks: enriched.filter(
        (t) => t.owner_id !== userId && t.visibility === 'shared'
      ),
    };
  },

  async createTask(userId: string, form: TcTaskForm): Promise<TcTask> {
    const { data, error } = await supabase
      .from('tc_tasks')
      .insert({
        owner_id: userId,
        title: form.title.trim(),
        description: form.description.trim(),
        visibility: form.visibility,
        due_date: form.due_date || null,
      })
      .select()
      .single();

    if (error) throw formatTcError(error, 'Failed to create task.');
    return data as TcTask;
  },

  async updateTask(
    taskId: string,
    updates: Partial<Pick<TcTask, 'title' | 'description' | 'visibility' | 'due_date' | 'is_completed' | 'completed_at'>>
  ): Promise<TcTask> {
    const payload: Record<string, unknown> = {
      ...updates,
      updated_at: new Date().toISOString(),
    };
    if (updates.due_date === '') payload.due_date = null;

    const { data, error } = await supabase
      .from('tc_tasks')
      .update(payload)
      .eq('id', taskId)
      .select()
      .single();

    if (error) throw formatTcError(error, 'Failed to update task.');
    return data as TcTask;
  },

  async toggleTaskCompletion(task: TcTask): Promise<TcTask> {
    const nextCompleted = !task.is_completed;
    return this.updateTask(task.id, {
      is_completed: nextCompleted,
      completed_at: nextCompleted ? new Date().toISOString() : null,
    });
  },

  async changeTaskVisibility(taskId: string, visibility: TcTaskVisibility): Promise<TcTask> {
    return this.updateTask(taskId, { visibility });
  },

  async deleteTask(taskId: string): Promise<void> {
    const { error } = await supabase.from('tc_tasks').delete().eq('id', taskId);
    if (error) throw formatTcError(error, 'Failed to delete task.');
  },

  // ─── 3. Task Assignments ───────────────────────────────────

  async getAssignments(userId: string): Promise<{
    assignedToMe: TcTaskAssignment[];
    assignedByMe: TcTaskAssignment[];
  }> {
    const { data, error } = await supabase
      .from('tc_task_assignments')
      .select('*, task:tc_tasks(*)')
      .or(`assigned_by.eq.${userId},assigned_to.eq.${userId}`)
      .order('assigned_at', { ascending: false });

    if (error) throw formatTcError(error, 'Failed to load task assignments.');
    const rows = (data || []) as TcTaskAssignment[];

    const userIds = rows.flatMap((a) => [a.assigned_by, a.assigned_to]);
    const profiles = await fetchProfilesMap(userIds);

    const enriched = rows.map((a) => ({
      ...a,
      assigner: profiles.get(a.assigned_by),
      assignee: profiles.get(a.assigned_to),
    }));

    return {
      assignedToMe: enriched.filter((a) => a.assigned_to === userId),
      assignedByMe: enriched.filter((a) => a.assigned_by === userId),
    };
  },

  async assignTask(params: {
    taskId: string;
    assignedBy: string;
    assignedTo: string;
    dueDate?: string | null;
  }): Promise<TcTaskAssignment> {
    const { data, error } = await supabase
      .from('tc_task_assignments')
      .insert({
        task_id: params.taskId,
        assigned_by: params.assignedBy,
        assigned_to: params.assignedTo,
        status: 'pending_acceptance',
        due_date: params.dueDate || null,
      })
      .select('*, task:tc_tasks(*)')
      .single();

    if (error) throw formatTcError(error, 'Failed to assign task.');
    return data as TcTaskAssignment;
  },

  async updateAssignmentStatus(
    assignmentId: string,
    status: TcAssignmentStatus
  ): Promise<TcTaskAssignment> {
    const { data, error } = await supabase
      .from('tc_task_assignments')
      .update({ status })
      .eq('id', assignmentId)
      .select('*, task:tc_tasks(*)')
      .single();

    if (error) throw formatTcError(error, 'Failed to update assignment status.');
    return data as TcTaskAssignment;
  },

  // ─── 4. Private 1-on-1 Messenger ───────────────────────────

  async getConversations(userId: string): Promise<TcConversation[]> {
    const { data, error } = await supabase
      .from('tc_conversations')
      .select('*')
      .or(`participant_a.eq.${userId},participant_b.eq.${userId}`)
      .order('last_message_at', { ascending: false });

    if (error) throw formatTcError(error, 'Failed to load conversations.');
    const rows = (data || []) as TcConversation[];
    if (rows.length === 0) return [];

    const peerIds = rows.map((c) =>
      c.participant_a === userId ? c.participant_b : c.participant_a
    );
    const [profiles, unreadRes] = await Promise.all([
      fetchProfilesMap(peerIds),
      supabase
        .from('tc_messages')
        .select('conversation_id')
        .in(
          'conversation_id',
          rows.map((c) => c.id)
        )
        .neq('sender_id', userId)
        .is('read_at', null),
    ]);

    const unreadCounts = new Map<string, number>();
    if (!unreadRes.error && unreadRes.data) {
      for (const m of unreadRes.data as { conversation_id: string }[]) {
        unreadCounts.set(m.conversation_id, (unreadCounts.get(m.conversation_id) || 0) + 1);
      }
    }

    return rows.map((c) => {
      const peerId = c.participant_a === userId ? c.participant_b : c.participant_a;
      return {
        ...c,
        peer: profiles.get(peerId) || { id: peerId, display_name: 'Friend', email: '' },
        unread_count: unreadCounts.get(c.id) || 0,
      };
    });
  },

  async openOrCreateConversation(userId: string, peerId: string): Promise<TcConversation> {
    const [a, b] = userId < peerId ? [userId, peerId] : [peerId, userId];

    const { data: existing, error: fetchErr } = await supabase
      .from('tc_conversations')
      .select('*')
      .eq('participant_a', a)
      .eq('participant_b', b)
      .maybeSingle();

    if (fetchErr) throw formatTcError(fetchErr, 'Cannot access conversation.');

    if (existing) {
      const profiles = await fetchProfilesMap([peerId]);
      return {
        ...(existing as TcConversation),
        peer: profiles.get(peerId),
      };
    }

    const { data: created, error: insertErr } = await supabase
      .from('tc_conversations')
      .insert({ participant_a: a, participant_b: b })
      .select()
      .single();

    if (insertErr) throw formatTcError(insertErr, 'Cannot start conversation with this user.');
    const profiles = await fetchProfilesMap([peerId]);
    return {
      ...(created as TcConversation),
      peer: profiles.get(peerId),
    };
  },

  async getMessages(conversationId: string): Promise<TcMessage[]> {
    const { data, error } = await supabase
      .from('tc_messages')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true });

    if (error) throw formatTcError(error, 'Failed to load messages.');
    return (data || []) as TcMessage[];
  },

  async sendMessage(conversationId: string, senderId: string, body: string): Promise<TcMessage> {
    const trimmed = body.trim();
    if (!trimmed) throw new Error('Message cannot be empty.');

    const { data, error } = await supabase
      .from('tc_messages')
      .insert({
        conversation_id: conversationId,
        sender_id: senderId,
        body: trimmed,
      })
      .select()
      .single();

    if (error) throw formatTcError(error, 'Failed to send message.');
    return data as TcMessage;
  },

  async markConversationRead(conversationId: string, currentUserId: string): Promise<void> {
    await supabase
      .from('tc_messages')
      .update({ read_at: new Date().toISOString() })
      .eq('conversation_id', conversationId)
      .neq('sender_id', currentUserId)
      .is('read_at', null);
  },

  // ─── 5. In-App Notifications ───────────────────────────────

  async getNotifications(userId: string): Promise<TcNotification[]> {
    const { data, error } = await supabase
      .from('tc_notifications')
      .select('*')
      .eq('recipient_id', userId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) throw formatTcError(error, 'Failed to load notifications.');
    return (data || []) as TcNotification[];
  },

  async markNotificationRead(id: string): Promise<void> {
    const { error } = await supabase
      .from('tc_notifications')
      .update({ is_read: true })
      .eq('id', id);
    if (error) throw formatTcError(error, 'Failed to update notification.');
  },

  async markAllNotificationsRead(userId: string): Promise<void> {
    const { error } = await supabase
      .from('tc_notifications')
      .update({ is_read: true })
      .eq('recipient_id', userId)
      .eq('is_read', false);
    if (error) throw formatTcError(error, 'Failed to mark notifications as read.');
  },
};
