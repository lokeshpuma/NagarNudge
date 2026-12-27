"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Mail,
  MapPin,
  Radio,
  RotateCcw,
  Share2,
  ThumbsUp,
} from "lucide-react";
import type { PublicIssueDetail, TimelineEventPublic } from "@/lib/domain/types";
import { ensureAnonymousSession } from "@/lib/client/session";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import {
  buildMailtoHref,
  CATEGORY_LABELS,
  formatCoord,
  formatDateTime,
  getOverdueSummary,
} from "@/lib/utils/format";
import {
  Alert,
  Button,
  Card,
  CopyButton,
  SampleBadge,
  SeverityBadge,
  StatusBadge,
} from "@/components/ui/primitives";

export function IssueDetailView({ initialIssue }: { initialIssue: PublicIssueDetail }) {
  const [issue, setIssue] = useState<PublicIssueDetail>(initialIssue);
  const [lang, setLang] = useState<"en" | "kn">(
    initialIssue.complaintLanguage === "kn" && initialIssue.complaintKn ? "kn" : "en"
  );
  const [newestFirst, setNewestFirst] = useState(false);
  const [liveState, setLiveState] = useState<"live" | "polling">("polling");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "warning" | "danger";
    text: string;
  } | null>(null);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [disputeReason, setDisputeReason] = useState("");
  const [confirmNote, setConfirmNote] = useState("");

  const refreshIssue = useCallback(async () => {
    try {
      const res = await fetch(`/api/v1/issues/${encodeURIComponent(issue.publicCode)}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = await res.json();
      setIssue(json.data as PublicIssueDetail);
    } catch {
      // Keep displaying existing state on transient polling failure
    }
  }, [issue.publicCode]);

  // Realtime subscription to events for this issue ID, with polling fallback & deduplication
  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (supabase) {
      const channel = supabase
        .channel(`issue-events-${issue.id}`)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "events",
            filter: `issue_id=eq.${issue.id}`,
          },
          (payload: { new: Record<string, unknown> }) => {
            const row = payload.new;
            if (row.is_public === false) return;
            const incoming: TimelineEventPublic = {
              id: Number(row.id),
              issueId: String(row.issue_id),
              actorType: row.actor_type as TimelineEventPublic["actorType"],
              actorLabel: String(row.actor_label),
              eventType: row.event_type as TimelineEventPublic["eventType"],
              message: String(row.message),
              reason: row.reason ? String(row.reason) : null,
              metadata: (row.metadata as Record<string, string | number | boolean | null>) ?? {},
              createdAt: String(row.created_at),
            };
            setIssue((prev) => {
              if (prev.events.some((e) => e.id === incoming.id)) return prev;
              return { ...prev, events: [...prev.events, incoming] };
            });
            void refreshIssue();
          }
        )
        .subscribe((status: string) => {
          setLiveState(status === "SUBSCRIBED" ? "live" : "polling");
        });

      return () => {
        void supabase.removeChannel(channel);
      };
    }

    const timer = setInterval(() => void refreshIssue(), 20000);
    return () => clearInterval(timer);
  }, [issue.id, refreshIssue]);

  const sortedEvents = useMemo(() => {
    const copy = [...issue.events];
    copy.sort((a, b) => {
      const diff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      return newestFirst ? -diff : diff;
    });
    return copy;
  }, [issue.events, newestFirst]);

  const latestEscalationDraft = useMemo(() => {
    const ev = [...issue.events]
      .reverse()
      .find((e) => typeof e.metadata?.escalationDraft === "string");
    return ev ? String(ev.metadata.escalationDraft) : null;
  }, [issue.events]);

  const activeComplaint =
    lang === "kn" && issue.complaintKn ? issue.complaintKn : issue.complaintEn;

  const beforeMedia = issue.media.filter((m) => m.kind === "before");
  const afterMedia = issue.media.filter((m) => m.kind === "after");
  const overdue = getOverdueSummary(issue.slaDueAt, issue.status);
  const shareUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/issues/${issue.publicCode}`
      : `/issues/${issue.publicCode}`;

  async function handleSupport() {
    setBusy(true);
    setFeedback(null);
    try {
      const ok = await ensureAnonymousSession();
      if (!ok) throw new Error("Could not create anonymous session.");
      const res = await fetch(`/api/v1/issues/${issue.id}/support`, { method: "POST" });
      const json = await res.json();
      if (res.status === 409) {
        setFeedback({ tone: "warning", text: "You have already supported this issue." });
        return;
      }
      if (!res.ok) throw new Error(json?.error?.message ?? "Support failed.");
      setIssue((prev) => ({
        ...prev,
        supportCount: json.data.supportCount,
        viewerHasSupported: true,
      }));
      setFeedback({ tone: "success", text: "Support recorded." });
    } catch (err) {
      setFeedback({
        tone: "danger",
        text: err instanceof Error ? err.message : "Could not record support.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmFix() {
    setBusy(true);
    setFeedback(null);
    try {
      const ok = await ensureAnonymousSession();
      if (!ok) throw new Error("Could not create anonymous session.");
      const res = await fetch(`/api/v1/issues/${issue.id}/confirm-fix`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: confirmNote.trim() || undefined }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Confirmation failed.");
      setIssue(json.data as PublicIssueDetail);
      setFeedback({ tone: "success", text: "Thank you — issue marked Verified." });
    } catch (err) {
      setFeedback({
        tone: "danger",
        text: err instanceof Error ? err.message : "Could not confirm fix.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleDisputeFix() {
    if (disputeReason.trim().length < 5) {
      setFeedback({ tone: "warning", text: "Please describe briefly why the issue is not fixed." });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const ok = await ensureAnonymousSession();
      if (!ok) throw new Error("Could not create anonymous session.");
      const res = await fetch(`/api/v1/issues/${issue.id}/dispute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: disputeReason.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Dispute failed.");
      setIssue(json.data as PublicIssueDetail);
      setDisputeOpen(false);
      setDisputeReason("");
      setFeedback({ tone: "warning", text: "Issue reopened and added to follow-up timeline." });
    } catch (err) {
      setFeedback({
        tone: "danger",
        text: err instanceof Error ? err.message : "Could not dispute fix.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-primary"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to live map
        </Link>

        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] text-muted">
          <Radio
            className={`h-3 w-3 ${liveState === "live" ? "text-success" : "text-warning"}`}
            aria-hidden="true"
          />
          {liveState === "live" ? "Live updates connected" : "Auto-refresh fallback"}
        </span>
      </div>

      {/* Header */}
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold tabular text-primary">{issue.publicCode}</span>
              <StatusBadge status={issue.status} escalationLevel={issue.escalationLevel} />
              <SeverityBadge severity={issue.severity} />
              {issue.isSample && <SampleBadge />}
            </div>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{issue.title}</h1>
            <p className="text-xs text-muted">
              {CATEGORY_LABELS[issue.category]} · Assigned to{" "}
              <strong className="text-fg">{issue.departmentName}</strong>
              {issue.departmentIsDemo ? " (demo desk — no real government portal)" : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={issue.viewerHasSupported ? "secondary" : "primary"}
              size="sm"
              disabled={busy || issue.viewerHasSupported}
              onClick={handleSupport}
            >
              <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
              {issue.viewerHasSupported ? "Supported" : "Me too"} ({issue.supportCount})
            </Button>
            <CopyButton text={shareUrl} label="Share link" copiedLabel="Link copied" />
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-border pt-4 text-xs sm:grid-cols-3">
          <div className="flex items-start gap-2">
            <Clock className="h-4 w-4 text-muted shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <div className="font-medium text-fg">
                {overdue.label}
                {issue.isDemoTime ? " (Demo time)" : ""}
              </div>
              <div className="text-muted">Due {formatDateTime(issue.slaDueAt)}</div>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <MapPin className="h-4 w-4 text-muted shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <div className="font-medium text-fg">{issue.addressLabel ?? "Pinned location"}</div>
              <div className="text-muted tabular">
                {formatCoord(issue.lat)}, {formatCoord(issue.lng)}
                {issue.wardCode ? ` · ${issue.wardCode}` : ""}
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <Share2 className="h-4 w-4 text-muted shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <div className="font-medium text-fg">Escalation Level {issue.escalationLevel}/3</div>
              <div className="text-muted">Filed {formatDateTime(issue.createdAt)}</div>
            </div>
          </div>
        </div>
      </Card>

      {feedback && <Alert tone={feedback.tone}>{feedback.text}</Alert>}

      {/* Citizen Resolution Verification Panel */}
      {(issue.status === "resolved_claimed" || issue.status === "verified") && (
        <Card className="p-5 space-y-3 border-primary/40">
          <h2 className="text-base font-semibold">Resolution verification</h2>
          {issue.lastVerification && (
            <Alert
              tone={
                issue.lastVerification.verdict === "fixed"
                  ? "success"
                  : issue.lastVerification.verdict === "not_fixed"
                    ? "danger"
                    : "warning"
              }
              title={`Evidence check: ${issue.lastVerification.verdict.replace("_", " ")} (${Math.round(issue.lastVerification.confidence * 100)}% confidence)`}
            >
              {issue.lastVerification.reason}
              <p className="mt-1 text-[11px] opacity-80">
                Photo comparison is advisory only and cannot prove structural safety.
              </p>
            </Alert>
          )}

          {issue.status === "resolved_claimed" && (
            <div className="space-y-3">
              <p className="text-xs text-muted">
                This case is marked <strong>Resolved Claimed</strong> — it will not become{" "}
                <strong>Verified</strong> until citizen confirmation is recorded.
              </p>
              <input
                type="text"
                maxLength={400}
                placeholder="Optional confirmation note (e.g., passed by today and area looks clear)"
                value={confirmNote}
                onChange={(e) => setConfirmNote(e.target.value)}
                className="block w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
              />
              <div className="flex flex-wrap gap-2">
                <Button type="button" disabled={busy} onClick={handleConfirmFix}>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Confirm fixed (mark Verified)
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  disabled={busy}
                  onClick={() => setDisputeOpen((o) => !o)}
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Still not fixed — reopen
                </Button>
              </div>
              {disputeOpen && (
                <div className="rounded-lg border border-danger/30 bg-danger-bg p-3 space-y-2">
                  <label className="block text-xs font-medium text-fg">
                    Explain why the claimed repair is incomplete:
                    <textarea
                      rows={2}
                      maxLength={400}
                      value={disputeReason}
                      onChange={(e) => setDisputeReason(e.target.value)}
                      className="mt-1 block w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
                    />
                  </label>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={busy}
                    onClick={handleDisputeFix}
                  >
                    Submit dispute & reopen
                  </Button>
                </div>
              )}
            </div>
          )}

          {issue.status === "verified" && (
            <div className="space-y-2">
              <p className="text-xs text-success font-medium">
                Verified on {issue.verifiedAt ? formatDateTime(issue.verifiedAt) : "record"}.
              </p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setDisputeOpen((o) => !o)}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Problem returned? Reopen
              </Button>
              {disputeOpen && (
                <div className="rounded-lg border border-border bg-elevated p-3 space-y-2">
                  <textarea
                    rows={2}
                    maxLength={400}
                    placeholder="Describe why this issue needs to be reopened"
                    value={disputeReason}
                    onChange={(e) => setDisputeReason(e.target.value)}
                    className="block w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
                  />
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={busy}
                    onClick={handleDisputeFix}
                  >
                    Reopen issue
                  </Button>
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      {/* Photos */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card className="p-4 space-y-2">
          <h2 className="text-sm font-semibold">Before photo</h2>
          {beforeMedia.length > 0 ? (
            <>
              <img
                src={beforeMedia[0]!.url}
                alt={`Before photo for ${issue.publicCode}`}
                className="max-h-72 w-full rounded-lg border border-border object-cover bg-elevated"
              />
              <p className="text-[11px] text-muted">
                Recorded {formatDateTime(beforeMedia[0]!.createdAt)}
              </p>
            </>
          ) : (
            <div className="flex h-48 items-center justify-center rounded-lg border border-border bg-elevated text-xs text-muted">
              No photo attached
            </div>
          )}
        </Card>

        <Card className="p-4 space-y-2">
          <h2 className="text-sm font-semibold">After / resolution evidence</h2>
          {afterMedia.length > 0 ? (
            <>
              <img
                src={afterMedia[afterMedia.length - 1]!.url}
                alt={`After repair photo for ${issue.publicCode}`}
                className="max-h-72 w-full rounded-lg border border-border object-cover bg-elevated"
              />
              <p className="text-[11px] text-muted">
                Uploaded {formatDateTime(afterMedia[afterMedia.length - 1]!.createdAt)}
              </p>
            </>
          ) : (
            <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-border bg-elevated text-xs text-muted">
              No resolution photo uploaded yet
            </div>
          )}
        </Card>
      </div>

      {/* Complaint + Escalation Draft */}
      <Card className="p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">Complaint text</h2>
          <div className="flex flex-wrap items-center gap-2">
            {issue.complaintKn && (
              <div className="inline-flex rounded-md border border-border bg-elevated p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setLang("en")}
                  className={`rounded px-2 py-0.5 font-medium ${lang === "en" ? "bg-surface text-primary" : "text-muted"}`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => setLang("kn")}
                  className={`rounded px-2 py-0.5 font-medium ${lang === "kn" ? "bg-surface text-primary" : "text-muted"}`}
                >
                  ಕನ್ನಡ
                </button>
              </div>
            )}
            <CopyButton text={activeComplaint} label="Copy complaint" />
            <a
              href={buildMailtoHref(
                `NagarNudge ${issue.publicCode}: ${issue.title}`,
                activeComplaint
              )}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-fg hover:bg-elevated"
            >
              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
              Open in email
            </a>
          </div>
        </div>
        <pre className="whitespace-pre-wrap rounded-lg border border-border bg-elevated p-3.5 font-sans text-sm leading-relaxed text-fg">
          {activeComplaint}
        </pre>
        <p className="text-[11px] text-muted">
          “Open in email” launches your device&apos;s email app with a prefilled draft. NagarNudge
          does not send emails automatically.
        </p>

        {latestEscalationDraft && (
          <div className="border-t border-border pt-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-danger">
                Latest escalation follow-up draft
              </h3>
              <div className="flex items-center gap-2">
                <CopyButton text={latestEscalationDraft} label="Copy escalation text" />
                <a
                  href={buildMailtoHref(
                    `Follow-up Escalation ${issue.publicCode}`,
                    latestEscalationDraft
                  )}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-fg hover:bg-elevated"
                >
                  <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                  Email draft
                </a>
              </div>
            </div>
            <pre className="whitespace-pre-wrap rounded-lg border border-danger/25 bg-danger-bg p-3 font-sans text-xs leading-relaxed text-fg">
              {latestEscalationDraft}
            </pre>
          </div>
        )}
      </Card>

      {/* Append-only Public Timeline */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Public timeline</h2>
            <p className="text-xs text-muted">
              Append-only record of routing, deadlines, follow-up escalations, and evidence checks.
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setNewestFirst((n) => !n)}
          >
            Order: {newestFirst ? "Newest first" : "Oldest first"}
          </Button>
        </div>

        <ol className="space-y-3 border-l-2 border-border pl-4">
          {sortedEvents.map((ev) => (
            <li key={ev.id} className="relative rounded-lg border border-border bg-elevated p-3">
              <span
                aria-hidden="true"
                className="absolute -left-[23px] top-4 h-3 w-3 rounded-full border-2 border-surface bg-primary"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-fg">
                  {ev.actorLabel} <span className="font-normal text-muted">({ev.actorType})</span>
                </span>
                <span className="tabular text-muted">{formatDateTime(ev.createdAt)}</span>
              </div>
              <p className="mt-1 text-sm text-fg">{ev.message}</p>
              {ev.reason && (
                <p className="mt-1 text-xs text-muted">
                  <strong>Reason:</strong> {ev.reason}
                </p>
              )}
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
