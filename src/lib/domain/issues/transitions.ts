import type { IssueStatus } from "@/lib/domain/types";
import { AppError } from "@/lib/errors";

export type TransitionActor = "authority" | "agent" | "citizen";

interface TransitionRule {
  next: IssueStatus;
  actors: TransitionActor[];
}

const TRANSITION_MATRIX: Record<IssueStatus, TransitionRule[]> = {
  filed: [
    { next: "acknowledged", actors: ["authority"] },
    { next: "in_progress", actors: ["authority"] },
    { next: "resolved_claimed", actors: ["authority"] },
    { next: "rejected", actors: ["authority"] },
    { next: "escalated", actors: ["agent"] },
  ],
  acknowledged: [
    { next: "in_progress", actors: ["authority"] },
    { next: "resolved_claimed", actors: ["authority"] },
    { next: "rejected", actors: ["authority"] },
    { next: "escalated", actors: ["agent"] },
  ],
  in_progress: [
    { next: "resolved_claimed", actors: ["authority"] },
    { next: "rejected", actors: ["authority"] },
    { next: "escalated", actors: ["agent"] },
  ],
  escalated: [
    { next: "acknowledged", actors: ["authority"] },
    { next: "in_progress", actors: ["authority"] },
    { next: "resolved_claimed", actors: ["authority"] },
    { next: "rejected", actors: ["authority"] },
    { next: "escalated", actors: ["agent"] },
  ],
  resolved_claimed: [
    { next: "verified", actors: ["citizen"] },
    { next: "reopened", actors: ["citizen", "agent"] },
  ],
  reopened: [
    { next: "acknowledged", actors: ["authority"] },
    { next: "in_progress", actors: ["authority"] },
    { next: "resolved_claimed", actors: ["authority"] },
    { next: "escalated", actors: ["agent"] },
  ],
  verified: [{ next: "reopened", actors: ["citizen"] }],
  rejected: [],
};

export function canTransition(from: IssueStatus, to: IssueStatus, actor: TransitionActor): boolean {
  const rules = TRANSITION_MATRIX[from];
  return rules.some((rule) => rule.next === to && rule.actors.includes(actor));
}

export function assertTransition(from: IssueStatus, to: IssueStatus, actor: TransitionActor): void {
  if (!canTransition(from, to, actor)) {
    throw new AppError({
      code: "INVALID_TRANSITION",
      status: 409,
      message: `Cannot transition issue from "${from}" to "${to}" as ${actor}.`,
    });
  }
}

export function isTerminalStatus(status: IssueStatus): boolean {
  return status === "rejected";
}
