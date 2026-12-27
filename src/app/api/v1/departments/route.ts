import { getServerEnv } from "@/lib/env/server";
import { createRequestId, fail, okCached } from "@/lib/errors";
import { getStore } from "@/lib/storage/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const requestId = createRequestId();
  try {
    const env = getServerEnv();
    const store = getStore();
    const departments = await store.listDepartments(env.defaultCity);
    return okCached({ departments }, "public, s-maxage=60, stale-while-revalidate=120", requestId);
  } catch (err) {
    return fail(err, requestId);
  }
}
