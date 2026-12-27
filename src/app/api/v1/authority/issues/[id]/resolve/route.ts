import { z } from "zod";
import { requireAuthoritySession } from "@/lib/auth/authority";
import { assertSameOriginIfPresent } from "@/lib/auth/citizen";
import { evaluateVerificationOutcome } from "@/lib/agent/policy";
import { getServerEnv } from "@/lib/env/server";
import { AppError, createRequestId, fail, ok } from "@/lib/errors";
import { getGeminiProvider } from "@/lib/gemini/provider";
import { getStore } from "@/lib/storage/store";
import { sanitizeControlChars } from "@/lib/utils/format";
import {
  MAX_IMAGE_DIMENSION,
  MIN_IMAGE_DIMENSION,
  validateImageBuffer,
} from "@/lib/validation/uploads";
import type { FixVerification } from "@/lib/domain/types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const requestId = createRequestId();
  try {
    assertSameOriginIfPresent(req);
    await requireAuthoritySession();

    const { id } = await context.params;
    if (!z.uuid().safeParse(id).success) {
      throw new AppError({ code: "VALIDATION_ERROR", status: 400, message: "Invalid issue ID." });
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
        message: "An after-photo is required before marking an issue resolved.",
      });
    }

    const noteRaw = String(formData.get("note") ?? "");
    const note = sanitizeControlChars(noteRaw).slice(0, 500);
    const widthRaw = Number(formData.get("width") ?? 800);
    const heightRaw = Number(formData.get("height") ?? 600);
    const width = Number.isFinite(widthRaw)
      ? Math.min(MAX_IMAGE_DIMENSION, Math.max(MIN_IMAGE_DIMENSION, Math.round(widthRaw)))
      : 800;
    const height = Number.isFinite(heightRaw)
      ? Math.min(MAX_IMAGE_DIMENSION, Math.max(MIN_IMAGE_DIMENSION, Math.round(heightRaw)))
      : 600;

    const afterBytes = new Uint8Array(await file.arrayBuffer());
    const validated = validateImageBuffer(afterBytes);
    const thumbFile = formData.get("thumbnail");
    const thumbBytes =
      thumbFile instanceof File && thumbFile.size > 0 && thumbFile.size <= validated.byteSize
        ? new Uint8Array(await thumbFile.arrayBuffer())
        : afterBytes;

    const store = getStore();
    const issue = await store.getIssueById(id, null);
    if (!issue) {
      throw new AppError({ code: "NOT_FOUND", status: 404, message: "Issue not found." });
    }

    // Step 1: persist after-photo and transition to resolved_claimed (NEVER directly to verified)
    let updated = await store.attachAfterMediaAndMarkResolved({
      issueId: issue.id,
      bytes: afterBytes,
      thumbBytes,
      mimeType: validated.mimeType,
      width,
      height,
      note,
      actorLabel: issue.departmentName,
    });

    // Step 2: run before/after evidence check (Gemini when available; otherwise honest unsure/human review)
    const gemini = getGeminiProvider();
    const env = getServerEnv();
    let verification: FixVerification | null = null;

    const beforeMedia = await store.getIssueMediaBytes(issue.id, "before");
    if (gemini.isAvailable() && beforeMedia) {
      try {
        verification = await gemini.verifyFix({
          beforeImage: beforeMedia.bytes,
          beforeMimeType: beforeMedia.mimeType,
          afterImage: afterBytes,
          afterMimeType: validated.mimeType,
          category: issue.category,
          originalDescription: issue.description,
          requestId,
        });
      } catch {
        verification = {
          verdict: "unsure",
          confidence: 0,
          sameLocationLikely: true,
          observedChanges: [],
          reason: "AI comparison was unavailable or rate-limited — human review requested.",
          needsHumanReview: true,
        };
      }
    } else {
      verification = {
        verdict: "unsure",
        confidence: 0,
        sameLocationLikely: true,
        observedChanges: [],
        reason: gemini.isAvailable()
          ? "Original binary photo unavailable for automated comparison (e.g. sample illustration) — citizen confirmation required."
          : "Gemini API key not configured — citizen/human review required.",
        needsHumanReview: true,
      };
    }

    const decision = evaluateVerificationOutcome({
      verdict: verification.verdict,
      confidence: verification.confidence,
      sameLocationLikely: verification.sameLocationLikely,
    });

    const nextActionAt =
      decision.nextStatus === "reopened"
        ? new Date(Date.now() + (env.demoMode ? 10 : 3600) * 1000).toISOString()
        : null;

    updated = await store.recordVerificationResult({
      issueId: issue.id,
      result: verification,
      nextStatus: decision.nextStatus,
      eventType: decision.eventType,
      message: decision.message,
      idempotencyKey: `issue:${issue.id}:verify:${Date.now()}`,
      nextActionAt,
    });

    return ok({ issue: updated, verification }, 200, requestId);
  } catch (err) {
    return fail(err, requestId);
  }
}
