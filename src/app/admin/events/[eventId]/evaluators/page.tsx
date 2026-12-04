import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { EventSubNav } from "@/components/admin/EventSubNav";
import { EvaluatorManager } from "@/components/admin/EvaluatorManager";
import type { EvaluatorProfile } from "@/types/database";

export default async function EventEvaluatorsPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  await requireAdmin();
  const { eventId } = await params;
  const supabase = await createClient();

  const [eventRes, evaluatorsRes] = await Promise.all([
    supabase.from("events").select("id, name").eq("id", eventId).maybeSingle(),
    supabase
      .from("evaluators")
      .select("*")
      .eq("event_id", eventId)
      .order("created_at", { ascending: true }),
  ]);

  const event = eventRes.data;
  if (!event) notFound();

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <EventSubNav eventId={eventId} eventName={event.name} />
      <EvaluatorManager
        eventId={eventId}
        initialEvaluators={(evaluatorsRes.data ?? []) as EvaluatorProfile[]}
      />
    </div>
  );
}
