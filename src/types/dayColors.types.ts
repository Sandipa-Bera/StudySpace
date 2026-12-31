export type DayColour = 'green' | 'red';

export interface DayColourEntry {
  id: string;
  user_id: string;
  entry_date: string; // Local YYYY-MM-DD
  colour: DayColour;
  created_at: string;
  updated_at: string;
}
