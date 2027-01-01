import { supabase } from '../lib/supabase';
import type {
  ConsistencyDailyLog,
  ConsistencyGoal,
  ConsistencyStatus,
} from '../types';

const GOALS_CACHE_PREFIX = 'studyspace_consistency_goals_v1_';
const LOGS_CACHE_PREFIX = 'studyspace_consistency_logs_v1_';
const MEMORY_TTL_MS = 30_000;

const freshAt = new Map<string, number>();
const inFlight = new Map<
  string,
  Promise<{ goals: ConsistencyGoal[]; logs: ConsistencyDailyLog[]; setupWarning: string }>
>();

function readJson<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as T[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeJson<T>(key: string, rows: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(rows));
  } catch {
    // Ignore storage quota errors
  }
}

function isMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  const msg = (e.message || '').toLowerCase();
  return e.code === '42P01' || e.code === 'PGRST205' || msg.includes('schema cache');
}

function makeLocalId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export const consistencyService = {
  getCachedData(userId: string): {
    goals: ConsistencyGoal[];
    logs: ConsistencyDailyLog[];
  } {
    return {
      goals: readJson<ConsistencyGoal>(`${GOALS_CACHE_PREFIX}${userId}`),
      logs: readJson<ConsistencyDailyLog>(`${LOGS_CACHE_PREFIX}${userId}`),
    };
  },

  async getAllData(
    userId: string,
    force = false
  ): Promise<{
    goals: ConsistencyGoal[];
    logs: ConsistencyDailyLog[];
    setupWarning: string;
  }> {
    const cached = this.getCachedData(userId);
    if (
      !force &&
      (cached.goals.length > 0 || cached.logs.length > 0) &&
      Date.now() < (freshAt.get(userId) || 0) + MEMORY_TTL_MS
    ) {
      return { ...cached, setupWarning: '' };
    }

    const existing = inFlight.get(userId);
    if (existing) return existing;

    const req = (async () => {
      try {
        const [goalsRes, logsRes] = await Promise.all([
          supabase
            .from('consistency_goals')
            .select('id, user_id, name, target_year, target_month, created_at, updated_at')
            .eq('user_id', userId)
            .order('target_year', { ascending: false })
            .order('target_month', { ascending: true })
            .order('created_at', { ascending: true }),
          supabase
            .from('consistency_daily_logs')
            .select('id, goal_id, user_id, entry_date, status, created_at, updated_at')
            .eq('user_id', userId)
            .order('entry_date', { ascending: true }),
        ]);

        if (goalsRes.error || logsRes.error) {
          const err = goalsRes.error || logsRes.error;
          if (isMissingTableError(err)) {
            return {
              ...cached,
              setupWarning:
                'Database tables for Consistency Tracker are not created yet. Run supabase/consistency_tracker_migration.sql in your Supabase SQL Editor to sync across devices.',
            };
          }
          console.warn('[consistencyService] load warning:', err?.message);
          return { ...cached, setupWarning: '' };
        }

        const goals = (goalsRes.data || []) as ConsistencyGoal[];
        const logs = (logsRes.data || []) as ConsistencyDailyLog[];

        freshAt.set(userId, Date.now());
        writeJson(`${GOALS_CACHE_PREFIX}${userId}`, goals);
        writeJson(`${LOGS_CACHE_PREFIX}${userId}`, logs);

        return { goals, logs, setupWarning: '' };
      } catch {
        return { ...cached, setupWarning: '' };
      }
    })().finally(() => {
      inFlight.delete(userId);
    });

    inFlight.set(userId, req);
    return req;
  },

  async createGoal(
    userId: string,
    name: string,
    targetYear: number,
    targetMonth: number
  ): Promise<{ goal: ConsistencyGoal; warning?: string }> {
    const cleanName = name.trim();
    if (!cleanName) throw new Error('Goal/Habit name is required.');

    freshAt.delete(userId);
    const now = new Date().toISOString();
    const localId = makeLocalId('cg');

    const optimistic: ConsistencyGoal = {
      id: localId,
      user_id: userId,
      name: cleanName,
      target_year: targetYear,
      target_month: targetMonth,
      created_at: now,
      updated_at: now,
    };

    const existing = readJson<ConsistencyGoal>(`${GOALS_CACHE_PREFIX}${userId}`);
    writeJson(`${GOALS_CACHE_PREFIX}${userId}`, [...existing, optimistic]);

    try {
      const { data, error } = await supabase
        .from('consistency_goals')
        .insert({
          id: localId,
          user_id: userId,
          name: cleanName,
          target_year: targetYear,
          target_month: targetMonth,
        })
        .select('id, user_id, name, target_year, target_month, created_at, updated_at')
        .single();

      if (!error && data) {
        const saved = data as ConsistencyGoal;
        const latest = readJson<ConsistencyGoal>(`${GOALS_CACHE_PREFIX}${userId}`);
        writeJson(
          `${GOALS_CACHE_PREFIX}${userId}`,
          latest.map((g) => (g.id === localId ? saved : g))
        );
        return { goal: saved };
      }

      if (error && isMissingTableError(error)) {
        return {
          goal: optimistic,
          warning:
            'Saved locally. Run supabase/consistency_tracker_migration.sql in Supabase SQL Editor to persist across devices.',
        };
      }
      if (error) {
        return { goal: optimistic, warning: error.message };
      }
    } catch {
      // Offline local fallback already written
    }

    return { goal: optimistic };
  },

  async renameGoal(userId: string, goalId: string, newName: string): Promise<ConsistencyGoal> {
    const cleanName = newName.trim();
    if (!cleanName) throw new Error('Goal name cannot be empty.');
    freshAt.delete(userId);

    const existing = readJson<ConsistencyGoal>(`${GOALS_CACHE_PREFIX}${userId}`);
    const now = new Date().toISOString();
    const updatedList = existing.map((g) =>
      g.id === goalId ? { ...g, name: cleanName, updated_at: now } : g
    );
    writeJson(`${GOALS_CACHE_PREFIX}${userId}`, updatedList);

    const localTarget = updatedList.find((g) => g.id === goalId);

    try {
      const { data, error } = await supabase
        .from('consistency_goals')
        .update({ name: cleanName })
        .eq('id', goalId)
        .eq('user_id', userId)
        .select('id, user_id, name, target_year, target_month, created_at, updated_at')
        .single();

      if (!error && data) return data as ConsistencyGoal;
    } catch {
      // ignore offline
    }

    if (!localTarget) throw new Error('Consistency goal not found.');
    return localTarget;
  },

  async deleteGoal(userId: string, goalId: string): Promise<void> {
    freshAt.delete(userId);

    const nextGoals = readJson<ConsistencyGoal>(`${GOALS_CACHE_PREFIX}${userId}`).filter(
      (g) => g.id !== goalId
    );
    const nextLogs = readJson<ConsistencyDailyLog>(`${LOGS_CACHE_PREFIX}${userId}`).filter(
      (l) => l.goal_id !== goalId
    );
    writeJson(`${GOALS_CACHE_PREFIX}${userId}`, nextGoals);
    writeJson(`${LOGS_CACHE_PREFIX}${userId}`, nextLogs);

    try {
      await supabase
        .from('consistency_goals')
        .delete()
        .eq('id', goalId)
        .eq('user_id', userId);
    } catch {
      // ignore offline
    }
  },

  async setDayStatus(
    userId: string,
    goalId: string,
    entryDate: string,
    status: ConsistencyStatus | null
  ): Promise<{ log: ConsistencyDailyLog | null; warning?: string }> {
    freshAt.delete(userId);
    const existingLogs = readJson<ConsistencyDailyLog>(`${LOGS_CACHE_PREFIX}${userId}`);

    if (status === null) {
      const nextLogs = existingLogs.filter(
        (l) => !(l.goal_id === goalId && l.entry_date === entryDate)
      );
      writeJson(`${LOGS_CACHE_PREFIX}${userId}`, nextLogs);

      try {
        await supabase
          .from('consistency_daily_logs')
          .delete()
          .eq('goal_id', goalId)
          .eq('user_id', userId)
          .eq('entry_date', entryDate);
      } catch {
        // local clear persisted
      }
      return { log: null };
    }

    const now = new Date().toISOString();
    const prevIdx = existingLogs.findIndex(
      (l) => l.goal_id === goalId && l.entry_date === entryDate
    );

    const optimistic: ConsistencyDailyLog = {
      id: prevIdx >= 0 ? existingLogs[prevIdx].id : makeLocalId('cl'),
      goal_id: goalId,
      user_id: userId,
      entry_date: entryDate,
      status,
      created_at: prevIdx >= 0 ? existingLogs[prevIdx].created_at : now,
      updated_at: now,
    };

    const nextLogs =
      prevIdx >= 0
        ? existingLogs.map((l, i) => (i === prevIdx ? optimistic : l))
        : [...existingLogs, optimistic].sort((a, b) =>
            a.entry_date.localeCompare(b.entry_date)
          );
    writeJson(`${LOGS_CACHE_PREFIX}${userId}`, nextLogs);

    try {
      const { data, error } = await supabase
        .from('consistency_daily_logs')
        .upsert(
          {
            goal_id: goalId,
            user_id: userId,
            entry_date: entryDate,
            status,
          },
          { onConflict: 'goal_id,entry_date' }
        )
        .select('id, goal_id, user_id, entry_date, status, created_at, updated_at')
        .single();

      if (!error && data) {
        const saved = data as ConsistencyDailyLog;
        const refreshed = readJson<ConsistencyDailyLog>(`${LOGS_CACHE_PREFIX}${userId}`).map((l) =>
          l.goal_id === goalId && l.entry_date === entryDate ? saved : l
        );
        writeJson(`${LOGS_CACHE_PREFIX}${userId}`, refreshed);
        return { log: saved };
      }

      if (error && isMissingTableError(error)) {
        return {
          log: optimistic,
          warning:
            'Saved locally. Run supabase/consistency_tracker_migration.sql in Supabase SQL Editor to persist across devices.',
        };
      }
      if (error) {
        return { log: optimistic, warning: error.message };
      }
    } catch {
      // local upsert already persisted
    }

    return { log: optimistic };
  },
};
