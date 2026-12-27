import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { MemoryStore } from "@/lib/storage/memory-store";
import { resolveDepartmentFromData } from "@/lib/domain/departments/routing";
import { calculateDeadline } from "@/lib/domain/deadlines";
import { enforceFollowUpPolicy, evaluateVerificationOutcome } from "@/lib/agent/policy";

describe("Store lifecycle & idempotency integration", () => {
  it("handles draft -> upload -> spatial duplicate -> idempotent filing -> support -> resolve -> verify", async () => {
    const store = new MemoryStore();
    const userA = randomUUID();
    const userB = randomUUID();

    // 1. Draft creation & owner enforcement
    const draft = await store.createDraft({
      ownerId: userA,
      lat: 12.97841,
      lng: 77.64081,
      addressLabel: "Test Bus Stop",
      wardCode: "WARD-80",
      userNote: "Deep pothole near curb",
      locale: "en",
    });

    await expect(
      store.updateDraft({ draftId: draft.id, ownerId: userB, addressLabel: "Hijack" })
    ).rejects.toThrow();

    // 2. Upload bytes
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
    await store.saveDraftUpload({
      draftId: draft.id,
      ownerId: userA,
      bytes: jpegBytes,
      thumbBytes: jpegBytes,
      mimeType: "image/jpeg",
      width: 800,
      height: 600,
      checksum: "abc123",
    });

    // 3. Spatial duplicate detection within 50m finds seeded NN-000101 pothole
    const nearby = await store.findNearbyIssues({
      lat: draft.lat,
      lng: draft.lng,
      radiusMeters: 50,
      category: "pothole",
      limit: 3,
    });
    expect(nearby.some((m) => m.publicCode === "NN-000101")).toBe(true);

    // 4. Route & deadline
    const departments = await store.listDepartments("bengaluru-demo");
    const routes = await store.listDepartmentRoutes("bengaluru-demo");
    const dept = resolveDepartmentFromData({
      citySlug: "bengaluru-demo",
      category: "pothole",
      wardCode: draft.wardCode,
      departments,
      routes,
    });
    const deadline = calculateDeadline({
      slaHours: dept.slaHours,
      severity: "high",
      demoMode: true,
    });

    // 5. Idempotent filing (calling twice with same submissionId creates exactly 1 issue)
    const submissionId = randomUUID();
    const first = await store.createIssueFromDraft({
      draftId: draft.id,
      ownerId: userA,
      submissionId,
      citySlug: "bengaluru-demo",
      category: "pothole",
      severity: "high",
      title: "Test pothole report",
      description: "Large pothole near test bus stop.",
      complaintLanguage: "en",
      complaintEn: "Formal test complaint body with sufficient length for filing validation.",
      complaintKn: null,
      departmentId: dept.departmentId,
      departmentName: dept.departmentName,
      routeReason: dept.routeReason,
      slaDueAt: deadline.slaDueAt,
      nextActionAt: deadline.nextActionAt,
      isDemoTime: true,
    });
    const second = await store.createIssueFromDraft({
      draftId: draft.id,
      ownerId: userA,
      submissionId,
      citySlug: "bengaluru-demo",
      category: "pothole",
      severity: "high",
      title: "Test pothole report",
      description: "Large pothole near test bus stop.",
      complaintLanguage: "en",
      complaintEn: "Formal test complaint body with sufficient length for filing validation.",
      complaintKn: null,
      departmentId: dept.departmentId,
      departmentName: dept.departmentName,
      routeReason: dept.routeReason,
      slaDueAt: deadline.slaDueAt,
      nextActionAt: deadline.nextActionAt,
      isDemoTime: true,
    });
    expect(first.wasDuplicateSubmission).toBe(false);
    expect(second.wasDuplicateSubmission).toBe(true);
    expect(second.issue.id).toBe(first.issue.id);

    // 6. Support once per user
    const s1 = await store.addSupport(first.issue.id, userB);
    const s2 = await store.addSupport(first.issue.id, userB);
    expect(s1.alreadySupported).toBe(false);
    expect(s2.alreadySupported).toBe(true);
    expect(s2.supportCount).toBe(2);

    // 7. Resolve claimed -> not_fixed reopens -> resolve again -> fixed -> citizen confirms verified
    await store.attachAfterMediaAndMarkResolved({
      issueId: first.issue.id,
      bytes: jpegBytes,
      thumbBytes: jpegBytes,
      mimeType: "image/jpeg",
      width: 800,
      height: 600,
      note: "Filled loosely",
      actorLabel: dept.departmentName,
    });

    const badVer = evaluateVerificationOutcome({
      verdict: "not_fixed",
      confidence: 0.9,
      sameLocationLikely: true,
    });
    const reopened = await store.recordVerificationResult({
      issueId: first.issue.id,
      result: {
        verdict: "not_fixed",
        confidence: 0.9,
        sameLocationLikely: true,
        observedChanges: ["Hole still open"],
        reason: "Depression remains visible.",
        needsHumanReview: false,
      },
      nextStatus: badVer.nextStatus,
      eventType: badVer.eventType,
      message: badVer.message,
      idempotencyKey: `ver:${first.issue.id}:1`,
      nextActionAt: new Date(Date.now() - 1000).toISOString(),
    });
    expect(reopened.status).toBe("reopened");

    await store.attachAfterMediaAndMarkResolved({
      issueId: first.issue.id,
      bytes: jpegBytes,
      thumbBytes: jpegBytes,
      mimeType: "image/jpeg",
      width: 800,
      height: 600,
      note: "Proper asphalt patch",
      actorLabel: dept.departmentName,
    });

    const verified = await store.citizenConfirmFix({
      issueId: first.issue.id,
      userId: userA,
      note: "Confirmed smooth surface",
    });
    expect(verified.status).toBe("verified");
    expect(verified.verifiedAt).not.toBeNull();
  });

  it("claims due issues without handing the same issue to two concurrent ticks and prevents duplicate escalation", async () => {
    const store = new MemoryStore();
    const token1 = randomUUID();
    const token2 = randomUUID();

    const claim1 = await store.claimDueIssues(10, 120, token1);
    const claim2 = await store.claimDueIssues(10, 120, token2);

    expect(claim1.length).toBeGreaterThan(0);
    expect(claim2.length).toBe(0);

    const target = claim1[0]!;
    const decision = enforceFollowUpPolicy({
      status: target.status,
      slaDueAt: target.slaDueAt,
      escalationLevel: target.escalationLevel,
      isDemoTime: target.isDemoTime,
      lastAuthorityActionAt: target.lastAuthorityActionAt,
      lastAgentActionAt: null,
      recommendation: null,
      now: new Date(),
    });
    expect(decision.allowedAction).toBe("escalate");

    const key = `issue:${target.id}:escalation:${decision.targetEscalationLevel}`;
    const c1 = await store.commitAgentAction({
      issueId: target.id,
      lockToken: token1,
      nextStatus: "escalated",
      previousStatus: target.status,
      escalationLevel: decision.targetEscalationLevel,
      nextActionAt: decision.nextActionAt,
      eventType: "agent_escalated",
      message: "Escalated in test",
      reason: decision.reason,
      metadata: { level: decision.targetEscalationLevel },
      idempotencyKey: key,
    });
    const c2 = await store.commitAgentAction({
      issueId: target.id,
      lockToken: token2,
      nextStatus: "escalated",
      previousStatus: target.status,
      escalationLevel: decision.targetEscalationLevel,
      nextActionAt: decision.nextActionAt,
      eventType: "agent_escalated",
      message: "Duplicate escalation attempt",
      reason: decision.reason,
      metadata: { level: decision.targetEscalationLevel },
      idempotencyKey: key,
    });

    expect(c1.committed).toBe(true);
    expect(c2.duplicate).toBe(true);
  });
});
