import { supabase } from '../lib/supabase';
import type { DayColour, DayColourEntry } from '../types';

const CACHE_PREFIX = 'studyspace_day_colours_v1_';
const MEMORY_TTL_MS = 30_000;

const freshAt = new Map<string, number>();
const inFlight = new Map<string, Promise<DayColourEntry[]>>();

function readLocal(userId: string): DayColourEntry[] {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as DayColourEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocal(userId: string, entries: DayColourEntry[]): void {
  try {
    localStorage.setItem(`${CACHE_PREFIX}${userId}`, JSON.stringify(entries));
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

function makeLocalId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `dc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export const dayColorsService = {
  getCachedEntries(userId: string): DayColourEntry[] {
    return readLocal(userId);
  },

  async getAllEntries(
    userId: string,
    force = false
  ): Promise<{ entries: DayColourEntry[]; setupWarning: string }> {
    const local = readLocal(userId);
    if (!force && local.length > 0 && Date.now() < (freshAt.get(userId) || 0) + MEMORY_TTL_MS) {
      return { entries: local, setupWarning: '' };
    }

    const existing = inFlight.get(userId);
    if (existing) {
      const entries = await existing;
      return { entries, setupWarning: '' };
    }

    let setupWarning = '';
    const req = (async () => {
      try {
        const { data, error } = await supabase
          .from('day_colours')
          .select('id, user_id, entry_date, colour, created_at, updated_at')
          .eq('user_id', userId)
          .order('entry_date', { ascending: true });

        if (error) {
          if (isMissingTableError(error)) {
            setupWarning =
              'Database table "day_colours" is not created yet. Run supabase/days_in_colours_migration.sql in your Supabase SQL Editor to sync across devices.';
          } else {
            console.warn('[dayColorsService] load warning:', error.message);
          }
          return local;
        }

        const remote = (data || []) as DayColourEntry[];
        freshAt.set(userId, Date.now());
        writeLocal(userId, remote);
        return remote;
      } catch {
        return local;
      }
    })().finally(() => {
      inFlight.delete(userId);
    });

    inFlight.set(userId, req);
    const entries = await req;
    return { entries, setupWarning };
  },

  async setDayColour(
    userId: string,
    entryDate: string,
    colour: DayColour
  ): Promise<{ entry: DayColourEntry; synced: boolean; warning?: string }> {
    freshAt.delete(userId);
    const now = new Date().toISOString();
    const existing = readLocal(userId);
    const prevIdx = existing.findIndex((e) => e.entry_date === entryDate);

    const optimistic: DayColourEntry = {
      id: prevIdx >= 0 ? existing[prevIdx].id : makeLocalId(),
      user_id: userId,
      entry_date: entryDate,
      colour,
      created_at: prevIdx >= 0 ? existing[prevIdx].created_at : now,
      updated_at: now,
    };

    const nextLocal =
      prevIdx >= 0
        ? existing.map((e, i) => (i === prevIdx ? optimistic : e))
        : [...existing, optimistic].sort((a, b) => a.entry_date.localeCompare(b.entry_date));
    writeLocal(userId, nextLocal);

    try {
      const { data, error } = await supabase
        .from('day_colours')
        .upsert(
          {
            user_id: userId,
            entry_date: entryDate,
            colour,
          },
          { onConflict: 'user_id,entry_date' }
        )
        .select('id, user_id, entry_date, colour, created_at, updated_at')
        .single();

      if (!error && data) {
        const saved = data as DayColourEntry;
        const syncedLocal = readLocal(userId).map((e) =>
          e.entry_date === entryDate ? saved : e
        );
        writeLocal(userId, syncedLocal);
        freshAt.set(userId, Date.now());
        return { entry: saved, synced: true };
      }

      if (error) {
        if (isMissingTableError(error)) {
          return {
            entry: optimistic,
            synced: false,
            warning:
              'Saved locally. Run supabase/days_in_colours_migration.sql in Supabase SQL Editor to sync across devices.',
          };
        }
        return { entry: optimistic, synced: false, warning: error.message };
      }
    } catch {
      // keep local copy if offline
    }

    return { entry: optimistic, synced: false };
  },

  async clearDayColour(userId: string, entryDate: string): Promise<void> {
    freshAt.delete(userId);
    const nextLocal = readLocal(userId).filter((e) => e.entry_date !== entryDate);
    writeLocal(userId, nextLocal);

    try {
      await supabase
        .from('day_colours')
        .delete()
        .eq('user_id', userId)
        .eq('entry_date', entryDate);
    } catch {
      // local removal already persisted
    }
  },
};
