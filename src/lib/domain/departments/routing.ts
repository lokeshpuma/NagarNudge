import type {
  DepartmentRecord,
  DepartmentRouteRecord,
  EscalationStep,
  IssueCategory,
} from "@/lib/domain/types";
import { CATEGORY_LABELS } from "@/lib/utils/format";
import { AppError } from "@/lib/errors";

export interface ResolvedDepartment {
  departmentId: string;
  departmentName: string;
  isDemo: boolean;
  slaHours: number;
  escalationChain: EscalationStep[];
  routeReason: string;
}

export function resolveDepartmentFromData(params: {
  citySlug: string;
  category: IssueCategory;
  wardCode?: string | null;
  departments: DepartmentRecord[];
  routes: DepartmentRouteRecord[];
}): ResolvedDepartment {
  const activeDepartments = new Map(
    params.departments.filter((d) => d.isActive).map((d) => [d.id, d])
  );

  const cityRoutes = params.routes
    .filter((r) => r.citySlug === params.citySlug)
    .sort((a, b) => a.priority - b.priority);

  const normalizedWard = params.wardCode?.trim() || null;

  // 1. Exact ward + category match
  let match: DepartmentRouteRecord | undefined;
  let reason = "";

  if (normalizedWard) {
    match = cityRoutes.find(
      (r) =>
        r.category === params.category &&
        r.wardCode !== null &&
        r.wardCode.toLowerCase() === normalizedWard.toLowerCase()
    );
    if (match) {
      const dept = activeDepartments.get(match.departmentId);
      if (dept) {
        reason = `${CATEGORY_LABELS[params.category]} reports in ward "${normalizedWard}" (${params.citySlug}) route to ${dept.name}.`;
        return toResolved(dept, reason);
      }
    }
  }

  // 2. City-wide category match
  match = cityRoutes.find((r) => r.category === params.category && r.wardCode === null);
  if (match) {
    const dept = activeDepartments.get(match.departmentId);
    if (dept) {
      reason = `${CATEGORY_LABELS[params.category]} reports in configured city "${params.citySlug}" route to ${dept.name}.`;
      return toResolved(dept, reason);
    }
  }

  // 3. Configured general_civic fallback
  const fallbackDept = params.departments.find(
    (d) =>
      d.isActive &&
      d.citySlug === params.citySlug &&
      (d.slug.includes("general") || d.slug === "general-civic")
  );

  if (fallbackDept) {
    reason = `No exact route matched ${CATEGORY_LABELS[params.category]} in "${params.citySlug}", so the configured fallback desk (${fallbackDept.name}) was assigned.`;
    return toResolved(fallbackDept, reason);
  }

  // 4. Recoverable error — never invent or randomly assign a department
  throw new AppError({
    code: "UNPROCESSABLE_ENTITY",
    status: 422,
    message:
      "No department route is configured for this category and city. Please contact the administrator to configure a fallback department.",
  });
}

function toResolved(dept: DepartmentRecord, routeReason: string): ResolvedDepartment {
  return {
    departmentId: dept.id,
    departmentName: dept.name,
    isDemo: dept.isDemo,
    slaHours: dept.slaHours,
    escalationChain: dept.escalationChain,
    routeReason,
  };
}
