export type LogOutcome =
  | "success"
  | "validation_error"
  | "auth_error"
  | "rate_limited"
  | "provider_error"
  | "setup_required"
  | "error";

export interface StructuredLogEntry {
  requestId: string;
  route: string;
  operation: string;
  actorType: "anonymous" | "authority" | "cron" | "system" | "public";
  outcome: LogOutcome;
  latencyMs?: number;
  model?: string;
  code?: string;
}

export function logEvent(entry: StructuredLogEntry): void {
  const payload = {
    ts: new Date().toISOString(),
    service: "nagarnudge",
    requestId: entry.requestId,
    route: entry.route,
    operation: entry.operation,
    actorType: entry.actorType,
    outcome: entry.outcome,
    ...(entry.latencyMs !== undefined ? { latencyMs: Math.round(entry.latencyMs) } : {}),
    ...(entry.model ? { model: entry.model } : {}),
    ...(entry.code ? { code: entry.code } : {}),
  };

  if (entry.outcome === "error" || entry.outcome === "provider_error") {
    console.error(JSON.stringify(payload));
  } else {
    console.info(JSON.stringify(payload));
  }
}
