import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { EventSubNav } from "@/components/admin/EventSubNav";
import { CriteriaModeManager } from "@/components/admin/CriteriaModeManager";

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

  const { data: event } = await supabase
    .from("events")
    .select("id, name, total_rounds, current_round")
    .eq("id", eventId)
    .maybeSingle();

  if (!event) notFound();

  const totalRounds = event.total_rounds ?? 1;
  const currentRound = event.current_round ?? 1;
  const parsedRound = Number(round) || currentRound;
  const initialRound = Math.min(totalRounds, Math.max(1, parsedRound));

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <EventSubNav eventId={eventId} eventName={event.name} />
      <CriteriaModeManager
        eventId={eventId}
        initialRound={initialRound}
        totalRounds={totalRounds}
        currentRound={currentRound}
      />
    </div>
  );
}
