import { z } from "zod";

export const ISSUE_CATEGORIES = [
  "pothole",
  "garbage",
  "streetlight",
  "water_leak",
  "drainage",
  "illegal_dumping",
  "other",
] as const;

export const SEVERITIES = ["low", "medium", "high", "critical"] as const;

export const ISSUE_STATUSES = [
  "filed",
  "acknowledged",
  "in_progress",
  "escalated",
  "resolved_claimed",
  "verified",
  "reopened",
  "rejected",
] as const;

export const LANGUAGES = ["en", "kn"] as const;

export const ACTOR_TYPES = ["agent", "citizen", "authority", "system"] as const;

export const EVENT_TYPES = [
  "report_filed",
  "department_routed",
  "deadline_set",
  "support_milestone",
  "authority_acknowledged",
  "authority_in_progress",
  "authority_rejected",
  "agent_reminded",
  "agent_escalated",
  "resolution_claimed",
  "verification_passed",
  "verification_failed_reopened",
  "verification_unsure",
  "citizen_confirmed_fix",
  "citizen_disputed_fix",
] as const;

export const issueCategorySchema = z.enum(ISSUE_CATEGORIES);
export const severitySchema = z.enum(SEVERITIES);
export const issueStatusSchema = z.enum(ISSUE_STATUSES);
export const languageSchema = z.enum(LANGUAGES);
export const actorTypeSchema = z.enum(ACTOR_TYPES);
export const eventTypeSchema = z.enum(EVENT_TYPES);

export type IssueCategory = z.infer<typeof issueCategorySchema>;
export type Severity = z.infer<typeof severitySchema>;
export type IssueStatus = z.infer<typeof issueStatusSchema>;
export type Language = z.infer<typeof languageSchema>;
export type ActorType = z.infer<typeof actorTypeSchema>;
export type EventType = z.infer<typeof eventTypeSchema>;

export const escalationStepSchema = z.object({
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  title: z.string().min(1).max(120),
});

export type EscalationStep = z.infer<typeof escalationStepSchema>;

export interface DepartmentRecord {
  id: string;
  slug: string;
  name: string;
  citySlug: string;
  description: string | null;
  slaHours: number;
  escalationChain: EscalationStep[];
  isDemo: boolean;
  isActive: boolean;
}

export interface DepartmentRouteRecord {
  id: string;
  citySlug: string;
  category: IssueCategory;
  wardCode: string | null;
  departmentId: string;
  priority: number;
}

export interface IssueMediaPublic {
  id: string;
  kind: "before" | "after";
  url: string;
  thumbnailUrl: string;
  mimeType: string;
  width: number;
  height: number;
  createdAt: string;
}

export interface TimelineEventPublic {
  id: number;
  issueId: string;
  actorType: ActorType;
  actorLabel: string;
  eventType: EventType;
  message: string;
  reason: string | null;
  metadata: Record<string, string | number | boolean | null>;
  createdAt: string;
}

