import { z } from "zod";
import { requireAuthoritySession } from "@/lib/auth/authority";
import { assertSameOriginIfPresent } from "@/lib/auth/citizen";
import { assertTransition } from "@/lib/domain/issues/transitions";
import { authorityPatchSchema, type EventType, type IssueStatus } from "@/lib/domain/types";
import { AppError, createRequestId, fail, ok } from "@/lib/errors";
import { getStore } from "@/lib/storage/store";
import { sanitizeControlChars } from "@/lib/utils/format";

export const dynamic = "force-dynamic";

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const requestId = createRequestId();
  try {
    assertSameOriginIfPresent(req);
    await requireAuthoritySession();

    const { id } = await context.params;
    if (!z.uuid().safeParse(id).success) {
      throw new AppError({ code: "VALIDATION_ERROR", status: 400, message: "Invalid issue ID." });
    }

    const body: unknown = await req.json().catch(() => {
      throw new AppError({ code: "BAD_REQUEST", status: 400, message: "Invalid JSON body." });
    });
    const parsed = authorityPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: parsed.error.issues[0]?.message ?? "Invalid authority action.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      });
    }

    const store = getStore();
    const issue = await store.getIssueById(id, null);
    if (!issue) {
      throw new AppError({ code: "NOT_FOUND", status: 404, message: "Issue not found." });
    }

    let nextStatus: IssueStatus;
    let eventType: EventType;
    let message: string;
    let nextActionAt: string | null | undefined = undefined;

    if (parsed.data.action === "acknowledge") {
      nextStatus = "acknowledged";
      eventType = "authority_acknowledged";
      message = `Acknowledged by ${issue.departmentName} in Demo Console.`;
    } else if (parsed.data.action === "start_work") {
      nextStatus = "in_progress";
      eventType = "authority_in_progress";
      message = `Marked in progress by ${issue.departmentName} in Demo Console.`;
    } else {
      nextStatus = "rejected";
      eventType = "authority_rejected";
      message = `Rejected in Demo Console by ${issue.departmentName}.`;
      nextActionAt = null;
    }

    assertTransition(issue.status, nextStatus, "authority");

    const updated = await store.updateIssueStatusWithEvent({
      issueId: issue.id,
      nextStatus,
      actorType: "authority",
      actorLabel: issue.departmentName,
      eventType,
      message,
      reason: parsed.data.note ? sanitizeControlChars(parsed.data.note) : null,
      nextActionAt,
      updateAuthorityActionTime: true,
    });

    return ok(updated, 200, requestId);
  } catch (err) {
    return fail(err, requestId);
  }
}
