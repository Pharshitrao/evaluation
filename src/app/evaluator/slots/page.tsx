import { requireEvaluator } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import {
  EvaluatorSlotsList,
  type EvaluatorSlotItem,
} from "@/components/evaluator/EvaluatorSlotsList";
import type { EvaluationMode } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function EvaluatorSlotsPage() {
  const session = await requireEvaluator();
  const supabase = await createClient();

  const evaluatorRows = session.evaluatorRows;
  const evaluatorMap = new Map(evaluatorRows.map((e) => [e.id, e]));
  const evaluatorIds = evaluatorRows.map((e) => e.id);
  const eventIds = Array.from(new Set(evaluatorRows.map((e) => e.event_id)));

  let items: EvaluatorSlotItem[] = [];

  if (evaluatorIds.length > 0 && eventIds.length > 0) {
    const [slotsRes, eventsRes, teamsRes, evalsRes] = await Promise.all([
      supabase
        .from("slots")
        .select("*")
        .in("evaluator_id", evaluatorIds)
        .order("round_number", { ascending: false })
        .order("slot_date", { ascending: true })
        .order("start_time", { ascending: true }),
      supabase.from("events").select("*").in("id", eventIds),
      supabase
        .from("teams")
        .select("id, team_name, project_title")
        .in("event_id", eventIds),
      supabase
        .from("evaluations")
        .select("slot_id, total_score, is_submitted")
        .in("evaluator_id", evaluatorIds),
    ]);

    const slots = slotsRes.data ?? [];
    const teamsData = teamsRes.data ?? [];

    const eventMap = new Map((eventsRes.data ?? []).map((e) => [e.id, e]));
    const teamMap = new Map(teamsData.map((t) => [t.id, t]));
    const evalMap = new Map((evalsRes.data ?? []).map((ev) => [ev.slot_id, ev]));

    items = slots
      .filter((s) => {
        const ev = eventMap.get(s.event_id);
        const activeRound = ev?.current_round ?? 1;
        return (s.round_number ?? 1) <= activeRound;
      })
      .map((s) => {
        const team = teamMap.get(s.team_id);
        const evProfile = evaluatorMap.get(s.evaluator_id);
        const evaluation = evalMap.get(s.id);
        const ev = eventMap.get(s.event_id);

        const evaluationMode: EvaluationMode =
          (ev as { evaluation_mode?: EvaluationMode } | undefined)?.evaluation_mode ===
          "online"
            ? "online"
            : "offline";

        return {
          slotId: s.id,
          roundNumber: s.round_number ?? 1,
          eventName: ev?.name ?? "Hackathon Event",
          evaluationMode,
          teamName: team?.team_name ?? "Assigned Team",
          projectTitle: team?.project_title ?? "",
          slotDate: s.slot_date,
          startTime: s.start_time,
          endTime: s.end_time,
          meetingLink:
            (s as { meeting_link?: string }).meeting_link ||
            evProfile?.meeting_link ||
            "",
          totalScore: evaluation ? Number(evaluation.total_score) : null,
          isSubmitted: evaluation?.is_submitted ?? false,
          hasEvaluation: Boolean(evaluation),
        };
      });
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <EvaluatorSlotsList evaluatorName={session.displayName} slots={items} />
    </div>
  );
}
