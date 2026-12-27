import "server-only";
import { randomUUID } from "node:crypto";
import type {
  AgentRunSummary,
  DepartmentRecord,
  DepartmentRouteRecord,
  EscalationStep,
  EventType,
  FixVerification,
  ImpactMetrics,
  IssueCategory,
  IssueMediaPublic,
  IssueStatus,
  Language,
  NearbyMatch,
  PhotoAnalysis,
  PublicIssueDetail,
  PublicIssueSummary,
  ReportDraftRecord,
  Severity,
  TimelineEventPublic,
} from "@/lib/domain/types";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { isIssueOverdue } from "@/lib/utils/format";
import { AppError } from "@/lib/errors";
import { assertTransition } from "@/lib/domain/issues/transitions";
import type {
  ClaimedIssue,
  CreateIssueFromDraftParams,
  IssueListFilters,
  IssueListResult,
  NagarNudgeStore,
} from "@/lib/storage/types";

const DRAFT_BUCKET = "report-drafts";
const PUBLIC_BUCKET = "issue-media";

function publicUrl(path: string): string {
  if (path.startsWith("/") || path.startsWith("http")) return path;
  const admin = getSupabaseAdminClient();
  const { data } = admin.storage.from(PUBLIC_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

function mapDept(row: Record<string, unknown>): DepartmentRecord {
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    citySlug: String(row.city_slug),
    description: row.description ? String(row.description) : null,
    slaHours: Number(row.sla_hours),
    escalationChain: (row.escalation_chain as EscalationStep[]) ?? [],
    isDemo: Boolean(row.is_demo),
    isActive: Boolean(row.is_active),
  };
}

function mapDraft(row: Record<string, unknown>): ReportDraftRecord {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    draftPhotoPath: row.draft_photo_path ? String(row.draft_photo_path) : null,
    draftThumbPath: row.draft_thumb_path ? String(row.draft_thumb_path) : null,
    imageChecksum: row.image_checksum ? String(row.image_checksum) : null,
    imageMimeType: row.image_mime_type ? String(row.image_mime_type) : null,
    imageByteSize: row.image_byte_size !== null ? Number(row.image_byte_size) : null,
    imageWidth: row.image_width !== null ? Number(row.image_width) : null,
    imageHeight: row.image_height !== null ? Number(row.image_height) : null,
    lat: Number(row.lat),
    lng: Number(row.lng),
    addressLabel: row.address_label ? String(row.address_label) : null,
    wardCode: row.ward_code ? String(row.ward_code) : null,
    userNote: row.user_note ? String(row.user_note) : null,
    locale: (row.locale as Language) ?? "en",
    analysisJson: (row.analysis_json as PhotoAnalysis | null) ?? null,
    analysisModel: row.analysis_model ? String(row.analysis_model) : null,
    analysisStatus: (row.analysis_status as ReportDraftRecord["analysisStatus"]) ?? "pending",
    consumedIssueId: row.consumed_issue_id ? String(row.consumed_issue_id) : null,
    createdAt: String(row.created_at),
    expiresAt: String(row.expires_at),
  };
}

function mapEvent(row: Record<string, unknown>): TimelineEventPublic {
  return {
    id: Number(row.id),
    issueId: String(row.issue_id),
    actorType: row.actor_type as TimelineEventPublic["actorType"],
    actorLabel: String(row.actor_label),
    eventType: row.event_type as EventType,
    message: String(row.message),
    reason: row.reason ? String(row.reason) : null,
    metadata: (row.metadata as Record<string, string | number | boolean | null>) ?? {},
    createdAt: String(row.created_at),
  };
}

