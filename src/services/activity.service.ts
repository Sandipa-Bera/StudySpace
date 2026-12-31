import { supabase } from '../lib/supabase';
import type { ActivityLog } from '../types';

const ACTIVITY_CACHE_PREFIX = 'studyspace_activity_v1_';
const ACTIVITY_TTL_MS = 30_000;
const activityFreshAt = new Map<string, number>();
const activityInFlight = new Map<string, Promise<ActivityLog[]>>();

function readActivityLocal(userId: string): ActivityLog[] {
  try {
    const raw = localStorage.getItem(`${ACTIVITY_CACHE_PREFIX}${userId}`);
    return raw ? (JSON.parse(raw) as ActivityLog[]) : [];
  } catch {
    return [];
  }
}

function writeActivityLocal(userId: string, rows: ActivityLog[]): void {
  try {
    localStorage.setItem(`${ACTIVITY_CACHE_PREFIX}${userId}`, JSON.stringify(rows.slice(0, 50)));
  } catch {
    // ignore quota errors
  }
}

export function getCachedUserActivity(userId: string): ActivityLog[] {
  return readActivityLocal(userId);
}

export async function logActivity(
  userId: string,
  actionType: string,
  entityType: string,
  entityId: string | null = null,
  metadata: Record<string, unknown> | null = null
): Promise<ActivityLog | null> {
  activityFreshAt.delete(userId);
  try {
    const { data, error } = await supabase
      .from('activity_log')
      .insert({
        user_id: userId,
        action_type: actionType,
        entity_type: entityType,
        entity_id: entityId,
        metadata,
      })
      .select()
      .single();

    if (error) {
      console.warn('Could not log activity:', error);
      return null;
    }
    return data as ActivityLog;
  } catch (err) {
    console.warn('Could not log activity:', err);
    return null;
  }
}

export async function getUserActivity(userId: string, limit = 50, force = false): Promise<ActivityLog[]> {
  const local = readActivityLocal(userId);
  const freshUntil = (activityFreshAt.get(userId) || 0) + ACTIVITY_TTL_MS;
  if (!force && local.length > 0 && Date.now() < freshUntil) {
    return local.slice(0, limit);
  }

  const cacheKey = `${userId}:${limit}`;
  const existing = activityInFlight.get(cacheKey);
  if (existing) return existing;

  const req = (async () => {
    try {
      const { data, error } = await supabase
        .from('activity_log')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) {
        console.warn('Failed to load activity log:', error);
        return local.slice(0, limit);
      }
      const rows = (data || []) as ActivityLog[];
      activityFreshAt.set(userId, Date.now());
      writeActivityLocal(userId, rows);
      return rows;
    } catch {
      return local.slice(0, limit);
    }
  })().finally(() => {
    activityInFlight.delete(cacheKey);
  });

  activityInFlight.set(cacheKey, req);
  return req;
}

export async function getActivityByEntity(
  userId: string,
  entityType: string,
  entityId: string,
  limit = 20
): Promise<ActivityLog[]> {
  try {
    const { data, error } = await supabase
      .from('activity_log')
      .select('*')
      .eq('user_id', userId)
      .eq('entity_type', entityType)
      .eq('entity_id', entityId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) return [];
    return (data || []) as ActivityLog[];
  } catch {
    return [];
  }
}
