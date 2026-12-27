import {
  assertSameOriginIfPresent,
  hashSourceIdentifier,
  requireCitizenUserId,
} from "@/lib/auth/citizen";
import { calculateDeadline } from "@/lib/domain/deadlines";
import { resolveDepartmentFromData } from "@/lib/domain/departments/routing";
import {
  fileIssueInputSchema,
  issueCategorySchema,
  issueStatusSchema,
  severitySchema,
  type IssueCategory,
  type IssueStatus,
  type Severity,
} from "@/lib/domain/types";
import { getServerEnv } from "@/lib/env/server";
import { AppError, createRequestId, fail, ok } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getStore } from "@/lib/storage/store";
import { sanitizeControlChars } from "@/lib/utils/format";
import { logEvent } from "@/lib/utils/logger";

export const dynamic = "force-dynamic";

function parseBbox(raw: string | null): [number, number, number, number] | undefined {
  if (!raw) return undefined;
  const parts = raw.split(",").map((p) => Number(p.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    throw new AppError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "bbox must contain 4 valid numbers: minLng,minLat,maxLng,maxLat.",
    });
  }
  const [minLng, minLat, maxLng, maxLat] = parts as [number, number, number, number];
  if (
    minLng < -180 ||
    maxLng > 180 ||
    minLat < -90 ||
    maxLat > 90 ||
    minLng >= maxLng ||
    minLat >= maxLat
  ) {
    throw new AppError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "bbox coordinates are out of bounds or improperly ordered.",
    });
  }
  // Reject huge global viewports (cap at 5 deg x 5 deg)
  if (maxLng - minLng > 5 || maxLat - minLat > 5) {
    throw new AppError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Viewport bounding box is too large. Zoom in to load issues.",
    });
  }
  return [minLng, minLat, maxLng, maxLat];
}

export async function GET(req: Request) {
  const requestId = createRequestId();
  try {
    const url = new URL(req.url);
    const bbox = parseBbox(url.searchParams.get("bbox"));

    const rawStatuses = url.searchParams.get("status");
    const statuses = rawStatuses
      ? rawStatuses
          .split(",")
          .map((s) => s.trim())
          .filter((s): s is IssueStatus => issueStatusSchema.safeParse(s).success)
      : undefined;

    const rawCategories = url.searchParams.get("category");
    const categories = rawCategories
      ? rawCategories
          .split(",")
          .map((s) => s.trim())
          .filter((s): s is IssueCategory => issueCategorySchema.safeParse(s).success)
      : undefined;

    const rawSeverities = url.searchParams.get("severity");
    const severities = rawSeverities
      ? rawSeverities
          .split(",")
          .map((s) => s.trim())
          .filter((s): s is Severity => severitySchema.safeParse(s).success)
      : undefined;

    const departmentId = url.searchParams.get("department") || undefined;
    const overdueOnly = url.searchParams.get("overdue") === "true";
    const search = url.searchParams.get("q")?.slice(0, 80) || undefined;
    const cursor = url.searchParams.get("cursor") || undefined;
    const limitParam = Number(url.searchParams.get("limit") ?? 50);
    const limit = Number.isInteger(limitParam) ? Math.min(100, Math.max(1, limitParam)) : 50;

    const store = getStore();
    const result = await store.listIssues({
      bbox,
      statuses: statuses?.length ? statuses : undefined,
      categories: categories?.length ? categories : undefined,
      severities: severities?.length ? severities : undefined,
      departmentId,
      overdueOnly,
      search,
      cursor,
      limit,
    });

    return ok(result, 200, requestId);
  } catch (err) {
    return fail(err, requestId);
  }
}

export async function POST(req: Request) {
  const requestId = createRequestId();
  const start = Date.now();
  try {
    assertSameOriginIfPresent(req);
    const ownerId = await requireCitizenUserId();

    const body: unknown = await req.json().catch(() => {
      throw new AppError({ code: "BAD_REQUEST", status: 400, message: "Invalid JSON body." });
    });

    const parsed = fileIssueInputSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Please review all required fields and confirm the public-report privacy notice.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      });
    }

    await enforceRateLimit({
      keyHash: hashSourceIdentifier(`submit:${ownerId}`),
      routeKey: "issue_submit_daily",
      windowSeconds: 86400,
      limit: 10,
      message: "Daily report submission limit reached for this session.",
    });

    const env = getServerEnv();
    const store = getStore();
    const draft = await store.getDraft(parsed.data.draftId);
    if (!draft) {
      throw new AppError({ code: "NOT_FOUND", status: 404, message: "Draft not found." });
    }
    if (draft.ownerId !== ownerId) {
      throw new AppError({ code: "FORBIDDEN", status: 403, message: "You do not own this draft." });
    }
    if (draft.analysisJson?.containsFacesOrPlates && !parsed.data.blurConfirmed) {
      throw new AppError({
        code: "VALIDATION_ERROR",
        status: 422,
        message:
          "Please confirm you reviewed or blurred any faces or number plates before publishing.",
      });
    }

    // Always re-resolve department & SLA server-side (ignore any client-supplied values)
    const [departments, routes] = await Promise.all([
      store.listDepartments(env.defaultCity),
      store.listDepartmentRoutes(env.defaultCity),
    ]);

    const department = resolveDepartmentFromData({
      citySlug: env.defaultCity,
      category: parsed.data.category,
      wardCode: draft.wardCode,
      departments,
      routes,
    });

    const deadline = calculateDeadline({
      slaHours: department.slaHours,
      severity: parsed.data.severity,
      demoMode: env.demoMode,
    });

    const created = await store.createIssueFromDraft({
      draftId: draft.id,
      ownerId,
      submissionId: parsed.data.submissionId,
      citySlug: env.defaultCity,
      category: parsed.data.category,
      severity: parsed.data.severity,
      title: sanitizeControlChars(parsed.data.title),
      description: sanitizeControlChars(parsed.data.description),
      complaintLanguage: parsed.data.complaintLanguage,
      complaintEn: sanitizeControlChars(parsed.data.complaintEn),
      complaintKn: parsed.data.complaintKn ? sanitizeControlChars(parsed.data.complaintKn) : null,
      departmentId: department.departmentId,
      departmentName: department.departmentName,
      routeReason: department.routeReason,
      slaDueAt: deadline.slaDueAt,
      nextActionAt: deadline.nextActionAt,
      isDemoTime: deadline.isDemoTime,
    });

    logEvent({
      requestId,
      route: "/api/v1/issues",
      operation: "file_issue",
      actorType: "anonymous",
      outcome: "success",
      latencyMs: Date.now() - start,
    });

    return ok(
      {
        id: created.issue.id,
        publicCode: created.issue.publicCode,
        detailUrl: `/issues/${created.issue.publicCode}`,
        status: created.issue.status,
        slaDueAt: created.issue.slaDueAt,
        isDemoTime: created.issue.isDemoTime,
        departmentName: created.issue.departmentName,
        wasDuplicateSubmission: created.wasDuplicateSubmission,
      },
      created.wasDuplicateSubmission ? 200 : 201,
      requestId
    );
  } catch (err) {
    return fail(err, requestId);
  }
}
