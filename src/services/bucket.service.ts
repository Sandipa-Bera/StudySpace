import { supabase } from '../lib/supabase';
import { deleteMediaBlob } from './journalMedia.db';
import type {
  BucketListForm,
  BucketListItem,
  ImportantDateForm,
  ImportantDateItem,
} from '../types';

const DATES_CACHE_PREFIX = 'studyspace_important_dates_v1_';
const BUCKET_CACHE_PREFIX = 'studyspace_bucket_list_v1_';
const MEMORY_TTL_MS = 30_000;

const datesFreshAt = new Map<string, number>();
const bucketFreshAt = new Map<string, number>();
const datesInFlight = new Map<string, Promise<ImportantDateItem[]>>();
const bucketInFlight = new Map<string, Promise<BucketListItem[]>>();

function readLocal<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch {
    return [];
  }
}

function writeLocal<T>(key: string, items: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch (err) {
    console.warn('[bucketService] localStorage write failed:', err);
  }
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Computes the next occurrence date (YYYY-MM-DD) for an important date,
 * supporting yearly recurrence (e.g. birthdays & anniversaries).
 */
export function getNextOccurrenceInfo(item: ImportantDateItem): {
  nextDate: string;
  daysUntil: number;
  isPast: boolean;
} {
  const now = new Date();
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const parts = item.date.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    return { nextDate: item.date, daysUntil: 9999, isPast: false };
  }

  const [origYear, month, day] = parts;

  if (!item.is_recurring) {
    const target = new Date(origYear, month - 1, day);
    const diff = Math.round((target.getTime() - todayMid.getTime()) / 86400000);
    return {
      nextDate: item.date,
      daysUntil: diff,
      isPast: diff < 0,
    };
  }

  // Recurring yearly: check this year, else next year
  let candidateYear = todayMid.getFullYear();
  let candidate = new Date(candidateYear, month - 1, day);
  if (candidate.getTime() < todayMid.getTime()) {
    candidateYear += 1;
    candidate = new Date(candidateYear, month - 1, day);
  }

  const diff = Math.round((candidate.getTime() - todayMid.getTime()) / 86400000);
  const mm = String(candidate.getMonth() + 1).padStart(2, '0');
  const dd = String(candidate.getDate()).padStart(2, '0');
  return {
    nextDate: `${candidateYear}-${mm}-${dd}`,
    daysUntil: diff,
    isPast: false,
  };
}

