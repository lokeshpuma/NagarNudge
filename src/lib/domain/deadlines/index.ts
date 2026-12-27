import type { Severity } from "@/lib/domain/types";
import { AppError } from "@/lib/errors";

export const SEVERITY_MULTIPLIERS: Record<Severity, number> = {
  critical: 0.25,
  high: 0.5,
  medium: 1,
  low: 2,
};

export const DEMO_SECONDS_PER_SLA_HOUR = 5;

export interface DeadlineResult {
  slaDueAt: string;
  nextActionAt: string;
  slaSeconds: number;
  isDemoTime: boolean;
}

export function calculateDeadline(params: {
  slaHours: number;
  severity: Severity;
  demoMode: boolean;
  now?: Date;
}): DeadlineResult {
  if (!Number.isFinite(params.slaHours) || params.slaHours <= 0 || params.slaHours > 24 * 365) {
    throw new AppError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Department SLA hours must be a positive number up to 8760.",
    });
  }

  const multiplier = SEVERITY_MULTIPLIERS[params.severity];
  const baseSeconds = params.demoMode
    ? params.slaHours * DEMO_SECONDS_PER_SLA_HOUR
    : params.slaHours * 3600;
  const slaSeconds = Math.max(1, Math.round(baseSeconds * multiplier));

  const now = params.now ?? new Date();
  const due = new Date(now.getTime() + slaSeconds * 1000);

  return {
    slaDueAt: due.toISOString(),
    nextActionAt: due.toISOString(),
    slaSeconds,
    isDemoTime: params.demoMode,
  };
}

export function getEscalationGraceSeconds(demoMode: boolean): number {
  // In demo mode, keep the gap short (15s) so escalation progression is easy to test live.
  // In normal mode, wait 12 hours between escalation levels.
  return demoMode ? 15 : 12 * 3600;
}

export function getAuthorityGraceSeconds(demoMode: boolean): number {
  // Wait after a recent authority acknowledge/in_progress update before escalating again.
  return demoMode ? 15 : 6 * 3600;
}

export function getReminderCooldownSeconds(demoMode: boolean): number {
  return demoMode ? 10 : 4 * 3600;
}
