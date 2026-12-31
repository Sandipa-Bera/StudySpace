import { supabase } from '../lib/supabase';
import type {
  TcAssignmentStatus,
  TcConnection,
  TcConversation,
  TcMessage,
  TcNotification,
  TcNotificationPreferences,
  TcTask,
  TcTaskAssignment,
  TcTaskForm,
  TcTaskKind,
  TcTaskShare,
  TcTaskVisibility,
  TcUserProfile,
} from '../types';

function formatTcError(err: unknown, fallback: string): Error {
  const e = err as { code?: string; message?: string; details?: string; hint?: string };
  const msg = e?.message || '';
  if (e?.code === '42P01' || e?.code === 'PGRST205') {
    return new Error(
      'Task Connect database tables are not set up yet. Please run the Task Connect SQL migration in your Supabase SQL Editor.'
    );
  }
  if (e?.code === '23505') {
    return new Error('A request or connection already exists with this user.');
  }
  if (e?.code === '42501' || msg.toLowerCase().includes('row-level security')) {
    return new Error(
      `Database permission blocked this action (${msg || 'RLS policy'}). Please run supabase/task_connect_task_assignment_fix.sql in your Supabase SQL Editor and confirm both users are connected.`
    );
  }
  if (msg.includes('has no field "task_title"') || msg.includes('has no field "task_description"')) {
    return new Error(
      'Database trigger expects snapshot columns on tc_task_assignments. Run supabase/task_connect_task_assignment_fix.sql in your Supabase SQL Editor to add them.'
    );
  }
  return new Error(msg || e?.details || fallback);
}

const PROFILE_CACHE_TTL_MS = 5 * 60_000;
const profileCache = new Map<string, { profile: TcUserProfile; fetchedAt: number }>();
const profileInFlight = new Map<string, Promise<TcUserProfile | undefined>>();

const UNREAD_COUNT_TTL_MS = 2_000;
const unreadCountCache = new Map<string, { count: number; fetchedAt: number }>();
const unreadCountInFlight = new Map<string, Promise<number>>();

