import { notFound } from "next/navigation";
import { requireEvaluator } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { EvaluationSheet } from "@/components/evaluator/EvaluationSheet";
import type {
  EvaluationCriterion,
  RubricBand,
  ScoringMode,
  Team,
} from "@/types/database";

export default async function EvaluateSlotPage({
  params,
}: {
  params: Promise<{ slotId: string }>;
}) {
  const session = await requireEvaluator();
  const { slotId } = await params;
  const supabase = await createClient();

  const { data: slot } = await supabase
    .from("slots")
    .select("*")
    .eq("id", slotId)
    .maybeSingle();

  if (!slot) notFound();

  const { data: evaluator } = await supabase
    .from("evaluators")
    .select("*")
    .eq("id", slot.evaluator_id)
    .eq("user_id", session.userId)
    .maybeSingle();

  if (!evaluator) notFound();

  const [eventRes, teamRes, criteriaRes, evalRes] = await Promise.all([
    supabase
      .from("events")
      .select("id, name, scoring_mode, rubric_title, rubric_bands")
      .eq("id", slot.event_id)
      .single(),
    supabase.from("teams").select("*").eq("id", slot.team_id).single(),
    supabase
      .from("evaluation_criteria")
      .select("*")
      .eq("event_id", slot.event_id)
      .order("sort_order", { ascending: true }),
    supabase
      .from("evaluations")
      .select("id, feedback, is_submitted")
      .eq("slot_id", slot.id)
      .maybeSingle(),
  ]);

  if (!eventRes.data || !teamRes.data) notFound();

  const initialScores: Record<string, number> = {};
  const initialBandIds: Record<string, string> = {};

  if (evalRes.data) {
    const { data: scoreRows } = await supabase
      .from("evaluation_scores")
      .select("criterion_id, score, selected_band_id")
      .eq("evaluation_id", evalRes.data.id);

    for (const row of scoreRows ?? []) {
      initialScores[row.criterion_id] = Number(row.score);
      if (row.selected_band_id) {
        initialBandIds[row.criterion_id] = row.selected_band_id;
      }
    }
  }

  const scoringMode: ScoringMode =
    eventRes.data.scoring_mode === "rubric" ? "rubric" : "points";
  const rubricBands = Array.isArray(eventRes.data.rubric_bands)
    ? ([...eventRes.data.rubric_bands] as RubricBand[]).sort(
        (a, b) => a.sort_order - b.sort_order
      )
    : [];

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <EvaluationSheet
        slotId={slot.id}
        eventId={slot.event_id}
        eventName={eventRes.data.name}
        scoringMode={scoringMode}
        rubricTitle={eventRes.data.rubric_title ?? ""}
        rubricBands={rubricBands}
        evaluatorId={evaluator.id}
        meetingLink={evaluator.meeting_link}
        slotDate={slot.slot_date}
        startTime={slot.start_time}
        endTime={slot.end_time}
        team={teamRes.data as Team}
        criteria={(criteriaRes.data ?? []) as EvaluationCriterion[]}
        initialEvaluation={evalRes.data}
        initialScores={initialScores}
        initialBandIds={initialBandIds}
      />
    </div>
  );
}
