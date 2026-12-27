import "server-only";
import { z } from "zod";
import {
  issueCategorySchema,
  latSchema,
  lngSchema,
  severitySchema,
  type DepartmentRecord,
  type DepartmentRouteRecord,
  type FixVerification,
  type IssueCategory,
} from "@/lib/domain/types";
import { resolveDepartmentFromData } from "@/lib/domain/departments/routing";
import { calculateDeadline } from "@/lib/domain/deadlines";
import { buildDeterministicComplaintDraft } from "@/lib/domain/complaints/templates";
import { enforceFollowUpPolicy, evaluateVerificationOutcome } from "@/lib/agent/policy";
import type { GeminiProvider } from "@/lib/gemini/provider";
import type { NagarNudgeStore } from "@/lib/storage/types";

export const findNearbyInputSchema = z.object({
  lat: latSchema,
  lng: lngSchema,
  category: issueCategorySchema,
  radiusMeters: z.number().int().min(1).max(500).default(50),
  limit: z.number().int().min(1).max(3).default(3),
});

export const getDepartmentInputSchema = z.object({
  citySlug: z.string().min(1).max(64),
  category: issueCategorySchema,
  wardCode: z.string().max(40).nullable().optional(),
});

export const setDeadlineInputSchema = z.object({
  slaHours: z.number().positive().max(8760),
  severity: severitySchema,
  demoMode: z.boolean(),
});

export const draftComplaintInputSchema = z.object({
  category: issueCategorySchema,
  severity: severitySchema,
  title: z.string().min(1).max(100),
  description: z.string().min(1).max(1000),
  lat: latSchema,
  lng: lngSchema,
  addressLabel: z.string().max(180).nullable().optional(),
  departmentName: z.string().min(1).max(120),
  isDemoDepartment: z.boolean(),
  createdAtIso: z.string().min(1),
  locale: z.enum(["en", "kn"]).default("en"),
});

export const agentTools = {
  async analyze_photo(
    gemini: GeminiProvider,
    input: {
      imageBytes: Uint8Array;
      mimeType: "image/jpeg" | "image/png" | "image/webp";
      userNote?: string;
      requestId: string;
    }
  ) {
    return gemini.analyzePhoto(input);
  },

  async find_nearby(store: NagarNudgeStore, raw: z.input<typeof findNearbyInputSchema>) {
    const input = findNearbyInputSchema.parse(raw);
    return store.findNearbyIssues(input);
  },

  get_department(
    raw: z.input<typeof getDepartmentInputSchema>,
    data: { departments: DepartmentRecord[]; routes: DepartmentRouteRecord[] }
  ) {
    const input = getDepartmentInputSchema.parse(raw);
    return resolveDepartmentFromData({
      citySlug: input.citySlug,
      category: input.category,
      wardCode: input.wardCode,
      departments: data.departments,
      routes: data.routes,
    });
  },

  async draft_complaint(
    raw: z.input<typeof draftComplaintInputSchema>,
    gemini: GeminiProvider | null,
    requestId: string
  ) {
    const input = draftComplaintInputSchema.parse(raw);
    const { subject, complaintEn } = buildDeterministicComplaintDraft(input);
    let complaintKn: string | null = null;
    if (input.locale === "kn" && gemini?.isAvailable()) {
      complaintKn = await gemini.translateComplaintToKannada({ complaintEn, requestId });
    }
    return { subject, complaintEn, complaintKn };
  },

  set_deadline(raw: z.input<typeof setDeadlineInputSchema>, now?: Date) {
    const input = setDeadlineInputSchema.parse(raw);
    return calculateDeadline({ ...input, now });
  },

  enforce_policy: enforceFollowUpPolicy,

  async verify_fix(
    gemini: GeminiProvider,
    input: {
      beforeImage: Uint8Array;
      beforeMimeType: "image/jpeg" | "image/png" | "image/webp";
      afterImage: Uint8Array;
      afterMimeType: "image/jpeg" | "image/png" | "image/webp";
      category: IssueCategory;
      originalDescription: string;
      requestId: string;
    }
  ): Promise<{ result: FixVerification; outcome: ReturnType<typeof evaluateVerificationOutcome> }> {
    const result = await gemini.verifyFix(input);
    const outcome = evaluateVerificationOutcome({
      verdict: result.verdict,
      confidence: result.confidence,
      sameLocationLikely: result.sameLocationLikely,
    });
    return { result, outcome };
  },

  async cleanup_expired_drafts(store: NagarNudgeStore) {
    return store.cleanupExpiredDrafts();
  },
};
