export type CompareRuleMode = "off" | "avoid" | "require";

export type PanelTimingMode = "together" | "staggered";

export interface BreakInterval {
  id: string;
  label: string;
  start: string; // HH:MM
  end: string; // HH:MM
}

export interface EvaluatorScheduleRule {
  evaluatorId: string;
  panelGroup?: string; // e.g. "Panel 1", "Group A"
  availableFrom?: string; // HH:MM or ""
  availableTo?: string; // HH:MM or ""
  maxTeams?: number | null;
  preferredTracks?: string; // comma-separated keywords e.g. "Agentic AI, EdTech"
}

export interface ScheduleOptionsConfig {
  breaks?: BreakInterval[];
  autoBreakEvery?: number; // e.g. 5 = rest break after every 5 slots (0 = off)
  autoBreakMinutes?: number;
  cutoffTime?: string; // HH:MM or ""
  compareRuleMode?: CompareRuleMode;
  conflictFieldKey?: string;
  judgesPerTeam?: number;
  panelTimingMode?: PanelTimingMode;
  useEvaluatorGroups?: boolean;
  evaluatorRules?: Record<string, EvaluatorScheduleRule>;
  pinnedAssignments?: Array<{ team_id: string; evaluator_id: string }>;
}

export interface ParsedAiSchedulePlan {
  source: "gemini" | "built-in";
  summary: string;
  startTime?: string;
  minutesPerTeam?: number;
  gapMinutes?: number;
  cutoffTime?: string;
  judgesPerTeam?: number;
  compareRuleMode?: CompareRuleMode;
  breaks?: BreakInterval[];
  autoBreakEvery?: number;
  autoBreakMinutes?: number;
  evaluatorUpdates?: Array<{
    evaluatorId: string;
    evaluatorName: string;
    availableFrom?: string;
    availableTo?: string;
    maxTeams?: number | null;
    preferredTracks?: string;
  }>;
  teamLocks?: Array<{
    teamId: string;
    teamName: string;
    evaluatorId: string;
    evaluatorName: string;
  }>;
  warnings?: string[];
}
