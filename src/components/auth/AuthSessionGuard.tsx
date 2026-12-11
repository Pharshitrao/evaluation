"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import type { UserRole } from "@/types/database";

/**
 * Client-side guard for protected Admin and Evaluator routes.
 * Prevents browser Back-Forward Cache (BFCache) from displaying protected pages after sign-out.
 */
export function AuthSessionGuard({ role }: { role: UserRole }) {
  useEffect(() => {
    const loginPath = role === "admin" ? "/login/admin" : "/login/evaluator";
    const supabase = createClient();

    const verifyActiveSession = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        window.location.replace(loginPath);
      }
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        void verifyActiveSession();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void verifyActiveSession();
      }
    };

    window.addEventListener("pageshow", handlePageShow);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || !session) {
        window.location.replace(loginPath);
      }
    });

    return () => {
      window.removeEventListener("pageshow", handlePageShow);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      subscription.unsubscribe();
    };
  }, [role]);

  return null;
}
