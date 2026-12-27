import { describe, expect, it } from "vitest";
import {
  createDraftInputSchema,
  fileIssueInputSchema,
  photoAnalysisSchema,
} from "@/lib/domain/types";
import { calculateDeadline } from "@/lib/domain/deadlines";
import { resolveDepartmentFromData } from "@/lib/domain/departments/routing";
import { assertTransition, canTransition } from "@/lib/domain/issues/transitions";
import { buildDeterministicComplaintDraft } from "@/lib/domain/complaints/templates";
import {
  detectImageMimeFromBytes,
  isAllowedDraftPathForUser,
  validateImageBuffer,
} from "@/lib/validation/uploads";
import { parseServerEnv } from "@/lib/env/server";

describe("Domain validation", () => {
  it("rejects out-of-bounds latitude and longitude", () => {
    expect(createDraftInputSchema.safeParse({ lat: 95, lng: 77 }).success).toBe(false);
    expect(createDraftInputSchema.safeParse({ lat: 12.97, lng: -181 }).success).toBe(false);
    expect(createDraftInputSchema.safeParse({ lat: 12.97, lng: 77.59, locale: "en" }).success).toBe(
      true
    );
  });

  it("rejects invalid file issue inputs and missing privacy confirmation", () => {
    const res = fileIssueInputSchema.safeParse({
      draftId: "11111111-1111-4111-8111-111111111101",
      submissionId: "22222222-2222-4222-8222-222222222202",
      category: "pothole",
      severity: "high",
      title: "Ok", // too short
      description: "short", // too short
      complaintLanguage: "en",
      complaintEn: "too short",
      privacyConfirmed: false,
    });
    expect(res.success).toBe(false);
  });

  it("validates Gemini photoAnalysisSchema strictly", () => {
    const bad = photoAnalysisSchema.safeParse({
      isCivicIssue: true,
      category: "aliens",
      severity: "super",
      confidence: 2,
    });
    expect(bad.success).toBe(false);

    const good = photoAnalysisSchema.safeParse({
      isCivicIssue: true,
      rejectionReason: null,
      category: "pothole",
      severity: "high",
      confidence: 0.86,
      title: "Wide pothole near junction",
      description: "Visible asphalt depression affecting left lane.",
      visibleHazards: ["Two-wheeler skid risk"],
      containsFacesOrPlates: false,
      needsHumanReview: false,
    });
    expect(good.success).toBe(true);
  });

  it("disables DATA_ADAPTER=memory in production unless explicitly overridden", () => {
    expect(() =>
      parseServerEnv({
        NODE_ENV: "production",
        DATA_ADAPTER: "memory",
        ALLOW_IN_MEMORY_ADAPTER: "false",
      })
    ).toThrow();

    const allowed = parseServerEnv({
      NODE_ENV: "production",
      DATA_ADAPTER: "memory",
      ALLOW_IN_MEMORY_ADAPTER: "true",
    });
    expect(allowed.dataAdapter).toBe("memory");
  });
});

describe("Upload magic bytes & path checks", () => {
  it("accepts JPEG, PNG, and WebP signatures and rejects SVG/PDF/empty", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>");

    expect(detectImageMimeFromBytes(jpeg)).toBe("image/jpeg");
    expect(detectImageMimeFromBytes(png)).toBe("image/png");
    expect(detectImageMimeFromBytes(webp)).toBe("image/webp");
    expect(detectImageMimeFromBytes(svg)).toBeNull();
    expect(() => validateImageBuffer(svg)).toThrow();
    expect(() => validateImageBuffer(new Uint8Array())).toThrow();
  });

  it("rejects oversized images above 5 MB", () => {
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big[0] = 0xff;
    big[1] = 0xd8;
    big[2] = 0xff;
    expect(() => validateImageBuffer(big)).toThrow();
  });

  it("prevents cross-user and traversal draft paths", () => {
    expect(isAllowedDraftPathForUser("u1/d1/before.jpg", "u1", "d1")).toBe(true);
    expect(isAllowedDraftPathForUser("u2/d1/before.jpg", "u1", "d1")).toBe(false);
    expect(isAllowedDraftPathForUser("u1/d1/../d2/before.jpg", "u1", "d1")).toBe(false);
    expect(isAllowedDraftPathForUser("u1/d1/evil.svg", "u1", "d1")).toBe(false);
  });
});