export interface PublicIssueSummary {
  id: string;
  publicCode: string;
  citySlug: string;
  category: IssueCategory;
  severity: Severity;
  status: IssueStatus;
  previousStatus: IssueStatus | null;
  title: string;
  lat: number;
  lng: number;
  addressLabel: string | null;
  wardCode: string | null;
  departmentId: string;
  departmentName: string;
  departmentIsDemo: boolean;
  slaDueAt: string;
  nextActionAt: string | null;
  escalationLevel: number;
  supportCount: number;
  isSample: boolean;
  isDemoTime: boolean;
  thumbnailUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicIssueDetail extends PublicIssueSummary {
  description: string;
  complaintEn: string;
  complaintKn: string | null;
  complaintLanguage: Language;
  resolvedClaimedAt: string | null;
  verifiedAt: string | null;
  escalationChain: EscalationStep[];
  media: IssueMediaPublic[];
  events: TimelineEventPublic[];
  viewerHasSupported: boolean;
  viewerIsOwner: boolean;
  lastVerification: {
    verdict: "fixed" | "not_fixed" | "unsure";
    confidence: number;
    reason: string;
    sameLocationLikely: boolean;
    observedChanges: string[];
    needsHumanReview: boolean;
    createdAt: string;
  } | null;
}

export interface NearbyMatch {
  id: string;
  publicCode: string;
  category: IssueCategory;
  status: IssueStatus;
  severity: Severity;
  title: string;
  distanceMeters: number;
  thumbnailUrl: string | null;
  supportCount: number;
}

export const photoAnalysisSchema = z.object({
  isCivicIssue: z.boolean(),
  rejectionReason: z.string().max(300).nullable(),
  category: issueCategorySchema,
  severity: severitySchema,
  confidence: z.number().min(0).max(1),
  title: z.string().min(1).max(100),
  description: z.string().min(1).max(1000),
  visibleHazards: z.array(z.string().min(1).max(120)).max(5),
  containsFacesOrPlates: z.boolean(),
  needsHumanReview: z.boolean(),
});

export type PhotoAnalysis = z.infer<typeof photoAnalysisSchema>;

export const followUpRecommendationSchema = z.object({
  action: z.enum(["wait", "remind", "escalate"]),
  reason: z.string().min(1).max(300),
  proposedMessage: z.string().min(1).max(500),
  suggestedNextCheckMinutes: z.number().int().min(1).max(10080),
});

export type FollowUpRecommendation = z.infer<typeof followUpRecommendationSchema>;

export const fixVerificationSchema = z.object({
  verdict: z.enum(["fixed", "not_fixed", "unsure"]),
  confidence: z.number().min(0).max(1),
  sameLocationLikely: z.boolean(),
  observedChanges: z.array(z.string().min(1).max(140)).max(5),
  reason: z.string().min(1).max(400),
  needsHumanReview: z.boolean(),
});

export type FixVerification = z.infer<typeof fixVerificationSchema>;

export const complaintTranslationSchema = z.object({
  complaintKn: z.string().min(1).max(2500),
});

export interface AgentRunSummary {
  id: string;
  triggerType: "cron" | "manual";
  startedAt: string;
  finishedAt: string | null;
  processedCount: number;
  successCount: number;
  skippedCount: number;
  failureCount: number;
  status: "running" | "success" | "partial" | "failed";
  summary: string;
}

export interface ReportDraftRecord {
  id: string;
  ownerId: string;
  draftPhotoPath: string | null;
  draftThumbPath: string | null;
  imageChecksum: string | null;
  imageMimeType: string | null;
  imageByteSize: number | null;
  imageWidth: number | null;
  imageHeight: number | null;
  lat: number;
  lng: number;
  addressLabel: string | null;
  wardCode: string | null;
  userNote: string | null;
  locale: Language;
  analysisJson: PhotoAnalysis | null;
  analysisModel: string | null;
  analysisStatus: "pending" | "complete" | "manual_required" | "rejected" | "expired";
  consumedIssueId: string | null;
  createdAt: string;
  expiresAt: string;
}

export interface ImpactMetrics {
  totalReports: number;
  sampleReports: number;
  openReports: number;
  overdueReports: number;
  resolvedClaimed: number;
  verifiedReports: number;
  reopenedReports: number;
  rejectedReports: number;
  medianHoursToAcknowledge: number | null;
  medianHoursToVerify: number | null;
  byCategory: Array<{ category: IssueCategory; count: number }>;
  byDepartment: Array<{ departmentName: string; count: number; isDemo: boolean }>;
  byEscalationLevel: Array<{ level: number; count: number }>;
}

export const latSchema = z.number().finite().min(-90).max(90);
export const lngSchema = z.number().finite().min(-180).max(180);

export const createDraftInputSchema = z.object({
  lat: latSchema,
  lng: lngSchema,
  addressLabel: z.string().max(180).optional(),
  wardCode: z.string().max(40).optional(),
  userNote: z.string().max(500).optional(),
  locale: languageSchema.default("en"),
});

export const updateDraftInputSchema = z.object({
  lat: latSchema.optional(),
  lng: lngSchema.optional(),
  addressLabel: z.string().max(180).nullable().optional(),
  wardCode: z.string().max(40).nullable().optional(),
  userNote: z.string().max(500).nullable().optional(),
  locale: languageSchema.optional(),
});

export const fileIssueInputSchema = z.object({
  draftId: z.uuid(),
  submissionId: z.uuid(),
  category: issueCategorySchema,
  severity: severitySchema,
  title: z.string().trim().min(3).max(100),
  description: z.string().trim().min(10).max(1000),
  complaintLanguage: languageSchema,
  complaintEn: z.string().trim().min(20).max(3000),
  complaintKn: z.string().trim().max(3500).optional(),
  privacyConfirmed: z.literal(true),
  blurConfirmed: z.boolean().default(false),
});

export const authorityPatchSchema = z
  .object({
    action: z.enum(["acknowledge", "start_work", "reject"]),
    note: z.string().trim().max(500).optional(),
  })
  .refine(
    (data) => data.action !== "reject" || (data.note !== undefined && data.note.trim().length >= 5),
    {
      message: "A rejection reason (at least 5 characters) is required.",
      path: ["note"],
    }
  );
