export interface TcUserProfile {
  id: string;
  display_name: string;
  email: string;
}

export type TcConnectionStatus = 'pending' | 'accepted' | 'rejected' | 'cancelled';

export interface TcConnection {
  id: string;
  requester_id: string;
  receiver_id: string;
  status: TcConnectionStatus;
  created_at: string;
  updated_at: string;
  peer?: TcUserProfile;
}

export type TcTaskVisibility = 'private' | 'shared';
export type TcTaskKind = 'personal' | 'assigned';

export interface TcTaskShare {
  id: string;
  task_id: string;
  owner_id: string;
  shared_with_id: string;
  created_at: string;
  recipient?: TcUserProfile;
}

export interface TcTask {
  id: string;
  owner_id: string;
  task_kind?: TcTaskKind;
  title: string;
  description: string;
  visibility: TcTaskVisibility;
  is_completed: boolean;
  due_date: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  owner_profile?: TcUserProfile;
  shares?: TcTaskShare[];
}

export interface TcTaskForm {
  title: string;
  description: string;
  visibility: TcTaskVisibility;
  due_date: string;
  shared_with_ids?: string[];
}

export type TcAssignmentStatus =
  | 'pending_acceptance'
  | 'accepted'
  | 'declined'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export interface TcTaskAssignment {
  id: string;
  task_id: string;
  assigned_by: string;
  assigned_to: string;
  status: TcAssignmentStatus;
  due_date: string | null;
  assigned_at: string;
  completed_at: string | null;
  updated_at: string;
  task_title?: string | null;
  task_description?: string | null;
  task?: TcTask;
  assigner?: TcUserProfile;
  assignee?: TcUserProfile;
}

export interface TcConversation {
  id: string;
  participant_a: string;
  participant_b: string;
  last_message_at: string;
  last_message_preview: string;
  created_at: string;
  peer?: TcUserProfile;
  unread_count?: number;
}

export interface TcMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  read_at: string | null;
  created_at: string;
}

export type TcNotificationType =
  | 'connection_request'
  | 'connection_accepted'
  | 'task_assigned'
  | 'task_accepted'
  | 'task_declined'
  | 'task_completed'
  | 'task_updated'
  | 'task_shared'
  | 'new_message';

export interface TcNotification {
  id: string;
  recipient_id: string;
  actor_id: string | null;
  type: TcNotificationType;
  title: string;
  body: string;
  entity_type: 'connection' | 'assignment' | 'task' | 'conversation';
  entity_id: string | null;
  is_read: boolean;
  created_at: string;
}

export interface TcNotificationPreferences {
  user_id: string;
  push_enabled: boolean;
  show_message_preview: boolean;
  updated_at?: string;
}
