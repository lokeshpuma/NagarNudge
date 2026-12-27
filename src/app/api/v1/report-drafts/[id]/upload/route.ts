import { z } from "zod";
import { assertSameOriginIfPresent, requireCitizenUserId } from "@/lib/auth/citizen";
import { AppError, createRequestId, fail, ok } from "@/lib/errors";
import { getStore } from "@/lib/storage/store";
import {
  MAX_IMAGE_DIMENSION,
  MIN_IMAGE_DIMENSION,
  sha256Hex,
  validateImageBuffer,
} from "@/lib/validation/uploads";

export const dynamic = "force-dynamic";

const idParamSchema = z.uuid();

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const requestId = createRequestId();
  try {
    assertSameOriginIfPresent(req);
    const ownerId = await requireCitizenUserId();
    const { id } = await context.params;
    if (!idParamSchema.safeParse(id).success) {
      throw new AppError({ code: "VALIDATION_ERROR", status: 400, message: "Invalid draft ID." });
    }

    const formData = await req.formData().catch(() => {
      throw new AppError({
        code: "BAD_REQUEST",
        status: 400,
        message: "Expected multipart form data.",
      });
    });

    const file = formData.get("file");
    if (!(file instanceof File)) {
      throw new AppError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Missing image file field.",
      });
    }

    const thumb = formData.get("thumbnail");
    const widthRaw = Number(formData.get("width") ?? 800);
    const heightRaw = Number(formData.get("height") ?? 600);
    const width = Number.isFinite(widthRaw)
      ? Math.min(MAX_IMAGE_DIMENSION, Math.max(MIN_IMAGE_DIMENSION, Math.round(widthRaw)))
      : 800;
    const height = Number.isFinite(heightRaw)
      ? Math.min(MAX_IMAGE_DIMENSION, Math.max(MIN_IMAGE_DIMENSION, Math.round(heightRaw)))
      : 600;

    const bytes = new Uint8Array(await file.arrayBuffer());
    const validated = validateImageBuffer(bytes);
    const thumbBytes =
      thumb instanceof File && thumb.size > 0 && thumb.size <= validated.byteSize
        ? new Uint8Array(await thumb.arrayBuffer())
        : bytes;

    const checksum = await sha256Hex(bytes);
    const store = getStore();
    const saved = await store.saveDraftUpload({
      draftId: id,
      ownerId,
      bytes,
      thumbBytes,
      mimeType: validated.mimeType,
      width,
      height,
      checksum,
    });

    return ok(
      {
        imagePath: saved.photoPath,
        thumbPath: saved.thumbPath,
        imageChecksum: checksum,
        mimeType: validated.mimeType,
        byteSize: validated.byteSize,
        width,
        height,
      },
      200,
      requestId
    );
  } catch (err) {
    return fail(err, requestId);
  }
}
