export type UserRole = "admin" | "evaluator";

export type EventStatus = "active" | "archived";

export type EvaluationMode = "offline" | "online";

export type ScoringMode = "points" | "rubric";

export type RubricStatus = "draft" | "published";

export type RoundStatus = "upcoming" | "active" | "completed";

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
  evaluation_mode?: EvaluationMode;
  total_rounds?: number;
  current_round?: number;
  conflict_field_key?: string;
  scoring_mode?: ScoringMode;
  rubric_title?: string;
  rubric_status?: RubricStatus;
  rubric_bands?: RubricBand[];
  created_by: string;
  created_at: string;
}

export interface EventRound {
  id: string;
  event_id: string;
  round_number: number;
  name: string;
  scoring_mode: ScoringMode;
  criteria_status: RubricStatus;
  rubric_title: string;
  rubric_bands: RubricBand[];
  status: RoundStatus;
  judges_per_team?: number;
  created_at: string;
}

export interface EvaluationCriterion {
  id: string;
  event_id: string;
  round_number?: number;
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
  max_qualified_round?: number;
  created_at: string;
}

export interface EvaluatorProfile {
  id: string;
  event_id: string;
  user_id: string;
  name: string;
  email: string;
  organization?: string;
  panel_group?: string;
  specialty?: string;
  available_from?: string | null;
  available_to?: string | null;
  max_teams?: number | null;
  meeting_link: string;
  created_at: string;
}

export interface Slot {
  id: string;
  event_id: string;
  round_number?: number;
  team_id: string;
  evaluator_id: string;
  slot_date: string;
  start_time: string;
  end_time: string;
  meeting_link?: string;
  sort_order: number;
  created_at: string;
}

export interface Evaluation {
  id: string;
  slot_id: string;
  event_id: string;
  round_number?: number;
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
