import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Refreshes expiring Supabase sessions and protects /admin and /evaluator routes.
 * Uses local ES256 JWK verification via getClaims() (~1ms) when token is fresh to avoid slow Auth round-trips.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    return response;
  }

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        response = NextResponse.next({
          request: {
            headers: request.headers,
          },
        });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  let authenticated = false;

  const { data: claimsData } = await supabase.auth.getClaims();
  const claims = claimsData?.claims as { sub?: string; exp?: number } | undefined;

  if (claims?.sub) {
    const nowSec = Math.floor(Date.now() / 1000);
    const secondsLeft = (claims.exp ?? 0) - nowSec;
    if (secondsLeft > 120) {
      authenticated = true;
    } else {
      // Refresh soon-to-expire token cleanly
      const {
        data: { user },
      } = await supabase.auth.getUser();
      authenticated = Boolean(user);
    }
  } else {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    authenticated = Boolean(user);
  }

  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/admin") && !authenticated) {
    const redirectRes = NextResponse.redirect(new URL("/login/admin", request.url));
    redirectRes.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
    return redirectRes;
  }

  if (pathname.startsWith("/evaluator") && !authenticated) {
    const redirectRes = NextResponse.redirect(new URL("/login/evaluator", request.url));
    redirectRes.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
    return redirectRes;
  }

  // Prevent browser Back-Forward Cache (BFCache) on protected & auth pages
  response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  response.headers.set("Pragma", "no-cache");
  response.headers.set("Expires", "0");

  return response;
}

export const config = {
  matcher: ["/admin/:path*", "/evaluator/:path*", "/login/:path*"],
};
