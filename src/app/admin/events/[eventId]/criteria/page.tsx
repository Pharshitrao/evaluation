import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { EventSubNav } from "@/components/admin/EventSubNav";
import { CriteriaModeManager } from "@/components/admin/CriteriaModeManager";
import type { ScoringMode } from "@/types/database";

export default async function EventCriteriaPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  await requireAdmin();
  const { eventId } = await params;
  const supabase = await createClient();

  const { data: event } = await supabase
    .from("events")
    .select("id, name, scoring_mode")
    .eq("id", eventId)
    .maybeSingle();

  if (!event) notFound();

  const initialMode: ScoringMode =
    event.scoring_mode === "rubric" ? "rubric" : "points";

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <EventSubNav eventId={eventId} eventName={event.name} />
      <CriteriaModeManager eventId={eventId} initialMode={initialMode} />
    </div>
  );
}
