import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getServerEnv } from "@/lib/env/server";
import { AppError } from "@/lib/errors";

export function getSupabaseAdminClient() {
  const env = getServerEnv();
  if (!env.supabaseUrl || !env.supabaseSecretKey) {
    throw new AppError({
      code: "SETUP_REQUIRED",
      status: 503,
      message:
        "Supabase server credentials are not configured yet. Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SECRET_KEY in .env.local.",
    });
  }

  return createClient(env.supabaseUrl, env.supabaseSecretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
