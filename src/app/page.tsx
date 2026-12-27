import { HomeExplorer } from "@/components/map/home-explorer";
import { getServerEnv } from "@/lib/env/server";
import { getStore } from "@/lib/storage/store";
import type { DepartmentRecord, PublicIssueSummary } from "@/lib/domain/types";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const env = getServerEnv();
  let initialIssues: PublicIssueSummary[] = [];
  let departments: DepartmentRecord[] = [];
  let setupError: string | null = null;

  try {
    if (env.dataAdapter === "supabase" && !env.isSupabaseWriteConfigured) {
      setupError =
        "Supabase credentials are not configured yet. Add NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SECRET_KEY in .env.local (or set DATA_ADAPTER=memory for local E2E testing).";
    } else {
      const store = getStore();
      const [issueRes, deptRes] = await Promise.all([
        store.listIssues({ limit: 100 }),
        store.listDepartments(env.defaultCity),
      ]);
      initialIssues = issueRes.items;
      departments = deptRes;
    }
  } catch {
    setupError =
      "Could not load public issues right now. Check your Supabase connection and try refreshing.";
  }

  return (
    <HomeExplorer initialIssues={initialIssues} departments={departments} setupError={setupError} />
  );
}
