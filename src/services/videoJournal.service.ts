import { supabase } from '../lib/supabase';
import type { AddVideoJournalInput, VideoJournalEntry } from '../types';

const VIDEO_JOURNAL_BUCKET = 'video-journal';
const CACHE_PREFIX = 'studyspace_video_journal_v1_';
const MEMORY_TTL_MS = 30_000;
const SIGNED_URL_TTL_MS = 45 * 60_000;

const freshAt = new Map<string, number>();
const inFlight = new Map<
  string,
  Promise<{ entries: VideoJournalEntry[]; setupWarning: string }>
>();
const signedUrlCache = new Map<string, { url: string; expiresAt: number }>();

function readLocal(userId: string): VideoJournalEntry[] {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as VideoJournalEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocal(userId: string, rows: VideoJournalEntry[]): void {
  try {
    localStorage.setItem(`${CACHE_PREFIX}${userId}`, JSON.stringify(rows));
  } catch {
    // Ignore storage quota errors
  }
}

function isMissingSetupError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  const msg = (e.message || '').toLowerCase();
  return (
    e.code === '42P01' ||
    e.code === 'PGRST205' ||
    msg.includes('schema cache') ||
    msg.includes('bucket not found')
  );
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `vj_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function inferExtension(fileName: string, mimeType: string): string {
  const fromName = fileName.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (fromName && ['mp4', 'mov', 'webm', 'm4v', '3gp', 'mpeg', 'mpg', 'ogg'].includes(fromName)) {
    return fromName;
  }
  if (mimeType.includes('quicktime')) return 'mov';
  if (mimeType.includes('webm')) return 'webm';
  if (mimeType.includes('ogg')) return 'ogg';
  return 'mp4';
}

function normalizeVideoMime(fileName: string, rawType: string): string {
  if (rawType && rawType.startsWith('video/')) return rawType;
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.m4v')) return 'video/x-m4v';
  if (lower.endsWith('.3gp')) return 'video/3gpp';
  return 'video/mp4';
}

/**
 * Generates an actual JPEG thumbnail frame + duration from an uploaded video file
 * without altering or re-encoding the original video file.
 */
export function extractVideoThumbnailAndDuration(
  file: Blob
): Promise<{
  durationSeconds: number | null;
  thumbnailBlob: Blob | null;
  thumbnailPreviewUrl: string | null;
}> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined' || typeof URL === 'undefined') {
      resolve({ durationSeconds: null, thumbnailBlob: null, thumbnailPreviewUrl: null });
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.src = objectUrl;

    let settled = false;
    let seekAttempted = false;

    const cleanup = () => {
      URL.revokeObjectURL(objectUrl);
      video.removeAttribute('src');
      video.load();
    };

    const finish = (
      durationSeconds: number | null,
      thumbnailBlob: Blob | null,
      thumbnailPreviewUrl: string | null
    ) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      resolve({ durationSeconds, thumbnailBlob, thumbnailPreviewUrl });
    };

    const captureFrame = () => {
      const dur =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.round(video.duration)
          : null;
      try {
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        if (!vw || !vh) {
          finish(dur, null, null);
          return;
        }
        const maxW = 480;
        const scale = Math.min(1, maxW / vw);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(vw * scale));
        canvas.height = Math.max(1, Math.round(vh * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(dur, null, null);
          return;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const previewDataUrl = canvas.toDataURL('image/jpeg', 0.82);
        canvas.toBlob(
          (blob) => {
            finish(dur, blob, previewDataUrl);
          },
          'image/jpeg',
          0.82
        );
      } catch {
        finish(dur, null, null);
      }
    };

    const timer = window.setTimeout(() => {
      if (video.readyState >= 2 && video.videoWidth > 0) {
        captureFrame();
      } else {
        const dur =
          Number.isFinite(video.duration) && video.duration > 0
            ? Math.round(video.duration)
            : null;
        finish(dur, null, null);
      }
    }, 5500);

    video.onloadedmetadata = () => {
      const dur =
        Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      const targetTime = dur > 0.6 ? Math.min(0.4, dur * 0.15) : 0.05;
      seekAttempted = true;
      try {
        video.currentTime = targetTime;
      } catch {
        captureFrame();
      }
    };

    video.onseeked = () => {
      captureFrame();
    };

    video.onloadeddata = () => {
      if (!seekAttempted && video.videoWidth > 0) {
        captureFrame();
      }
    };

    video.onerror = () => {
      finish(null, null, null);
    };
  });
}

export const videoJournalService = {
  getCachedEntries(userId: string): VideoJournalEntry[] {
    return readLocal(userId);
  },

  async getAllEntries(
    userId: string,
    force = false
  ): Promise<{ entries: VideoJournalEntry[]; setupWarning: string }> {
    const local = readLocal(userId);
    if (!force && local.length > 0 && Date.now() < (freshAt.get(userId) || 0) + MEMORY_TTL_MS) {
      return { entries: local, setupWarning: '' };
    }

    const existing = inFlight.get(userId);
    if (existing) return existing;

    const req = (async () => {
      const { data, error } = await supabase
        .from('video_journal_entries')
        .select(
          'id, user_id, title, video_path, thumbnail_path, entry_date, mime_type, file_size, duration_seconds, created_at, updated_at'
        )
        .eq('user_id', userId)
        .order('entry_date', { ascending: false })
        .order('created_at', { ascending: false });

      if (error) {
        if (isMissingSetupError(error)) {
          return {
            entries: local,
            setupWarning:
              'Video Journal database/storage setup is pending. Run supabase/video_journal_migration.sql in your Supabase SQL Editor.',
          };
        }
        throw new Error(error.message || 'Failed to load Video Journal.');
      }

      const entries = (data || []) as VideoJournalEntry[];
      freshAt.set(userId, Date.now());
      writeLocal(userId, entries);
      return { entries, setupWarning: '' };
    })().finally(() => {
      inFlight.delete(userId);
    });

    inFlight.set(userId, req);
    return req;
  },

  async getSignedThumbnailUrls(entries: VideoJournalEntry[]): Promise<Record<string, string>> {
    const result: Record<string, string> = {};
    const missingPaths: string[] = [];
    const now = Date.now();

    for (const entry of entries) {
      if (!entry.thumbnail_path) continue;
      const cached = signedUrlCache.get(entry.thumbnail_path);
      if (cached && now < cached.expiresAt) {
        result[entry.thumbnail_path] = cached.url;
      } else {
        missingPaths.push(entry.thumbnail_path);
      }
    }

    if (missingPaths.length === 0) return result;

    const uniqueMissing = Array.from(new Set(missingPaths));
    const { data, error } = await supabase.storage
      .from(VIDEO_JOURNAL_BUCKET)
      .createSignedUrls(uniqueMissing, 3600);

    if (!error && Array.isArray(data)) {
      const expiresAt = Date.now() + SIGNED_URL_TTL_MS;
      for (const item of data) {
        if (item.path && item.signedUrl) {
          signedUrlCache.set(item.path, { url: item.signedUrl, expiresAt });
          result[item.path] = item.signedUrl;
        }
      }
    }

    return result;
  },

  async getSignedVideoUrl(videoPath: string): Promise<string> {
    const cached = signedUrlCache.get(videoPath);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.url;
    }

    const { data, error } = await supabase.storage
      .from(VIDEO_JOURNAL_BUCKET)
      .createSignedUrl(videoPath, 3600);

    if (error || !data?.signedUrl) {
      throw new Error(error?.message || 'Could not authorize video playback.');
    }

    signedUrlCache.set(videoPath, {
      url: data.signedUrl,
      expiresAt: Date.now() + SIGNED_URL_TTL_MS,
    });
    return data.signedUrl;
  },

  async addVideoEntry(
    userId: string,
    input: AddVideoJournalInput
  ): Promise<VideoJournalEntry> {
    const cleanTitle = input.title.trim();
    if (!cleanTitle) {
      throw new Error('Please enter a title for the video.');
    }
    if (!input.file) {
      throw new Error('Please select a video file.');
    }

    const id = makeUuid();
    const mimeType = normalizeVideoMime(input.fileName, input.mimeType);
    const ext = inferExtension(input.fileName, mimeType);
    const videoPath = `${userId}/videos/${id}.${ext}`;
    const thumbPath = input.thumbnailBlob ? `${userId}/thumbnails/${id}.jpg` : null;

    const uploadTasks: Promise<unknown>[] = [
      supabase.storage.from(VIDEO_JOURNAL_BUCKET).upload(videoPath, input.file, {
        contentType: mimeType,
        upsert: false,
        cacheControl: '3600',
      }),
    ];

    if (thumbPath && input.thumbnailBlob) {
      uploadTasks.push(
        supabase.storage.from(VIDEO_JOURNAL_BUCKET).upload(thumbPath, input.thumbnailBlob, {
          contentType: 'image/jpeg',
          upsert: false,
          cacheControl: '3600',
        })
      );
    }

    const uploadResults = (await Promise.all(uploadTasks)) as {
      error: { message?: string; code?: string } | null;
    }[];

    const videoUploadErr = uploadResults[0]?.error;
    if (videoUploadErr) {
      if (isMissingSetupError(videoUploadErr)) {
        throw new Error(
          'Storage bucket "video-journal" is missing. Please run supabase/video_journal_migration.sql in your Supabase SQL Editor.'
        );
      }
      throw new Error(videoUploadErr.message || 'Failed to upload video file.');
    }

    const thumbUploadErr = uploadResults[1]?.error;
    const finalThumbPath = thumbPath && !thumbUploadErr ? thumbPath : null;

    const { data, error: dbError } = await supabase
      .from('video_journal_entries')
      .insert({
        id,
        user_id: userId,
        title: cleanTitle,
        video_path: videoPath,
        thumbnail_path: finalThumbPath,
        entry_date: input.entry_date,
        mime_type: mimeType,
        file_size: input.file.size,
        duration_seconds: input.durationSeconds,
      })
      .select(
        'id, user_id, title, video_path, thumbnail_path, entry_date, mime_type, file_size, duration_seconds, created_at, updated_at'
      )
      .single();

    if (dbError || !data) {
      const cleanupPaths = [videoPath, ...(finalThumbPath ? [finalThumbPath] : [])];
      await supabase.storage.from(VIDEO_JOURNAL_BUCKET).remove(cleanupPaths).catch(() => {});
      if (isMissingSetupError(dbError)) {
        throw new Error(
          'Database table "video_journal_entries" is missing. Please run supabase/video_journal_migration.sql in your Supabase SQL Editor.'
        );
      }
      throw new Error(dbError?.message || 'Failed to save video details.');
    }

    const created = data as VideoJournalEntry;
    freshAt.delete(userId);
    const updatedLocal = [created, ...readLocal(userId)].sort((a, b) =>
      b.entry_date.localeCompare(a.entry_date) || b.created_at.localeCompare(a.created_at)
    );
    writeLocal(userId, updatedLocal);
    return created;
  },

  async updateVideoEntry(
    userId: string,
    id: string,
    updates: { title: string; entry_date: string }
  ): Promise<VideoJournalEntry> {
    const cleanTitle = updates.title.trim();
    if (!cleanTitle) {
      throw new Error('Video title cannot be empty.');
    }

    const { data, error } = await supabase
      .from('video_journal_entries')
      .update({
        title: cleanTitle,
        entry_date: updates.entry_date,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('user_id', userId)
      .select(
        'id, user_id, title, video_path, thumbnail_path, entry_date, mime_type, file_size, duration_seconds, created_at, updated_at'
      )
      .single();

    if (error || !data) {
      throw new Error(error?.message || 'Failed to update video details.');
    }

    const saved = data as VideoJournalEntry;
    freshAt.delete(userId);
    const updatedLocal = readLocal(userId)
      .map((item) => (item.id === id ? saved : item))
      .sort(
        (a, b) => b.entry_date.localeCompare(a.entry_date) || b.created_at.localeCompare(a.created_at)
      );
    writeLocal(userId, updatedLocal);
    return saved;
  },

  async deleteVideoEntry(userId: string, entry: VideoJournalEntry): Promise<void> {
    const { error: dbError } = await supabase
      .from('video_journal_entries')
      .delete()
      .eq('id', entry.id)
      .eq('user_id', userId);

    if (dbError) {
      throw new Error(dbError.message || 'Failed to delete video.');
    }

    const pathsToRemove = [
      entry.video_path,
      ...(entry.thumbnail_path ? [entry.thumbnail_path] : []),
    ];
    for (const p of pathsToRemove) signedUrlCache.delete(p);

    await supabase.storage
      .from(VIDEO_JOURNAL_BUCKET)
      .remove(pathsToRemove)
      .catch(() => {});

    freshAt.delete(userId);
    writeLocal(
      userId,
      readLocal(userId).filter((e) => e.id !== entry.id)
    );
  },
};
