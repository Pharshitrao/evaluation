"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Award, LogOut } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ThemeToggle } from "./ThemeToggle";

interface NavUser {
  email: string;
  role: "admin" | "evaluator" | null;
}

/**
 * Top navigation bar shared across HackEval pages with live auth status and sign-out.
 */
export function Navbar() {
  const [navUser, setNavUser] = useState<NavUser | null>(null);

  useEffect(() => {
    let active = true;
    const supabase = createClient();

    async function loadUser() {
      const { data: claimsData } = await supabase.auth.getClaims();
      const claims = claimsData?.claims as
        | { sub?: string; email?: string }
        | undefined;

      let userId = claims?.sub ?? "";
      let userEmail = typeof claims?.email === "string" ? claims.email : "";

      if (!userId) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!active) return;
        if (!user) {
          setNavUser(null);
          return;
        }
        userId = user.id;
        userEmail = user.email ?? "";
      }

      if (!active) return;

      const [{ data: adminRow }, { data: evalRow }] = await Promise.all([
        supabase
          .from("admin_users")
          .select("user_id")
          .eq("user_id", userId)
          .maybeSingle(),
        supabase
          .from("evaluators")
          .select("id")
          .eq("user_id", userId)
          .limit(1)
          .maybeSingle(),
      ]);

      if (!active) return;
      if (adminRow) {
        setNavUser({ email: userEmail || "Admin", role: "admin" });
        return;
      }

      setNavUser({
        email: userEmail || "Evaluator",
        role: evalRow ? "evaluator" : null,
      });
    }

    loadUser();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(() => {
      loadUser();
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const handleSignOut = async () => {
    const supabase = createClient();
    await Promise.allSettled([
      supabase.auth.signOut(),
      fetch("/api/auth/logout", { method: "POST" }),
    ]);
    setNavUser(null);
    window.location.replace("/");
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-950/90">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900 dark:text-white"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <Award className="h-5 w-5" />
          </span>
          <span>HackEval</span>
        </Link>

        <nav className="flex items-center gap-2 sm:gap-3">
          {navUser ? (
            <>
              {navUser.role === "admin" && (
                <Link
                  href="/admin"
                  className="rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 sm:text-sm dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
                >
                  Admin Hub
                </Link>
              )}
              {navUser.role === "evaluator" && (
                <Link
                  href="/evaluator/slots"
                  className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 sm:text-sm dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
                >
                  My Slots
                </Link>
              )}
              <span className="hidden text-xs text-slate-500 md:inline dark:text-slate-400">
                {navUser.email}
              </span>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </>
          ) : (
            <>
              <Link
                href="/login/admin"
                className="rounded-lg px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Admin
              </Link>
              <Link
                href="/login/evaluator"
                className="rounded-lg px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Evaluator
              </Link>
            </>
          )}
          <ThemeToggle />
        </nav>
      </div>
    </header>
  );
}
