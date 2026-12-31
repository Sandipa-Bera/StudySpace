import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { addDays, format, parseISO } from 'date-fns';
import { useAuth } from '../hooks/useAuth';
import { getWeekStartISO, habitService } from '../services/habit.service';
import type { Habit, HabitCompletion, HabitFormData } from '../types';

const HABITS_CACHE_PREFIX = 'studyspace_habits_cache_v1_';
const WEEKS_CACHE_PREFIX = 'studyspace_habit_weeks_cache_v1_';

function readCachedHabits(userId: string): Habit[] {
  try {
    const raw = localStorage.getItem(`${HABITS_CACHE_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Habit[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCachedHabits(userId: string, habits: Habit[]): void {
  try {
    localStorage.setItem(`${HABITS_CACHE_PREFIX}${userId}`, JSON.stringify(habits));
  } catch {
    // Ignore storage quota errors
  }
}

function readCachedWeeks(userId: string): Record<string, HabitCompletion[]> {
  try {
    const raw = localStorage.getItem(`${WEEKS_CACHE_PREFIX}${userId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, HabitCompletion[]>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeCachedWeeks(userId: string, weeks: Record<string, HabitCompletion[]>): void {
  try {
    // Keep up to the most recent 16 cached weeks in localStorage
    const keys = Object.keys(weeks).sort().slice(-16);
    const trimmed: Record<string, HabitCompletion[]> = {};
    for (const k of keys) trimmed[k] = weeks[k];
    localStorage.setItem(`${WEEKS_CACHE_PREFIX}${userId}`, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

interface HabitContextValue {
  habits: Habit[];
  completionsByWeek: Record<string, HabitCompletion[]>;
  loadingHabits: boolean;
  loadingWeekKey: string | null;
  setupError: string;
  ensureHabitsLoaded: (force?: boolean) => Promise<void>;
  ensureWeekLoaded: (weekStartISO: string, force?: boolean) => Promise<void>;
  refreshAll: (currentWeekStartISO: string) => Promise<void>;
  createHabit: (form: HabitFormData) => Promise<Habit>;
  updateHabit: (habitId: string, form: HabitFormData) => Promise<Habit>;
  deleteHabit: (habitId: string) => Promise<{ archived: boolean }>;
  toggleCompletion: (
    weekStartISO: string,
    habitId: string,
    completedDateISO: string
  ) => Promise<boolean>;
}

const HabitContext = createContext<HabitContextValue | null>(null);

export function HabitProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [habits, setHabits] = useState<Habit[]>([]);
  const [completionsByWeek, setCompletionsByWeek] = useState<Record<string, HabitCompletion[]>>({});
  const [loadingHabits, setLoadingHabits] = useState(false);
  const [loadingWeekKey, setLoadingWeekKey] = useState<string | null>(null);
  const [setupError, setSetupError] = useState('');

  const hydratedUserRef = useRef<string | null>(null);
  const loadedHabitsRef = useRef<boolean>(false);
  const habitsInFlightRef = useRef<Promise<void> | null>(null);
  const loadedWeeksRef = useRef<Set<string>>(new Set());
  const inFlightTogglesRef = useRef<Set<string>>(new Set());

  const ensureHabitsLoaded = useCallback(
    async (force = false) => {
      if (!user) return;
      if (!force && loadedHabitsRef.current) return;
      if (habitsInFlightRef.current) return habitsInFlightRef.current;

      const hasCached = readCachedHabits(user.id).length > 0;
      if (!hasCached && !loadedHabitsRef.current) {
        setLoadingHabits(true);
      }
      setSetupError('');

      const req = habitService
        .getHabits(user.id)
        .then((list) => {
          loadedHabitsRef.current = true;
          setHabits(list);
          writeCachedHabits(user.id, list);
        })
        .catch((err) => {
          setSetupError(err instanceof Error ? err.message : 'Failed to load habits.');
        })
        .finally(() => {
          setLoadingHabits(false);
          habitsInFlightRef.current = null;
        });

      habitsInFlightRef.current = req;
      return req;
    },
    [user]
  );

  // Hydrate cached data synchronously & warm habits only during idle (or when HabitTrackerPage mounts)
  useEffect(() => {
    if (!user) {
      hydratedUserRef.current = null;
      loadedHabitsRef.current = false;
      habitsInFlightRef.current = null;
      loadedWeeksRef.current.clear();
      setHabits([]);
      setCompletionsByWeek({});
      setSetupError('');
      return;
    }

    if (hydratedUserRef.current === user.id) return;
    hydratedUserRef.current = user.id;
    loadedHabitsRef.current = false;

    const cachedHabits = readCachedHabits(user.id);
    const cachedWeeks = readCachedWeeks(user.id);
    if (cachedHabits.length > 0) setHabits(cachedHabits);
    if (Object.keys(cachedWeeks).length > 0) setCompletionsByWeek(cachedWeeks);
    setSetupError('');

    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const idleId = w.requestIdleCallback(() => {
        ensureHabitsLoaded().catch(() => {});
      }, { timeout: 3000 });
      return () => w.cancelIdleCallback?.(idleId);
    }

    const timer = window.setTimeout(() => {
      ensureHabitsLoaded().catch(() => {});
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [user, ensureHabitsLoaded]);

  const ensureWeekLoaded = useCallback(
    async (weekStartISO: string, force = false) => {
      if (!user) return;
      if (!force && loadedWeeksRef.current.has(weekStartISO)) return;

      const weekStart = parseISO(weekStartISO);
      const weekEndISO = format(addDays(weekStart, 6), 'yyyy-MM-dd');

      setLoadingWeekKey(weekStartISO);
      try {
        const list = await habitService.getWeekCompletions(
          user.id,
          weekStartISO,
          weekEndISO
        );
        loadedWeeksRef.current.add(weekStartISO);
        setCompletionsByWeek((prev) => {
          const next = { ...prev, [weekStartISO]: list };
          writeCachedWeeks(user.id, next);
          return next;
        });
        setSetupError('');
      } catch (err) {
        setSetupError(err instanceof Error ? err.message : 'Failed to load weekly progress.');
      } finally {
        setLoadingWeekKey((prev) => (prev === weekStartISO ? null : prev));
      }
    },
    [user]
  );

  const refreshAll = useCallback(
    async (currentWeekStartISO: string) => {
      if (!user) return;
      setSetupError('');
      setLoadingHabits(true);
      try {
        const weekStart = parseISO(currentWeekStartISO);
        const weekEndISO = format(addDays(weekStart, 6), 'yyyy-MM-dd');
        const [habitList, weekList] = await Promise.all([
          habitService.getHabits(user.id),
          habitService.getWeekCompletions(user.id, currentWeekStartISO, weekEndISO),
        ]);
        loadedWeeksRef.current.clear();
        loadedWeeksRef.current.add(currentWeekStartISO);
        setHabits(habitList);
        writeCachedHabits(user.id, habitList);
        setCompletionsByWeek((prev) => {
          const next = { ...prev, [currentWeekStartISO]: weekList };
          writeCachedWeeks(user.id, next);
          return next;
        });
      } catch (err) {
        setSetupError(err instanceof Error ? err.message : 'Failed to refresh habits.');
      } finally {
        setLoadingHabits(false);
      }
    },
    [user]
  );

  const createHabit = useCallback(
    async (form: HabitFormData): Promise<Habit> => {
      if (!user) throw new Error('You must be signed in to add a habit.');
      const nextSort =
        habits.reduce((max, h) => Math.max(max, h.sort_order), -1) + 1;
      const created = await habitService.createHabit(user.id, form, nextSort);
      setHabits((prev) => {
        const next = [...prev, created];
        writeCachedHabits(user.id, next);
        return next;
      });
      return created;
    },
    [user, habits]
  );

  const updateHabit = useCallback(
    async (habitId: string, form: HabitFormData): Promise<Habit> => {
      if (!user) throw new Error('You must be signed in to edit a habit.');
      const updated = await habitService.updateHabit(habitId, user.id, form);
      setHabits((prev) => {
        const next = prev.map((h) => (h.id === habitId ? updated : h));
        writeCachedHabits(user.id, next);
        return next;
      });
      return updated;
    },
    [user]
  );

  const deleteHabit = useCallback(
    async (habitId: string): Promise<{ archived: boolean }> => {
      if (!user) throw new Error('You must be signed in to delete a habit.');
      const result = await habitService.deleteOrArchiveHabit(habitId, user.id);
      setHabits((prev) => {
        const next = result.archived && result.habit
          ? prev.map((h) => (h.id === habitId ? result.habit! : h))
          : prev.filter((h) => h.id !== habitId);
        writeCachedHabits(user.id, next);
        return next;
      });
      return { archived: result.archived };
    },
    [user]
  );

  const toggleCompletion = useCallback(
    async (
      weekStartISO: string,
      habitId: string,
      completedDateISO: string
    ): Promise<boolean> => {
      if (!user) throw new Error('You must be signed in to track habits.');

      const key = `${habitId}:${completedDateISO}`;
      if (inFlightTogglesRef.current.has(key)) {
        const currentList = completionsByWeek[weekStartISO] || [];
        return currentList.some(
          (c) => c.habit_id === habitId && c.completed_date === completedDateISO
        );
      }

      inFlightTogglesRef.current.add(key);

      const previousWeekList = completionsByWeek[weekStartISO] || [];
      const existing = previousWeekList.find(
        (c) => c.habit_id === habitId && c.completed_date === completedDateISO
      );
      const nextCompleted = !existing;

      const optimisticEntry: HabitCompletion | null = nextCompleted
        ? {
            id: `opt_${key}`,
            habit_id: habitId,
            user_id: user.id,
            completed_date: completedDateISO,
            created_at: new Date().toISOString(),
          }
        : null;

      // Immediate UI update
      setCompletionsByWeek((prev) => {
        const base = prev[weekStartISO] || [];
        const updated = nextCompleted
          ? [...base.filter((c) => !(c.habit_id === habitId && c.completed_date === completedDateISO)), optimisticEntry!]
          : base.filter((c) => !(c.habit_id === habitId && c.completed_date === completedDateISO));
        const nextMap = { ...prev, [weekStartISO]: updated };
        writeCachedWeeks(user.id, nextMap);
        return nextMap;
      });

      try {
        const saved = await habitService.setCompletion(
          user.id,
          habitId,
          completedDateISO,
          nextCompleted
        );
        if (nextCompleted && saved) {
          setCompletionsByWeek((prev) => {
            const base = prev[weekStartISO] || [];
            const reconciled = base.map((c) =>
              c.habit_id === habitId && c.completed_date === completedDateISO ? saved : c
            );
            const nextMap = { ...prev, [weekStartISO]: reconciled };
            writeCachedWeeks(user.id, nextMap);
            return nextMap;
          });
        }
        return nextCompleted;
      } catch (err) {
        // Revert optimistic toggle if DB write fails
        setCompletionsByWeek((prev) => {
          const reverted = { ...prev, [weekStartISO]: previousWeekList };
          writeCachedWeeks(user.id, reverted);
          return reverted;
        });
        throw err;
      } finally {
        inFlightTogglesRef.current.delete(key);
      }
    },
    [user, completionsByWeek]
  );

  // Ensure current week has a valid key helper exported cleanly if needed
  void getWeekStartISO;

  return (
    <HabitContext.Provider
      value={{
        habits,
        completionsByWeek,
        loadingHabits,
        loadingWeekKey,
        setupError,
        ensureHabitsLoaded,
        ensureWeekLoaded,
        refreshAll,
        createHabit,
        updateHabit,
        deleteHabit,
        toggleCompletion,
      }}
    >
      {children}
    </HabitContext.Provider>
  );
}

export function useHabits(): HabitContextValue {
  const ctx = useContext(HabitContext);
  if (!ctx) {
    throw new Error('useHabits must be used inside HabitProvider');
  }
  return ctx;
}
