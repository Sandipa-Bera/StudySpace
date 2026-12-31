import { supabase } from '../lib/supabase';
import { deleteMediaBlob } from './journalMedia.db';
import type {
  FutureLetter,
  FutureLetterForm,
  FriendLetter,
  FriendLetterForm,
} from '../types';

const FUTURE_CACHE_PREFIX = 'studyspace_future_letters_v1_';
const FRIEND_CACHE_PREFIX = 'studyspace_friend_letters_v1_';
const LETTERS_TTL_MS = 30_000;

const futureFreshAt = new Map<string, number>();
const friendFreshAt = new Map<string, number>();
const futureInFlight = new Map<string, Promise<FutureLetter[]>>();
const friendInFlight = new Map<string, Promise<FriendLetter[]>>();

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
    console.warn('[lettersService] localStorage write failed:', err);
  }
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export const lettersService = {
  // ─── Future Me Letters ────────────────────────────────────

  getCachedFutureLetters(userId: string): FutureLetter[] {
    return readLocal<FutureLetter>(`${FUTURE_CACHE_PREFIX}${userId}`).sort((a, b) =>
      a.open_date.localeCompare(b.open_date)
    );
  },

  getCachedFriendLetters(userId: string): FriendLetter[] {
    return readLocal<FriendLetter>(`${FRIEND_CACHE_PREFIX}${userId}`).sort((a, b) =>
      b.created_at.localeCompare(a.created_at)
    );
  },

  async getFutureLetters(userId: string, force = false): Promise<FutureLetter[]> {
    const cacheKey = `${FUTURE_CACHE_PREFIX}${userId}`;
    const local = readLocal<FutureLetter>(cacheKey);
    const freshUntil = (futureFreshAt.get(userId) || 0) + LETTERS_TTL_MS;
    if (!force && local.length > 0 && Date.now() < freshUntil) {
      return local.sort((a, b) => a.open_date.localeCompare(b.open_date));
    }

    const existingReq = futureInFlight.get(userId);
    if (existingReq) return existingReq;

    const req = (async () => {
      try {
        const { data, error } = await supabase
          .from('future_letters')
          .select('*')
          .eq('user_id', userId)
          .order('open_date', { ascending: true });

        if (!error && data) {
          futureFreshAt.set(userId, Date.now());
          writeLocal(cacheKey, data as FutureLetter[]);
          return data as FutureLetter[];
        }
      } catch {
        // fallback to local cache
      }
      return local.sort((a, b) => a.open_date.localeCompare(b.open_date));
    })().finally(() => {
      futureInFlight.delete(userId);
    });

    futureInFlight.set(userId, req);
    return req;
  },

  async createFutureLetter(userId: string, form: FutureLetterForm): Promise<FutureLetter> {
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const cacheKey = `${FUTURE_CACHE_PREFIX}${userId}`;
    futureFreshAt.delete(userId);

    const item: FutureLetter = {
      id: makeId('fl'),
      user_id: userId,
      title: form.title.trim(),
      content: form.content,
      written_date: today,
      open_date: form.open_date,
      opened_at: null,
      created_at: now,
      updated_at: now,
    };

    const existing = readLocal<FutureLetter>(cacheKey);
    writeLocal(cacheKey, [item, ...existing]);

    try {
      const { data, error } = await supabase
        .from('future_letters')
        .insert({
          id: item.id,
          user_id: userId,
          title: item.title,
          content: item.content,
          written_date: item.written_date,
          open_date: item.open_date,
          opened_at: null,
        })
        .select()
        .single();

      if (!error && data) {
        return data as FutureLetter;
      }
    } catch {
      // local fallback already saved
    }

    return item;
  },

  async updateFutureLetter(
    userId: string,
    id: string,
    updates: Partial<FutureLetter>
  ): Promise<FutureLetter> {
    if (
      updates.title !== undefined ||
      updates.content !== undefined ||
      updates.open_date !== undefined ||
      updates.written_date !== undefined
    ) {
      throw new Error(
        'Letters to Future Me are permanently read-only once sealed and cannot be modified.'
      );
    }

    const cacheKey = `${FUTURE_CACHE_PREFIX}${userId}`;
    futureFreshAt.delete(userId);
    const existing = readLocal<FutureLetter>(cacheKey);
    const idx = existing.findIndex((l) => l.id === id);
    const now = new Date().toISOString();

    if (idx < 0 && updates.opened_at === undefined) {
      throw new Error('Future letter not found.');
    }

    const nextOpenedAt = updates.opened_at ?? existing[idx]?.opened_at ?? now;
    const updated: FutureLetter =
      idx >= 0
        ? { ...existing[idx], opened_at: nextOpenedAt, updated_at: now }
        : {
            id,
            user_id: userId,
            title: '',
            content: '',
            written_date: now.slice(0, 10),
            open_date: now.slice(0, 10),
            opened_at: nextOpenedAt,
            created_at: now,
            updated_at: now,
          };

    if (idx >= 0) {
      existing[idx] = updated;
      writeLocal(cacheKey, existing);
    }

    try {
      const { data, error } = await supabase
        .from('future_letters')
        .update({
          opened_at: updated.opened_at,
          updated_at: now,
        })
        .eq('id', id)
        .eq('user_id', userId)
        .select()
        .single();

      if (!error && data) {
        return data as FutureLetter;
      }
    } catch {
      // fallback saved
    }

    return updated;
  },

  async deleteFutureLetter(): Promise<void> {
    throw new Error(
      'Letters to Future Me are permanently read-only keepsakes and cannot be deleted.'
    );
  },

  // ─── Friend Letters ───────────────────────────────────────

  async getFriendLetters(userId: string, force = false): Promise<FriendLetter[]> {
    const cacheKey = `${FRIEND_CACHE_PREFIX}${userId}`;
    const local = readLocal<FriendLetter>(cacheKey);
    const freshUntil = (friendFreshAt.get(userId) || 0) + LETTERS_TTL_MS;
    if (!force && local.length > 0 && Date.now() < freshUntil) {
      return local.sort((a, b) => b.created_at.localeCompare(a.created_at));
    }

    const existingReq = friendInFlight.get(userId);
    if (existingReq) return existingReq;

    const req = (async () => {
      try {
        const { data, error } = await supabase
          .from('friend_letters')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false });

        if (!error && data) {
          // Preserve local storageKeys/urls if needed
          const localMap = new Map(local.map((l) => [l.id, l]));
          const merged = (data as FriendLetter[]).map((remote) => {
            const cached = localMap.get(remote.id);
            return {
              ...remote,
              photos: remote.photos?.length ? remote.photos : cached?.photos || [],
              stickers: remote.stickers?.length ? remote.stickers : cached?.stickers || [],
            };
          });
          friendFreshAt.set(userId, Date.now());
          writeLocal(cacheKey, merged);
          return merged;
        }
      } catch {
        // fallback to local
      }
      return local.sort((a, b) => b.created_at.localeCompare(a.created_at));
    })().finally(() => {
      friendInFlight.delete(userId);
    });

    friendInFlight.set(userId, req);
    return req;
  },

  async createFriendLetter(userId: string, form: FriendLetterForm): Promise<FriendLetter> {
    const now = new Date().toISOString();
    const cacheKey = `${FRIEND_CACHE_PREFIX}${userId}`;
    friendFreshAt.delete(userId);

    const item: FriendLetter = {
      id: makeId('frl'),
      user_id: userId,
      recipient: form.recipient.trim(),
      sender: form.sender.trim(),
      title: form.title.trim(),
      content: form.content,
      paper_style: form.paper_style || 'cream',
      photos: form.photos,
      stickers: form.stickers,
      created_at: now,
      updated_at: now,
    };

    const existing = readLocal<FriendLetter>(cacheKey);
    writeLocal(cacheKey, [item, ...existing]);

    try {
      const compactPhotos = form.photos.map((p, idx) => ({
        ...p,
        order: idx,
        url: p.storageKey ? undefined : p.url,
      }));

      const { data, error } = await supabase
        .from('friend_letters')
        .insert({
          id: item.id,
          user_id: userId,
          recipient: item.recipient,
          sender: item.sender,
          title: item.title,
          content: item.content,
          paper_style: item.paper_style,
          photos: compactPhotos,
          stickers: item.stickers,
        })
        .select()
        .single();

      if (!error && data) {
        return { ...(data as FriendLetter), photos: item.photos };
      }
    } catch {
      // local fallback already saved
    }

    return item;
  },

  async updateFriendLetter(
    userId: string,
    id: string,
    form: FriendLetterForm
  ): Promise<FriendLetter> {
    const now = new Date().toISOString();
    const cacheKey = `${FRIEND_CACHE_PREFIX}${userId}`;
    friendFreshAt.delete(userId);
    const existing = readLocal<FriendLetter>(cacheKey);
    const idx = existing.findIndex((l) => l.id === id);

    const updated: FriendLetter = {
      id,
      user_id: userId,
      recipient: form.recipient.trim(),
      sender: form.sender.trim(),
      title: form.title.trim(),
      content: form.content,
      paper_style: form.paper_style || 'cream',
      photos: form.photos,
      stickers: form.stickers,
      created_at: idx >= 0 ? existing[idx].created_at : now,
      updated_at: now,
    };

    if (idx >= 0) existing[idx] = updated;
    else existing.unshift(updated);
    writeLocal(cacheKey, existing);

    try {
      const compactPhotos = form.photos.map((p, i) => ({
        ...p,
        order: i,
        url: p.storageKey ? undefined : p.url,
      }));

      const { data, error } = await supabase
        .from('friend_letters')
        .update({
          recipient: updated.recipient,
          sender: updated.sender,
          title: updated.title,
          content: updated.content,
          paper_style: updated.paper_style,
          photos: compactPhotos,
          stickers: updated.stickers,
          updated_at: now,
        })
        .eq('id', id)
        .eq('user_id', userId)
        .select()
        .single();

      if (!error && data) {
        return { ...(data as FriendLetter), photos: updated.photos };
      }
    } catch {
      // local fallback saved
    }

    return updated;
  },

  async deleteFriendLetter(userId: string, id: string): Promise<void> {
    const cacheKey = `${FRIEND_CACHE_PREFIX}${userId}`;
    friendFreshAt.delete(userId);
    const existing = readLocal<FriendLetter>(cacheKey);
    const target = existing.find((l) => l.id === id);

    if (target?.photos?.length) {
      await Promise.all(
        target.photos
          .filter((p) => Boolean(p.storageKey))
          .map((p) => deleteMediaBlob(p.storageKey!))
      );
    }

    writeLocal(
      cacheKey,
      existing.filter((l) => l.id !== id)
    );

    try {
      await supabase.from('friend_letters').delete().eq('id', id).eq('user_id', userId);
    } catch {
      // ignore if table not present
    }
  },
};
