import { requireAuthoritySession } from "@/lib/auth/authority";
import { assertSameOriginIfPresent } from "@/lib/auth/citizen";
import { getServerEnv } from "@/lib/env/server";
import { AppError, createRequestId, fail, ok } from "@/lib/errors";
import { getStore } from "@/lib/storage/store";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const requestId = createRequestId();
  try {
    assertSameOriginIfPresent(req);
    const env = getServerEnv();
    if (!env.allowDemoReset) {
      throw new AppError({
        code: "FORBIDDEN",
        status: 403,
        message:
          "Demo reset is disabled unless ALLOW_DEMO_RESET=true is explicitly set on the server.",
      });
    }
    await requireAuthoritySession();

    const store = getStore();
    if (!store.resetDemoData) {
      throw new AppError({
        code: "FORBIDDEN",
        status: 403,
        message: "Demo reset is only available for local in-memory demo environments.",
      });
    }
    await store.resetDemoData();
    return ok({ reset: true }, 200, requestId);
  } catch (err) {
    return fail(err, requestId);
  }
}
