import type { IssueCategory, IssueStatus, Severity } from "@/lib/domain/types";

export const CATEGORY_LABELS: Record<IssueCategory, string> = {
  pothole: "Pothole",
  garbage: "Garbage",
  streetlight: "Streetlight",
  water_leak: "Water Leak",
  drainage: "Drainage",
  illegal_dumping: "Illegal Dumping",
  other: "Other",
};

export const SEVERITY_LABELS: Record<Severity, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  critical: "Critical",
};

export const STATUS_LABELS: Record<IssueStatus, string> = {
  filed: "Filed",
  acknowledged: "Acknowledged",
  in_progress: "In Progress",
  escalated: "Escalated",
  resolved_claimed: "Resolved Claimed",
  verified: "Verified",
  reopened: "Reopened",
  rejected: "Rejected",
};

export const CATEGORY_SHORT_COLORS: Record<IssueCategory, string> = {
  pothole: "#B45309",
  garbage: "#6D4C41",
  streetlight: "#2563A6",
  water_leak: "#0B6E69",
  drainage: "#475569",
  illegal_dumping: "#B42318",
  other: "#566573",
};

export function formatCoord(value: number): string {
  return value.toFixed(5);
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function formatRelativeDuration(ms: number): string {
  const abs = Math.abs(ms);
  const seconds = Math.floor(abs / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

export function getOverdueSummary(
  slaDueAt: string,
  status: IssueStatus,
  nowMs = Date.now()
): { isOverdue: boolean; label: string } {
  if (status === "verified" || status === "rejected") {
    return { isOverdue: false, label: STATUS_LABELS[status] };
  }
  if (status === "resolved_claimed") {
    return { isOverdue: false, label: "Awaiting verification" };
  }
  const dueMs = new Date(slaDueAt).getTime();
  if (Number.isNaN(dueMs)) return { isOverdue: false, label: "Unknown due time" };
  const diff = dueMs - nowMs;
  if (diff < 0) {
    return { isOverdue: true, label: `Overdue by ${formatRelativeDuration(diff)}` };
  }
  return { isOverdue: false, label: `Due in ${formatRelativeDuration(diff)}` };
}

export function isIssueOverdue(slaDueAt: string, status: IssueStatus, nowMs = Date.now()): boolean {
  if (status === "verified" || status === "rejected" || status === "resolved_claimed") {
    return false;
  }
  const dueMs = new Date(slaDueAt).getTime();
  return !Number.isNaN(dueMs) && dueMs < nowMs;
}

export function buildMailtoHref(subject: string, body: string): string {
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function sanitizeControlChars(input: string): string {
  return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
}
