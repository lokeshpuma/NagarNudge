import { z } from "zod";
import { getOptionalCitizenUserId } from "@/lib/auth/citizen";
import { AppError, createRequestId, fail, ok } from "@/lib/errors";
import { getStore } from "@/lib/storage/store";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const requestId = createRequestId();
  try {
    const { id } = await context.params;
    const viewerUserId = await getOptionalCitizenUserId();
    const store = getStore();

    const isUuid = z.uuid().safeParse(id).success;
    const issue = isUuid
      ? await store.getIssueById(id, viewerUserId)
      : await store.getIssueByPublicCode(id, viewerUserId);

    if (!issue) {
      throw new AppError({ code: "NOT_FOUND", status: 404, message: "Issue not found." });
    }

    return ok(issue, 200, requestId);
  } catch (err) {
    return fail(err, requestId);
  }
}
