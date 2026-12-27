import { z } from "zod";
import { assertSameOriginIfPresent, requireCitizenUserId } from "@/lib/auth/citizen";
import { AppError, createRequestId, fail, ok } from "@/lib/errors";
import { getStore } from "@/lib/storage/store";

export const dynamic = "force-dynamic";

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const requestId = createRequestId();
  try {
    assertSameOriginIfPresent(req);
    const userId = await requireCitizenUserId();
    const { id } = await context.params;
    if (!z.uuid().safeParse(id).success) {
      throw new AppError({ code: "VALIDATION_ERROR", status: 400, message: "Invalid issue ID." });
    }

    const store = getStore();
    const result = await store.addSupport(id, userId);
    if (result.alreadySupported) {
      throw new AppError({
        code: "ALREADY_SUPPORTED",
        status: 409,
        message: "You have already supported this issue from this session.",
      });
    }

    return ok(result, 200, requestId);
  } catch (err) {
    return fail(err, requestId);
  }
}
