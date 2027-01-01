// ─── Database entity types ─────────────────────────────────

export interface Profile {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  theme: string;
  created_at: string;
  updated_at: string;
}

export interface ActivityLog {
  id: string;
  user_id: string;
  action_type: string;
  entity_type: string;
  entity_id: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

// ─── Auth types ────────────────────────────────────────────

export interface AuthUser {
  id: string;
  email: string | undefined;
}

export * from './journal.types';
export * from './diary.types';
export * from './taskConnect.types';
export * from './dayColors.types';
export * from './consistency.types';
export * from './videoJournal.types';
