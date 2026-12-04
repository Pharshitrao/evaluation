import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { ensureRoundsAndCriteria } from "@/lib/rounds/ensureRounds";
import { EventSubNav } from "@/components/admin/EventSubNav";
import { CriteriaModeManager } from "@/components/admin/CriteriaModeManager";
import type { EvaluationCriterion, EventRound } from "@/types/database";

export default async function EventCriteriaPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ round?: string }>;
}) {
  await requireAdmin();
  const { eventId } = await params;
  const { round } = await searchParams;
  const supabase = await createClient();

  const [eventRes, roundsRes, criteriaRes, evalsRes] = await Promise.all([
    supabase
      .from("events")
      .select("id, name, total_rounds, current_round")
      .eq("id", eventId)
      .maybeSingle(),
    supabase
      .from("event_rounds")
      .select("*")
      .eq("event_id", eventId)
      .order("round_number", { ascending: true }),
    supabase
      .from("evaluation_criteria")
      .select("*")
      .eq("event_id", eventId)
      .order("sort_order", { ascending: true }),
    supabase.from("evaluations").select("round_number").eq("event_id", eventId),
  ]);

  const event = eventRes.data;
  if (!event) notFound();

  const totalRounds = Math.max(1, event.total_rounds ?? 1);
  const currentRound = Math.max(1, event.current_round ?? 1);
  const parsedRound = Number(round) || currentRound;
  const initialRound = Math.min(totalRounds, Math.max(1, parsedRound));

  const prefetchedRounds = (roundsRes.data ?? []) as EventRound[];
  let allCriteria = (criteriaRes.data ?? []) as EvaluationCriterion[];

  const initialRounds = await ensureRoundsAndCriteria(
    supabase,
    eventId,
    totalRounds,
    currentRound,
    {
      rounds: prefetchedRounds,
      criteriaRounds: allCriteria.map((c) => c.round_number ?? 1),
    }
  );

  // If missing criteria rows were just seeded for a newly added round, fetch updated list
  const seededCount = new Set(allCriteria.map((c) => c.round_number ?? 1)).size;
  if (seededCount < totalRounds) {
    const { data: refreshed } = await supabase
      .from("evaluation_criteria")
      .select("*")
      .eq("event_id", eventId)
      .order("sort_order", { ascending: true });
    allCriteria = (refreshed ?? []) as EvaluationCriterion[];
  }

  const initialCriteriaByRound: Record<number, EvaluationCriterion[]> = {};
  for (const c of allCriteria) {
    const rNum = c.round_number ?? 1;
    if (!initialCriteriaByRound[rNum]) initialCriteriaByRound[rNum] = [];
    initialCriteriaByRound[rNum].push(c);
  }

  const initialEvalCountsByRound: Record<number, number> = {};
  for (const ev of evalsRes.data ?? []) {
    const rNum = ev.round_number ?? 1;
    initialEvalCountsByRound[rNum] = (initialEvalCountsByRound[rNum] ?? 0) + 1;
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <EventSubNav eventId={eventId} eventName={event.name} />
      <CriteriaModeManager
        eventId={eventId}
        initialRound={initialRound}
        totalRounds={totalRounds}
        currentRound={currentRound}
        initialRounds={initialRounds}
        initialCriteriaByRound={initialCriteriaByRound}
        initialEvalCountsByRound={initialEvalCountsByRound}
      />
    </div>
  );
}