describe("Department routing", () => {
  const departments = [
    {
      id: "d-road",
      slug: "roads-footpaths",
      name: "Roads & Footpaths (Demo)",
      citySlug: "bengaluru-demo",
      description: null,
      slaHours: 48,
      escalationChain: [{ level: 1 as const, title: "Ward Supervisor (Demo)" }],
      isDemo: true,
      isActive: true,
    },
    {
      id: "d-ward",
      slug: "ward-80-roads",
      name: "Ward 80 Quick Patch (Demo)",
      citySlug: "bengaluru-demo",
      description: null,
      slaHours: 24,
      escalationChain: [{ level: 1 as const, title: "Ward 80 Lead (Demo)" }],
      isDemo: true,
      isActive: true,
    },
    {
      id: "d-general",
      slug: "general-civic",
      name: "General Civic Desk (Demo)",
      citySlug: "bengaluru-demo",
      description: null,
      slaHours: 72,
      escalationChain: [{ level: 1 as const, title: "Desk Lead (Demo)" }],
      isDemo: true,
      isActive: true,
    },
  ];
  const routes = [
    {
      id: "r1",
      citySlug: "bengaluru-demo",
      category: "pothole" as const,
      wardCode: null,
      departmentId: "d-road",
      priority: 100,
    },
    {
      id: "r2",
      citySlug: "bengaluru-demo",
      category: "pothole" as const,
      wardCode: "WARD-80",
      departmentId: "d-ward",
      priority: 50,
    },
  ];

  it("prefers exact ward route over city-wide route", () => {
    const resolved = resolveDepartmentFromData({
      citySlug: "bengaluru-demo",
      category: "pothole",
      wardCode: "WARD-80",
      departments,
      routes,
    });
    expect(resolved.departmentId).toBe("d-ward");
  });

  it("uses city-wide category route when ward is absent", () => {
    const resolved = resolveDepartmentFromData({
      citySlug: "bengaluru-demo",
      category: "pothole",
      departments,
      routes,
    });
    expect(resolved.departmentId).toBe("d-road");
  });

  it("falls back to general-civic when no exact route matches", () => {
    const resolved = resolveDepartmentFromData({
      citySlug: "bengaluru-demo",
      category: "streetlight",
      departments,
      routes,
    });
    expect(resolved.departmentId).toBe("d-general");
  });

  it("throws recoverable error when no route or fallback exists", () => {
    expect(() =>
      resolveDepartmentFromData({
        citySlug: "other-city",
        category: "streetlight",
        departments,
        routes,
      })
    ).toThrow();
  });
});

describe("Deadline calculation", () => {
  const fixedNow = new Date("2026-12-26T00:00:00.000Z");

  it("applies production severity multipliers accurately", () => {
    expect(
      calculateDeadline({ slaHours: 40, severity: "critical", demoMode: false, now: fixedNow })
        .slaSeconds
    ).toBe(10 * 3600);
    expect(
      calculateDeadline({ slaHours: 40, severity: "high", demoMode: false, now: fixedNow })
        .slaSeconds
    ).toBe(20 * 3600);
    expect(
      calculateDeadline({ slaHours: 40, severity: "medium", demoMode: false, now: fixedNow })
        .slaSeconds
    ).toBe(40 * 3600);
    expect(
      calculateDeadline({ slaHours: 40, severity: "low", demoMode: false, now: fixedNow })
        .slaSeconds
    ).toBe(80 * 3600);
  });

  it("applies demo-time conversion (1 SLA hour = 5 seconds)", () => {
    const d = calculateDeadline({ slaHours: 24, severity: "high", demoMode: true, now: fixedNow });
    expect(d.slaSeconds).toBe(60);
    expect(d.isDemoTime).toBe(true);
    expect(d.slaDueAt).toBe("2026-12-26T00:01:00.000Z");
  });

  it("rejects invalid SLA values", () => {
    expect(() => calculateDeadline({ slaHours: 0, severity: "low", demoMode: false })).toThrow();
    expect(() => calculateDeadline({ slaHours: -5, severity: "low", demoMode: false })).toThrow();
  });
});

describe("Status transitions", () => {
  it("enforces allowed transitions and prevents skipping citizen verification", () => {
    expect(canTransition("filed", "acknowledged", "authority")).toBe(true);
    expect(canTransition("filed", "verified", "authority")).toBe(false);
    expect(canTransition("resolved_claimed", "verified", "authority")).toBe(false);
    expect(canTransition("resolved_claimed", "verified", "citizen")).toBe(true);
    expect(canTransition("resolved_claimed", "reopened", "agent")).toBe(true);
    expect(canTransition("rejected", "filed", "authority")).toBe(false);
    expect(() => assertTransition("rejected", "in_progress", "authority")).toThrow();
  });
});

describe("Deterministic complaint template", () => {
  it("includes only supplied facts and honest disclaimer", () => {
    const out = buildDeterministicComplaintDraft({
      category: "pothole",
      severity: "high",
      title: "Pothole near park gate",
      description: "Visible cavity about 1 meter wide.",
      lat: 12.9716,
      lng: 77.5946,
      addressLabel: "Cubbon Park Gate",
      departmentName: "Roads & Footpaths (Demo)",
      isDemoDepartment: true,
      createdAtIso: "2026-12-26T10:00:00.000Z",
    });
    expect(out.complaintEn).toContain("Cubbon Park Gate");
    expect(out.complaintEn).toContain("12.97160, 77.59460");
    expect(out.complaintEn).toContain(
      "has not been automatically submitted to any government portal"
    );
  });
});
