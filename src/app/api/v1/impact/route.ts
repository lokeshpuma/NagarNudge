import { createRequestId, fail, okCached } from "@/lib/errors";
import { getStore } from "@/lib/storage/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const requestId = createRequestId();
  try {
    const store = getStore();
    const metrics = await store.getImpactMetrics();
    return okCached(metrics, "public, s-maxage=15, stale-while-revalidate=30", requestId);
  } catch (err) {
    return fail(err, requestId);
  }
}
