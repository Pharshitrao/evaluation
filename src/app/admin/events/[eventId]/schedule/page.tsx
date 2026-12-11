import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { EventSubNav } from "@/components/admin/EventSubNav";
import { SlotScheduler } from "@/components/admin/SlotScheduler";
import type { EvaluatorProfile, HackathonEvent, Slot, Team } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function EventSchedulePage({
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

  const [eventRes, teamsRes, evaluatorsRes, slotsRes] = await Promise.all([
    supabase.from("events").select("*").eq("id", eventId).maybeSingle(),
    supabase
      .from("teams")
      .select("*")
      .eq("event_id", eventId)
      .order("created_at", { ascending: true }),
    supabase
      .from("evaluators")
      .select("*")
      .eq("event_id", eventId)
      .order("created_at", { ascending: true }),
    supabase
      .from("slots")
      .select("*")
      .eq("event_id", eventId)
      .order("slot_date", { ascending: true })
      .order("start_time", { ascending: true }),
  ]);

  const event = eventRes.data as HackathonEvent | null;
  if (!event) notFound();

  const totalRounds = Math.max(1, event.total_rounds ?? 1);
  const currentRound = Math.max(1, event.current_round ?? 1);
  const initialRound = Math.min(
    totalRounds,
    Math.max(1, Number(round) || currentRound)
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <EventSubNav eventId={eventId} eventName={event.name} />
      <SlotScheduler
        eventId={eventId}
        initialRound={initialRound}
        totalRounds={totalRounds}
        initialEvent={event}
        initialTeams={(teamsRes.data ?? []) as Team[]}
        initialEvaluators={(evaluatorsRes.data ?? []) as EvaluatorProfile[]}
        initialSlots={(slotsRes.data ?? []) as Slot[]}
      />
    </div>
  );
}
