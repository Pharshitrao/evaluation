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

export interface JudgeEvaluationEntry {
  slotId: string;
  evaluatorId: string;
  evaluatorName: string;
  evaluationId: string | null;
  totalScore: number;
  feedback: string;
  isSubmitted: boolean;
  criterionScores: Record<string, number>;
  criterionBands: Record<string, string | null>;
}

export interface LeaderboardRow {
  teamId: string;
  slotId: string | null;
  evaluationId: string | null;
  evaluatorId: string | null;
  evaluatorIds: string[];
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
  judgeEntries: JudgeEvaluationEntry[];
}

export interface RoundResultsSnapshot {
  roundNumber: number;
  scoringMode: ScoringMode;
  rubricBands: RubricBand[];
  criteria: EvaluationCriterion[];
  evaluatorsList: Array<{ id: string; name: string }>;
  rows: LeaderboardRow[];
  advancedTeamIds: string[];
  error: string | null;
}

/**
 * Loads and assembles leaderboard rows (supporting both single-judge and averaged multi-judge panels), criteria, and rubric metadata in one parallel batch.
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
      supabase
        .from("evaluators")
        .select("*")
        .eq("event_id", eventId)
        .order("created_at", { ascending: true }),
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
      evaluatorsList: [],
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
  const slotsByTeamId = new Map<string, Slot[]>();
  for (const s of loadedSlots) {
    const list = slotsByTeamId.get(s.team_id) ?? [];
    list.push(s);
    slotsByTeamId.set(s.team_id, list);
  }

  const evalBySlotId = new Map<string, Evaluation>();
  const evalsByTeamId = new Map<string, Evaluation[]>();
  for (const ev of loadedEvaluations) {
    evalBySlotId.set(ev.slot_id, ev);
    const list = evalsByTeamId.get(ev.team_id) ?? [];
    list.push(ev);
    evalsByTeamId.set(ev.team_id, list);
  }

  const combined: LeaderboardRow[] = loadedTeams.map((team) => {
    const teamSlots = slotsByTeamId.get(team.id) ?? [];
    const teamEvals = evalsByTeamId.get(team.id) ?? [];

    const judgeEntries: JudgeEvaluationEntry[] = [];
    const seenEvalIds = new Set<string>();

    for (const slot of teamSlots) {
      const ev = evalBySlotId.get(slot.id);
      if (ev) seenEvalIds.add(ev.id);
      const evalProfile =
        (ev && evaluatorMap.get(ev.evaluator_id)) ||
        evaluatorMap.get(slot.evaluator_id);
      judgeEntries.push({
        slotId: slot.id,
        evaluatorId: ev?.evaluator_id ?? slot.evaluator_id,
        evaluatorName: evalProfile?.name ?? "Evaluator",
        evaluationId: ev?.id ?? null,
        totalScore: ev ? Number(ev.total_score) : 0,
        feedback: ev?.feedback ?? "",
        isSubmitted: ev?.is_submitted ?? false,
        criterionScores: ev ? scoresByEvalId.get(ev.id) ?? {} : {},
        criterionBands: ev ? bandsByEvalId.get(ev.id) ?? {} : {},
      });
    }

    // Fallback for any evaluation whose slot wasn't matched
    for (const ev of teamEvals) {
      if (seenEvalIds.has(ev.id)) continue;
      const evalProfile = evaluatorMap.get(ev.evaluator_id);
      judgeEntries.push({
        slotId: ev.slot_id,
        evaluatorId: ev.evaluator_id,
        evaluatorName: evalProfile?.name ?? "Evaluator",
        evaluationId: ev.id,
        totalScore: Number(ev.total_score),
        feedback: ev.feedback ?? "",
        isSubmitted: ev.is_submitted,
        criterionScores: scoresByEvalId.get(ev.id) ?? {},
        criterionBands: bandsByEvalId.get(ev.id) ?? {},
      });
    }

    const firstEntry = judgeEntries[0];
    const startedEntries = judgeEntries.filter((e) => e.evaluationId !== null);
    const submittedEntries = judgeEntries.filter((e) => e.isSubmitted);

    let status: LeaderboardRow["status"] = "Pending";
    if (judgeEntries.length > 0 && submittedEntries.length === judgeEntries.length) {
      status = "Submitted";
    } else if (startedEntries.length > 0) {
      status = "Draft";
    }

    // Single judge stays exact; multi-judge averages across judges with started/submitted evaluations
    const avgTotalScore =
      startedEntries.length > 0
        ? startedEntries.reduce((sum, e) => sum + e.totalScore, 0) /
          startedEntries.length
        : 0;

    const averagedCriterionScores: Record<string, number> = {};
    if (startedEntries.length === 1) {
      Object.assign(averagedCriterionScores, startedEntries[0].criterionScores);
    } else if (startedEntries.length > 1) {
      for (const crit of loadedCriteria) {
        const vals = startedEntries
          .map((e) => e.criterionScores[crit.id])
          .filter((v) => v !== undefined);
        if (vals.length > 0) {
          averagedCriterionScores[crit.id] =
            vals.reduce((s, v) => s + v, 0) / vals.length;
        }
      }
    }

    const combinedEvaluatorName =
      judgeEntries.length === 0
        ? "Unassigned"
        : judgeEntries.length === 1
        ? judgeEntries[0].evaluatorName
        : judgeEntries
            .map(
              (j) =>
                `${j.evaluatorName} (${
                  j.evaluationId ? j.totalScore.toFixed(1) : "Pending"
                })`
            )
            .join(", ");

    const combinedFeedback =
      judgeEntries.length <= 1
        ? firstEntry?.feedback ?? ""
        : judgeEntries
            .filter((j) => j.feedback.trim() !== "")
            .map((j) => `[${j.evaluatorName}] ${j.feedback.trim()}`)
            .join(" | ");

    return {
      teamId: team.id,
      slotId: firstEntry?.slotId ?? null,
      evaluationId: firstEntry?.evaluationId ?? null,
      evaluatorId: firstEntry?.evaluatorId ?? null,
      evaluatorIds: Array.from(new Set(judgeEntries.map((j) => j.evaluatorId))),
      teamName: team.team_name,
      projectTitle: team.project_title,
      members: team.members,
      email: team.email,
      maxQualifiedRound: team.max_qualified_round ?? 1,
      evaluatorName: combinedEvaluatorName,
      status,
      totalScore: Number(avgTotalScore.toFixed(2)),
      feedback: combinedFeedback,
      criterionScores: averagedCriterionScores,
      criterionBands: firstEntry?.criterionBands ?? {},
      judgeEntries,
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
    evaluatorsList: loadedEvaluators.map((e) => ({ id: e.id, name: e.name })),
    rows: combined,
    advancedTeamIds,
    error: null,
  };
}