function mapSummary(row: Record<string, unknown>, thumbUrl: string | null): PublicIssueSummary {
  return {
    id: String(row.id),
    publicCode: String(row.public_code),
    citySlug: String(row.city_slug),
    category: row.category as IssueCategory,
    severity: row.severity as Severity,
    status: row.status as IssueStatus,
    previousStatus: (row.previous_status as IssueStatus | null) ?? null,
    title: String(row.title),
    lat: Number(row.lat),
    lng: Number(row.lng),
    addressLabel: row.address_label ? String(row.address_label) : null,
    wardCode: row.ward_code ? String(row.ward_code) : null,
    departmentId: String(row.department_id),
    departmentName: String(row.department_name ?? "Configured Desk"),
    departmentIsDemo: Boolean(row.department_is_demo ?? true),
    slaDueAt: String(row.sla_due_at),
    nextActionAt: row.next_action_at ? String(row.next_action_at) : null,
    escalationLevel: Number(row.escalation_level ?? 0),
    supportCount: Number(row.support_count ?? 1),
    isSample: Boolean(row.is_sample),
    isDemoTime: Boolean(row.is_demo_time ?? true),
    thumbnailUrl: thumbUrl,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function median(values: number[]): number | null {
  if (values.length < 2) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return Number((((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2).toFixed(1));
  }
  return Number((sorted[mid] ?? 0).toFixed(1));
}

export class SupabaseStore implements NagarNudgeStore {
  readonly adapter = "supabase" as const;

  async listDepartments(citySlug?: string): Promise<DepartmentRecord[]> {
    const admin = getSupabaseAdminClient();
    let q = admin.from("departments").select("*").eq("is_active", true);
    if (citySlug) q = q.eq("city_slug", citySlug);
    const { data, error } = await q;
    if (error)
      throw new AppError({
        code: "PROVIDER_ERROR",
        status: 502,
        message: "Failed to load departments.",
      });
    return (data ?? []).map((r) => mapDept(r as Record<string, unknown>));
  }

  async listDepartmentRoutes(citySlug: string): Promise<DepartmentRouteRecord[]> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("department_routes")
      .select("*")
      .eq("city_slug", citySlug);
    if (error)
      throw new AppError({
        code: "PROVIDER_ERROR",
        status: 502,
        message: "Failed to load routing rules.",
      });
    return (data ?? []).map((r) => ({
      id: String(r.id),
      citySlug: String(r.city_slug),
      category: r.category as IssueCategory,
      wardCode: r.ward_code ? String(r.ward_code) : null,
      departmentId: String(r.department_id),
      priority: Number(r.priority),
    }));
  }

  async createDraft(params: {
    ownerId: string;
    lat: number;
    lng: number;
    addressLabel: string | null;
    wardCode: string | null;
    userNote: string | null;
    locale: Language;
  }): Promise<ReportDraftRecord> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("report_drafts")
      .insert({
        owner_id: params.ownerId,
        lat: params.lat,
        lng: params.lng,
        address_label: params.addressLabel,
        ward_code: params.wardCode,
        user_note: params.userNote,
        locale: params.locale,
      })
      .select("*")
      .single();
    if (error || !data) {
      throw new AppError({
        code: "PROVIDER_ERROR",
        status: 502,
        message: "Failed to create report draft.",
      });
    }
    return mapDraft(data as Record<string, unknown>);
  }

  async getDraft(draftId: string): Promise<ReportDraftRecord | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("report_drafts")
      .select("*")
      .eq("id", draftId)
      .maybeSingle();
    if (error)
      throw new AppError({
        code: "PROVIDER_ERROR",
        status: 502,
        message: "Failed to load report draft.",
      });
    return data ? mapDraft(data as Record<string, unknown>) : null;
  }

  async updateDraft(params: {
    draftId: string;
    ownerId: string;
    lat?: number;
    lng?: number;
    addressLabel?: string | null;
    wardCode?: string | null;
    userNote?: string | null;
    locale?: Language;
  }): Promise<ReportDraftRecord> {
    const draft = await this.getDraft(params.draftId);
    if (!draft) throw new AppError({ code: "NOT_FOUND", status: 404, message: "Draft not found." });
    if (draft.ownerId !== params.ownerId) {
      throw new AppError({ code: "FORBIDDEN", status: 403, message: "You do not own this draft." });
    }
    const admin = getSupabaseAdminClient();
    const patch: Record<string, unknown> = {};
    if (params.lat !== undefined) patch.lat = params.lat;
    if (params.lng !== undefined) patch.lng = params.lng;
    if (params.addressLabel !== undefined) patch.address_label = params.addressLabel;
    if (params.wardCode !== undefined) patch.ward_code = params.wardCode;
    if (params.userNote !== undefined) patch.user_note = params.userNote;
    if (params.locale !== undefined) patch.locale = params.locale;

    const { data, error } = await admin
      .from("report_drafts")
      .update(patch)
      .eq("id", params.draftId)
      .select("*")
      .single();
    if (error || !data) {
      throw new AppError({
        code: "PROVIDER_ERROR",
        status: 502,
        message: "Failed to update draft.",
      });
    }
    return mapDraft(data as Record<string, unknown>);
  }

  async deleteDraft(draftId: string, ownerId: string): Promise<void> {
    const draft = await this.getDraft(draftId);
    if (!draft) return;
    if (draft.ownerId !== ownerId) {
      throw new AppError({ code: "FORBIDDEN", status: 403, message: "You do not own this draft." });
    }
    const admin = getSupabaseAdminClient();
    const paths = [draft.draftPhotoPath, draft.draftThumbPath].filter((p): p is string =>
      Boolean(p)
    );
    if (paths.length > 0) {
      await admin.storage.from(DRAFT_BUCKET).remove(paths);
    }
    await admin.from("report_drafts").delete().eq("id", draftId);
  }

  async saveDraftUpload(params: {
    draftId: string;
    ownerId: string;
    bytes: Uint8Array;
    thumbBytes: Uint8Array;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
    width: number;
    height: number;
    checksum: string;
  }): Promise<{ photoPath: string; thumbPath: string }> {
    const draft = await this.getDraft(params.draftId);
    if (!draft) throw new AppError({ code: "NOT_FOUND", status: 404, message: "Draft not found." });
    if (draft.ownerId !== params.ownerId) {
      throw new AppError({ code: "FORBIDDEN", status: 403, message: "You do not own this draft." });
    }
    const ext =
      params.mimeType === "image/png" ? "png" : params.mimeType === "image/webp" ? "webp" : "jpg";
    const photoPath = `${params.ownerId}/${params.draftId}/before.${ext}`;
    const thumbPath = `${params.ownerId}/${params.draftId}/before-thumb.${ext}`;
    const admin = getSupabaseAdminClient();

    const up1 = await admin.storage.from(DRAFT_BUCKET).upload(photoPath, params.bytes, {
      contentType: params.mimeType,
      upsert: true,
    });
    if (up1.error) {
      throw new AppError({
        code: "PROVIDER_ERROR",
        status: 502,
        message: "Failed to store draft photo.",
      });
    }

    const up2 = await admin.storage.from(DRAFT_BUCKET).upload(thumbPath, params.thumbBytes, {
      contentType: params.mimeType,
      upsert: true,
    });
    if (up2.error) {
      await admin.storage.from(DRAFT_BUCKET).remove([photoPath]);
      throw new AppError({
        code: "PROVIDER_ERROR",
        status: 502,
        message: "Failed to store draft thumbnail.",
      });
    }

    await admin
      .from("report_drafts")
      .update({
        draft_photo_path: photoPath,
        draft_thumb_path: thumbPath,
        image_checksum: params.checksum,
        image_mime_type: params.mimeType,
        image_byte_size: params.bytes.byteLength,
        image_width: params.width,
        image_height: params.height,
      })
      .eq("id", params.draftId);

    return { photoPath, thumbPath };
  }

  async readDraftImage(draft: ReportDraftRecord): Promise<{
    bytes: Uint8Array;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
  }> {
    if (!draft.draftPhotoPath) {
      throw new AppError({
        code: "BAD_REQUEST",
        status: 400,
        message: "No photo uploaded for this draft.",
      });
    }
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin.storage.from(DRAFT_BUCKET).download(draft.draftPhotoPath);
    if (error || !data) {
      throw new AppError({
        code: "NOT_FOUND",
        status: 404,
        message: "Draft photo not found in storage.",
      });
    }
    const buffer = new Uint8Array(await data.arrayBuffer());
    return {
      bytes: buffer,
      mimeType: (draft.imageMimeType as "image/jpeg" | "image/png" | "image/webp") ?? "image/jpeg",
    };
  }

  async saveDraftAnalysis(params: {
    draftId: string;
    analysis: PhotoAnalysis | null;
    analysisModel: string | null;
    analysisStatus: ReportDraftRecord["analysisStatus"];
  }): Promise<void> {
    const admin = getSupabaseAdminClient();
    await admin
      .from("report_drafts")
      .update({
        analysis_json: params.analysis,
        analysis_model: params.analysisModel,
        analysis_status: params.analysisStatus,
      })
      .eq("id", params.draftId);
  }

  async cleanupExpiredDrafts(): Promise<number> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("report_drafts")
      .select("id, draft_photo_path, draft_thumb_path")
      .lt("expires_at", new Date().toISOString())
      .limit(50);

    if (!data || data.length === 0) return 0;
    const paths = data
      .flatMap((d) => [d.draft_photo_path, d.draft_thumb_path])
      .filter((p): p is string => Boolean(p));
    if (paths.length > 0) {
      await admin.storage.from(DRAFT_BUCKET).remove(paths);
    }
    const ids = data.map((d) => String(d.id));
    await admin.from("report_drafts").delete().in("id", ids);
    return ids.length;
  }

  async findNearbyIssues(params: {
    lat: number;
    lng: number;
    radiusMeters: number;
    category: IssueCategory;
    limit: number;
  }): Promise<NearbyMatch[]> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin.rpc("find_nearby_issues", {
      p_lat: params.lat,
      p_lng: params.lng,
      p_radius_meters: params.radiusMeters,
      p_category: params.category,
      p_limit: params.limit,
    });
    if (error) {
      throw new AppError({ code: "PROVIDER_ERROR", status: 502, message: "Nearby lookup failed." });
    }
    return (data ?? []).map((r: Record<string, unknown>) => ({
      id: String(r.id),
      publicCode: String(r.public_code),
      category: r.category as IssueCategory,
      status: r.status as IssueStatus,
      severity: r.severity as Severity,
      title: String(r.title),
      distanceMeters: Math.round(Number(r.distance_meters)),
      thumbnailUrl: r.thumbnail_path ? publicUrl(String(r.thumbnail_path)) : null,
      supportCount: Number(r.support_count ?? 1),
    }));
  }

  async createIssueFromDraft(params: CreateIssueFromDraftParams): Promise<{
    issue: PublicIssueDetail;
    wasDuplicateSubmission: boolean;
  }> {
    const admin = getSupabaseAdminClient();

    // Idempotency check
    const { data: existing } = await admin
      .from("issues")
      .select("id")
      .or(`submission_id.eq.${params.submissionId},draft_id.eq.${params.draftId}`)
      .maybeSingle();

    if (existing?.id) {
      const detail = await this.getIssueById(String(existing.id), params.ownerId);
      if (detail) return { issue: detail, wasDuplicateSubmission: true };
    }

    const draft = await this.getDraft(params.draftId);
    if (!draft) throw new AppError({ code: "NOT_FOUND", status: 404, message: "Draft not found." });
    if (draft.ownerId !== params.ownerId) {
      throw new AppError({ code: "FORBIDDEN", status: 403, message: "You do not own this draft." });
    }
    if (new Date(draft.expiresAt).getTime() <= Date.now()) {
      throw new AppError({
        code: "DRAFT_EXPIRED",
        status: 410,
        message: "This draft has expired.",
      });
    }

    const { data: codeData, error: codeErr } = await admin.rpc("next_public_code");
    if (codeErr || !codeData) {
      throw new AppError({
        code: "PROVIDER_ERROR",
        status: 502,
        message: "Could not allocate reference code.",
      });
    }
    const publicCode = String(codeData);

    // Copy reviewed photo from private draft bucket to public bucket
    const issueId = randomUUID();
    const copiedPaths: string[] = [];
    let publicPhotoPath: string | null = null;
    let publicThumbPath: string | null = null;

    try {
      if (draft.draftPhotoPath) {
        const { data: blob, error: dlErr } = await admin.storage
          .from(DRAFT_BUCKET)
          .download(draft.draftPhotoPath);
        if (dlErr || !blob) {
          throw new AppError({
            code: "PROVIDER_ERROR",
            status: 502,
            message: "Failed to read reviewed draft photo.",
          });
        }
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const ext =
          draft.imageMimeType === "image/png"
            ? "png"
            : draft.imageMimeType === "image/webp"
              ? "webp"
              : "jpg";
        publicPhotoPath = `issues/${issueId}/before.${ext}`;
        publicThumbPath = `issues/${issueId}/before-thumb.${ext}`;

        const up1 = await admin.storage.from(PUBLIC_BUCKET).upload(publicPhotoPath, bytes, {
          contentType: draft.imageMimeType ?? "image/jpeg",
          upsert: true,
        });
        if (up1.error) throw new Error("Upload public photo failed");
        copiedPaths.push(publicPhotoPath);

        if (draft.draftThumbPath) {
          const { data: tBlob } = await admin.storage
            .from(DRAFT_BUCKET)
            .download(draft.draftThumbPath);
          const thumbBytes = tBlob ? new Uint8Array(await tBlob.arrayBuffer()) : bytes;
          const up2 = await admin.storage.from(PUBLIC_BUCKET).upload(publicThumbPath, thumbBytes, {
            contentType: draft.imageMimeType ?? "image/jpeg",
            upsert: true,
          });
          if (!up2.error) copiedPaths.push(publicThumbPath);
        } else {
          publicThumbPath = publicPhotoPath;
        }
      }

      const { error: insErr } = await admin.from("issues").insert({
        id: issueId,
        public_code: publicCode,
        submission_id: params.submissionId,
        draft_id: params.draftId,
        city_slug: params.citySlug,
        category: params.category,
        severity: params.severity,
        status: "filed",
        title: params.title,
        description: params.description,
        complaint_en: params.complaintEn,
        complaint_kn: params.complaintKn,
        complaint_language: params.complaintLanguage,
        lat: draft.lat,
        lng: draft.lng,
        address_label: draft.addressLabel,
        ward_code: draft.wardCode,
        department_id: params.departmentId,
        sla_due_at: params.slaDueAt,
        next_action_at: params.nextActionAt,
        escalation_level: 0,
        support_count: 1,
        is_sample: false,
        is_demo_time: params.isDemoTime,
      });

      if (insErr) throw insErr;

      await admin.from("issue_owners").insert({ issue_id: issueId, user_id: params.ownerId });
      await admin.from("supports").insert({ issue_id: issueId, user_id: params.ownerId });

      if (publicPhotoPath && publicThumbPath) {
        await admin.from("issue_media").insert({
          issue_id: issueId,
          kind: "before",
          storage_path: publicPhotoPath,
          thumbnail_path: publicThumbPath,
          mime_type: draft.imageMimeType ?? "image/jpeg",
          byte_size: draft.imageByteSize ?? 1024,
          width: draft.imageWidth ?? 800,
          height: draft.imageHeight ?? 600,
          uploaded_by: params.ownerId,
        });
      }

      await admin.from("events").insert([
        {
          issue_id: issueId,
          actor_type: "citizen",
          actor_label: "Citizen Reporter",
          event_type: "report_filed",
          message: `Report ${publicCode} filed in NagarNudge (not submitted to a government portal).`,
          reason: params.routeReason,
          metadata: { departmentName: params.departmentName, isDemoTime: params.isDemoTime },
          idempotency_key: `issue:${issueId}:filed`,
        },
        {
          issue_id: issueId,
          actor_type: "system",
          actor_label: "NagarNudge Router",
          event_type: "department_routed",
          message: `Routed to ${params.departmentName}.`,
          reason: params.routeReason,
          metadata: { departmentId: params.departmentId },
          idempotency_key: `issue:${issueId}:routed`,
        },
        {
          issue_id: issueId,
          actor_type: "system",
          actor_label: "NagarNudge Scheduler",
          event_type: "deadline_set",
          message: `Response deadline recorded${params.isDemoTime ? " (Demo time)" : ""}.`,
          reason: null,
          metadata: { slaDueAt: params.slaDueAt, isDemoTime: params.isDemoTime },
          idempotency_key: `issue:${issueId}:deadline`,
        },
      ]);

      await admin
        .from("report_drafts")
        .update({ consumed_issue_id: issueId })
        .eq("id", params.draftId);

      // Clean private draft objects after successful commit
      const draftPaths = [draft.draftPhotoPath, draft.draftThumbPath].filter((p): p is string =>
        Boolean(p)
      );
      if (draftPaths.length > 0) {
        await admin.storage.from(DRAFT_BUCKET).remove(draftPaths);
      }

      const detail = await this.getIssueById(issueId, params.ownerId);
      if (!detail) throw new Error("Created issue could not be loaded");
      return { issue: detail, wasDuplicateSubmission: false };
    } catch {
      // Compensating delete for copied public objects if DB commit fails
      if (copiedPaths.length > 0) {
        await admin.storage.from(PUBLIC_BUCKET).remove(copiedPaths);
      }
      throw new AppError({
        code: "PROVIDER_ERROR",
        status: 502,
        message: "Failed to save report. Please try submitting again.",
        retryable: true,
      });
    }
  }

  private async queryIssues(
    filters: IssueListFilters,
    orderMode: "recent" | "authority"
  ): Promise<IssueListResult> {
    const admin = getSupabaseAdminClient();
    let q = admin.from("public_issues_view").select("*");

    if (filters.bbox) {
      const [minLng, minLat, maxLng, maxLat] = filters.bbox;
      q = q.gte("lng", minLng).lte("lng", maxLng).gte("lat", minLat).lte("lat", maxLat);
    }
    if (filters.statuses?.length) q = q.in("status", filters.statuses);
    if (filters.categories?.length) q = q.in("category", filters.categories);
    if (filters.severities?.length) q = q.in("severity", filters.severities);
    if (filters.departmentId) q = q.eq("department_id", filters.departmentId);
    if (filters.search) {
      const safe = filters.search.replace(/[^a-zA-Z0-9\s-]/g, "").trim();
      if (safe) q = q.or(`public_code.ilike.%${safe}%,title.ilike.%${safe}%`);
    }

    if (orderMode === "recent") {
      q = q.order("created_at", { ascending: false });
    } else {
      q = q.order("sla_due_at", { ascending: true }).order("created_at", { ascending: true });
    }

    const offset = filters.cursor ? Number.parseInt(filters.cursor, 10) || 0 : 0;
    const { data, error } = await q.range(offset, offset + filters.limit);
    if (error) {
      throw new AppError({
        code: "PROVIDER_ERROR",
        status: 502,
        message: "Failed to query issues.",
      });
    }

    let rows = (data ?? []) as Array<Record<string, unknown>>;
    if (filters.overdueOnly) {
      const nowMs = Date.now();
      rows = rows.filter((r) =>
        isIssueOverdue(String(r.sla_due_at), r.status as IssueStatus, nowMs)
      );
    }

    const hasMore = rows.length > filters.limit;
    const pageRows = rows.slice(0, filters.limit);
    const ids = pageRows.map((r) => String(r.id));

    const thumbMap = new Map<string, string>();
    if (ids.length > 0) {
      const { data: mediaRows } = await admin
        .from("issue_media")
        .select("issue_id, thumbnail_path, kind")
        .in("issue_id", ids)
        .eq("kind", "before");
      for (const m of mediaRows ?? []) {
        const key = String(m.issue_id);
        if (!thumbMap.has(key) && m.thumbnail_path) {
          thumbMap.set(key, publicUrl(String(m.thumbnail_path)));
        }
      }
    }

    return {
      items: pageRows.map((r) => mapSummary(r, thumbMap.get(String(r.id)) ?? null)),
      nextCursor: hasMore ? String(offset + filters.limit) : null,
      hasMore,
    };
  }

  async listIssues(filters: IssueListFilters): Promise<IssueListResult> {
    return this.queryIssues(filters, "recent");
  }

  async listAuthorityIssues(filters: IssueListFilters): Promise<IssueListResult> {
    return this.queryIssues(filters, "authority");
  }

  private async hydrateIssue(
    row: Record<string, unknown>,
    viewerUserId: string | null
  ): Promise<PublicIssueDetail> {
    const admin = getSupabaseAdminClient();
    const issueId = String(row.id);

    const [mediaRes, eventRes, supportRes, ownerRes] = await Promise.all([
      admin
        .from("issue_media")
        .select("*")
        .eq("issue_id", issueId)
        .order("created_at", { ascending: true }),
      admin
        .from("public_events_view")
        .select("*")
        .eq("issue_id", issueId)
        .order("created_at", { ascending: true }),
      viewerUserId
        ? admin
            .from("supports")
            .select("issue_id")
            .eq("issue_id", issueId)
            .eq("user_id", viewerUserId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      viewerUserId
        ? admin
            .from("issue_owners")
            .select("issue_id")
            .eq("issue_id", issueId)
            .eq("user_id", viewerUserId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    const media: IssueMediaPublic[] = (mediaRes.data ?? []).map((m) => ({
      id: String(m.id),
      kind: m.kind as "before" | "after",
      url: publicUrl(String(m.storage_path)),
      thumbnailUrl: publicUrl(String(m.thumbnail_path)),
      mimeType: String(m.mime_type),
      width: Number(m.width),
      height: Number(m.height),
      createdAt: String(m.created_at),
    }));

    const events = (eventRes.data ?? []).map((e) => mapEvent(e as Record<string, unknown>));
    const firstBefore = media.find((m) => m.kind === "before");
    const lastVer = [...events]
      .reverse()
      .find(
        (e) =>
          e.eventType === "verification_passed" ||
          e.eventType === "verification_failed_reopened" ||
          e.eventType === "verification_unsure"
      );

    return {
      ...mapSummary(row, firstBefore?.thumbnailUrl ?? null),
      description: String(row.description),
      complaintEn: String(row.complaint_en),
      complaintKn: row.complaint_kn ? String(row.complaint_kn) : null,
      complaintLanguage: (row.complaint_language as Language) ?? "en",
      resolvedClaimedAt: row.resolved_claimed_at ? String(row.resolved_claimed_at) : null,
      verifiedAt: row.verified_at ? String(row.verified_at) : null,
      escalationChain: (row.escalation_chain as EscalationStep[]) ?? [],
      media,
      events,
      viewerHasSupported: Boolean(supportRes.data),
      viewerIsOwner: Boolean(ownerRes.data),
      lastVerification: lastVer
        ? {
            verdict: (lastVer.metadata.verdict as "fixed" | "not_fixed" | "unsure") ?? "unsure",
            confidence: Number(lastVer.metadata.confidence ?? 0.5),
            reason: lastVer.reason ?? lastVer.message,
            sameLocationLikely: Boolean(lastVer.metadata.sameLocationLikely ?? true),
            observedChanges: [],
            needsHumanReview: Boolean(lastVer.metadata.needsHumanReview ?? false),
            createdAt: lastVer.createdAt,
          }
        : null,
    };
  }

  async getIssueByPublicCode(
    publicCode: string,
    viewerUserId: string | null
  ): Promise<PublicIssueDetail | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("public_issues_view")
      .select("*")
      .eq("public_code", publicCode.trim().toUpperCase())
      .maybeSingle();
    if (error)
      throw new AppError({ code: "PROVIDER_ERROR", status: 502, message: "Failed to load issue." });
    return data ? this.hydrateIssue(data as Record<string, unknown>, viewerUserId) : null;
  }

  async getIssueById(
    issueId: string,
    viewerUserId: string | null
  ): Promise<PublicIssueDetail | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("public_issues_view")
      .select("*")
      .eq("id", issueId)
      .maybeSingle();
    if (error)
      throw new AppError({ code: "PROVIDER_ERROR", status: 502, message: "Failed to load issue." });
    return data ? this.hydrateIssue(data as Record<string, unknown>, viewerUserId) : null;
  }

  async addSupport(
    issueId: string,
    userId: string
  ): Promise<{ supportCount: number; alreadySupported: boolean }> {
    const admin = getSupabaseAdminClient();
    const { error } = await admin.from("supports").insert({ issue_id: issueId, user_id: userId });
    if (error && error.code !== "23505") {
      throw new AppError({
        code: "PROVIDER_ERROR",
        status: 502,
        message: "Could not record support.",
      });
    }
    const alreadySupported = Boolean(error && error.code === "23505");
    const { count } = await admin
      .from("supports")
      .select("*", { count: "exact", head: true })
      .eq("issue_id", issueId);
    const supportCount = Math.max(1, count ?? 1);
    if (!alreadySupported) {
      await admin
        .from("issues")
        .update({ support_count: supportCount, updated_at: new Date().toISOString() })
        .eq("id", issueId);
    }
    return { supportCount, alreadySupported };
  }

  async updateIssueStatusWithEvent(params: {
    issueId: string;
    nextStatus: IssueStatus;
    previousStatus?: IssueStatus | null;
    actorType: TimelineEventPublic["actorType"];
    actorLabel: string;
    eventType: EventType;
    message: string;
    reason?: string | null;
    metadata?: Record<string, string | number | boolean | null>;
    idempotencyKey?: string;
    nextActionAt?: string | null;
    updateAuthorityActionTime?: boolean;
  }): Promise<PublicIssueDetail> {
    const admin = getSupabaseAdminClient();
    const nowIso = new Date().toISOString();
    const patch: Record<string, unknown> = {
      status: params.nextStatus,
      updated_at: nowIso,
    };
    if (params.previousStatus !== undefined) patch.previous_status = params.previousStatus;
    if (params.nextActionAt !== undefined) patch.next_action_at = params.nextActionAt;
    if (params.updateAuthorityActionTime) patch.last_authority_action_at = nowIso;

    await admin.from("issues").update(patch).eq("id", params.issueId);
    await admin.from("events").insert({
      issue_id: params.issueId,
      actor_type: params.actorType,
      actor_label: params.actorLabel,
      event_type: params.eventType,
      message: params.message.slice(0, 500),
      reason: params.reason ? params.reason.slice(0, 500) : null,
      metadata: params.metadata ?? {},
      idempotency_key: params.idempotencyKey ?? null,
    });
    const detail = await this.getIssueById(params.issueId, null);
    if (!detail)
      throw new AppError({ code: "NOT_FOUND", status: 404, message: "Issue not found." });
    return detail;
  }

  async attachAfterMediaAndMarkResolved(params: {
    issueId: string;
    bytes: Uint8Array;
    thumbBytes: Uint8Array;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
    width: number;
    height: number;
    note: string;
    actorLabel: string;
  }): Promise<PublicIssueDetail> {
    const existing = await this.getIssueById(params.issueId, null);
    if (!existing)
      throw new AppError({ code: "NOT_FOUND", status: 404, message: "Issue not found." });
    assertTransition(existing.status, "resolved_claimed", "authority");

    const admin = getSupabaseAdminClient();
    const ext =
      params.mimeType === "image/png" ? "png" : params.mimeType === "image/webp" ? "webp" : "jpg";
    const stamp = randomUUID();
    const path = `issues/${params.issueId}/after-${stamp}.${ext}`;
    const thumbPath = `issues/${params.issueId}/after-${stamp}-thumb.${ext}`;

    const up = await admin.storage.from(PUBLIC_BUCKET).upload(path, params.bytes, {
      contentType: params.mimeType,
      upsert: true,
    });
    if (up.error) {
      throw new AppError({
        code: "PROVIDER_ERROR",
        status: 502,
        message: "Failed to upload after-photo.",
      });
    }
    await admin.storage.from(PUBLIC_BUCKET).upload(thumbPath, params.thumbBytes, {
      contentType: params.mimeType,
      upsert: true,
    });

    const nowIso = new Date().toISOString();
    await admin.from("issue_media").insert({
      issue_id: params.issueId,
      kind: "after",
      storage_path: path,
      thumbnail_path: thumbPath,
      mime_type: params.mimeType,
      byte_size: params.bytes.byteLength,
      width: params.width,
      height: params.height,
    });
    await admin
      .from("issues")
      .update({
        status: "resolved_claimed",
        resolved_claimed_at: nowIso,
        next_action_at: null,
        last_authority_action_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", params.issueId);
    await admin.from("events").insert({
      issue_id: params.issueId,
      actor_type: "authority",
      actor_label: params.actorLabel,
      event_type: "resolution_claimed",
      message: "Resolution claimed with after-photo evidence (awaiting verification).",
      reason: params.note || null,
      metadata: { hasAfterPhoto: true },
    });

    const updated = await this.getIssueById(params.issueId, null);
    if (!updated)
      throw new AppError({ code: "NOT_FOUND", status: 404, message: "Issue not found." });
    return updated;
  }

  async getIssueMediaBytes(
    issueId: string,
    kind: "before" | "after"
  ): Promise<{
    bytes: Uint8Array;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
  } | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("issue_media")
      .select("storage_path, mime_type")
      .eq("issue_id", issueId)
      .eq("kind", kind)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!data?.storage_path) return null;
    const path = String(data.storage_path);
    if (path.startsWith("/")) return null;
    const { data: blob } = await admin.storage.from(PUBLIC_BUCKET).download(path);
    if (!blob) return null;
    return {
      bytes: new Uint8Array(await blob.arrayBuffer()),
      mimeType: (data.mime_type as "image/jpeg" | "image/png" | "image/webp") ?? "image/jpeg",
    };
  }

  async recordVerificationResult(params: {
    issueId: string;
    result: FixVerification;
    nextStatus: IssueStatus;
    eventType: EventType;
    message: string;
    idempotencyKey: string;
    nextActionAt: string | null;
  }): Promise<PublicIssueDetail> {
    return this.updateIssueStatusWithEvent({
      issueId: params.issueId,
      nextStatus: params.nextStatus,
      actorType: "agent",
      actorLabel: "NagarNudge Agent",
      eventType: params.eventType,
      message: params.message,
      reason: params.result.reason,
      metadata: {
        verdict: params.result.verdict,
        confidence: params.result.confidence,
        sameLocationLikely: params.result.sameLocationLikely,
        needsHumanReview: params.result.needsHumanReview,
      },
      idempotencyKey: params.idempotencyKey,
      nextActionAt: params.nextActionAt,
    });
  }

  async citizenConfirmFix(params: {
    issueId: string;
    userId: string;
    note?: string;
  }): Promise<PublicIssueDetail> {
    const existing = await this.getIssueById(params.issueId, params.userId);
    if (!existing)
      throw new AppError({ code: "NOT_FOUND", status: 404, message: "Issue not found." });
    assertTransition(existing.status, "verified", "citizen");
    const admin = getSupabaseAdminClient();
    const nowIso = new Date().toISOString();
    await admin
      .from("issues")
      .update({ status: "verified", verified_at: nowIso, next_action_at: null, updated_at: nowIso })
      .eq("id", params.issueId);
    await admin.from("events").insert({
      issue_id: params.issueId,
      actor_type: "citizen",
      actor_label: "Citizen Reporter",
      event_type: "citizen_confirmed_fix",
      message: "Citizen confirmed the fix — issue marked verified.",
      reason: params.note?.trim() || null,
      metadata: {},
    });
    const updated = await this.getIssueById(params.issueId, params.userId);
    if (!updated)
      throw new AppError({ code: "NOT_FOUND", status: 404, message: "Issue not found." });
    return updated;
  }

  async citizenDisputeFix(params: {
    issueId: string;
    userId: string;
    reason: string;
    nextActionAt: string;
  }): Promise<PublicIssueDetail> {
    const existing = await this.getIssueById(params.issueId, params.userId);
    if (!existing)
      throw new AppError({ code: "NOT_FOUND", status: 404, message: "Issue not found." });
    assertTransition(existing.status, "reopened", "citizen");
    return this.updateIssueStatusWithEvent({
      issueId: params.issueId,
      nextStatus: "reopened",
      actorType: "citizen",
      actorLabel: "Citizen Reporter",
      eventType: "citizen_disputed_fix",
      message: "Citizen disputed the claimed resolution — issue reopened.",
      reason: params.reason,
      nextActionAt: params.nextActionAt,
    });
  }

  async claimDueIssues(
    limit: number,
    lockTtlSeconds: number,
    lockToken: string
  ): Promise<ClaimedIssue[]> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin.rpc("claim_due_issues", {
      p_limit: limit,
      p_lock_ttl_seconds: lockTtlSeconds,
      p_lock_token: lockToken,
    });
    if (error) {
      throw new AppError({
        code: "PROVIDER_ERROR",
        status: 502,
        message: "Failed to claim due issues.",
      });
    }
    const rows = (data ?? []) as Array<Record<string, unknown>>;
    if (rows.length === 0) return [];
    const depts = await this.listDepartments();
    const deptMap = new Map(depts.map((d) => [d.id, d]));

    return rows.map((r) => {
      const dept = deptMap.get(String(r.department_id));
      return {
        id: String(r.id),
        publicCode: String(r.public_code),
        category: r.category as IssueCategory,
        severity: r.severity as Severity,
        status: r.status as IssueStatus,
        previousStatus: (r.previous_status as IssueStatus | null) ?? null,
        title: String(r.title),
        lat: Number(r.lat),
        lng: Number(r.lng),
        departmentId: String(r.department_id),
        departmentName: dept?.name ?? "Configured Desk",
        escalationChain: dept?.escalationChain ?? [],
        slaDueAt: String(r.sla_due_at),
        nextActionAt: r.next_action_at ? String(r.next_action_at) : null,
        escalationLevel: Number(r.escalation_level ?? 0),
        supportCount: Number(r.support_count ?? 1),
        isDemoTime: Boolean(r.is_demo_time ?? true),
        lastAuthorityActionAt: r.last_authority_action_at
          ? String(r.last_authority_action_at)
          : null,
        createdAt: String(r.created_at),
      };
    });
  }

  async releaseIssueLock(issueId: string, lockToken: string): Promise<void> {
    const admin = getSupabaseAdminClient();
    await admin
      .from("issues")
      .update({ agent_lock_token: null, agent_lock_until: null })
      .eq("id", issueId)
      .eq("agent_lock_token", lockToken);
  }

  async getRecentEvents(issueId: string, limit: number): Promise<TimelineEventPublic[]> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("public_events_view")
      .select("*")
      .eq("issue_id", issueId)
      .order("created_at", { ascending: false })
      .limit(limit);
    return (data ?? []).map((e) => mapEvent(e as Record<string, unknown>));
  }

  async commitAgentAction(params: {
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
  }): Promise<{ committed: boolean; duplicate: boolean }> {
    const admin = getSupabaseAdminClient();
    const { error: evErr } = await admin.from("events").insert({
      issue_id: params.issueId,
      actor_type: "agent",
      actor_label: "NagarNudge Agent",
      event_type: params.eventType,
      message: params.message.slice(0, 500),
      reason: params.reason.slice(0, 500),
      metadata: params.metadata,
      idempotency_key: params.idempotencyKey,
    });
    if (evErr) {
      await this.releaseIssueLock(params.issueId, params.lockToken);
      if (evErr.code === "23505") return { committed: false, duplicate: true };
      throw new AppError({
        code: "PROVIDER_ERROR",
        status: 502,
        message: "Failed to append agent event.",
      });
    }
    const patch: Record<string, unknown> = {
      escalation_level: Math.min(3, Math.max(0, params.escalationLevel)),
      next_action_at: params.nextActionAt,
      agent_lock_token: null,
      agent_lock_until: null,
      updated_at: new Date().toISOString(),
    };
    if (params.nextStatus) patch.status = params.nextStatus;
    if (params.previousStatus !== undefined) patch.previous_status = params.previousStatus;
    await admin.from("issues").update(patch).eq("id", params.issueId);
    return { committed: true, duplicate: false };
  }

  async createAgentRun(triggerType: "cron" | "manual"): Promise<AgentRunSummary> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("agent_runs")
      .insert({ trigger_type: triggerType, status: "running", summary: "Run in progress." })
      .select("*")
      .single();
    if (error || !data) {
      throw new AppError({
        code: "PROVIDER_ERROR",
        status: 502,
        message: "Failed to start agent run log.",
      });
    }
    return {
      id: String(data.id),
      triggerType: data.trigger_type as "cron" | "manual",
      startedAt: String(data.started_at),
      finishedAt: null,
      processedCount: 0,
      successCount: 0,
      skippedCount: 0,
      failureCount: 0,
      status: "running",
      summary: String(data.summary),
    };
  }

  async finishAgentRun(run: AgentRunSummary): Promise<AgentRunSummary> {
    const admin = getSupabaseAdminClient();
    await admin
      .from("agent_runs")
      .update({
        finished_at: run.finishedAt,
        processed_count: run.processedCount,
        success_count: run.successCount,
        failure_count: run.failureCount,
        status: run.status,
        summary: run.summary,
      })
      .eq("id", run.id);
    return run;
  }

  async getLatestAgentRun(): Promise<AgentRunSummary | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("agent_runs")
      .select("*")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!data) return null;
    return {
      id: String(data.id),
      triggerType: data.trigger_type as "cron" | "manual",
      startedAt: String(data.started_at),
      finishedAt: data.finished_at ? String(data.finished_at) : null,
      processedCount: Number(data.processed_count ?? 0),
      successCount: Number(data.success_count ?? 0),
      skippedCount: Math.max(
        0,
        Number(data.processed_count ?? 0) -
          Number(data.success_count ?? 0) -
          Number(data.failure_count ?? 0)
      ),
      failureCount: Number(data.failure_count ?? 0),
      status: data.status as AgentRunSummary["status"],
      summary: String(data.summary ?? ""),
    };
  }

  async getImpactMetrics(): Promise<ImpactMetrics> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("public_issues_view")
      .select(
        "id, category, status, sla_due_at, escalation_level, is_sample, department_name, department_is_demo, created_at, verified_at"
      );
    if (error) {
      throw new AppError({
        code: "PROVIDER_ERROR",
        status: 502,
        message: "Failed to compute impact metrics.",
      });
    }
    const rows = (data ?? []) as Array<Record<string, unknown>>;
    const nowMs = Date.now();
    const catMap = new Map<IssueCategory, number>();
    const deptMap = new Map<string, { count: number; isDemo: boolean }>();
    const escMap = new Map<number, number>([
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
    ]);
    const verifyHours: number[] = [];

    for (const r of rows) {
      const cat = r.category as IssueCategory;
      catMap.set(cat, (catMap.get(cat) ?? 0) + 1);
      const dName = String(r.department_name ?? "Configured Desk");
      deptMap.set(dName, {
        count: (deptMap.get(dName)?.count ?? 0) + 1,
        isDemo: Boolean(r.department_is_demo),
      });
      const lvl = Number(r.escalation_level ?? 0);
      escMap.set(lvl, (escMap.get(lvl) ?? 0) + 1);
      if (r.verified_at) {
        verifyHours.push(
          (new Date(String(r.verified_at)).getTime() - new Date(String(r.created_at)).getTime()) /
            3600_000
        );
      }
    }

    const { data: ackEvents } = await admin
      .from("public_events_view")
      .select("issue_id, created_at")
      .eq("event_type", "authority_acknowledged");
    const createdById = new Map(
      rows.map((r) => [String(r.id), new Date(String(r.created_at)).getTime()])
    );
    const ackHours: number[] = [];
    for (const e of ackEvents ?? []) {
      const cMs = createdById.get(String(e.issue_id));
      if (cMs) ackHours.push((new Date(String(e.created_at)).getTime() - cMs) / 3600_000);
    }

    return {
      totalReports: rows.length,
      sampleReports: rows.filter((r) => Boolean(r.is_sample)).length,
      openReports: rows.filter((r) => !["verified", "rejected"].includes(String(r.status))).length,
      overdueReports: rows.filter((r) =>
        isIssueOverdue(String(r.sla_due_at), r.status as IssueStatus, nowMs)
      ).length,
      resolvedClaimed: rows.filter((r) => r.status === "resolved_claimed").length,
      verifiedReports: rows.filter((r) => r.status === "verified").length,
      reopenedReports: rows.filter((r) => r.status === "reopened").length,
      rejectedReports: rows.filter((r) => r.status === "rejected").length,
      medianHoursToAcknowledge: median(ackHours),
      medianHoursToVerify: median(verifyHours),
      byCategory: [...catMap.entries()]
        .map(([category, count]) => ({ category, count }))
        .sort((a, b) => b.count - a.count),
      byDepartment: [...deptMap.entries()]
        .map(([departmentName, v]) => ({ departmentName, count: v.count, isDemo: v.isDemo }))
        .sort((a, b) => b.count - a.count),
      byEscalationLevel: [0, 1, 2, 3].map((level) => ({ level, count: escMap.get(level) ?? 0 })),
    };
  }

  async consumeRateLimit(params: {
    keyHash: string;
    routeKey: string;
    windowSeconds: number;
    limit: number;
  }): Promise<boolean> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin.rpc("consume_rate_limit", {
      p_key_hash: params.keyHash,
      p_route_key: params.routeKey,
      p_window_seconds: params.windowSeconds,
      p_limit: params.limit,
    });
    if (error) {
      throw new AppError({
        code: "PROVIDER_ERROR",
        status: 502,
        message: "Rate limit check failed.",
      });
    }
    return Boolean(data);
  }
}
