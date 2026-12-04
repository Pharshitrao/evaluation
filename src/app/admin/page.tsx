import { requireAdmin } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { EventManager } from "@/components/admin/EventManager";
import type { HackathonEvent } from "@/types/database";

export default async function AdminHomePage() {
  const [session, supabase] = await Promise.all([requireAdmin(), createClient()]);

  const { data: events, error } = await supabase
    .from("events")
    .select("*")
    .order("created_at", { ascending: false });

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <EventManager
        adminUserId={session.userId}
        initialEvents={(events ?? []) as HackathonEvent[]}
        initialError={error?.message ?? null}
      />
    </div>
  );
}
