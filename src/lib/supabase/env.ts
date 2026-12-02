export function getSupabasePublicEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey || url.includes("your-project-url") || anonKey.includes("your-anon")) {
    throw new Error(
      "Supabase environment variables are missing. Please fill NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local and restart npm run dev."
    );
  }

  return { url, anonKey };
}

export function getSupabaseServiceRoleKey() {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey || serviceKey.includes("your-service-role")) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is missing in .env.local. Add it from Supabase -> Project Settings -> API and restart npm run dev."
    );
  }
  return serviceKey;
}
