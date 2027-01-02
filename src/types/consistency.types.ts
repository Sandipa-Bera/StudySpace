export type ConsistencyStatus = 'consistent' | 'inconsistent';

export interface ConsistencyGoal {
  id: string;
  user_id: string;
  name: string;
  target_year?: number | null;
  target_month?: number | null;
  created_at: string;
  updated_at: string;
}

export interface ConsistencyDailyLog {
  id: string;
  goal_id: string;
  user_id: string;
  entry_date: string; // YYYY-MM-DD
  status: ConsistencyStatus;
  created_at: string;
  updated_at: string;
}
