import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Step 2 verification endpoint: checks that .env.local keys work and all tables exist.
 */
export async function GET() {
  try {
    const admin = createAdminClient();
    const { data: events, error: eventsError } = await admin
      .from("events")
      .select("id")
      .limit(1);

    if (eventsError) {
      return NextResponse.json(
        { ok: false, error: eventsError.message },
        { status: 500 }
      );
    }

    const { count: adminCount, error: adminError } = await admin
      .from("admin_users")
      .select("*", { count: "exact", head: true });

    if (adminError) {
      return NextResponse.json(
        { ok: false, error: adminError.message },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      message: "Supabase connected and database schema is ready!",
      tablesChecked: ["events", "admin_users"],
      sampleEventsFound: events?.length ?? 0,
      adminAccountsRegistered: adminCount ?? 0,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
