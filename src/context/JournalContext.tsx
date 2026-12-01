import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useAuth } from '../hooks/useAuth';
import { journalService } from '../services/journal.service';
import { todayISO } from '../utils/date';
import type { JournalEntry, JournalFormData } from '../types';

export type JournalPageView = 'list' | 'new' | 'edit' | 'detail' | 'date-entries';

export function createEmptyJournalForm(): JournalFormData {
  return {
    title: '',
    content: '',
    mood: '',
    mood_category: null,
    sticker: '',
    photo_url: '',
    media_items: [],
    voice_recording: null,
    music_track: null,
    stickers_data: [],
    entry_date: todayISO(),
  };
}

const CACHE_PREFIX = 'studyspace_journal_entries_cache_v1_';
const DRAFT_PREFIX = 'studyspace_journal_draft_v1_';

interface SavedDraft {
  mode: 'new' | 'edit';
  editEntryId: string | null;
  form: JournalFormData;
  updatedAt: number;
}

function readEntriesCache(userId: string): JournalEntry[] {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { entries?: JournalEntry[] };
    return Array.isArray(parsed.entries) ? parsed.entries : [];
  } catch {
    return [];
  }
}

function writeEntriesCache(userId: string, entries: JournalEntry[]): void {
  try {
    // Keep cache compact so huge inline base64 photo_urls don't exceed localStorage 5MB quota
    const compact = entries.map((e) => ({
      ...e,
      photo_url:
        e.photo_url && e.photo_url.length > 220_000 ? null : e.photo_url,
    }));
    localStorage.setItem(
      `${CACHE_PREFIX}${userId}`,
      JSON.stringify({ entries: compact, cachedAt: Date.now() })
    );
  } catch {
    // Fallback: store text/metadata without photo_url if quota exceeded
    try {
      const textOnly = entries.map((e) => ({ ...e, photo_url: null }));
      localStorage.setItem(
        `${CACHE_PREFIX}${userId}`,
        JSON.stringify({ entries: textOnly, cachedAt: Date.now() })
      );
    } catch {
      // Ignore quota failure
    }
  }
}