async function fetchProfilesMap(userIds: string[]): Promise<Map<string, TcUserProfile>> {
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  const map = new Map<string, TcUserProfile>();
  if (unique.length === 0) return map;

  const now = Date.now();
  const missingIds: string[] = [];
  const pendingPromises: Promise<void>[] = [];

  for (const id of unique) {
    const cached = profileCache.get(id);
    if (cached && now - cached.fetchedAt < PROFILE_CACHE_TTL_MS) {
      map.set(id, cached.profile);
      continue;
    }
    const existingReq = profileInFlight.get(id);
    if (existingReq) {
      pendingPromises.push(
        existingReq.then((prof) => {
          if (prof) map.set(id, prof);
        })
      );
    } else {
      missingIds.push(id);
    }
  }

  if (missingIds.length > 0) {
    const batchPromise = (async () => {
      const resolved = new Map<string, TcUserProfile>();
      const { data, error } = await supabase.rpc('tc_get_related_profiles', {
        target_ids: missingIds,
      });
      if (!error && Array.isArray(data)) {
        const ts = Date.now();
        for (const row of data as TcUserProfile[]) {
          profileCache.set(row.id, { profile: row, fetchedAt: ts });
          resolved.set(row.id, row);
        }
      }
      return resolved;
    })();

    for (const id of missingIds) {
      const itemPromise = batchPromise
        .then((resolved) => resolved.get(id))
        .finally(() => {
          profileInFlight.delete(id);
        });
      profileInFlight.set(id, itemPromise);
      pendingPromises.push(
        itemPromise.then((prof) => {
          if (prof) map.set(id, prof);
        })
      );
    }
  }

  if (pendingPromises.length > 0) {
    await Promise.all(pendingPromises);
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

  // ─── 2. Personal Tasks & Selective Sharing ─────────────────

  async getTasks(userId: string): Promise<{
    ownTasks: TcTask[];
    sharedPersonalByMe: TcTask[];
    friendSharedTasks: TcTask[];
  }> {
    const [tasksRes, sharesRes, asgRes, sharedRpcRes] = await Promise.all([
      supabase.from('tc_tasks').select('*').order('created_at', { ascending: false }),
      supabase.from('tc_task_shares').select('*'),
      supabase
        .from('tc_task_assignments')
        .select('task_id, assigned_by')
        .eq('assigned_by', userId),
      supabase.rpc('tc_get_shared_with_me_tasks'),
    ]);

    if (tasksRes.error) throw formatTcError(tasksRes.error, 'Failed to load tasks.');
    const baseRows = (tasksRes.data || []) as TcTask[];
    const sharedRpcRows =
      !sharedRpcRes.error && Array.isArray(sharedRpcRes.data)
        ? (sharedRpcRes.data as TcTask[])
        : [];

    const mergedById = new Map<string, TcTask>();
    for (const t of baseRows) {
      mergedById.set(t.id, t);
    }
    for (const st of sharedRpcRows) {
      if (!mergedById.has(st.id)) {
        mergedById.set(st.id, st);
      }
    }
    const rows = Array.from(mergedById.values());

    const shareTableAvailable = !sharesRes.error;
    const shareRows = (shareTableAvailable ? sharesRes.data || [] : []) as TcTaskShare[];
    const assignedTaskIdsByMe = new Set(
      ((asgRes.data || []) as { task_id: string }[]).map((a) => a.task_id)
    );
    const sharedRpcIds = new Set(sharedRpcRows.map((t) => t.id));

    const profileIds = [
      ...rows.map((t) => t.owner_id),
      ...shareRows.map((s) => s.shared_with_id),
    ];
    const profiles = await fetchProfilesMap(profileIds);

    const sharesByTask = new Map<string, TcTaskShare[]>();
    const sharedWithMeTaskIds = new Set<string>();
    for (const s of shareRows) {
      if (s.shared_with_id === userId) {
        sharedWithMeTaskIds.add(s.task_id);
      }
      const list = sharesByTask.get(s.task_id) || [];
      list.push({
        ...s,
        recipient: profiles.get(s.shared_with_id) || {
          id: s.shared_with_id,
          display_name: 'Connected Friend',
          email: '',
        },
      });
      sharesByTask.set(s.task_id, list);
    }

    const enriched = rows.map((t) => ({
      ...t,
      owner_profile: profiles.get(t.owner_id),
      shares: sharesByTask.get(t.id) || [],
    }));

    const isAssignedOrigin = (t: TcTask): boolean => {
      if (t.task_kind === 'assigned') return true;
      // Defensive fallback if SQL migration hasn't backfilled legacy rows yet
      return (
        !t.task_kind &&
        t.owner_id === userId &&
        t.visibility === 'private' &&
        assignedTaskIdsByMe.has(t.id)
      );
    };

    const ownTasks = enriched.filter(
      (t) => t.owner_id === userId && !isAssignedOrigin(t)
    );

    const sharedPersonalByMe = ownTasks.filter(
      (t) => (t.shares && t.shares.length > 0) || (!shareTableAvailable && t.visibility === 'shared')
    );

    const friendSharedTasks = enriched.filter((t) => {
      if (t.owner_id === userId || t.task_kind === 'assigned') return false;
      if (sharedRpcIds.has(t.id) || sharedWithMeTaskIds.has(t.id)) return true;
      // Fallback if share table isn't migrated yet, or legacy visibility='shared' row authorized by RLS
      return t.visibility === 'shared' && (!shareTableAvailable || (t.shares || []).length === 0);
    });

    return {
      ownTasks,
      sharedPersonalByMe,
      friendSharedTasks,
    };
  },

  async createTask(
    userId: string,
    form: TcTaskForm,
    taskKind: TcTaskKind = 'personal'
  ): Promise<TcTask> {
    const shareIds = Array.from(
      new Set((form.shared_with_ids || []).filter((id) => id && id !== userId))
    );
    const effectiveVisibility: TcTaskVisibility =
      taskKind === 'personal' && (form.visibility === 'shared' || shareIds.length > 0)
        ? 'shared'
        : 'private';
    const cleanTitle = form.title.trim();
    const cleanDesc = form.description.trim();
    const cleanDue = form.due_date || null;

    if (taskKind === 'personal') {
      const rpcRes = await supabase.rpc('tc_create_personal_task', {
        p_title: cleanTitle,
        p_description: cleanDesc,
        p_visibility: effectiveVisibility,
        p_due_date: cleanDue,
        p_shared_with_ids: shareIds,
      });

      if (!rpcRes.error && Array.isArray(rpcRes.data) && rpcRes.data[0]) {
        return rpcRes.data[0] as TcTask;
      }

      const rpcErrCode = (rpcRes.error as { code?: string } | null)?.code;
      const rpcErrMsg = rpcRes.error?.message || '';
      const rpcMissing =
        rpcErrCode === '42883' ||
        rpcErrCode === 'PGRST202' ||
        rpcErrMsg.includes('Could not find the function') ||
        rpcErrMsg.includes('does not exist');

      if (rpcRes.error && !rpcMissing) {
        throw formatTcError(rpcRes.error, 'Failed to create task.');
      }
    }

    const basePayload = {
      owner_id: userId,
      title: cleanTitle,
      description: cleanDesc,
      visibility: effectiveVisibility,
      due_date: cleanDue,
    };

    let res = await supabase
      .from('tc_tasks')
      .insert({ ...basePayload, task_kind: taskKind })
      .select()
      .single();

    // Fallback cleanly if task_kind column has not been migrated yet
    if (res.error && (res.error.code === '42703' || res.error.code === 'PGRST204')) {
      res = await supabase.from('tc_tasks').insert(basePayload).select().single();
    }

    if (res.error) throw formatTcError(res.error, 'Failed to create task.');
    const created = res.data as TcTask;

    if (taskKind === 'personal' && shareIds.length > 0) {
      await this.setTaskShares(created.id, userId, shareIds);
    }

    return created;
  },

  async updateTask(
    taskId: string,
    updates: Partial<
      Pick<TcTask, 'title' | 'description' | 'visibility' | 'due_date' | 'is_completed' | 'completed_at'>
    >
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
    const updatedTask = data as TcTask;

    // Best-effort snapshot sync to assignments if title/description/due_date changed
    if (
      updates.title !== undefined ||
      updates.description !== undefined ||
      updates.due_date !== undefined
    ) {
      const snapPayload: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };
      if (updates.title !== undefined) snapPayload.task_title = updatedTask.title;
      if (updates.description !== undefined) snapPayload.task_description = updatedTask.description;
      if (updates.due_date !== undefined) snapPayload.due_date = updatedTask.due_date;

      try {
        await supabase
          .from('tc_task_assignments')
          .update(snapPayload)
          .eq('task_id', taskId);
      } catch {
        // Snapshot columns may not exist yet before SQL migration
      }
    }

    return updatedTask;
  },

  async setTaskShares(
    taskId: string,
    ownerId: string,
    recipientIds: string[]
  ): Promise<void> {
    const targetIds = Array.from(
      new Set(recipientIds.filter((id) => Boolean(id) && id !== ownerId))
    );

    const rpcRes = await supabase.rpc('tc_set_task_shares', {
      p_task_id: taskId,
      p_recipient_ids: targetIds,
    });

    if (!rpcRes.error) {
      return;
    }

    const rpcErrCode = (rpcRes.error as { code?: string } | null)?.code;
    const rpcErrMsg = rpcRes.error?.message || '';
    const rpcMissing =
      rpcErrCode === '42883' ||
      rpcErrCode === 'PGRST202' ||
      rpcErrMsg.includes('Could not find the function') ||
      rpcErrMsg.includes('does not exist');

    if (!rpcMissing) {
      throw formatTcError(rpcRes.error, 'Failed to update task sharing.');
    }

    const { data: existingRows, error: fetchErr } = await supabase
      .from('tc_task_shares')
      .select('id, shared_with_id')
      .eq('task_id', taskId)
      .eq('owner_id', ownerId);

    if (fetchErr) {
      throw formatTcError(
        fetchErr,
        'Selective sharing requires running supabase/task_connect_task_assignment_fix.sql.'
      );
    }

    const existing = (existingRows || []) as { id: string; shared_with_id: string }[];
    const existingSet = new Set(existing.map((r) => r.shared_with_id));
    const targetSet = new Set(targetIds);

    const toAdd = targetIds.filter((id) => !existingSet.has(id));
    const toRemoveIds = existing
      .filter((r) => !targetSet.has(r.shared_with_id))
      .map((r) => r.id);

    if (toRemoveIds.length > 0) {
      const { error: delErr } = await supabase
        .from('tc_task_shares')
        .delete()
        .in('id', toRemoveIds);
      if (delErr) throw formatTcError(delErr, 'Failed to revoke sharing.');
    }

    if (toAdd.length > 0) {
      const { error: insErr } = await supabase
        .from('tc_task_shares')
        .insert(
          toAdd.map((sharedWithId) => ({
            task_id: taskId,
            owner_id: ownerId,
            shared_with_id: sharedWithId,
          }))
        );
      if (insErr) throw formatTcError(insErr, 'Failed to share task with selected connections.');
    }

    await this.updateTask(taskId, {
      visibility: targetIds.length > 0 ? 'shared' : 'private',
    });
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
    interface RpcAssignmentRow {
      id: string;
      task_id: string;
      assigned_by: string;
      assigned_to: string;
      status: TcAssignmentStatus;
      due_date: string | null;
      assigned_at: string;
      completed_at: string | null;
      updated_at: string;
      task_title: string | null;
      task_description: string | null;
      task_due_date: string | null;
      task_is_completed: boolean | null;
      task_completed_at: string | null;
      task_created_at: string | null;
      task_updated_at: string | null;
      task_owner_id: string | null;
    }

    const rpcRes = await supabase.rpc('tc_get_my_assignments');
    let rows: TcTaskAssignment[] = [];

    if (!rpcRes.error && Array.isArray(rpcRes.data)) {
      rows = (rpcRes.data as RpcAssignmentRow[]).map((r) => ({
        id: r.id,
        task_id: r.task_id,
        assigned_by: r.assigned_by,
        assigned_to: r.assigned_to,
        status: r.status,
        due_date: r.due_date,
        assigned_at: r.assigned_at,
        completed_at: r.completed_at,
        updated_at: r.updated_at,
        task_title: r.task_title,
        task_description: r.task_description,
        task: {
          id: r.task_id,
          owner_id: r.task_owner_id || r.assigned_by,
          task_kind: 'assigned',
          title: r.task_title || 'Assigned Task',
          description: r.task_description || '',
          visibility: 'private',
          is_completed: Boolean(r.task_is_completed ?? r.status === 'completed'),
          due_date: r.task_due_date ?? r.due_date,
          completed_at: r.task_completed_at ?? r.completed_at,
          created_at: r.task_created_at || r.assigned_at,
          updated_at: r.task_updated_at || r.updated_at,
        },
      }));
    } else {
      const { data, error } = await supabase
        .from('tc_task_assignments')
        .select('*, task:tc_tasks(*)')
        .or(`assigned_by.eq.${userId},assigned_to.eq.${userId}`)
        .order('assigned_at', { ascending: false });

      if (error) throw formatTcError(error, 'Failed to load task assignments.');
      rows = (data || []) as TcTaskAssignment[];

      // Secondary lookup in case relation embed returned null for any assignment
      const missingTaskIds = Array.from(
        new Set(rows.filter((a) => !a.task && a.task_id).map((a) => a.task_id))
      );

      if (missingTaskIds.length > 0) {
        const directRes = await supabase
          .from('tc_tasks')
          .select('*')
          .in('id', missingTaskIds);

        const taskMap = new Map<string, TcTask>();
        if (!directRes.error && Array.isArray(directRes.data)) {
          for (const t of directRes.data as TcTask[]) {
            taskMap.set(t.id, t);
          }
        }

        rows = rows.map((a) => {
          if (a.task) return a;
          const directTask = taskMap.get(a.task_id);
          if (directTask) return { ...a, task: directTask };
          if (a.task_title || a.task_description) {
            return {
              ...a,
              task: {
                id: a.task_id,
                owner_id: a.assigned_by,
                task_kind: 'assigned',
                title: a.task_title || 'Assigned Task',
                description: a.task_description || '',
                visibility: 'private',
                is_completed: a.status === 'completed',
                due_date: a.due_date,
                completed_at: a.completed_at,
                created_at: a.assigned_at,
                updated_at: a.updated_at,
              },
            };
          }
          return a;
        });
      }
    }

    const userIds = rows.flatMap((a) => [a.assigned_by, a.assigned_to]);
    const profiles = await fetchProfilesMap(userIds);

    const enriched = rows.map((a) => ({
      ...a,
      assigner: profiles.get(a.assigned_by),
      assignee: profiles.get(a.assigned_to),
      task: a.task
        ? { ...a.task, owner_profile: profiles.get(a.task.owner_id || a.assigned_by) }
        : undefined,
    }));

    return {
      assignedToMe: enriched.filter((a) => a.assigned_to === userId),
      assignedByMe: enriched.filter((a) => a.assigned_by === userId),
    };
  },

  async createAndAssignTask(params: {
    assignedBy: string;
    assignedTo: string;
    title: string;
    description: string;
    dueDate?: string | null;
  }): Promise<TcTaskAssignment> {
    if (!params.assignedBy || !params.assignedTo) {
      throw new Error('Please choose a valid connected user to assign this task to.');
    }
    if (params.assignedBy === params.assignedTo) {
      throw new Error('You cannot assign a task to yourself.');
    }

    const cleanTitle = params.title.trim();
    const cleanDesc = params.description.trim();
    if (!cleanTitle) {
      throw new Error('Task title is required.');
    }

    interface RpcCreatedAssignmentRow {
      assignment_id: string;
      task_id: string;
      assigned_by: string;
      assigned_to: string;
      status: TcAssignmentStatus;
      due_date: string | null;
      assigned_at: string;
      updated_at: string;
      task_title: string;
      task_description: string;
    }

    const rpcRes = await supabase.rpc('tc_create_and_assign_task', {
      p_assigned_to: params.assignedTo,
      p_title: cleanTitle,
      p_description: cleanDesc,
      p_due_date: params.dueDate || null,
    });

    if (!rpcRes.error && Array.isArray(rpcRes.data) && rpcRes.data[0]) {
      const r = rpcRes.data[0] as RpcCreatedAssignmentRow;
      return {
        id: r.assignment_id,
        task_id: r.task_id,
        assigned_by: r.assigned_by,
        assigned_to: r.assigned_to,
        status: r.status,
        due_date: r.due_date,
        assigned_at: r.assigned_at,
        completed_at: null,
        updated_at: r.updated_at,
        task_title: r.task_title,
        task_description: r.task_description,
        task: {
          id: r.task_id,
          owner_id: r.assigned_by,
          task_kind: 'assigned',
          title: r.task_title,
          description: r.task_description,
          visibility: 'private',
          is_completed: false,
          due_date: r.due_date,
          completed_at: null,
          created_at: r.assigned_at,
          updated_at: r.updated_at,
        },
      };
    }

    const rpcErrCode = (rpcRes.error as { code?: string } | null)?.code;
    const rpcErrMsg = rpcRes.error?.message || '';
    const rpcMissing =
      rpcErrCode === '42883' ||
      rpcErrCode === 'PGRST202' ||
      rpcErrMsg.includes('Could not find the function') ||
      rpcErrMsg.includes('does not exist');

    if (rpcRes.error && !rpcMissing) {
      throw formatTcError(rpcRes.error, 'Failed to assign task.');
    }

    const createdTask = await this.createTask(
      params.assignedBy,
      {
        title: cleanTitle,
        description: cleanDesc,
        visibility: 'private',
        due_date: params.dueDate || '',
      },
      'assigned'
    );

    try {
      const assignment = await this.assignTask({
        taskId: createdTask.id,
        assignedBy: params.assignedBy,
        assignedTo: params.assignedTo,
        dueDate: params.dueDate || null,
        taskTitle: cleanTitle,
        taskDescription: cleanDesc,
      });
      return {
        ...assignment,
        task: assignment.task || createdTask,
      };
    } catch (err) {
      // Clean up orphan assigned task if assignment insert failed validation
      await supabase.from('tc_tasks').delete().eq('id', createdTask.id);
      throw err;
    }
  },

  async assignTask(params: {
    taskId: string;
    assignedBy: string;
    assignedTo: string;
    dueDate?: string | null;
    taskTitle?: string;
    taskDescription?: string;
  }): Promise<TcTaskAssignment> {
    const baseInsert = {
      task_id: params.taskId,
      assigned_by: params.assignedBy,
      assigned_to: params.assignedTo,
      status: 'pending_acceptance' as TcAssignmentStatus,
      due_date: params.dueDate || null,
    };

    const withSnapshot =
      params.taskTitle !== undefined || params.taskDescription !== undefined
        ? {
            ...baseInsert,
            task_title: params.taskTitle ?? null,
            task_description: params.taskDescription ?? null,
          }
        : baseInsert;

    let res = await supabase
      .from('tc_task_assignments')
      .insert(withSnapshot)
      .select('*')
      .single();

    const errMsg = res.error?.message || '';
    const isMissingSnapColumn =
      res.error &&
      (res.error.code === '42703' ||
        res.error.code === 'PGRST204' ||
        errMsg.includes('task_title') ||
        errMsg.includes('task_description'));

    // Fallback cleanly if snapshot columns haven't been migrated yet
    if (isMissingSnapColumn) {
      res = await supabase
        .from('tc_task_assignments')
        .insert(baseInsert)
        .select('*')
        .single();
    }

    if (res.error) throw formatTcError(res.error, 'Failed to assign task.');
    return res.data as TcTaskAssignment;
  },

  async updateAssignmentStatus(
    assignmentId: string,
    status: TcAssignmentStatus
  ): Promise<TcTaskAssignment> {
    const payload: Record<string, unknown> = {
      status,
      updated_at: new Date().toISOString(),
    };
    if (status === 'completed') {
      payload.completed_at = new Date().toISOString();
    } else if (status === 'accepted' || status === 'in_progress') {
      payload.completed_at = null;
    }

    const { data, error } = await supabase
      .from('tc_task_assignments')
      .update(payload)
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

  async getMessages(conversationId: string, sinceIso?: string): Promise<TcMessage[]> {
    let query = supabase
      .from('tc_messages')
      .select('*')
      .eq('conversation_id', conversationId);

    if (sinceIso) {
      query = query.gte('created_at', sinceIso);
    }

    const { data, error } = await query.order('created_at', { ascending: true });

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
    const { error } = await supabase
      .from('tc_messages')
      .update({ read_at: new Date().toISOString() })
      .eq('conversation_id', conversationId)
      .neq('sender_id', currentUserId)
      .is('read_at', null);
    if (error) {
      throw formatTcError(error, 'Failed to update read status.');
    }
  },

  async verifyConversationAccess(
    conversationId: string,
    userId: string
  ): Promise<{
    authorized: boolean;
    conversation: TcConversation | null;
    reason?: 'not_found' | 'not_connected' | 'unauthorized';
  }> {
    const { data: conv, error } = await supabase
      .from('tc_conversations')
      .select('*')
      .eq('id', conversationId)
      .maybeSingle();

    if (error || !conv) {
      return { authorized: false, conversation: null, reason: 'not_found' };
    }

    const row = conv as TcConversation;
    if (row.participant_a !== userId && row.participant_b !== userId) {
      return { authorized: false, conversation: null, reason: 'unauthorized' };
    }

    const peerId = row.participant_a === userId ? row.participant_b : row.participant_a;
    const { data: conn } = await supabase
      .from('tc_connections')
      .select('id, status')
      .eq('status', 'accepted')
      .or(
        `and(requester_id.eq.${userId},receiver_id.eq.${peerId}),and(requester_id.eq.${peerId},receiver_id.eq.${userId})`
      )
      .limit(1)
      .maybeSingle();

    if (!conn) {
      return { authorized: false, conversation: null, reason: 'not_connected' };
    }

    const profiles = await fetchProfilesMap([peerId]);
    return {
      authorized: true,
      conversation: {
        ...row,
        peer: profiles.get(peerId) || { id: peerId, display_name: 'Friend', email: '' },
      },
    };
  },

  async getTotalUnreadMessagesCount(userId: string): Promise<number> {
    const cached = unreadCountCache.get(userId);
    if (cached && Date.now() - cached.fetchedAt < UNREAD_COUNT_TTL_MS) {
      return cached.count;
    }
    const existing = unreadCountInFlight.get(userId);
    if (existing) return existing;

    const req = (async () => {
      const { data: convs, error: convErr } = await supabase
        .from('tc_conversations')
        .select('id')
        .or(`participant_a.eq.${userId},participant_b.eq.${userId}`);

      if (convErr || !convs || convs.length === 0) {
        unreadCountCache.set(userId, { count: 0, fetchedAt: Date.now() });
        return 0;
      }

      const { count, error } = await supabase
        .from('tc_messages')
        .select('id', { count: 'exact', head: true })
        .in(
          'conversation_id',
          (convs as { id: string }[]).map((c) => c.id)
        )
        .neq('sender_id', userId)
        .is('read_at', null);

      const finalCount = error ? 0 : count || 0;
      unreadCountCache.set(userId, { count: finalCount, fetchedAt: Date.now() });
      return finalCount;
    })().finally(() => {
      unreadCountInFlight.delete(userId);
    });

    unreadCountInFlight.set(userId, req);
    return req;
  },

  // ─── 5. In-App Notifications & Preferences ─────────────────

  async getNotificationPreferences(userId: string): Promise<TcNotificationPreferences> {
    const { data, error } = await supabase
      .from('tc_notification_preferences')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (error || !data) {
      return {
        user_id: userId,
        push_enabled: true,
        show_message_preview: true,
      };
    }

    return data as TcNotificationPreferences;
  },

  async updateNotificationPreferences(
    userId: string,
    updates: Partial<Pick<TcNotificationPreferences, 'push_enabled' | 'show_message_preview'>>
  ): Promise<TcNotificationPreferences> {
    const payload = {
      user_id: userId,
      ...updates,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await supabase
      .from('tc_notification_preferences')
      .upsert(payload, { onConflict: 'user_id' })
      .select()
      .single();

    if (error) throw formatTcError(error, 'Failed to save notification settings.');
    return data as TcNotificationPreferences;
  },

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
