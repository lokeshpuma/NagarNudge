import "server-only";
import { randomUUID } from "node:crypto";
import type { AgentRunSummary } from "@/lib/domain/types";
import { buildEscalationDraft } from "@/lib/domain/complaints/templates";
import { enforceFollowUpPolicy } from "@/lib/agent/policy";
import { getServerEnv } from "@/lib/env/server";
import { getGeminiProvider } from "@/lib/gemini/provider";
import { getStore } from "@/lib/storage/store";
import { getOverdueSummary } from "@/lib/utils/format";
import { logEvent } from "@/lib/utils/logger";

export async function runAgentTick(params: {
  triggerType: "cron" | "manual";
  requestId: string;
}): Promise<AgentRunSummary> {
  const env = getServerEnv();
  const store = getStore();
  const gemini = getGeminiProvider();
  const run = await store.createAgentRun(params.triggerType);
  const lockToken = randomUUID();
  const now = new Date();

  let processedCount = 0;
  let successCount = 0;
  let skippedCount = 0;
  let failureCount = 0;

  try {
    // Also perform idempotent expired draft cleanup opportunistically
    await store.cleanupExpiredDrafts().catch(() => 0);

    const claimed = await store.claimDueIssues(
      env.maxAgentIssuesPerTick,
      env.agentLockTtlSeconds,
      lockToken
    );

    for (const issue of claimed) {
      processedCount += 1;
      try {
        const recentEvents = await store.getRecentEvents(issue.id, 5);
        const lastAgentEvent = recentEvents.find(
          (e) => e.eventType === "agent_escalated" || e.eventType === "agent_reminded"
        );

        const overdueHours = Math.max(
          0,
          Number(((now.getTime() - new Date(issue.slaDueAt).getTime()) / 3600_000).toFixed(2))
        );

        let recommendation = null;
        if (gemini.isAvailable()) {
          try {
            recommendation = await gemini.recommendFollowUp({
              context: {
                publicCode: issue.publicCode,
                status: issue.status,
                severity: issue.severity,
                departmentName: issue.departmentName,
                supportCount: issue.supportCount,
                escalationLevel: issue.escalationLevel,
                overdueHours,
                recentEvents: recentEvents.map((e) => ({
                  actorType: e.actorType,
                  eventType: e.eventType,
                  message: e.message,
                  createdAt: e.createdAt,
                })),
              },
              requestId: params.requestId,
            });
          } catch {
            // Safe deterministic fallback if Gemini is unavailable or rate-limited
            recommendation = null;
          }
        }

        const decision = enforceFollowUpPolicy({
          status: issue.status,
          slaDueAt: issue.slaDueAt,
          escalationLevel: issue.escalationLevel,
          isDemoTime: issue.isDemoTime,
          lastAuthorityActionAt: issue.lastAuthorityActionAt,
          lastAgentActionAt: lastAgentEvent?.createdAt ?? null,
          recommendation,
          now,
        });

        if (decision.allowedAction === "wait") {
          await store.releaseIssueLock(issue.id, lockToken);
          skippedCount += 1;
          continue;
        }

        const stepTitle =
          issue.escalationChain.find((s) => s.level === decision.targetEscalationLevel)?.title ??
          `Escalation Desk Level ${decision.targetEscalationLevel} (Demo)`;

        const overdueSummary = getOverdueSummary(issue.slaDueAt, issue.status, now.getTime());
        const escalationDraft = buildEscalationDraft({
          publicCode: issue.publicCode,
          category: issue.category,
          departmentName: issue.departmentName,
          escalationLevel: decision.targetEscalationLevel,
          escalationTitle: stepTitle,
          title: issue.title,
          lat: issue.lat,
          lng: issue.lng,
          overdueLabel: overdueSummary.label,
        });

        const idempotencyKey = `issue:${issue.id}:escalation:${decision.targetEscalationLevel}`;
        const previousStatus = issue.status === "escalated" ? issue.previousStatus : issue.status;

        const commit = await store.commitAgentAction({
          issueId: issue.id,
          lockToken,
          nextStatus: "escalated",
          previousStatus,
          escalationLevel: decision.targetEscalationLevel,
          nextActionAt: decision.nextActionAt,
          eventType: "agent_escalated",
          message: `Escalated to Level ${decision.targetEscalationLevel}: ${stepTitle}.`,
          reason: decision.reason,
          metadata: {
            level: decision.targetEscalationLevel,
            escalationTitle: stepTitle,
            overrodeModel: decision.overrodeModel,
            usedFallback: recommendation === null,
            escalationDraft,
          },
          idempotencyKey,
        });

        if (commit.committed) {
          successCount += 1;
        } else {
          skippedCount += 1;
        }
      } catch (err) {
        failureCount += 1;
        await store.releaseIssueLock(issue.id, lockToken).catch(() => undefined);
        logEvent({
          requestId: params.requestId,
          route: "agent/tick",
          operation: "process_issue",
          actorType: params.triggerType === "cron" ? "cron" : "authority",
          outcome: "error",
          code: err instanceof Error ? err.name : "ISSUE_ERROR",
        });
      }
    }

    const finished: AgentRunSummary = {
      ...run,
      finishedAt: new Date().toISOString(),
      processedCount,
      successCount,
      skippedCount,
      failureCount,
      status:
        failureCount > 0 && successCount > 0
          ? "partial"
          : failureCount > 0 && successCount === 0
            ? "failed"
            : "success",
      summary:
        processedCount === 0
          ? "No due issues needed action."
          : `Processed ${processedCount}: escalated ${successCount}, skipped ${skippedCount}, failed ${failureCount}.`,
    };

    return store.finishAgentRun(finished);
  } catch {
    const failedRun: AgentRunSummary = {
      ...run,
      finishedAt: new Date().toISOString(),
      processedCount,
      successCount,
      skippedCount,
      failureCount: Math.max(1, failureCount),
      status: "failed",
      summary: "Agent tick encountered a server error while claiming due issues.",
    };
    return store.finishAgentRun(failedRun);
  }
}
