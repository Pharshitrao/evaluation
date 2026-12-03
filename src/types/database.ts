export type UserRole = "admin" | "evaluator";

export type EventStatus = "active" | "archived";

export type ScoringMode = "points" | "rubric";

export type RubricStatus = "draft" | "published";

export interface RubricBand {
  id: string;
  title: string;
  score: number;
  sort_order: number;
}

export interface HackathonEvent {
  id: string;
  name: string;
  description: string | null;
  event_date: string | null;
  start_time: string | null;
  minutes_per_team: number;
  gap_minutes: number;
  status: EventStatus;
  scoring_mode?: ScoringMode;
  rubric_title?: string;
  rubric_status?: RubricStatus;
  rubric_bands?: RubricBand[];
  created_by: string;
  created_at: string;
}

export interface EvaluationCriterion {
  id: string;
  event_id: string;
  name: string;
  max_score: number;
  weight_percent?: number;
  band_descriptions?: Record<string, string>;
  sort_order: number;
  created_at: string;
}

export interface Team {
  id: string;
  event_id: string;
  team_name: string;
  project_title: string;
  members: string;
  email: string;
  extra_details?: Record<string, string>;
  created_at: string;
}

export interface EvaluatorProfile {
  id: string;
  event_id: string;
  user_id: string;
  name: string;
  email: string;
  meeting_link: string;
  created_at: string;
}

export interface Slot {
  id: string;
  event_id: string;
  team_id: string;
  evaluator_id: string;
  slot_date: string;
  start_time: string;
  end_time: string;
  sort_order: number;
  created_at: string;
}

export interface Evaluation {
  id: string;
  slot_id: string;
  event_id: string;
  team_id: string;
  evaluator_id: string;
  feedback: string;
  total_score: number;
  is_submitted: boolean;
  updated_at: string;
  created_at: string;
}

export interface EvaluationScore {
  id: string;
  evaluation_id: string;
  criterion_id: string;
  score: number;
  selected_band_id?: string | null;
}
