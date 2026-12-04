import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { loadRoundResultsSnapshot } from "@/lib/results/buildRoundLeaderboard";
import { EventSubNav } from "@/components/admin/EventSubNav";
import { ResultsDashboard } from "@/components/admin/ResultsDashboard";

export default async function EventResultsPage({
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

  const totalRounds = Math.max(1, event.total_rounds ?? 1);
  const currentRound = Math.max(1, event.current_round ?? 1);
  const initialRound = Math.min(
    totalRounds,
    Math.max(1, Number(round) || currentRound)
  );

  const initialSnapshot = await loadRoundResultsSnapshot(
    supabase,
    eventId,
    initialRound
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <EventSubNav eventId={eventId} eventName={event.name} />
      <ResultsDashboard
        eventId={eventId}
        eventName={event.name}
        initialRound={initialRound}
        totalRounds={totalRounds}
        initialSnapshot={initialSnapshot}
      />
    </div>
  );
}
