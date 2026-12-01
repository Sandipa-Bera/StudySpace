import { supabase } from '../lib/supabase';
import { logActivity } from './activity.service';
import {
  deleteEntryExtras,
  getAllEntryExtras,
  getEntryExtras,
  saveEntryExtras,
} from './journalMedia.db';
import type { JournalEntry, JournalFormData, JournalMediaItem } from '../types';

function mergeWithExtras(
  entry: JournalEntry,
  extrasMap: Record<string, Awaited<ReturnType<typeof getEntryExtras>>>
): JournalEntry {
  const extras = extrasMap[entry.id];

  // Build media list, preserving legacy photo_url if no media_items exist
  let mediaItems: JournalMediaItem[] =
    (entry.media_items && entry.media_items.length > 0
      ? entry.media_items
      : extras?.media_items) || [];

  if (mediaItems.length === 0 && entry.photo_url) {
    mediaItems = [
      {
        id: `legacy-photo-${entry.id}`,
        type: 'photo',
        name: 'Attached photo',
        mimeType: 'image/*',
        size: 0,
        url: entry.photo_url,
        order: 0,
      },
    ];
  }

  return {
    ...entry,
    mood_category: entry.mood_category ?? extras?.mood_category ?? null,
    media_items: mediaItems,
    voice_recording: entry.voice_recording ?? extras?.voice_recording ?? null,
    music_track: entry.music_track ?? extras?.music_track ?? null,
    stickers_data: entry.stickers_data ?? extras?.stickers_data ?? [],
  };
}

/**
 * Strips large inline base64 data URLs from media_items when syncing JSON metadata
 * to Postgres if a storageKey exists in IndexedDB (keeps row payload fast & compact),
 * while preserving external URLs or legacy inline photo_url.
 */
function compactMediaForDb(items: JournalMediaItem[]): JournalMediaItem[] {
  return items.map((item, idx) => ({
    ...item,
    order: idx,
    url: item.storageKey ? undefined : item.url,
  }));
}

function isMissingColumnError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; message?: string };
  const msg = (err.message || '').toLowerCase();
  return (
    err.code === '42703' ||
    err.code === 'PGRST204' ||
    msg.includes('column') ||
    msg.includes('schema cache')
  );
}

export const journalService = {
  async getAll(userId: string): Promise<JournalEntry[]> {
    const [{ data, error }, extrasMap] = await Promise.all([
      supabase
        .from('journal_entries')
        .select('*')
        .eq('user_id', userId)
        .order('entry_date', { ascending: false })
        .order('created_at', { ascending: false }),
      getAllEntryExtras(),
    ]);

    if (error) throw error;
    return (data ?? []).map((row) => mergeWithExtras(row as JournalEntry, extrasMap));
  },

  async getById(id: string): Promise<JournalEntry | null> {
    const [{ data, error }, extras] = await Promise.all([
      supabase.from('journal_entries').select('*').eq('id', id).single(),
      getEntryExtras(id),
    ]);
    if (error) throw error;
    if (!data) return null;
    return mergeWithExtras(data as JournalEntry, { [id]: extras });
  },

  async create(userId: string, form: JournalFormData): Promise<JournalEntry> {
    const legacyPhotoUrl = form.photo_url || null;
    const richPayload = {
      user_id: userId,
      title: form.title,
      content: form.content,
      mood: form.mood || null,
      mood_category: form.mood_category || null,
      sticker: form.sticker || null,
      photo_url: legacyPhotoUrl,
      media_items: compactMediaForDb(form.media_items),
      voice_recording: form.voice_recording
        ? { ...form.voice_recording, url: undefined }
        : null,
      music_track: form.music_track || null,
      stickers_data: form.stickers_data || [],
      entry_date: form.entry_date,
    };

    let created: JournalEntry | null = null;

    const { data, error } = await supabase
      .from('journal_entries')
      .insert(richPayload)
      .select()
      .single();

    if (error) {
      if (isMissingColumnError(error)) {
        // Safe fallback to existing schema if migration SQL has not been run yet
        const { data: legacyData, error: legacyErr } = await supabase
          .from('journal_entries')
          .insert({
            user_id: userId,
            title: form.title,
            content: form.content,
            mood: form.mood || null,
            sticker: form.sticker || null,
            photo_url: legacyPhotoUrl,
            entry_date: form.entry_date,
          })
          .select()
          .single();
        if (legacyErr) throw legacyErr;
        created = legacyData as JournalEntry;
      } else {
        throw error;
      }
    } else {
      created = data as JournalEntry;
    }

    // Always persist extended metadata & media references locally in IndexedDB as well
    await saveEntryExtras({
      entryId: created.id,
      mood_category: form.mood_category,
      media_items: form.media_items,
      voice_recording: form.voice_recording,
      music_track: form.music_track,
      stickers_data: form.stickers_data,
      updatedAt: new Date().toISOString(),
    });

    logActivity(userId, 'journal_created', 'journal', created.id, {
      name: form.title || 'Journal Entry',
    }).catch(() => {});

    return mergeWithExtras(created, {
      [created.id]: {
        entryId: created.id,
        mood_category: form.mood_category,
        media_items: form.media_items,
        voice_recording: form.voice_recording,
        music_track: form.music_track,
        stickers_data: form.stickers_data,
        updatedAt: new Date().toISOString(),
      },
    });
  },

  async update(id: string, form: JournalFormData): Promise<JournalEntry> {
    const legacyPhotoUrl = form.photo_url || null;
    const richPayload = {
      title: form.title,
      content: form.content,
      mood: form.mood || null,
      mood_category: form.mood_category || null,
      sticker: form.sticker || null,
      photo_url: legacyPhotoUrl,
      media_items: compactMediaForDb(form.media_items),
      voice_recording: form.voice_recording
        ? { ...form.voice_recording, url: undefined }
        : null,
      music_track: form.music_track || null,
      stickers_data: form.stickers_data || [],
      entry_date: form.entry_date,
    };

    let updated: JournalEntry | null = null;

    const { data, error } = await supabase
      .from('journal_entries')
      .update(richPayload)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      if (isMissingColumnError(error)) {
        const { data: legacyData, error: legacyErr } = await supabase
          .from('journal_entries')
          .update({
            title: form.title,
            content: form.content,
            mood: form.mood || null,
            sticker: form.sticker || null,
            photo_url: legacyPhotoUrl,
            entry_date: form.entry_date,
          })
          .eq('id', id)
          .select()
          .single();
        if (legacyErr) throw legacyErr;
        updated = legacyData as JournalEntry;
      } else {
        throw error;
      }
    } else {
      updated = data as JournalEntry;
    }

    await saveEntryExtras({
      entryId: id,
      mood_category: form.mood_category,
      media_items: form.media_items,
      voice_recording: form.voice_recording,
      music_track: form.music_track,
      stickers_data: form.stickers_data,
      updatedAt: new Date().toISOString(),
    });

    if (updated.user_id) {
      logActivity(updated.user_id, 'journal_updated', 'journal', updated.id, {
        name: form.title || 'Journal Entry',
      }).catch(() => {});
    }

    return mergeWithExtras(updated, {
      [id]: {
        entryId: id,
        mood_category: form.mood_category,
        media_items: form.media_items,
        voice_recording: form.voice_recording,
        music_track: form.music_track,
        stickers_data: form.stickers_data,
        updatedAt: new Date().toISOString(),
      },
    });
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase.from('journal_entries').delete().eq('id', id);
    if (error) throw error;
    await deleteEntryExtras(id);
  },
};
