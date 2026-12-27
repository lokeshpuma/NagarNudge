import type {
  ActorType,
  AgentRunSummary,
  DepartmentRecord,
  DepartmentRouteRecord,
  EventType,
  FixVerification,
  IssueCategory,
  IssueStatus,
  Language,
  NearbyMatch,
  PhotoAnalysis,
  PublicIssueDetail,
  PublicIssueSummary,
  ReportDraftRecord,
  Severity,
  TimelineEventPublic,
  ImpactMetrics,
} from "@/lib/domain/types";

export interface IssueListFilters {
  bbox?: [number, number, number, number]; // minLng, minLat, maxLng, maxLat
  statuses?: IssueStatus[];
  categories?: IssueCategory[];
  severities?: Severity[];
  departmentId?: string;
  overdueOnly?: boolean;
  search?: string;
  cursor?: string;
  limit: number;
}

export interface IssueListResult {
  items: PublicIssueSummary[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface ClaimedIssue {
  id: string;
  publicCode: string;
  category: IssueCategory;
  severity: Severity;
  status: IssueStatus;
  previousStatus: IssueStatus | null;
  title: string;
  lat: number;
  lng: number;
  departmentId: string;
  departmentName: string;
  escalationChain: Array<{ level: 1 | 2 | 3; title: string }>;
  slaDueAt: string;
  nextActionAt: string | null;
  escalationLevel: number;
  supportCount: number;
  isDemoTime: boolean;
  lastAuthorityActionAt: string | null;
  createdAt: string;
}

export interface CreateIssueFromDraftParams {
  draftId: string;
  ownerId: string;
  submissionId: string;
  citySlug: string;
  category: IssueCategory;
  severity: Severity;
  title: string;
  description: string;
  complaintLanguage: Language;
  complaintEn: string;
  complaintKn: string | null;
  departmentId: string;
  departmentName: string;
  routeReason: string;
  slaDueAt: string;
  nextActionAt: string;
  isDemoTime: boolean;
}

export interface NagarNudgeStore {
  readonly adapter: "supabase" | "memory";

  listDepartments(citySlug?: string): Promise<DepartmentRecord[]>;
  listDepartmentRoutes(citySlug: string): Promise<DepartmentRouteRecord[]>;

  createDraft(params: {
    ownerId: string;
    lat: number;
    lng: number;
    addressLabel: string | null;
    wardCode: string | null;
    userNote: string | null;
    locale: Language;
  }): Promise<ReportDraftRecord>;

  getDraft(draftId: string): Promise<ReportDraftRecord | null>;

  updateDraft(params: {
    draftId: string;
    ownerId: string;
    lat?: number;
    lng?: number;
    addressLabel?: string | null;
    wardCode?: string | null;
    userNote?: string | null;
    locale?: Language;
  }): Promise<ReportDraftRecord>;

  deleteDraft(draftId: string, ownerId: string): Promise<void>;

  saveDraftUpload(params: {
    draftId: string;
    ownerId: string;
    bytes: Uint8Array;
    thumbBytes: Uint8Array;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
    width: number;
    height: number;
    checksum: string;
  }): Promise<{ photoPath: string; thumbPath: string }>;

  readDraftImage(draft: ReportDraftRecord): Promise<{
    bytes: Uint8Array;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
  }>;

  saveDraftAnalysis(params: {
    draftId: string;
    analysis: PhotoAnalysis | null;
    analysisModel: string | null;
    analysisStatus: ReportDraftRecord["analysisStatus"];
  }): Promise<void>;

  cleanupExpiredDrafts(): Promise<number>;

  findNearbyIssues(params: {
    lat: number;
    lng: number;
    radiusMeters: number;
    category: IssueCategory;
    limit: number;
  }): Promise<NearbyMatch[]>;

  createIssueFromDraft(params: CreateIssueFromDraftParams): Promise<{
    issue: PublicIssueDetail;
    wasDuplicateSubmission: boolean;
  }>;

  listIssues(filters: IssueListFilters): Promise<IssueListResult>;
  listAuthorityIssues(filters: IssueListFilters): Promise<IssueListResult>;
  getIssueByPublicCode(
    publicCode: string,
    viewerUserId: string | null
  ): Promise<PublicIssueDetail | null>;
  getIssueById(issueId: string, viewerUserId: string | null): Promise<PublicIssueDetail | null>;

  addSupport(
    issueId: string,
    userId: string
  ): Promise<{ supportCount: number; alreadySupported: boolean }>;

  updateIssueStatusWithEvent(params: {
    issueId: string;
    nextStatus: IssueStatus;
    previousStatus?: IssueStatus | null;
    actorType: ActorType;
    actorLabel: string;
    eventType: EventType;
    message: string;
    reason?: string | null;
    metadata?: Record<string, string | number | boolean | null>;
    idempotencyKey?: string;
    nextActionAt?: string | null;
    updateAuthorityActionTime?: boolean;
  }): Promise<PublicIssueDetail>;

  attachAfterMediaAndMarkResolved(params: {
    issueId: string;
    bytes: Uint8Array;
    thumbBytes: Uint8Array;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
    width: number;
    height: number;
    note: string;
    actorLabel: string;
  }): Promise<PublicIssueDetail>;

  getIssueMediaBytes(
    issueId: string,
    kind: "before" | "after"
  ): Promise<{
    bytes: Uint8Array;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
  } | null>;

  recordVerificationResult(params: {
    issueId: string;
    result: FixVerification;
    nextStatus: IssueStatus;
    eventType: EventType;
    message: string;
    idempotencyKey: string;
    nextActionAt: string | null;
  }): Promise<PublicIssueDetail>;

  citizenConfirmFix(params: {
    issueId: string;
    userId: string;
    note?: string;
  }): Promise<PublicIssueDetail>;

  citizenDisputeFix(params: {
    issueId: string;
    userId: string;
    reason: string;
    nextActionAt: string;
  }): Promise<PublicIssueDetail>;

  claimDueIssues(limit: number, lockTtlSeconds: number, lockToken: string): Promise<ClaimedIssue[]>;
  releaseIssueLock(issueId: string, lockToken: string): Promise<void>;
  getRecentEvents(issueId: string, limit: number): Promise<TimelineEventPublic[]>;

  commitAgentAction(params: {
    issueId: string;
    lockToken: string;
    nextStatus?: IssueStatus;
    previousStatus?: IssueStatus | null;
    escalationLevel: number;
    nextActionAt: string | null;
    eventType: EventType;
    message: string;
    reason: string;
    metadata: Record<string, string | number | boolean | null>;
    idempotencyKey: string;
  }): Promise<{ committed: boolean; duplicate: boolean }>;

  createAgentRun(triggerType: "cron" | "manual"): Promise<AgentRunSummary>;
  finishAgentRun(run: AgentRunSummary): Promise<AgentRunSummary>;
  getLatestAgentRun(): Promise<AgentRunSummary | null>;

  getImpactMetrics(): Promise<ImpactMetrics>;

  consumeRateLimit(params: {
    keyHash: string;
    routeKey: string;
    windowSeconds: number;
    limit: number;
  }): Promise<boolean>;

  resetDemoData?(): Promise<void>;
}
