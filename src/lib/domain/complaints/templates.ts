import type { IssueCategory, Severity } from "@/lib/domain/types";
import { CATEGORY_LABELS, formatCoord, SEVERITY_LABELS } from "@/lib/utils/format";

export interface ComplaintDraftInput {
  category: IssueCategory;
  severity: Severity;
  title: string;
  description: string;
  lat: number;
  lng: number;
  addressLabel?: string | null;
  departmentName: string;
  isDemoDepartment: boolean;
  createdAtIso: string;
}

export interface ComplaintDraftOutput {
  subject: string;
  complaintEn: string;
}

export function buildDeterministicComplaintDraft(input: ComplaintDraftInput): ComplaintDraftOutput {
  const categoryLabel = CATEGORY_LABELS[input.category];
  const severityLabel = SEVERITY_LABELS[input.severity];
  const dateText = input.createdAtIso.slice(0, 10);
  const locationLine = input.addressLabel?.trim()
    ? `${input.addressLabel.trim()} (coordinates: ${formatCoord(input.lat)}, ${formatCoord(input.lng)})`
    : `coordinates ${formatCoord(input.lat)}, ${formatCoord(input.lng)}`;
  const deptLabel = input.isDemoDepartment
    ? `${input.departmentName} (configured demo desk)`
    : input.departmentName;

  const subject = `Civic Issue Report (${categoryLabel}, ${severityLabel}): ${input.title.trim()}`;

  const complaintEn = [
    `To: ${deptLabel}`,
    `Date: ${dateText}`,
    `Subject: ${subject}`,
    ``,
    `I am reporting a ${categoryLabel.toLowerCase()} issue observed at ${locationLine}.`,
    ``,
    `Observed condition: ${input.description.trim()}`,
    `Citizen-reviewed severity: ${severityLabel}.`,
    ``,
    `Please inspect the site and record an acknowledgement, action update, and photo evidence when the issue is addressed. This draft was generated inside NagarNudge and has not been automatically submitted to any government portal.`,
  ].join("\n");

  return { subject, complaintEn };
}

export function buildEscalationDraft(params: {
  publicCode: string;
  category: IssueCategory;
  departmentName: string;
  escalationLevel: number;
  escalationTitle: string;
  title: string;
  lat: number;
  lng: number;
  overdueLabel: string;
}): string {
  return [
    `Follow-up Escalation — ${params.publicCode} (Level ${params.escalationLevel}: ${params.escalationTitle})`,
    `Assigned Desk: ${params.departmentName}`,
    `Issue: ${CATEGORY_LABELS[params.category]} — ${params.title}`,
    `Location: ${formatCoord(params.lat)}, ${formatCoord(params.lng)}`,
    `Status note: ${params.overdueLabel}.`,
    ``,
    `This follow-up draft was prepared by NagarNudge after the configured response deadline passed without verified closure. Please review the public timeline and post an update. Note: NagarNudge does not automatically email or submit to government portals.`,
  ].join("\n");
}