function readSavedDraft(userId: string): SavedDraft | null {
  try {
    const raw = localStorage.getItem(`${DRAFT_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedDraft;
    if (!parsed || !parsed.form) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSavedDraft(userId: string, draft: SavedDraft | null): void {
  try {
    if (!draft) {
      localStorage.removeItem(`${DRAFT_PREFIX}${userId}`);
    } else {
      const compactForm: JournalFormData = {
        ...draft.form,
        photo_url:
          draft.form.photo_url && draft.form.photo_url.length > 220_000
            ? ''
            : draft.form.photo_url,
      };
      localStorage.setItem(
        `${DRAFT_PREFIX}${userId}`,
        JSON.stringify({ ...draft, form: compactForm })
      );
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function hasDraftContent(form: JournalFormData): boolean {
  return (
    Boolean(form.title.trim()) ||
    Boolean(form.content.trim()) ||
    Boolean(form.mood) ||
    form.media_items.length > 0 ||
    Boolean(form.voice_recording) ||
    Boolean(form.music_track) ||
    form.stickers_data.length > 0
  );
}

interface JournalContextValue {
  entries: JournalEntry[];
  loading: boolean;
  isRefreshing: boolean;
  hasLoadedOnce: boolean;
  refreshEntries: () => Promise<JournalEntry[]>;
  createEntry: (form: JournalFormData) => Promise<JournalEntry>;
  updateEntry: (id: string, form: JournalFormData) => Promise<JournalEntry>;
  deleteEntry: (id: string) => Promise<void>;

  // Preserved UI / Navigation / Scroll / Draft State
  pageView: JournalPageView;
  setPageView: React.Dispatch<React.SetStateAction<JournalPageView>>;
  listMode: 'grid' | 'calendar';
  setListMode: React.Dispatch<React.SetStateAction<'grid' | 'calendar'>>;
  currentMonth: Date;
  setCurrentMonth: React.Dispatch<React.SetStateAction<Date>>;
  viewEntryId: string | null;
  setViewEntryId: React.Dispatch<React.SetStateAction<string | null>>;
  editEntryId: string | null;
  setEditEntryId: React.Dispatch<React.SetStateAction<string | null>>;
  selectedDateIds: string[];
  setSelectedDateIds: React.Dispatch<React.SetStateAction<string[]>>;
  selectedDateLabel: string;
  setSelectedDateLabel: React.Dispatch<React.SetStateAction<string>>;
  form: JournalFormData;
  setForm: React.Dispatch<React.SetStateAction<JournalFormData>>;
  draftRecovered: boolean;
  dismissDraftNotice: () => void;
  clearDraft: () => void;
  getListScrollTop: () => number;
  setListScrollTop: (y: number) => void;
  getDetailScrollTop: () => number;
  setDetailScrollTop: (y: number) => void;
}

const JournalContext = createContext<JournalContextValue | null>(null);

export function JournalProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();

  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(false);

  // Preserved Journal Page UI state
  const [pageView, setPageView] = useState<JournalPageView>('list');
  const [listMode, setListMode] = useState<'grid' | 'calendar'>('grid');
  const [currentMonth, setCurrentMonth] = useState<Date>(() => new Date());
  const [viewEntryId, setViewEntryId] = useState<string | null>(null);
  const [editEntryId, setEditEntryId] = useState<string | null>(null);
  const [selectedDateIds, setSelectedDateIds] = useState<string[]>([]);
  const [selectedDateLabel, setSelectedDateLabel] = useState<string>('');
  const [form, setForm] = useState<JournalFormData>(createEmptyJournalForm);
  const [draftRecovered, setDraftRecovered] = useState<boolean>(false);

  const listScrollRef = useRef<number>(0);
  const detailScrollRef = useRef<number>(0);
  const inFlightRef = useRef<Promise<JournalEntry[]> | null>(null);
  const hydratedUserRef = useRef<string | null>(null);

  const fetchFromNetwork = useCallback(
    async (userId: string, background: boolean): Promise<JournalEntry[]> => {
      if (inFlightRef.current) {
        return inFlightRef.current;
      }

      if (background) {
        setIsRefreshing(true);
      } else {
        setLoading(true);
      }

      const promise = journalService
        .getAll(userId)
        .then((fresh) => {
          setEntries(fresh);
          setHasLoadedOnce(true);
          writeEntriesCache(userId, fresh);
          return fresh;
        })
        .finally(() => {
          setLoading(false);
          setIsRefreshing(false);
          inFlightRef.current = null;
        });

      inFlightRef.current = promise;
      return promise;
    },
    []
  );

  // Hydrate immediately from cache + restore any unsaved draft on user session start
  useEffect(() => {
    if (!user) {
      hydratedUserRef.current = null;
      setEntries([]);
      setHasLoadedOnce(false);
      setLoading(false);
      setPageView('list');
      setViewEntryId(null);
      setEditEntryId(null);
      setForm(createEmptyJournalForm());
      setDraftRecovered(false);
      return;
    }

    if (hydratedUserRef.current === user.id) return;
    hydratedUserRef.current = user.id;

    // 1. Instant cache hydration (prevents full-page spinner if cached entries exist)
    const cached = readEntriesCache(user.id);
    if (cached.length > 0) {
      setEntries(cached);
      setLoading(false);
    }

    // 2. Recover any unfinished writing draft from previous session/refresh
    const savedDraft = readSavedDraft(user.id);
    if (savedDraft && hasDraftContent(savedDraft.form)) {
      setForm(savedDraft.form);
      setEditEntryId(savedDraft.editEntryId);
      setPageView(savedDraft.mode);
      setDraftRecovered(true);
    }

    // 3. Revalidate in background (blocking only if no cache exists)
    fetchFromNetwork(user.id, cached.length > 0).catch((err) => {
      console.error('[JournalProvider] initial fetch failed:', err);
    });
  }, [user, fetchFromNetwork]);

  // Auto-persist active editor drafts so writing is never lost on refresh/navigation
  useEffect(() => {
    if (!user) return;
    if (pageView === 'new' || pageView === 'edit') {
      if (hasDraftContent(form)) {
        writeSavedDraft(user.id, {
          mode: pageView,
          editEntryId,
          form,
          updatedAt: Date.now(),
        });
      }
    }
  }, [user, pageView, editEntryId, form]);

  const clearDraft = useCallback(() => {
    setDraftRecovered(false);
    if (user) {
      writeSavedDraft(user.id, null);
    }
  }, [user]);

  const dismissDraftNotice = useCallback(() => {
    setDraftRecovered(false);
  }, []);

  const refreshEntries = useCallback(async (): Promise<JournalEntry[]> => {
    if (!user) return [];
    return await fetchFromNetwork(user.id, entries.length > 0);
  }, [user, entries.length, fetchFromNetwork]);

  const createEntry = useCallback(
    async (data: JournalFormData): Promise<JournalEntry> => {
      if (!user) throw new Error('Not signed in');
      const created = await journalService.create(user.id, data);
      setEntries((prev) => {
        const next = [created, ...prev].sort((a, b) =>
          b.entry_date.localeCompare(a.entry_date)
        );
        writeEntriesCache(user.id, next);
        return next;
      });
      clearDraft();
      return created;
    },
    [user, clearDraft]
  );

  const updateEntry = useCallback(
    async (id: string, data: JournalFormData): Promise<JournalEntry> => {
      if (!user) throw new Error('Not signed in');
      const updated = await journalService.update(id, data);
      setEntries((prev) => {
        const next = prev
          .map((e) => (e.id === id ? updated : e))
          .sort((a, b) => b.entry_date.localeCompare(a.entry_date));
        writeEntriesCache(user.id, next);
        return next;
      });
      clearDraft();
      return updated;
    },
    [user, clearDraft]
  );

  const deleteEntry = useCallback(
    async (id: string): Promise<void> => {
      if (!user) throw new Error('Not signed in');
      await journalService.delete(id);
      setEntries((prev) => {
        const next = prev.filter((e) => e.id !== id);
        writeEntriesCache(user.id, next);
        return next;
      });
    },
    [user]
  );

  const getListScrollTop = useCallback(() => listScrollRef.current, []);
  const setListScrollTop = useCallback((y: number) => {
    listScrollRef.current = y;
  }, []);

  const getDetailScrollTop = useCallback(() => detailScrollRef.current, []);
  const setDetailScrollTop = useCallback((y: number) => {
    detailScrollRef.current = y;
  }, []);

  return (
    <JournalContext.Provider
      value={{
        entries,
        loading,
        isRefreshing,
        hasLoadedOnce,
        refreshEntries,
        createEntry,
        updateEntry,
        deleteEntry,
        pageView,
        setPageView,
        listMode,
        setListMode,
        currentMonth,
        setCurrentMonth,
        viewEntryId,
        setViewEntryId,
        editEntryId,
        setEditEntryId,
        selectedDateIds,
        setSelectedDateIds,
        selectedDateLabel,
        setSelectedDateLabel,
        form,
        setForm,
        draftRecovered,
        dismissDraftNotice,
        clearDraft,
        getListScrollTop,
        setListScrollTop,
        getDetailScrollTop,
        setDetailScrollTop,
      }}
    >
      {children}
    </JournalContext.Provider>
  );
}

export function useJournal(): JournalContextValue {
  const ctx = useContext(JournalContext);
  if (!ctx) {
    throw new Error('useJournal must be used within a JournalProvider');
  }
  return ctx;
}
