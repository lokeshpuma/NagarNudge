import { createBrowserClient } from "@supabase/ssr";
import { getClientEnv } from "@/lib/env/client";

let browserClient: ReturnType<typeof createBrowserClient> | null = null;

export function getSupabaseBrowserClient() {
  const env = getClientEnv();
  if (!env.supabaseUrl || !env.supabasePublishableKey) {
    return null;
  }

  if (!browserClient) {
    browserClient = createBrowserClient(env.supabaseUrl, env.supabasePublishableKey);
  }
  return browserClient;
}
