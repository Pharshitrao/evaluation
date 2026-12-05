import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { UserRole } from "@/types/database";

export interface AuthSessionInfo {
  userId: string;
  email: string;
  role: UserRole | null;
  displayName: string;
}

export interface EvaluatorSessionRow {
  id: string;
  event_id: string;
  name: string;
  email: string;
  meeting_link: string;
}

export interface EvaluatorAuthSession extends AuthSessionInfo {
  evaluatorRows: EvaluatorSessionRow[];
}

interface VerifiedAuthSubject {
  userId: string;
  email: string;
}

const getVerifiedAuthSubject = cache(
  async (): Promise<VerifiedAuthSubject | null> => {
    const supabase = await createClient();

    // Fast path: verify asymmetric JWT signature locally via cached JWK (~1ms)
    const { data: claimsData } = await supabase.auth.getClaims();
    const claims = claimsData?.claims as
      | { sub?: string; email?: string }
      | undefined;

    if (claims?.sub) {
      return {
        userId: claims.sub,
        email: typeof claims.email === "string" ? claims.email : "",
      };
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) return null;
    return {
      userId: user.id,
      email: user.email ?? "",
    };
  }
);

/**
 * Reads the current authenticated Supabase user and determines Admin or Evaluator role in parallel.
 */
export const getAuthSessionInfo = cache(
  async (): Promise<AuthSessionInfo | null> => {
    const authUser = await getVerifiedAuthSubject();
    if (!authUser) return null;

    const supabase = await createClient();
    const [{ data: adminRow }, { data: evaluatorRow }] = await Promise.all([
      supabase
        .from("admin_users")
        .select("name, email")
        .eq("user_id", authUser.userId)
        .maybeSingle(),
      supabase
        .from("evaluators")
        .select("name, email")
        .eq("user_id", authUser.userId)
        .limit(1)
        .maybeSingle(),
    ]);

    if (adminRow) {
      return {
        userId: authUser.userId,
        email: authUser.email || adminRow.email,
        role: "admin",
        displayName: adminRow.name || "Admin",
      };
    }

    if (evaluatorRow) {
      return {
        userId: authUser.userId,
        email: authUser.email || evaluatorRow.email,
        role: "evaluator",
        displayName: evaluatorRow.name || "Evaluator",
      };
    }

    return {
      userId: authUser.userId,
      email: authUser.email,
      role: null,
      displayName: authUser.email || "User",
    };
  }
);

/**
 * Verifies Admin access without redirecting (for JSON API Route Handlers).
 */
export async function verifyAdminRequest(): Promise<boolean> {
  const authUser = await getVerifiedAuthSubject();
  if (!authUser) return false;

  const supabase = await createClient();
  const { data: adminRow } = await supabase
    .from("admin_users")
    .select("user_id")
    .eq("user_id", authUser.userId)
    .maybeSingle();

  return Boolean(adminRow);
}

/**
 * Fast-path Admin verification: skips querying evaluators and deduplicates per request via React cache().
 */
export const requireAdmin = cache(async (): Promise<AuthSessionInfo> => {
  const authUser = await getVerifiedAuthSubject();
  if (!authUser) {
    redirect("/login/admin");
  }

  const supabase = await createClient();
  const { data: adminRow } = await supabase
    .from("admin_users")
    .select("name, email")
    .eq("user_id", authUser.userId)
    .maybeSingle();

  if (!adminRow) {
    redirect("/login/admin");
  }

  return {
    userId: authUser.userId,
    email: authUser.email || adminRow.email,
    role: "admin",
    displayName: adminRow.name || "Admin",
  };
});

/**
 * Fast-path Evaluator verification: fetches evaluator rows once per request via React cache().
 */
export const requireEvaluator = cache(
  async (): Promise<EvaluatorAuthSession> => {
    const authUser = await getVerifiedAuthSubject();
    if (!authUser) {
      redirect("/login/evaluator");
    }

    const supabase = await createClient();
    const { data: evaluatorRows } = await supabase
      .from("evaluators")
      .select("id, event_id, name, email, meeting_link")
      .eq("user_id", authUser.userId);

    const rows = (evaluatorRows ?? []) as EvaluatorSessionRow[];
    if (rows.length === 0) {
      redirect("/login/evaluator");
    }

    return {
      userId: authUser.userId,
      email: authUser.email || rows[0].email,
      role: "evaluator",
      displayName: rows[0].name || "Evaluator",
      evaluatorRows: rows,
    };
  }
);
