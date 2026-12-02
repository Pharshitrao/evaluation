import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { UserRole } from "@/types/database";

export interface AuthSessionInfo {
  userId: string;
  email: string;
  role: UserRole | null;
  displayName: string;
}

/**
 * Reads the current authenticated Supabase user and determines whether they are Admin or Evaluator.
 */
export async function getAuthSessionInfo(): Promise<AuthSessionInfo | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data: adminRow } = await supabase
    .from("admin_users")
    .select("name, email")
    .eq("user_id", user.id)
    .maybeSingle();

  if (adminRow) {
    return {
      userId: user.id,
      email: user.email ?? adminRow.email,
      role: "admin",
      displayName: adminRow.name || "Admin",
    };
  }

  const { data: evaluatorRow } = await supabase
    .from("evaluators")
    .select("name, email")
    .eq("user_id", user.id)
    .limit(1)
    .maybeSingle();

  if (evaluatorRow) {
    return {
      userId: user.id,
      email: user.email ?? evaluatorRow.email,
      role: "evaluator",
      displayName: evaluatorRow.name || "Evaluator",
    };
  }

  return {
    userId: user.id,
    email: user.email ?? "",
    role: null,
    displayName: user.email ?? "User",
  };
}

/**
 * Ensures the caller is an authenticated Admin; redirects to /login/admin otherwise.
 */
export async function requireAdmin(): Promise<AuthSessionInfo> {
  const session = await getAuthSessionInfo();
  if (!session || session.role !== "admin") {
    redirect("/login/admin");
  }
  return session;
}

/**
 * Ensures the caller is an authenticated Evaluator; redirects to /login/evaluator otherwise.
 */
export async function requireEvaluator(): Promise<AuthSessionInfo> {
  const session = await getAuthSessionInfo();
  if (!session || session.role !== "evaluator") {
    redirect("/login/evaluator");
  }
  return session;
}
