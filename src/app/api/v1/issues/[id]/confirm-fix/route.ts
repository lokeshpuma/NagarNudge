import { z } from "zod";
import { assertSameOriginIfPresent, requireCitizenUserId } from "@/lib/auth/citizen";
import { AppError, createRequestId, fail, ok } from "@/lib/errors";
import { getStore } from "@/lib/storage/store";
import { sanitizeControlChars } from "@/lib/utils/format";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  note: z.string().max(400).optional(),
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
        message: "Invalid confirmation payload.",
      });
    }

    const store = getStore();
    const updated = await store.citizenConfirmFix({
      issueId: id,
      userId,
      note: parsed.data.note ? sanitizeControlChars(parsed.data.note) : undefined,
    });

    return ok(updated, 200, requestId);
  } catch (err) {
    return fail(err, requestId);
  }
}
