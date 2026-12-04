import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  Evaluation,
  EvaluationCriterion,
  EvaluationScore,
  EvaluatorProfile,
  EventRound,
  RubricBand,
  ScoringMode,
  Slot,
  Team,
} from "@/types/database";

export interface LeaderboardRow {
  teamId: string;
  slotId: string | null;
  evaluationId: string | null;
  evaluatorId: string | null;
  teamName: string;
  projectTitle: string;
  members: string;
  email: string;
  maxQualifiedRound: number;
  evaluatorName: string;
  status: "Submitted" | "Draft" | "Pending";
  totalScore: number;
  feedback: string;
  criterionScores: Record<string, number>;
  criterionBands: Record<string, string | null>;
}

export interface RoundResultsSnapshot {
  roundNumber: number;
  scoringMode: ScoringMode;
  rubricBands: RubricBand[];
  criteria: EvaluationCriterion[];
  rows: LeaderboardRow[];
  advancedTeamIds: string[];
  error: string | null;
}

/**
 * Loads and assembles leaderboard rows, criteria, and rubric metadata for a single round in one parallel batch.
 */
export async function loadRoundResultsSnapshot(
  supabase: SupabaseClient,
  eventId: string,
  roundNum: number
): Promise<RoundResultsSnapshot> {
  const [roundRes, criteriaRes, teamsRes, evalsProfRes, slotsRes, evalsRes, scoreRes] =
    await Promise.all([
      supabase
        .from("event_rounds")
        .select("*")
        .eq("event_id", eventId)
        .eq("round_number", roundNum)
        .maybeSingle(),
      supabase
        .from("evaluation_criteria")
        .select("*")
        .eq("event_id", eventId)
        .eq("round_number", roundNum)
        .order("sort_order", { ascending: true }),
      supabase.from("teams").select("*").eq("event_id", eventId),
      supabase.from("evaluators").select("*").eq("event_id", eventId),
      supabase
        .from("slots")
        .select("*")
        .eq("event_id", eventId)
        .eq("round_number", roundNum),
      supabase
        .from("evaluations")
        .select("*")
        .eq("event_id", eventId)
        .eq("round_number", roundNum),
      supabase
        .from("evaluation_scores")
        .select(
          "id, evaluation_id, criterion_id, score, selected_band_id, evaluations!inner(event_id, round_number)"
        )
        .eq("evaluations.event_id", eventId)
        .eq("evaluations.round_number", roundNum),
    ]);

  if (criteriaRes.error || teamsRes.error || evalsRes.error) {
    return {
      roundNumber: roundNum,
      scoringMode: "points",
      rubricBands: [],
      criteria: [],
      rows: [],
      advancedTeamIds: [],
      error:
        criteriaRes.error?.message ||
        teamsRes.error?.message ||
        evalsRes.error?.message ||
        "Could not load results.",
    };
  }

  const roundCfg = roundRes.data as EventRound | null;
  const loadedMode: ScoringMode =
    roundCfg?.scoring_mode === "rubric" ? "rubric" : "points";
  const loadedBands =
    roundCfg && Array.isArray(roundCfg.rubric_bands)
      ? [...roundCfg.rubric_bands].sort((a, b) => a.sort_order - b.sort_order)
      : [];

  const loadedCriteria = (criteriaRes.data ?? []) as EvaluationCriterion[];
  const loadedTeams = ((teamsRes.data ?? []) as Team[]).filter(
    (t) => (t.max_qualified_round ?? 1) >= roundNum
  );
  const loadedEvaluators = (evalsProfRes.data ?? []) as EvaluatorProfile[];
  const loadedSlots = (slotsRes.data ?? []) as Slot[];
  const loadedEvaluations = (evalsRes.data ?? []) as Evaluation[];

  const scoreRows = (scoreRes.data ?? []) as unknown as EvaluationScore[];
  const scoresByEvalId = new Map<string, Record<string, number>>();
  const bandsByEvalId = new Map<string, Record<string, string | null>>();

  for (const s of scoreRows) {
    const current = scoresByEvalId.get(s.evaluation_id) ?? {};
    current[s.criterion_id] = Number(s.score);
    scoresByEvalId.set(s.evaluation_id, current);

    const currentBands = bandsByEvalId.get(s.evaluation_id) ?? {};
    currentBands[s.criterion_id] = s.selected_band_id ?? null;
    bandsByEvalId.set(s.evaluation_id, currentBands);
  }

  const evaluatorMap = new Map(loadedEvaluators.map((e) => [e.id, e]));
  const slotByTeamId = new Map(loadedSlots.map((s) => [s.team_id, s]));
  const evalByTeamId = new Map(loadedEvaluations.map((ev) => [ev.team_id, ev]));

  const combined: LeaderboardRow[] = loadedTeams.map((team) => {
    const slot = slotByTeamId.get(team.id);
    const evaluation = evalByTeamId.get(team.id);
    const evaluator =
      (evaluation && evaluatorMap.get(evaluation.evaluator_id)) ||
      (slot && evaluatorMap.get(slot.evaluator_id));

    const status: LeaderboardRow["status"] = evaluation
      ? evaluation.is_submitted
        ? "Submitted"
        : "Draft"
      : "Pending";

    return {
      teamId: team.id,
      slotId: slot?.id ?? null,
      evaluationId: evaluation?.id ?? null,
      evaluatorId: evaluation?.evaluator_id ?? slot?.evaluator_id ?? null,
      teamName: team.team_name,
      projectTitle: team.project_title,
      members: team.members,
      email: team.email,
      maxQualifiedRound: team.max_qualified_round ?? 1,
      evaluatorName: evaluator?.name ?? "Unassigned",
      status,
      totalScore: evaluation ? Number(evaluation.total_score) : 0,
      feedback: evaluation?.feedback ?? "",
      criterionScores: evaluation
        ? scoresByEvalId.get(evaluation.id) ?? {}
        : {},
      criterionBands: evaluation
        ? bandsByEvalId.get(evaluation.id) ?? {}
        : {},
    };
  });

  combined.sort(
    (a, b) => b.totalScore - a.totalScore || a.teamName.localeCompare(b.teamName)
  );

  const advancedTeamIds = combined
    .filter((r) => r.maxQualifiedRound >= roundNum + 1)
    .map((r) => r.teamId);

  return {
    roundNumber: roundNum,
    scoringMode: loadedMode,
    rubricBands: loadedBands,
    criteria: loadedCriteria,
    rows: combined,
    advancedTeamIds,
    error: null,
  };
}
