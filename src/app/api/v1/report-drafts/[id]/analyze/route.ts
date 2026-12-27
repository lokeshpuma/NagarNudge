import { z } from "zod";
import {
  assertSameOriginIfPresent,
  hashSourceIdentifier,
  requireCitizenUserId,
} from "@/lib/auth/citizen";
import { buildDeterministicComplaintDraft } from "@/lib/domain/complaints/templates";
import { calculateDeadline } from "@/lib/domain/deadlines";
import { resolveDepartmentFromData } from "@/lib/domain/departments/routing";
import {
  issueCategorySchema,
  languageSchema,
  severitySchema,
  type IssueCategory,
  type PhotoAnalysis,
  type Severity,
} from "@/lib/domain/types";
import { getServerEnv } from "@/lib/env/server";
import { AppError, createRequestId, fail, ok } from "@/lib/errors";
import { getGeminiProvider } from "@/lib/gemini/provider";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getStore } from "@/lib/storage/store";
import { isAllowedDraftPathForUser, validateImageBuffer } from "@/lib/validation/uploads";
import { logEvent } from "@/lib/utils/logger";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const idParamSchema = z.uuid();

const analyzeBodySchema = z.object({
  imagePath: z.string().min(1).max(300).optional(),
  imageChecksum: z.string().max(128).optional(),
  locale: languageSchema.default("en"),
  manualCategory: issueCategorySchema.optional(),
  manualSeverity: severitySchema.optional(),
  skipAi: z.boolean().optional(),
});

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const requestId = createRequestId();
  const start = Date.now();
  try {
    assertSameOriginIfPresent(req);
    const ownerId = await requireCitizenUserId();
    const { id } = await context.params;
    if (!idParamSchema.safeParse(id).success) {
      throw new AppError({ code: "VALIDATION_ERROR", status: 400, message: "Invalid draft ID." });
    }

    const body: unknown = await req.json().catch(() => ({}));
    const parsed = analyzeBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Invalid analysis request.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      });
    }

    const env = getServerEnv();
    const store = getStore();
    const draft = await store.getDraft(id);
    if (!draft) {
      throw new AppError({ code: "NOT_FOUND", status: 404, message: "Draft not found." });
    }
    if (draft.ownerId !== ownerId) {
      throw new AppError({ code: "FORBIDDEN", status: 403, message: "You do not own this draft." });
    }
    if (new Date(draft.expiresAt).getTime() <= Date.now()) {
      throw new AppError({
        code: "DRAFT_EXPIRED",
        status: 410,
        message: "Draft has expired. Please start again.",
      });
    }
    if (
      parsed.data.imagePath &&
      !isAllowedDraftPathForUser(parsed.data.imagePath, ownerId, draft.id)
    ) {
      throw new AppError({ code: "FORBIDDEN", status: 403, message: "Invalid draft image path." });
    }

    const gemini = getGeminiProvider();

    // Load routing config up front in parallel so we fail fast BEFORE spending time calling Gemini
    const [departments, routes, preloadedImage] = await Promise.all([
      store.listDepartments(env.defaultCity),
      store.listDepartmentRoutes(env.defaultCity),
      !parsed.data.skipAi && draft.draftPhotoPath && gemini.isAvailable() && !draft.analysisJson
        ? store.readDraftImage(draft).catch(() => null)
        : Promise.resolve(null),
    ]);

    if (departments.length === 0) {
      throw new AppError({
        code: "SETUP_REQUIRED",
        status: 422,
        message:
          "No departments are seeded in Supabase yet. Run supabase/seed.sql in your Supabase SQL Editor and retry.",
      });
    }

    let analysis: PhotoAnalysis | null = draft.analysisJson;
    let analysisStatus: "ai_complete" | "manual_required" | "rejected" = "manual_required";
    let aiNotice: string | null = null;
    let modelUsed: string | null = draft.analysisModel;

    // Reuse cached analysis if checksum matches
    const canReuseCache =
      Boolean(draft.analysisJson) &&
      (!parsed.data.imageChecksum || draft.imageChecksum === parsed.data.imageChecksum) &&
      !parsed.data.skipAi;

    if (canReuseCache && draft.analysisJson) {
      analysis = draft.analysisJson;
      analysisStatus = analysis.isCivicIssue ? "ai_complete" : "rejected";
    } else if (!parsed.data.skipAi && draft.draftPhotoPath && gemini.isAvailable()) {
      try {
        await enforceRateLimit({
          keyHash: hashSourceIdentifier(`user:${ownerId}`),
          routeKey: "ai_analyze_user",
          windowSeconds: 3600,
          limit: env.aiUserHourlyCap,
          message: "Hourly AI analysis limit reached. You can still complete this report manually.",
        });
        await enforceRateLimit({
          keyHash: "global_ai_daily",
          routeKey: "ai_analyze_daily",
          windowSeconds: 86400,
          limit: env.aiDailyCap,
          message: "Daily AI demo cap reached. Please complete this report manually.",
        });

        const img = preloadedImage ?? (await store.readDraftImage(draft));
        validateImageBuffer(img.bytes);

        analysis = await gemini.analyzePhoto({
          imageBytes: img.bytes,
          mimeType: img.mimeType,
          userNote: draft.userNote ?? undefined,
          requestId,
        });
        modelUsed = gemini.getModelName();
        analysisStatus = analysis.isCivicIssue ? "ai_complete" : "rejected";

        await store.saveDraftAnalysis({
          draftId: draft.id,
          analysis,
          analysisModel: modelUsed,
          analysisStatus: analysis.isCivicIssue ? "complete" : "rejected",
        });
      } catch (err) {
        analysisStatus = "manual_required";
        aiNotice =
          err instanceof AppError
            ? err.message
            : "AI analysis is temporarily unavailable. Continue with manual entry.";
        await store.saveDraftAnalysis({
          draftId: draft.id,
          analysis: null,
          analysisModel: null,
          analysisStatus: "manual_required",
        });
      }
    } else {
      analysisStatus = "manual_required";
      aiNotice = gemini.isAvailable()
        ? "Manual review selected. Adjust details below before submitting."
        : "Gemini API key is not configured — complete the fields manually.";
    }

    const effectiveCategory: IssueCategory =
      parsed.data.manualCategory ?? analysis?.category ?? "other";
    const effectiveSeverity: Severity =
      parsed.data.manualSeverity ?? analysis?.severity ?? "medium";

    const nearbyMatches = await store.findNearbyIssues({
      lat: draft.lat,
      lng: draft.lng,
      radiusMeters: 50,
      category: effectiveCategory,
      limit: 3,
    });

    const department = resolveDepartmentFromData({
      citySlug: env.defaultCity,
      category: effectiveCategory,
      wardCode: draft.wardCode,
      departments,
      routes,
    });

    const deadline = calculateDeadline({
      slaHours: department.slaHours,
      severity: effectiveSeverity,
      demoMode: env.demoMode,
    });

    const title = analysis?.title ?? `${effectiveCategory.replace("_", " ")} issue reported`;
    const description =
      analysis?.description ??
      (draft.userNote?.trim() ||
        "Describe what is visible and how it affects public access or safety.");

    const drafted = buildDeterministicComplaintDraft({
      category: effectiveCategory,
      severity: effectiveSeverity,
      title,
      description,
      lat: draft.lat,
      lng: draft.lng,
      addressLabel: draft.addressLabel,
      departmentName: department.departmentName,
      isDemoDepartment: department.isDemo,
      createdAtIso: new Date().toISOString(),
    });

    let complaintKn: string | null = null;
    if (parsed.data.locale === "kn" && gemini.isAvailable()) {
      complaintKn = await gemini.translateComplaintToKannada({
        complaintEn: drafted.complaintEn,
        requestId,
      });
    }

    logEvent({
      requestId,
      route: "/api/v1/report-drafts/:id/analyze",
      operation: "analyze_draft",
      actorType: "anonymous",
      outcome: "success",
      latencyMs: Date.now() - start,
      model: modelUsed ?? undefined,
    });

    return ok(
      {
        analysisStatus,
        aiNotice,
        modelUsed,
        analysis,
        suggestedCategory: effectiveCategory,
        suggestedSeverity: effectiveSeverity,
        suggestedTitle: title,
        suggestedDescription: description,
        nearbyMatches,
        department,
        deadline,
        complaintSubject: drafted.subject,
        complaintEn: drafted.complaintEn,
        complaintKn,
      },
      200,
      requestId
    );
  } catch (err) {
    return fail(err, requestId);
  }
}
