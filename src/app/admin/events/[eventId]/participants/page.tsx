import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { EventSubNav } from "@/components/admin/EventSubNav";
import { ParticipantUploader } from "@/components/admin/ParticipantUploader";
import type { Team } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function EventParticipantsPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  await requireAdmin();
  const { eventId } = await params;
  const supabase = await createClient();

  const [eventRes, teamsRes] = await Promise.all([
    supabase.from("events").select("*").eq("id", eventId).maybeSingle(),
    supabase
      .from("teams")
      .select("*")
      .eq("event_id", eventId)
      .order("created_at", { ascending: true }),
  ]);

  const event = eventRes.data;
  if (!event) notFound();

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <EventSubNav eventId={eventId} eventName={event.name} />
      <ParticipantUploader
        eventId={eventId}
        initialConflictField={(event.conflict_field_key as string | undefined) ?? ""}
        initialTeams={(teamsRes.data ?? []) as Team[]}
      />
    </div>
  );
}
