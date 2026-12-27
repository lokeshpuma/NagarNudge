import { requireAuthoritySession } from "@/lib/auth/authority";
import {
  issueCategorySchema,
  issueStatusSchema,
  severitySchema,
  type IssueCategory,
  type IssueStatus,
  type Severity,
} from "@/lib/domain/types";
import { createRequestId, fail, ok } from "@/lib/errors";
import { getStore } from "@/lib/storage/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const requestId = createRequestId();
  try {
    await requireAuthoritySession();
    const url = new URL(req.url);

    const rawStatus = url.searchParams.get("status");
    const statuses = rawStatus
      ? rawStatus.split(",").filter((s): s is IssueStatus => issueStatusSchema.safeParse(s).success)
      : undefined;

    const rawCat = url.searchParams.get("category");
    const categories = rawCat
      ? rawCat
          .split(",")
          .filter((s): s is IssueCategory => issueCategorySchema.safeParse(s).success)
      : undefined;

    const rawSev = url.searchParams.get("severity");
    const severities = rawSev
      ? rawSev.split(",").filter((s): s is Severity => severitySchema.safeParse(s).success)
      : undefined;

    const departmentId = url.searchParams.get("department") || undefined;
    const overdueOnly = url.searchParams.get("overdue") === "true";
    const search = url.searchParams.get("q")?.slice(0, 80) || undefined;
    const limitParam = Number(url.searchParams.get("limit") ?? 50);
    const limit = Number.isInteger(limitParam) ? Math.min(100, Math.max(1, limitParam)) : 50;

    const store = getStore();
    const [result, latestAgentRun] = await Promise.all([
      store.listAuthorityIssues({
        statuses: statuses?.length ? statuses : undefined,
        categories: categories?.length ? categories : undefined,
        severities: severities?.length ? severities : undefined,
        departmentId,
        overdueOnly,
        search,
        limit,
      }),
      store.getLatestAgentRun(),
    ]);

    return ok({ ...result, latestAgentRun }, 200, requestId);
  } catch (err) {
    return fail(err, requestId);
  }
}
