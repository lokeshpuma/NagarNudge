import { z } from "zod";
import { assertSameOriginIfPresent, requireCitizenUserId } from "@/lib/auth/citizen";
import { getServerEnv } from "@/lib/env/server";
import { AppError, createRequestId, fail, ok } from "@/lib/errors";
import { getStore } from "@/lib/storage/store";
import { sanitizeControlChars } from "@/lib/utils/format";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  reason: z.string().trim().min(5, "Please explain why the repair is incomplete.").max(400),
});

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const requestId = createRequestId();
  try {
    assertSameOriginIfPresent(req);
    const userId = await requireCitizenUserId();
    const { id } = await context.params;
    if (!z.uuid().safeParse(id).success) {
      throw new AppError({ code: "VALIDATION_ERROR", status: 400, message: "Invalid issue ID." });
    }

    const raw = await req.json().catch(() => ({}));
    const parsed = bodySchema.safeParse(raw);
    if (!parsed.success) {
      throw new AppError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Please explain briefly why the issue is still not fixed.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      });
    }

    const env = getServerEnv();
    const nextActionAt = new Date(Date.now() + (env.demoMode ? 10 : 3600) * 1000).toISOString();

    const store = getStore();
    const updated = await store.citizenDisputeFix({
      issueId: id,
      userId,
      reason: sanitizeControlChars(parsed.data.reason),
      nextActionAt,
    });

    return ok(updated, 200, requestId);
  } catch (err) {
    return fail(err, requestId);
  }
}
