import { addDays, format, startOfWeek } from 'date-fns';
import { supabase } from '../lib/supabase';
import type { Habit, HabitCompletion, HabitFormData } from '../types';

export interface WeekDayInfo {
  date: Date;
  iso: string; // Local YYYY-MM-DD
  dayShort: string; // Mon, Tue, ...
  dayFull: string; // Monday, Tuesday, ...
  dayNumber: string; // 1..31
  isToday: boolean;
}

export function getMondayStart(anchor: Date): Date {
  return startOfWeek(anchor, { weekStartsOn: 1 });
}

export function getWeekStartISO(anchor: Date): string {
  return format(getMondayStart(anchor), 'yyyy-MM-dd');
}

export function getWeekDays(anchor: Date): WeekDayInfo[] {
  const monday = getMondayStart(anchor);
  const todayStr = format(new Date(), 'yyyy-MM-dd');

  return Array.from({ length: 7 }, (_, idx) => {
    const d = addDays(monday, idx);
    const iso = format(d, 'yyyy-MM-dd');
    return {
      date: d,
      iso,
      dayShort: format(d, 'EEE'),
      dayFull: format(d, 'EEEE'),
      dayNumber: format(d, 'd'),
      isToday: iso === todayStr,
    };
  });
}

export function formatWeekRangeLabel(anchor: Date): string {
  const monday = getMondayStart(anchor);
  const sunday = addDays(monday, 6);
  const sameMonth = monday.getMonth() === sunday.getMonth();
  const sameYear = monday.getFullYear() === sunday.getFullYear();

  if (sameMonth && sameYear) {
    return `${format(monday, 'MMM d')} – ${format(sunday, 'd, yyyy')}`;
  }
  if (sameYear) {
    return `${format(monday, 'MMM d')} – ${format(sunday, 'MMM d, yyyy')}`;
  }
  return `${format(monday, 'MMM d, yyyy')} – ${format(sunday, 'MMM d, yyyy')}`;
}

function formatHabitError(err: unknown, fallback: string): Error {
  const e = err as { code?: string; message?: string };
  const msg = e?.message || '';
  if (e?.code === '42P01' || e?.code === 'PGRST205' || msg.includes('schema cache')) {
    return new Error(
      'Habit Tracker database tables are not set up yet. Please run supabase/habit_tracker_migration.sql in your Supabase SQL Editor.'
    );
  }
  return new Error(msg || fallback);
}

export const habitService = {
  async getHabits(userId: string): Promise<Habit[]> {
    const { data, error } = await supabase
      .from('habits')
      .select('*')
      .eq('user_id', userId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });

    if (error) throw formatHabitError(error, 'Failed to load habits.');
    return (data || []) as Habit[];
  },

  async createHabit(userId: string, form: HabitFormData, sortOrder = 0): Promise<Habit> {
    const trimmedName = form.name.trim();
    if (!trimmedName) throw new Error('Please enter a habit name.');

    const { data, error } = await supabase
      .from('habits')
      .insert({
        user_id: userId,
        name: trimmedName,
        icon: form.icon || '🌸',
        color: form.color || '#C47E79',
        sort_order: sortOrder,
      })
      .select()
      .single();

    if (error) throw formatHabitError(error, 'Failed to create habit.');
    return data as Habit;
  },

  async updateHabit(habitId: string, userId: string, form: HabitFormData): Promise<Habit> {
    const trimmedName = form.name.trim();
    if (!trimmedName) throw new Error('Please enter a habit name.');

    const { data, error } = await supabase
      .from('habits')
      .update({
        name: trimmedName,
        icon: form.icon || '🌸',
        color: form.color || '#C47E79',
      })
      .eq('id', habitId)
      .eq('user_id', userId)
      .select()
      .single();

    if (error) throw formatHabitError(error, 'Failed to update habit.');
    return data as Habit;
  },

  /**
   * Preserves historical habit progress:
   * - If the habit has saved completion records, archive it instead of deleting rows.
   * - If it has zero recorded completions, remove it cleanly.
   */
  async deleteOrArchiveHabit(
    habitId: string,
    userId: string
  ): Promise<{ archived: boolean; habit?: Habit }> {
    const { count, error: countErr } = await supabase
      .from('habit_completions')
      .select('id', { count: 'exact', head: true })
      .eq('habit_id', habitId)
      .eq('user_id', userId);

    if (countErr) throw formatHabitError(countErr, 'Failed to check habit history.');

    if ((count || 0) > 0) {
      const { data, error } = await supabase
        .from('habits')
        .update({
          is_archived: true,
          archived_at: new Date().toISOString(),
        })
        .eq('id', habitId)
        .eq('user_id', userId)
        .select()
        .single();

      if (error) throw formatHabitError(error, 'Failed to archive habit.');
      return { archived: true, habit: data as Habit };
    }

    const { error } = await supabase
      .from('habits')
      .delete()
      .eq('id', habitId)
      .eq('user_id', userId);

    if (error) throw formatHabitError(error, 'Failed to delete habit.');
    return { archived: false };
  },

  async getWeekCompletions(
    userId: string,
    weekStartISO: string,
    weekEndISO: string
  ): Promise<HabitCompletion[]> {
    const { data, error } = await supabase
      .from('habit_completions')
      .select('*')
      .eq('user_id', userId)
      .gte('completed_date', weekStartISO)
      .lte('completed_date', weekEndISO)
      .order('completed_date', { ascending: true });

    if (error) throw formatHabitError(error, 'Failed to load weekly habit completions.');
    return (data || []) as HabitCompletion[];
  },

  async setCompletion(
    userId: string,
    habitId: string,
    completedDateISO: string,
    completed: boolean
  ): Promise<HabitCompletion | null> {
    if (completed) {
      const { data, error } = await supabase
        .from('habit_completions')
        .upsert(
          {
            habit_id: habitId,
            user_id: userId,
            completed_date: completedDateISO,
          },
          { onConflict: 'habit_id,completed_date' }
        )
        .select()
        .single();

      if (error) throw formatHabitError(error, 'Failed to save habit completion.');
      return data as HabitCompletion;
    }

    const { error } = await supabase
      .from('habit_completions')
      .delete()
      .eq('habit_id', habitId)
      .eq('user_id', userId)
      .eq('completed_date', completedDateISO);

    if (error) throw formatHabitError(error, 'Failed to undo habit completion.');
    return null;
  },
};
