import { describe, expect, it } from "vitest";
import { enforceFollowUpPolicy, evaluateVerificationOutcome } from "@/lib/agent/policy";

describe("Follow-up agent deterministic policy", () => {
  const now = new Date("2026-12-26T12:00:00.000Z");

  it("never escalates before deadline", () => {
    const decision = enforceFollowUpPolicy({
      status: "filed",
      slaDueAt: "2026-12-26T14:00:00.000Z",
      escalationLevel: 0,
      isDemoTime: false,
      lastAuthorityActionAt: null,
      lastAgentActionAt: null,
      recommendation: {
        action: "escalate",
        reason: "Model wants early escalation",
        proposedMessage: "Escalate now",
        suggestedNextCheckMinutes: 10,
      },
      now,
    });
    expect(decision.allowedAction).toBe("wait");
    expect(decision.targetEscalationLevel).toBe(0);
    expect(decision.overrodeModel).toBe(true);
  });

  it("escalates overdue issue even when LLM suggests wait", () => {
    const decision = enforceFollowUpPolicy({
      status: "filed",
      slaDueAt: "2026-12-26T10:00:00.000Z",
      escalationLevel: 0,
      isDemoTime: false,
      lastAuthorityActionAt: null,
      lastAgentActionAt: null,
      recommendation: {
        action: "wait",
        reason: "Maybe give more time",
        proposedMessage: "Wait",
        suggestedNextCheckMinutes: 60,
      },
      now,
    });
    expect(decision.allowedAction).toBe("escalate");
    expect(decision.targetEscalationLevel).toBe(1);
    expect(decision.overrodeModel).toBe(true);
  });

  it("escalates strictly one level at a time and caps at Level 3", () => {
    const l2 = enforceFollowUpPolicy({
      status: "escalated",
      slaDueAt: "2026-12-25T10:00:00.000Z",
      escalationLevel: 1,
      isDemoTime: true,
      lastAuthorityActionAt: null,
      lastAgentActionAt: "2026-12-26T11:59:00.000Z", // 60s ago > 15s demo grace
      recommendation: null,
      now,
    });
    expect(l2.allowedAction).toBe("escalate");
    expect(l2.targetEscalationLevel).toBe(2);

    const capped = enforceFollowUpPolicy({
      status: "escalated",
      slaDueAt: "2026-12-24T10:00:00.000Z",
      escalationLevel: 3,
      isDemoTime: true,
      lastAuthorityActionAt: null,
      lastAgentActionAt: "2026-12-26T10:00:00.000Z",
      recommendation: null,
      now,
    });
    expect(capped.allowedAction).toBe("wait");
    expect(capped.targetEscalationLevel).toBe(3);
  });

  it("respects recent authority acknowledgement grace period", () => {
    const decision = enforceFollowUpPolicy({
      status: "acknowledged",
      slaDueAt: "2026-12-26T09:00:00.000Z",
      escalationLevel: 0,
      isDemoTime: false,
      lastAuthorityActionAt: "2026-12-26T11:30:00.000Z", // 30m ago < 6h grace
      lastAgentActionAt: null,
      recommendation: null,
      now,
    });
    expect(decision.allowedAction).toBe("wait");
  });

  it("does not escalate terminal or resolved_claimed issues", () => {
    for (const status of ["verified", "rejected", "resolved_claimed"] as const) {
      const decision = enforceFollowUpPolicy({
        status,
        slaDueAt: "2026-12-20T00:00:00.000Z",
        escalationLevel: 0,
        isDemoTime: true,
        lastAuthorityActionAt: null,
        lastAgentActionAt: null,
        recommendation: null,
        now,
      });
      expect(decision.allowedAction).toBe("wait");
    }
  });

  it("evaluates verification outcomes honestly", () => {
    expect(
      evaluateVerificationOutcome({
        verdict: "not_fixed",
        confidence: 0.85,
        sameLocationLikely: true,
      }).nextStatus
    ).toBe("reopened");

    // Fixed MUST stay resolved_claimed until citizen confirms
    expect(
      evaluateVerificationOutcome({ verdict: "fixed", confidence: 0.92, sameLocationLikely: true })
        .nextStatus
    ).toBe("resolved_claimed");

    expect(
      evaluateVerificationOutcome({ verdict: "fixed", confidence: 0.95, sameLocationLikely: false })
        .eventType
    ).toBe("verification_unsure");

    expect(
      evaluateVerificationOutcome({ verdict: "unsure", confidence: 0.4, sameLocationLikely: true })
        .eventType
    ).toBe("verification_unsure");
  });
});
