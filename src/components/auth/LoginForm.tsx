"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2, Lock, Mail, ShieldCheck, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ErrorBanner } from "@/components/ui/StatusBanner";
import type { UserRole } from "@/types/database";

interface LoginFormProps {
  role: UserRole;
}

/**
 * Shared role-aware login form that signs in via Supabase Auth and checks admin/evaluator table membership.
 */
export function LoginForm({ role }: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = role === "admin";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const supabase = createClient();
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (signInError || !data.user) {
        setError(signInError?.message ?? "Invalid email or password.");
        setLoading(false);
        return;
      }

      if (isAdmin) {
        const { data: adminRow, error: adminErr } = await supabase
          .from("admin_users")
          .select("user_id")
          .eq("user_id", data.user.id)
          .maybeSingle();

        if (adminErr || !adminRow) {
          await supabase.auth.signOut();
          setError(
            "This account is not registered as an Admin. Please use the Evaluator login or add this user to admin_users."
          );
          setLoading(false);
          return;
        }

        router.push("/admin");
        router.refresh();
      } else {
        const { data: evaluatorRow, error: evalErr } = await supabase
          .from("evaluators")
          .select("id")
          .eq("user_id", data.user.id)
          .limit(1)
          .maybeSingle();

        if (evalErr || !evaluatorRow) {
          await supabase.auth.signOut();
          setError(
            "No evaluator assignment found for this account. Ask your event Admin to add you as an evaluator."
          );
          setLoading(false);
          return;
        }

        router.push("/evaluator/slots");
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to sign in.");
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:py-16">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <div
          className={`flex h-12 w-12 items-center justify-center rounded-xl text-white ${
            isAdmin ? "bg-indigo-600" : "bg-emerald-600"
          }`}
        >
          {isAdmin ? <ShieldCheck className="h-6 w-6" /> : <Users className="h-6 w-6" />}
        </div>

        <h1 className="mt-4 text-2xl font-bold text-slate-900 dark:text-white">
          {isAdmin ? "Admin Sign In" : "Evaluator Sign In"}
        </h1>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
          {isAdmin
            ? "Sign in to manage hackathon events, evaluators, slots, and results."
            : "Sign in with the email and password provided by your event Admin."}
        </p>

        <div className="mt-5">
          <ErrorBanner message={error} onDismiss={() => setError(null)} />
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="email"
              className="block text-sm font-medium text-slate-700 dark:text-slate-200"
            >
              Email Address
            </label>
            <div className="relative mt-1.5">
              <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-sm font-medium text-slate-700 dark:text-slate-200"
            >
              Password
            </label>
            <div className="relative mt-1.5">
              <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className={`flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition disabled:opacity-60 ${
              isAdmin
                ? "bg-indigo-600 hover:bg-indigo-700"
                : "bg-emerald-600 hover:bg-emerald-700"
            }`}
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Signing in...
              </>
            ) : (
              `Sign in as ${isAdmin ? "Admin" : "Evaluator"}`
            )}
          </button>
        </form>

        <div className="mt-6 flex items-center justify-between border-t border-slate-200 pt-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <Link href="/" className="hover:underline">
            ← Back to Home
          </Link>
          <Link
            href={isAdmin ? "/login/evaluator" : "/login/admin"}
            className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
          >
            Switch to {isAdmin ? "Evaluator" : "Admin"} Login
          </Link>
        </div>
      </div>
    </div>
  );
}
