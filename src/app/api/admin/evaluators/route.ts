import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

async function verifyAdminCaller() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data: adminRow } = await supabase
    .from("admin_users")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();

  return adminRow ? user : null;
}

export async function POST(request: Request) {
  try {
    const adminCaller = await verifyAdminCaller();
    if (!adminCaller) {
      return NextResponse.json({ error: "Admin access required." }, { status: 403 });
    }

    const body = await request.json();
    const eventId = String(body.eventId ?? "").trim();
    const name = String(body.name ?? "").trim();
    const email = String(body.email ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const organization = String(body.organization ?? "").trim();
    const panelGroup = String(body.panelGroup ?? "").trim();
    const meetingLink = String(body.meetingLink ?? "").trim();

    if (!eventId || !name || !email || password.length < 6) {
      return NextResponse.json(
        { error: "Name, email, and a password of at least 6 characters are required." },
        { status: 400 }
      );
    }

    const adminClient = createAdminClient();

    // Prevent reusing an admin email as an evaluator
    const { data: adminConflict } = await adminClient
      .from("admin_users")
      .select("user_id")
      .eq("email", email)
      .maybeSingle();

    if (adminConflict) {
      return NextResponse.json(
        { error: "That email belongs to an Admin account. Use a separate email for evaluators." },
        { status: 400 }
      );
    }

    // Create Auth user (or reuse if user already exists in Auth)
    let userId: string | null = null;
    const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name },
    });

    if (created?.user) {
      userId = created.user.id;
    } else if (createErr) {
      const { data: listData } = await adminClient.auth.admin.listUsers({
        page: 1,
        perPage: 1000,
      });
      const existing = listData?.users.find(
        (u) => u.email?.toLowerCase() === email
      );
      if (!existing) {
        return NextResponse.json({ error: createErr.message }, { status: 400 });
      }
      userId = existing.id;
      await adminClient.auth.admin.updateUserById(userId, {
        password,
        user_metadata: { name },
      });
    }

    if (!userId) {
      return NextResponse.json(
        { error: "Could not provision evaluator account." },
        { status: 500 }
      );
    }

    const insertPayload: Record<string, string> = {
      event_id: eventId,
      user_id: userId,
      name,
      email,
      meeting_link: meetingLink,
    };
    if (organization) {
      insertPayload.organization = organization;
    }
    if (panelGroup) {
      insertPayload.panel_group = panelGroup;
    }

    let { data: inserted, error: insertErr } = await adminClient
      .from("evaluators")
      .insert(insertPayload)
      .select("*")
      .single();

    if (insertErr && insertErr.message.includes("panel_group")) {
      const retryPayload = { ...insertPayload };
      delete retryPayload.panel_group;
      const retry = await adminClient
        .from("evaluators")
        .insert(retryPayload)
        .select("*")
        .single();
      inserted = retry.data;
      insertErr = retry.error;
    }

    if (insertErr && insertErr.message.includes("organization")) {
      return NextResponse.json(
        {
          error:
            "Database needs supabase/06_conflict_check.sql run in Supabase SQL Editor before saving Organizer/College names.",
        },
        { status: 400 }
      );
    }

    if (insertErr) {
      return NextResponse.json({ error: insertErr.message }, { status: 400 });
    }

    return NextResponse.json({ evaluator: inserted }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create evaluator." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const adminCaller = await verifyAdminCaller();
    if (!adminCaller) {
      return NextResponse.json({ error: "Admin access required." }, { status: 403 });
    }

    const body = await request.json();
    const id = String(body.id ?? "").trim();
    const name = String(body.name ?? "").trim();
    const organization = String(body.organization ?? "").trim();
    const panelGroup = String(body.panelGroup ?? "").trim();
    const meetingLink = String(body.meetingLink ?? "").trim();

    if (!id || !name) {
      return NextResponse.json(
        { error: "Evaluator id and name are required." },
        { status: 400 }
      );
    }

    const adminClient = createAdminClient();
    const updatePayload: Record<string, string | number | null> = {
      name,
      meeting_link: meetingLink,
      organization,
    };

    if (body.panelGroup !== undefined) {
      updatePayload.panel_group = panelGroup;
    }
    if (body.specialty !== undefined) {
      updatePayload.specialty = String(body.specialty ?? "").trim();
    }
    if (body.availableFrom !== undefined) {
      updatePayload.available_from = body.availableFrom
        ? String(body.availableFrom).trim()
        : null;
    }
    if (body.availableTo !== undefined) {
      updatePayload.available_to = body.availableTo
        ? String(body.availableTo).trim()
        : null;
    }
    if (body.maxTeams !== undefined) {
      const parsedMax = Number(body.maxTeams);
      updatePayload.max_teams =
        Number.isFinite(parsedMax) && parsedMax > 0 ? Math.floor(parsedMax) : null;
    }

    let { data, error } = await adminClient
      .from("evaluators")
      .update(updatePayload)
      .eq("id", id)
      .select("*")
      .single();

    if (
      error &&
      (error.message.includes("organization") ||
        error.message.includes("panel_group") ||
        error.message.includes("specialty") ||
        error.message.includes("available_from") ||
        error.message.includes("max_teams"))
    ) {
      const fallbackPayload: Record<string, string> = {
        name,
        meeting_link: meetingLink,
      };
      if (organization && !error.message.includes("organization")) {
        fallbackPayload.organization = organization;
      }
      const retry = await adminClient
        .from("evaluators")
        .update(fallbackPayload)
        .eq("id", id)
        .select("*")
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ evaluator: data });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update evaluator." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const adminCaller = await verifyAdminCaller();
    if (!adminCaller) {
      return NextResponse.json({ error: "Admin access required." }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Evaluator id is required." }, { status: 400 });
    }

    const adminClient = createAdminClient();
    const { data: existing } = await adminClient
      .from("evaluators")
      .select("id, user_id")
      .eq("id", id)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json({ error: "Evaluator not found." }, { status: 404 });
    }

    const { error: delErr } = await adminClient
      .from("evaluators")
      .delete()
      .eq("id", id);

    if (delErr) {
      return NextResponse.json({ error: delErr.message }, { status: 400 });
    }

    // Delete Auth user only if they are no longer an evaluator in any other event or an admin
    const [{ count: otherEvalCount }, { count: adminCount }] = await Promise.all([
      adminClient
        .from("evaluators")
        .select("*", { count: "exact", head: true })
        .eq("user_id", existing.user_id),
      adminClient
        .from("admin_users")
        .select("*", { count: "exact", head: true })
        .eq("user_id", existing.user_id),
    ]);

    if ((otherEvalCount ?? 0) === 0 && (adminCount ?? 0) === 0) {
      await adminClient.auth.admin.deleteUser(existing.user_id);
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to remove evaluator." },
      { status: 500 }
    );
  }
}
