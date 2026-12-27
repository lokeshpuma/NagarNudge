import { requireCronSecret } from "@/lib/auth/cron";
import { runAgentTick } from "@/lib/agent/orchestrator";
import { createRequestId, fail, ok } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: Request) {
  const requestId = createRequestId();
  try {
    requireCronSecret(req);
    await enforceRateLimit({
      keyHash: "cron_tick",
      routeKey: "agent_tick",
      windowSeconds: 30,
      limit: 2,
      message: "Agent tick rate limit exceeded. Wait briefly before triggering again.",
    });

    const summary = await runAgentTick({ triggerType: "cron", requestId });
    return ok(summary, 200, requestId);
  } catch (err) {
    return fail(err, requestId);
  }
}
