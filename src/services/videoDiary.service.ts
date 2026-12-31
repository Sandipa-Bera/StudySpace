import { supabase } from '../lib/supabase';
import type {
  CreateVideoEntryInput,
  VideoDiaryEntry,
  VideoDiaryReflection,
} from '../types';

const VIDEO_BUCKET = 'video-diary';
const ENTRIES_CACHE_PREFIX = 'studyspace_video_diary_entries_v1_';
const REFLECTIONS_CACHE_PREFIX = 'studyspace_video_diary_refl_v1_';
const MEMORY_TTL_MS = 30_000;

const yearFreshAt = new Map<string, number>();
const yearInFlight = new Map<
  string,
  Promise<{ entries: VideoDiaryEntry[]; reflections: VideoDiaryReflection[]; setupWarning: string }>
>();
const signedUrlCache = new Map<string, { url: string; expiresAt: number }>();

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

function isMissingSetupError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string; statusCode?: string | number };
  const msg = (e.message || '').toLowerCase();
  return (
    e.code === '42P01' ||
    e.code === 'PGRST205' ||
    msg.includes('schema cache') ||
    msg.includes('bucket not found')
  );
}

function inferExtension(fileName: string, mimeType: string): string {
  const fromName = fileName.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (fromName && ['mp4', 'mov', 'webm', 'm4v', '3gp', 'ogg'].includes(fromName)) {
    return fromName;
  }
  if (mimeType.includes('quicktime')) return 'mov';
  if (mimeType.includes('webm')) return 'webm';
  if (mimeType.includes('ogg')) return 'ogg';
  return 'mp4';
}

