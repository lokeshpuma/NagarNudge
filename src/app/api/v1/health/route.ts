import { getServerEnv } from "@/lib/env/server";
import { ok } from "@/lib/errors";

export const dynamic = "force-dynamic";

export async function GET() {
  const env = getServerEnv();
  return ok({
    status: "ok",
    adapter: env.dataAdapter,
    demoMode: env.demoMode,
    defaultCity: env.defaultCity,
    checks: {
      supabaseRead: env.dataAdapter === "memory" ? true : env.isSupabaseReadConfigured,
      supabaseWrite: env.dataAdapter === "memory" ? true : env.isSupabaseWriteConfigured,
      geminiConfigured: env.isGeminiConfigured,
      geminiModel: env.geminiModel,
      authorityConfigured: env.isAuthorityConfigured,
      cronConfigured: env.isCronConfigured,
    },
    setupRequired: env.dataAdapter === "supabase" && !env.isSupabaseWriteConfigured,
  });
}