export const bucketService = {
  // ─── Important Dates ──────────────────────────────────────

  getCachedImportantDates(userId: string): ImportantDateItem[] {
    return readLocal<ImportantDateItem>(`${DATES_CACHE_PREFIX}${userId}`);
  },

  getCachedBucketItems(userId: string): BucketListItem[] {
    return readLocal<BucketListItem>(`${BUCKET_CACHE_PREFIX}${userId}`).sort((a, b) =>
      b.created_at.localeCompare(a.created_at)
    );
  },

  async getImportantDates(userId: string, force = false): Promise<ImportantDateItem[]> {
    const cacheKey = `${DATES_CACHE_PREFIX}${userId}`;
    const local = readLocal<ImportantDateItem>(cacheKey);
    const freshUntil = (datesFreshAt.get(userId) || 0) + MEMORY_TTL_MS;
    if (!force && local.length > 0 && Date.now() < freshUntil) {
      return local;
    }

    const existingReq = datesInFlight.get(userId);
    if (existingReq) return existingReq;

    const req = (async () => {
      try {
        const { data, error } = await supabase
          .from('important_dates')
          .select('*')
          .eq('user_id', userId)
          .order('date', { ascending: true });

        if (!error && data) {
          datesFreshAt.set(userId, Date.now());
          writeLocal(cacheKey, data as ImportantDateItem[]);
          return data as ImportantDateItem[];
        }
      } catch {
        // fallback to local
      }
      return local;
    })().finally(() => {
      datesInFlight.delete(userId);
    });

    datesInFlight.set(userId, req);
    return req;
  },

  async createImportantDate(userId: string, form: ImportantDateForm): Promise<ImportantDateItem> {
    const now = new Date().toISOString();
    const cacheKey = `${DATES_CACHE_PREFIX}${userId}`;
    datesFreshAt.delete(userId);

    const item: ImportantDateItem = {
      id: makeId('dt'),
      user_id: userId,
      title: form.title.trim(),
      date: form.date,
      description: form.description.trim(),
      category: form.category,
      is_recurring: form.is_recurring,
      reminder: form.reminder,
      created_at: now,
      updated_at: now,
    };

    const existing = readLocal<ImportantDateItem>(cacheKey);
    writeLocal(cacheKey, [...existing, item]);

    try {
      const { data, error } = await supabase
        .from('important_dates')
        .insert({
          id: item.id,
          user_id: userId,
          title: item.title,
          date: item.date,
          description: item.description,
          category: item.category,
          is_recurring: item.is_recurring,
          reminder: item.reminder,
        })
        .select()
        .single();

      if (!error && data) {
        return data as ImportantDateItem;
      }
    } catch {
      // local fallback saved
    }

    return item;
  },

  async updateImportantDate(
    userId: string,
    id: string,
    form: ImportantDateForm
  ): Promise<ImportantDateItem> {
    const now = new Date().toISOString();
    const cacheKey = `${DATES_CACHE_PREFIX}${userId}`;
    datesFreshAt.delete(userId);
    const existing = readLocal<ImportantDateItem>(cacheKey);
    const idx = existing.findIndex((d) => d.id === id);

    const updated: ImportantDateItem = {
      id,
      user_id: userId,
      title: form.title.trim(),
      date: form.date,
      description: form.description.trim(),
      category: form.category,
      is_recurring: form.is_recurring,
      reminder: form.reminder,
      created_at: idx >= 0 ? existing[idx].created_at : now,
      updated_at: now,
    };

    if (idx >= 0) existing[idx] = updated;
    else existing.push(updated);
    writeLocal(cacheKey, existing);

    try {
      const { data, error } = await supabase
        .from('important_dates')
        .update({
          title: updated.title,
          date: updated.date,
          description: updated.description,
          category: updated.category,
          is_recurring: updated.is_recurring,
          reminder: updated.reminder,
          updated_at: now,
        })
        .eq('id', id)
        .eq('user_id', userId)
        .select()
        .single();

      if (!error && data) {
        return data as ImportantDateItem;
      }
    } catch {
      // fallback saved
    }

    return updated;
  },

  async deleteImportantDate(userId: string, id: string): Promise<void> {
    const cacheKey = `${DATES_CACHE_PREFIX}${userId}`;
    datesFreshAt.delete(userId);
    writeLocal(
      cacheKey,
      readLocal<ImportantDateItem>(cacheKey).filter((d) => d.id !== id)
    );
    try {
      await supabase.from('important_dates').delete().eq('id', id).eq('user_id', userId);
    } catch {
      // ignore if table not present
    }
  },

  // ─── My Bucket List ───────────────────────────────────────

  async getBucketItems(userId: string, force = false): Promise<BucketListItem[]> {
    const cacheKey = `${BUCKET_CACHE_PREFIX}${userId}`;
    const local = readLocal<BucketListItem>(cacheKey);
    const freshUntil = (bucketFreshAt.get(userId) || 0) + MEMORY_TTL_MS;
    if (!force && local.length > 0 && Date.now() < freshUntil) {
      return local.sort((a, b) => b.created_at.localeCompare(a.created_at));
    }

    const existingReq = bucketInFlight.get(userId);
    if (existingReq) return existingReq;

    const req = (async () => {
      try {
        const { data, error } = await supabase
          .from('bucket_list_items')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false });

        if (!error && data) {
          const localMap = new Map(local.map((b) => [b.id, b]));
          const merged = (data as BucketListItem[]).map((remote) => {
            const cached = localMap.get(remote.id);
            return {
              ...remote,
              image_storage_key: remote.image_storage_key || cached?.image_storage_key || null,
            };
          });
          bucketFreshAt.set(userId, Date.now());
          writeLocal(cacheKey, merged);
          return merged;
        }
      } catch {
        // fallback to local
      }

      return local.sort((a, b) => b.created_at.localeCompare(a.created_at));
    })().finally(() => {
      bucketInFlight.delete(userId);
    });

    bucketInFlight.set(userId, req);
    return req;
  },

  async createBucketItem(userId: string, form: BucketListForm): Promise<BucketListItem> {
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const cacheKey = `${BUCKET_CACHE_PREFIX}${userId}`;
    bucketFreshAt.delete(userId);

    const item: BucketListItem = {
      id: makeId('bl'),
      user_id: userId,
      title: form.title.trim(),
      description: form.description.trim(),
      category: form.category,
      image_url: form.image_url || null,
      image_storage_key: form.image_storage_key || null,
      date_added: today,
      is_completed: form.is_completed,
      completion_date: form.is_completed ? form.completion_date || today : null,
      created_at: now,
      updated_at: now,
    };

    const existing = readLocal<BucketListItem>(cacheKey);
    writeLocal(cacheKey, [item, ...existing]);

    try {
      const { data, error } = await supabase
        .from('bucket_list_items')
        .insert({
          id: item.id,
          user_id: userId,
          title: item.title,
          description: item.description,
          category: item.category,
          image_url: item.image_url,
          image_storage_key: item.image_storage_key,
          date_added: item.date_added,
          is_completed: item.is_completed,
          completion_date: item.completion_date,
        })
        .select()
        .single();

      if (!error && data) {
        return data as BucketListItem;
      }
    } catch {
      // local fallback saved
    }

    return item;
  },

  async updateBucketItem(
    userId: string,
    id: string,
    updates: Partial<BucketListItem>
  ): Promise<BucketListItem> {
    const now = new Date().toISOString();
    const cacheKey = `${BUCKET_CACHE_PREFIX}${userId}`;
    bucketFreshAt.delete(userId);
    const existing = readLocal<BucketListItem>(cacheKey);
    const idx = existing.findIndex((b) => b.id === id);

    const updated: BucketListItem =
      idx >= 0
        ? { ...existing[idx], ...updates, updated_at: now }
        : {
            id,
            user_id: userId,
            title: updates.title || '',
            description: updates.description || '',
            category: updates.category || 'personal',
            image_url: updates.image_url ?? null,
            image_storage_key: updates.image_storage_key ?? null,
            date_added: updates.date_added || now.slice(0, 10),
            is_completed: Boolean(updates.is_completed),
            completion_date: updates.completion_date ?? null,
            created_at: now,
            updated_at: now,
          };

    if (idx >= 0) existing[idx] = updated;
    else existing.unshift(updated);
    writeLocal(cacheKey, existing);

    try {
      const { data, error } = await supabase
        .from('bucket_list_items')
        .update({
          title: updated.title,
          description: updated.description,
          category: updated.category,
          image_url: updated.image_url,
          image_storage_key: updated.image_storage_key,
          is_completed: updated.is_completed,
          completion_date: updated.completion_date,
          updated_at: now,
        })
        .eq('id', id)
        .eq('user_id', userId)
        .select()
        .single();

      if (!error && data) {
        return data as BucketListItem;
      }
    } catch {
      // fallback saved
    }

    return updated;
  },

  async deleteBucketItem(userId: string, id: string): Promise<void> {
    const cacheKey = `${BUCKET_CACHE_PREFIX}${userId}`;
    bucketFreshAt.delete(userId);
    const existing = readLocal<BucketListItem>(cacheKey);
    const target = existing.find((b) => b.id === id);
    if (target?.image_storage_key) {
      await deleteMediaBlob(target.image_storage_key);
    }

    writeLocal(
      cacheKey,
      existing.filter((b) => b.id !== id)
    );

    try {
      await supabase.from('bucket_list_items').delete().eq('id', id).eq('user_id', userId);
    } catch {
      // ignore if table not present
    }
  },
};
