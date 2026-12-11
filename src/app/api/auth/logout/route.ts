import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Signs out the current Supabase session on the server and clears auth cookies.
 */
export async function POST() {
  const supabase = await createClient();
  await supabase.auth.signOut();

  return NextResponse.json(
    { ok: true },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, private",
      },
    }
  );
}
