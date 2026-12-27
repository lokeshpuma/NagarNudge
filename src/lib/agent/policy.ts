import type { FollowUpRecommendation, IssueStatus } from "@/lib/domain/types";
import {
  getAuthorityGraceSeconds,
  getEscalationGraceSeconds,
  getReminderCooldownSeconds,
} from "@/lib/domain/deadlines";

export const MAX_ESCALATION_LEVEL = 3;

export interface PolicyEvaluationInput {
  status: IssueStatus;
  slaDueAt: string;
  escalationLevel: number;
  isDemoTime: boolean;
  lastAuthorityActionAt: string | null;
  lastAgentActionAt: string | null;
  recommendation: FollowUpRecommendation | null;
  now: Date;
}

export interface PolicyDecision {
  allowedAction: "wait" | "remind" | "escalate";
  targetEscalationLevel: number;
  nextActionAt: string | null;
  reason: string;
  overrodeModel: boolean;
}

export function enforceFollowUpPolicy(input: PolicyEvaluationInput): PolicyDecision {
  const nowMs = input.now.getTime();
  const dueMs = new Date(input.slaDueAt).getTime();
  const isOverdue = !Number.isNaN(dueMs) && nowMs >= dueMs;

  // Terminal / awaiting verification statuses are never normally escalated
  if (input.status === "verified" || input.status === "rejected") {
    return {
      allowedAction: "wait",
      targetEscalationLevel: input.escalationLevel,
      nextActionAt: null,
      reason: `Issue is in terminal status "${input.status}".`,
      overrodeModel: input.recommendation !== null && input.recommendation.action !== "wait",
    };
  }

  if (input.status === "resolved_claimed") {
    return {
      allowedAction: "wait",
      targetEscalationLevel: input.escalationLevel,
      nextActionAt: null,
      reason: "Awaiting resolution verification or citizen confirmation.",
      overrodeModel: input.recommendation !== null && input.recommendation.action !== "wait",
    };
  }

  // Never escalate before SLA due time
  if (!isOverdue) {
    return {
      allowedAction: "wait",
      targetEscalationLevel: input.escalationLevel,
      nextActionAt: Number.isNaN(dueMs) ? null : new Date(dueMs).toISOString(),
      reason: "Response deadline has not passed yet.",
      overrodeModel: input.recommendation !== null && input.recommendation.action === "escalate",
    };
  }

  // Respect authority grace period after a recent acknowledge / in_progress update
  const authGraceSec = getAuthorityGraceSeconds(input.isDemoTime);
  if (input.lastAuthorityActionAt) {
    const authAgeSec = (nowMs - new Date(input.lastAuthorityActionAt).getTime()) / 1000;
    if (authAgeSec >= 0 && authAgeSec < authGraceSec) {
      const nextMs = nowMs + Math.ceil(authGraceSec - authAgeSec) * 1000;
      return {
        allowedAction: "wait",
        targetEscalationLevel: input.escalationLevel,
        nextActionAt: new Date(nextMs).toISOString(),
        reason: "Waiting for authority grace period following recent update.",
        overrodeModel: input.recommendation !== null && input.recommendation.action === "escalate",
      };
    }
  }

  // Already at max escalation level
  if (input.escalationLevel >= MAX_ESCALATION_LEVEL) {
    const reminderCooldownSec = getReminderCooldownSeconds(input.isDemoTime);
    const nextCheck = new Date(nowMs + reminderCooldownSec * 1000).toISOString();
    return {
      allowedAction: "wait",
      targetEscalationLevel: MAX_ESCALATION_LEVEL,
      nextActionAt: nextCheck,
      reason: "Issue is already at maximum escalation level (Level 3).",
      overrodeModel: input.recommendation !== null && input.recommendation.action === "escalate",
    };
  }

  // Check escalation grace period if already escalated before
  const escGraceSec = getEscalationGraceSeconds(input.isDemoTime);
  if (input.escalationLevel > 0 && input.lastAgentActionAt) {
    const lastAgeSec = (nowMs - new Date(input.lastAgentActionAt).getTime()) / 1000;
    if (lastAgeSec >= 0 && lastAgeSec < escGraceSec) {
      const nextMs = nowMs + Math.ceil(escGraceSec - lastAgeSec) * 1000;
      return {
        allowedAction: "wait",
        targetEscalationLevel: input.escalationLevel,
        nextActionAt: new Date(nextMs).toISOString(),
        reason: "Escalation grace period is still active before the next level.",
        overrodeModel: input.recommendation !== null && input.recommendation.action === "escalate",
      };
    }
  }

  // Deterministic mandatory overdue escalation (one level per tick).
  // Even if the model suggests "wait", policy enforces escalation once overdue + grace elapsed.
  const nextLevel = Math.min(MAX_ESCALATION_LEVEL, input.escalationLevel + 1);
  const nextCheck = new Date(nowMs + escGraceSec * 1000).toISOString();
  const modelReason =
    input.recommendation?.action === "escalate" && input.recommendation.reason
      ? input.recommendation.reason
      : null;

  return {
    allowedAction: "escalate",
    targetEscalationLevel: nextLevel,
    nextActionAt: nextCheck,
    reason:
      modelReason ??
      `Response deadline passed with no verified resolution. Escalating to Level ${nextLevel} under deterministic policy.`,
    overrodeModel: input.recommendation !== null && input.recommendation.action !== "escalate",
  };
}

export function evaluateVerificationOutcome(params: {
  verdict: "fixed" | "not_fixed" | "unsure";
  confidence: number;
  sameLocationLikely: boolean;
}): {
  nextStatus: "resolved_claimed" | "reopened";
  eventType: "verification_passed" | "verification_failed_reopened" | "verification_unsure";
  message: string;
} {
  if (!params.sameLocationLikely) {
    return {
      nextStatus: "resolved_claimed",
      eventType: "verification_unsure",
      message: "Before/after photos may show different locations — human review required.",
    };
  }

  if (params.verdict === "not_fixed" && params.confidence >= 0.75) {
    return {
      nextStatus: "reopened",
      eventType: "verification_failed_reopened",
      message: "Evidence check returned not_fixed — issue automatically reopened.",
    };
  }

  if (params.verdict === "fixed" && params.confidence >= 0.85) {
    return {
      nextStatus: "resolved_claimed",
      eventType: "verification_passed",
      message: "AI verification passed — citizen confirmation required before marking verified.",
    };
  }

  return {
    nextStatus: "resolved_claimed",
    eventType: "verification_unsure",
    message: "Evidence check is inconclusive — kept resolved claimed for human review.",
  };
}
