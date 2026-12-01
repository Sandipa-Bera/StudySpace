import type {
  JournalMediaItem,
  JournalMusic,
  JournalStickerPlacement,
  JournalVoiceRecording,
  MoodCategoryKey,
} from '../types';

const DB_NAME = 'studyspace_journal_media_v1';
const DB_VERSION = 1;
const BLOBS_STORE = 'media_blobs';
const EXTRAS_STORE = 'entry_extras';

export interface JournalEntryExtras {
  entryId: string;
  mood_category?: MoodCategoryKey | null;
  media_items?: JournalMediaItem[];
  voice_recording?: JournalVoiceRecording | null;
  music_track?: JournalMusic | null;
  stickers_data?: JournalStickerPlacement[];
  updatedAt: string;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not supported in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(BLOBS_STORE)) {
        db.createObjectStore(BLOBS_STORE);
      }
      if (!db.objectStoreNames.contains(EXTRAS_STORE)) {
        db.createObjectStore(EXTRAS_STORE, { keyPath: 'entryId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

export async function saveMediaBlob(key: string, blob: Blob): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(BLOBS_STORE, 'readwrite');
    tx.objectStore(BLOBS_STORE).put(blob, key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to save media blob'));
    };
  });
}

export async function getMediaBlob(key: string): Promise<Blob | null> {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(BLOBS_STORE, 'readonly');
      const req = tx.objectStore(BLOBS_STORE).get(key);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as Blob) || null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch (err) {
    console.warn('[journalMedia.db] getMediaBlob failed:', err);
    return null;
  }
}

export async function deleteMediaBlob(key: string): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(BLOBS_STORE, 'readwrite');
      tx.objectStore(BLOBS_STORE).delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch (err) {
    console.warn('[journalMedia.db] deleteMediaBlob failed:', err);
  }
}

export async function saveEntryExtras(extras: JournalEntryExtras): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(EXTRAS_STORE, 'readwrite');
      tx.objectStore(EXTRAS_STORE).put(extras);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch (err) {
    console.warn('[journalMedia.db] saveEntryExtras failed:', err);
  }
}

export async function getEntryExtras(entryId: string): Promise<JournalEntryExtras | null> {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(EXTRAS_STORE, 'readonly');
      const req = tx.objectStore(EXTRAS_STORE).get(entryId);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as JournalEntryExtras) || null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return null;
  }
}

export async function getAllEntryExtras(): Promise<Record<string, JournalEntryExtras>> {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(EXTRAS_STORE, 'readonly');
      const req = tx.objectStore(EXTRAS_STORE).getAll();
      req.onsuccess = () => {
        db.close();
        const map: Record<string, JournalEntryExtras> = {};
        const items = (req.result as JournalEntryExtras[]) || [];
        items.forEach((item) => {
          map[item.entryId] = item;
        });
        resolve(map);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return {};
  }
}

export async function deleteEntryExtras(entryId: string): Promise<void> {
  try {
    const existing = await getEntryExtras(entryId);
    if (existing) {
      const keysToDelete: string[] = [];
      existing.media_items?.forEach((m) => {
        if (m.storageKey) keysToDelete.push(m.storageKey);
      });
      if (existing.voice_recording?.storageKey) {
        keysToDelete.push(existing.voice_recording.storageKey);
      }
      await Promise.all(keysToDelete.map((k) => deleteMediaBlob(k)));
    }

    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(EXTRAS_STORE, 'readwrite');
      tx.objectStore(EXTRAS_STORE).delete(entryId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch (err) {
    console.warn('[journalMedia.db] deleteEntryExtras failed:', err);
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read blob'));
    reader.readAsDataURL(blob);
  });
}
