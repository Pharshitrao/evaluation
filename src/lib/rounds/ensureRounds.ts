import type { SupabaseClient } from "@supabase/supabase-js";
import type { EventRound } from "@/types/database";

const DEFAULT_CRITERIA_TEMPLATES = [
  { name: "Innovation", max_score: 10, weight_percent: 20, sort_order: 1 },
  { name: "Technical Depth", max_score: 10, weight_percent: 20, sort_order: 2 },
  { name: "Design/UX", max_score: 10, weight_percent: 20, sort_order: 3 },
  { name: "Impact", max_score: 10, weight_percent: 20, sort_order: 4 },
  { name: "Presentation", max_score: 10, weight_percent: 20, sort_order: 5 },
];

/**
 * Ensures `event_rounds` rows and default criteria exist for rounds 1..totalRounds.
 */
export async function ensureRoundsAndCriteria(
  supabase: SupabaseClient,
  eventId: string,
  totalRounds: number,
  currentRound = 1
): Promise<EventRound[]> {
  const safeTotal = Math.min(3, Math.max(1, totalRounds || 1));

  const { data: existingRounds } = await supabase
    .from("event_rounds")
    .select("*")
    .eq("event_id", eventId)
    .order("round_number", { ascending: true });

  const existingSet = new Set(
    (existingRounds ?? []).map((r: EventRound) => r.round_number)
  );

  for (let r = 1; r <= safeTotal; r += 1) {
    if (!existingSet.has(r)) {
      await supabase.from("event_rounds").upsert(
        {
          event_id: eventId,
          round_number: r,
          name: `Round ${r}`,
          scoring_mode: "points",
          criteria_status: "draft",
          status:
            r < currentRound
              ? "completed"
              : r === currentRound
              ? "active"
              : "upcoming",
        },
        { onConflict: "event_id,round_number" }
      );
    }

    const { count: critCount } = await supabase
      .from("evaluation_criteria")
      .select("*", { count: "exact", head: true })
      .eq("event_id", eventId)
      .eq("round_number", r);

    if ((critCount ?? 0) === 0) {
      await supabase.from("evaluation_criteria").insert(
        DEFAULT_CRITERIA_TEMPLATES.map((t) => ({
          event_id: eventId,
          round_number: r,
          name: t.name,
          max_score: t.max_score,
          weight_percent: t.weight_percent,
          sort_order: t.sort_order,
        }))
      );
    }
  }

  const { data: finalRounds } = await supabase
    .from("event_rounds")
    .select("*")
    .eq("event_id", eventId)
    .lte("round_number", safeTotal)
    .order("round_number", { ascending: true });

  return (finalRounds ?? []) as EventRound[];
}
