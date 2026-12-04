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
 * Ensures `event_rounds` rows and default criteria exist for rounds 1..totalRounds using batch queries.
 */
export async function ensureRoundsAndCriteria(
  supabase: SupabaseClient,
  eventId: string,
  totalRounds: number,
  currentRound = 1,
  prefetched?: {
    rounds?: EventRound[];
    criteriaRounds?: number[];
  }
): Promise<EventRound[]> {
  const safeTotal = Math.max(1, Math.floor(totalRounds || 1));

  let existingRounds: EventRound[];
  let existingCriteriaRounds: Set<number>;

  if (prefetched?.rounds && prefetched?.criteriaRounds) {
    existingRounds = prefetched.rounds;
    existingCriteriaRounds = new Set(prefetched.criteriaRounds);
  } else {
    const [roundsRes, critRes] = await Promise.all([
      supabase
        .from("event_rounds")
        .select("*")
        .eq("event_id", eventId)
        .order("round_number", { ascending: true }),
      supabase
        .from("evaluation_criteria")
        .select("round_number")
        .eq("event_id", eventId),
    ]);

    existingRounds = (roundsRes.data ?? []) as EventRound[];
    existingCriteriaRounds = new Set(
      (critRes.data ?? []).map((row) => row.round_number ?? 1)
    );
  }

  const existingRoundNumbers = new Set(existingRounds.map((r) => r.round_number));
  const missingRounds: Array<{
    event_id: string;
    round_number: number;
    name: string;
    scoring_mode: "points";
    criteria_status: "draft";
    status: "upcoming" | "active" | "completed";
  }> = [];

  const missingCriteriaRows: Array<{
    event_id: string;
    round_number: number;
    name: string;
    max_score: number;
    weight_percent: number;
    sort_order: number;
  }> = [];

  for (let r = 1; r <= safeTotal; r += 1) {
    if (!existingRoundNumbers.has(r)) {
      missingRounds.push({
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
      });
    }

    if (!existingCriteriaRounds.has(r)) {
      for (const tmpl of DEFAULT_CRITERIA_TEMPLATES) {
        missingCriteriaRows.push({
          event_id: eventId,
          round_number: r,
          name: tmpl.name,
          max_score: tmpl.max_score,
          weight_percent: tmpl.weight_percent,
          sort_order: tmpl.sort_order,
        });
      }
    }
  }

  // Fast exit: all rounds & criteria already exist, skip any writes or re-fetch
  if (missingRounds.length === 0 && missingCriteriaRows.length === 0) {
    return existingRounds
      .filter((r) => r.round_number <= safeTotal)
      .sort((a, b) => a.round_number - b.round_number);
  }

  await Promise.all([
    missingRounds.length > 0
      ? supabase
          .from("event_rounds")
          .upsert(missingRounds, { onConflict: "event_id,round_number" })
      : Promise.resolve(),
    missingCriteriaRows.length > 0
      ? supabase.from("evaluation_criteria").insert(missingCriteriaRows)
      : Promise.resolve(),
  ]);

  const { data: finalRounds } = await supabase
    .from("event_rounds")
    .select("*")
    .eq("event_id", eventId)
    .lte("round_number", safeTotal)
    .order("round_number", { ascending: true });

  return (finalRounds ?? []) as EventRound[];
}
