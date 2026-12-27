"use client";

import { getSupabaseBrowserClient } from "@/lib/supabase/browser";

/**
 * Ensures a lazy anonymous session exists before a citizen creates a draft,
 * supports an issue, or confirms/disputes a fix.
 */
export async function ensureAnonymousSession(): Promise<boolean> {
  const supabase = getSupabaseBrowserClient();
  if (supabase) {
    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData.session?.user) {
      return true;
    }
    const { error } = await supabase.auth.signInAnonymously();
    return !error;
  }

  // When running without Supabase (explicit DATA_ADAPTER=memory test mode),
  // request a scoped anonymous test session cookie from the server.
  const res = await fetch("/api/v1/session", { method: "POST" });
  return res.ok;
}
