import "server-only";
import { getServerEnv } from "@/lib/env/server";
import { getMemoryStore } from "@/lib/storage/memory-store";
import { SupabaseStore } from "@/lib/storage/supabase-store";
import type { NagarNudgeStore } from "@/lib/storage/types";

let supabaseStoreInstance: SupabaseStore | null = null;

export function getStore(): NagarNudgeStore {
  const env = getServerEnv();
  if (env.dataAdapter === "memory") {
    return getMemoryStore();
  }
  if (!supabaseStoreInstance) {
    supabaseStoreInstance = new SupabaseStore();
  }
  return supabaseStoreInstance;
}
