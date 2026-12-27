import { assertSameOriginIfPresent, requireCitizenUserId } from "@/lib/auth/citizen";
import { createDraftInputSchema } from "@/lib/domain/types";
import { AppError, createRequestId, fail, ok } from "@/lib/errors";
import { getStore } from "@/lib/storage/store";
import { sanitizeControlChars } from "@/lib/utils/format";
import { logEvent } from "@/lib/utils/logger";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const requestId = createRequestId();
  const start = Date.now();
  try {
    assertSameOriginIfPresent(req);
    const ownerId = await requireCitizenUserId();

    const body: unknown = await req.json().catch(() => {
      throw new AppError({ code: "BAD_REQUEST", status: 400, message: "Invalid JSON body." });
    });

    const parsed = createDraftInputSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Please provide valid location coordinates and fields.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      });
    }

    const store = getStore();
    const draft = await store.createDraft({
      ownerId,
      lat: parsed.data.lat,
      lng: parsed.data.lng,
      addressLabel: parsed.data.addressLabel
        ? sanitizeControlChars(parsed.data.addressLabel)
        : null,
      wardCode: parsed.data.wardCode ? sanitizeControlChars(parsed.data.wardCode) : null,
      userNote: parsed.data.userNote ? sanitizeControlChars(parsed.data.userNote) : null,
      locale: parsed.data.locale,
    });

    logEvent({
      requestId,
      route: "/api/v1/report-drafts",
      operation: "create_draft",
      actorType: "anonymous",
      outcome: "success",
      latencyMs: Date.now() - start,
    });

    return ok(
      {
        id: draft.id,
        uploadEndpoint: `/api/v1/report-drafts/${draft.id}/upload`,
        uploadBucket: "report-drafts",
        uploadPathPrefix: `${ownerId}/${draft.id}`,
        expiresAt: draft.expiresAt,
      },
      201,
      requestId
    );
  } catch (err) {
    return fail(err, requestId);
  }
}
