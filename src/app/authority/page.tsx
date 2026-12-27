import { isAuthorityAuthenticated } from "@/lib/auth/authority";
import { getServerEnv } from "@/lib/env/server";
import { getStore } from "@/lib/storage/store";
import { AuthorityConsole } from "@/components/authority/authority-console";
import type { DepartmentRecord } from "@/lib/domain/types";

export const dynamic = "force-dynamic";

export default async function AuthorityPage() {
  const authenticated = await isAuthorityAuthenticated();
  const env = getServerEnv();
  let departments: DepartmentRecord[] = [];
  try {
    if (env.dataAdapter === "memory" || env.isSupabaseWriteConfigured) {
      departments = await getStore().listDepartments(env.defaultCity);
    }
  } catch {
    departments = [];
  }

  return <AuthorityConsole initialAuthenticated={authenticated} departments={departments} />;
}
