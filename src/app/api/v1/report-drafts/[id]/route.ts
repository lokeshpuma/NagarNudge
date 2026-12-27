import { z } from "zod";
import { assertSameOriginIfPresent, requireCitizenUserId } from "@/lib/auth/citizen";
import { updateDraftInputSchema } from "@/lib/domain/types";
import { AppError, createRequestId, fail, ok } from "@/lib/errors";
import { getStore } from "@/lib/storage/store";
import { sanitizeControlChars } from "@/lib/utils/format";

export const dynamic = "force-dynamic";

const idParamSchema = z.uuid();

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const requestId = createRequestId();
  try {
    assertSameOriginIfPresent(req);
    const ownerId = await requireCitizenUserId();
    const { id } = await context.params;
    if (!idParamSchema.safeParse(id).success) {
      throw new AppError({ code: "VALIDATION_ERROR", status: 400, message: "Invalid draft ID." });
    }

    const body: unknown = await req.json().catch(() => {
      throw new AppError({ code: "BAD_REQUEST", status: 400, message: "Invalid JSON body." });
    });

    const parsed = updateDraftInputSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Invalid draft update payload.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      });
    }

    const store = getStore();
    const updated = await store.updateDraft({
      draftId: id,
      ownerId,
      lat: parsed.data.lat,
      lng: parsed.data.lng,
      addressLabel:
        parsed.data.addressLabel === undefined
          ? undefined
          : parsed.data.addressLabel
            ? sanitizeControlChars(parsed.data.addressLabel)
            : null,
      wardCode:
        parsed.data.wardCode === undefined
          ? undefined
          : parsed.data.wardCode
            ? sanitizeControlChars(parsed.data.wardCode)
            : null,
      userNote:
        parsed.data.userNote === undefined
          ? undefined
          : parsed.data.userNote
            ? sanitizeControlChars(parsed.data.userNote)
            : null,
      locale: parsed.data.locale,
    });

    return ok(
      {
        id: updated.id,
        lat: updated.lat,
        lng: updated.lng,
        addressLabel: updated.addressLabel,
        wardCode: updated.wardCode,
        locale: updated.locale,
        expiresAt: updated.expiresAt,
      },
      200,
      requestId
    );
  } catch (err) {
    return fail(err, requestId);
  }
}

export async function DELETE(req: Request, context: { params: Promise<{ id: string }> }) {
  const requestId = createRequestId();
  try {
    assertSameOriginIfPresent(req);
    const ownerId = await requireCitizenUserId();
    const { id } = await context.params;
    if (!idParamSchema.safeParse(id).success) {
      throw new AppError({ code: "VALIDATION_ERROR", status: 400, message: "Invalid draft ID." });
    }

    const store = getStore();
    await store.deleteDraft(id, ownerId);
    return ok({ deleted: true }, 200, requestId);
  } catch (err) {
    return fail(err, requestId);
  }
}
