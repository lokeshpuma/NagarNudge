import { requireAuthoritySession } from "@/lib/auth/authority";
import { assertSameOriginIfPresent } from "@/lib/auth/citizen";
import { runAgentTick } from "@/lib/agent/orchestrator";
import { createRequestId, fail, ok } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: Request) {
  const requestId = createRequestId();
  try {
    assertSameOriginIfPresent(req);
    await requireAuthoritySession();

    const summary = await runAgentTick({ triggerType: "manual", requestId });
    return ok(summary, 200, requestId);
  } catch (err) {
    return fail(err, requestId);
  }
}