function normalizeMimeType(fileName: string, rawType: string): string {
  if (rawType && rawType.startsWith('video/')) return rawType;
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.m4v')) return 'video/x-m4v';
  return 'video/mp4';
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `vd_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Reads video duration and extracts a lightweight JPEG thumbnail without touching the original file.
 */
export function extractVideoMetadataAndThumbnail(
  file: Blob
): Promise<{ durationSeconds: number | null; thumbnailData: string | null }> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined' || typeof URL === 'undefined') {
      resolve({ durationSeconds: null, thumbnailData: null });
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = objectUrl;

    let settled = false;
    const cleanup = () => {
      URL.revokeObjectURL(objectUrl);
      video.removeAttribute('src');
      video.load();
    };

    const finish = (durationSeconds: number | null, thumbnailData: string | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      resolve({ durationSeconds, thumbnailData });
    };

    const timer = window.setTimeout(() => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : null;
      finish(dur, null);
    }, 4500);

    video.onloadedmetadata = () => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : null;
      const targetTime = dur && dur > 1 ? Math.min(0.4, dur * 0.15) : 0.1;
      try {
        video.currentTime = targetTime;
      } catch {
        finish(dur, null);
      }
    };

    video.onseeked = () => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : null;
      try {
        const vw = video.videoWidth || 480;
        const vh = video.videoHeight || 270;
        const maxW = 400;
        const scale = Math.min(1, maxW / vw);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(vw * scale));
        canvas.height = Math.max(1, Math.round(vh * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(dur, null);
          return;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
        finish(dur, dataUrl);
      } catch {
        finish(dur, null);
      }
    };

    video.onerror = () => {
      finish(null, null);
    };
  });
}

export const videoDiaryService = {
  getCachedYearData(userId: string, year: number): {
    entries: VideoDiaryEntry[];
    reflections: VideoDiaryReflection[];
  } {
    const entries = readJson<VideoDiaryEntry>(`${ENTRIES_CACHE_PREFIX}${userId}_${year}`);
    const reflections = readJson<VideoDiaryReflection>(`${REFLECTIONS_CACHE_PREFIX}${userId}_${year}`);
    return { entries, reflections };
  },

  async getYearData(
    userId: string,
    year: number,
    force = false
  ): Promise<{
    entries: VideoDiaryEntry[];
    reflections: VideoDiaryReflection[];
    setupWarning: string;
  }> {
    const key = `${userId}_${year}`;
    const cachedEntries = readJson<VideoDiaryEntry>(`${ENTRIES_CACHE_PREFIX}${key}`);
    const cachedReflections = readJson<VideoDiaryReflection>(`${REFLECTIONS_CACHE_PREFIX}${key}`);

    if (
      !force &&
      (cachedEntries.length > 0 || cachedReflections.length > 0) &&
      Date.now() < (yearFreshAt.get(key) || 0) + MEMORY_TTL_MS
    ) {
      return { entries: cachedEntries, reflections: cachedReflections, setupWarning: '' };
    }

    const existing = yearInFlight.get(key);
    if (existing) return existing;

    const req = (async () => {
      const [entriesRes, reflRes] = await Promise.all([
        supabase
          .from('video_diary_entries')
          .select('*')
          .eq('user_id', userId)
          .eq('entry_year', year)
          .order('recorded_date', { ascending: false })
          .order('created_at', { ascending: false }),
        supabase
          .from('video_diary_reflections')
          .select('*')
          .eq('user_id', userId)
          .eq('entry_year', year)
          .order('entry_month', { ascending: true }),
      ]);

      if (entriesRes.error || reflRes.error) {
        const err = entriesRes.error || reflRes.error;
        if (isMissingSetupError(err)) {
          return {
            entries: cachedEntries,
            reflections: cachedReflections,
            setupWarning:
              'Video Diary database/storage setup is pending. Please run supabase/video_diary_migration.sql in your Supabase SQL Editor.',
          };
        }
        throw new Error(err?.message || 'Failed to load Video Diary.');
      }

      const entries = (entriesRes.data || []) as VideoDiaryEntry[];
      const reflections = (reflRes.data || []) as VideoDiaryReflection[];

      yearFreshAt.set(key, Date.now());
      writeJson(`${ENTRIES_CACHE_PREFIX}${key}`, entries);
      writeJson(`${REFLECTIONS_CACHE_PREFIX}${key}`, reflections);

      return { entries, reflections, setupWarning: '' };
    })().finally(() => {
      yearInFlight.delete(key);
    });

    yearInFlight.set(key, req);
    return req;
  },

  async createVideoEntry(userId: string, input: CreateVideoEntryInput): Promise<VideoDiaryEntry> {
    const mimeType = normalizeMimeType(input.fileName, input.mimeType);
    const ext = inferExtension(input.fileName, mimeType);
    const entryId = makeUuid();
    const monthPadded = String(input.entry_month).padStart(2, '0');
    const storagePath = `${userId}/${input.entry_year}/${monthPadded}/${entryId}.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from(VIDEO_BUCKET)
      .upload(storagePath, input.file, {
        contentType: mimeType,
        upsert: false,
        cacheControl: '3600',
      });

    if (uploadError) {
      if (isMissingSetupError(uploadError)) {
        throw new Error(
          'Private storage bucket "video-diary" is not created yet. Please run supabase/video_diary_migration.sql in your Supabase SQL Editor.'
        );
      }
      throw new Error(uploadError.message || 'Failed to upload video file.');
    }

    const { data, error: dbError } = await supabase
      .from('video_diary_entries')
      .insert({
        id: entryId,
        user_id: userId,
        entry_year: input.entry_year,
        entry_month: input.entry_month,
        category: input.category,
        title: input.title.trim(),
        description: input.description.trim(),
        recorded_date: input.recorded_date,
        storage_path: storagePath,
        mime_type: mimeType,
        file_size: input.file.size,
        duration_seconds: input.durationSeconds,
        thumbnail_data: input.thumbnailData,
      })
      .select()
      .single();

    if (dbError || !data) {
      // Roll back orphaned file in storage if DB insert fails
      await supabase.storage.from(VIDEO_BUCKET).remove([storagePath]).catch(() => {});
      if (isMissingSetupError(dbError)) {
        throw new Error(
          'Database table "video_diary_entries" is missing. Please run supabase/video_diary_migration.sql in Supabase SQL Editor.'
        );
      }
      throw new Error(dbError?.message || 'Failed to save video entry.');
    }

    const created = data as VideoDiaryEntry;
    const key = `${userId}_${created.entry_year}`;
    yearFreshAt.delete(key);
    const cached = readJson<VideoDiaryEntry>(`${ENTRIES_CACHE_PREFIX}${key}`);
    writeJson(`${ENTRIES_CACHE_PREFIX}${key}`, [created, ...cached]);
    return created;
  },

  async updateVideoEntry(
    userId: string,
    entryId: string,
    updates: {
      title: string;
      description: string;
      recorded_date: string;
      category?: 'beginning' | 'end';
    }
  ): Promise<VideoDiaryEntry> {
    const parts = updates.recorded_date.split('-').map(Number);
    const derivedYear = parts.length === 3 && parts[0] > 1999 ? parts[0] : undefined;
    const derivedMonth = parts.length === 3 && parts[1] >= 1 && parts[1] <= 12 ? parts[1] : undefined;

    const payload: Record<string, unknown> = {
      title: updates.title.trim(),
      description: updates.description.trim(),
      recorded_date: updates.recorded_date,
      updated_at: new Date().toISOString(),
    };
    if (derivedYear !== undefined) payload.entry_year = derivedYear;
    if (derivedMonth !== undefined) payload.entry_month = derivedMonth;
    if (updates.category) payload.category = updates.category;

    const { data, error } = await supabase
      .from('video_diary_entries')
      .update(payload)
      .eq('id', entryId)
      .eq('user_id', userId)
      .select()
      .single();

    if (error || !data) {
      throw new Error(error?.message || 'Failed to update video details.');
    }

    yearFreshAt.clear();
    return data as VideoDiaryEntry;
  },

  async deleteVideoEntry(userId: string, entry: VideoDiaryEntry): Promise<void> {
    const { error: dbError } = await supabase
      .from('video_diary_entries')
      .delete()
      .eq('id', entry.id)
      .eq('user_id', userId);

    if (dbError) {
      throw new Error(dbError.message || 'Failed to delete video entry.');
    }

    signedUrlCache.delete(entry.storage_path);
    await supabase.storage.from(VIDEO_BUCKET).remove([entry.storage_path]).catch(() => {});

    const key = `${userId}_${entry.entry_year}`;
    yearFreshAt.delete(key);
    const cached = readJson<VideoDiaryEntry>(`${ENTRIES_CACHE_PREFIX}${key}`);
    writeJson(
      `${ENTRIES_CACHE_PREFIX}${key}`,
      cached.filter((e) => e.id !== entry.id)
    );
  },

  async getSignedPlaybackUrl(storagePath: string): Promise<string> {
    const cached = signedUrlCache.get(storagePath);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.url;
    }

    const { data, error } = await supabase.storage
      .from(VIDEO_BUCKET)
      .createSignedUrl(storagePath, 3600);

    if (error || !data?.signedUrl) {
      throw new Error(error?.message || 'Could not authorize private video playback.');
    }

    signedUrlCache.set(storagePath, {
      url: data.signedUrl,
      expiresAt: Date.now() + 45 * 60_000,
    });
    return data.signedUrl;
  },

  async saveReflection(
    userId: string,
    year: number,
    month: number,
    content: string
  ): Promise<VideoDiaryReflection> {
    const { data, error } = await supabase
      .from('video_diary_reflections')
      .upsert(
        {
          user_id: userId,
          entry_year: year,
          entry_month: month,
          content,
        },
        { onConflict: 'user_id,entry_year,entry_month' }
      )
      .select()
      .single();

    if (error || !data) {
      if (isMissingSetupError(error)) {
        throw new Error(
          'Database table "video_diary_reflections" is missing. Run supabase/video_diary_migration.sql in Supabase SQL Editor.'
        );
      }
      throw new Error(error?.message || 'Failed to save monthly reflection.');
    }

    const saved = data as VideoDiaryReflection;
    const key = `${userId}_${year}`;
    yearFreshAt.delete(key);
    const cached = readJson<VideoDiaryReflection>(`${REFLECTIONS_CACHE_PREFIX}${key}`);
    const idx = cached.findIndex((r) => r.entry_month === month);
    const next =
      idx >= 0
        ? cached.map((r, i) => (i === idx ? saved : r))
        : [...cached, saved];
    writeJson(`${REFLECTIONS_CACHE_PREFIX}${key}`, next);
    return saved;
  },
};
