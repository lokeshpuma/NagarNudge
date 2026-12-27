"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Bot,
  CheckCircle2,
  Clock,
  Loader2,
  LogOut,
  Search,
  ShieldCheck,
  Upload,
  XCircle,
} from "lucide-react";
import {
  ISSUE_CATEGORIES,
  ISSUE_STATUSES,
  SEVERITIES,
  type AgentRunSummary,
  type DepartmentRecord,
  type PublicIssueSummary,
} from "@/lib/domain/types";
import { processUploadImage } from "@/lib/client/image-processing";
import {
  CATEGORY_LABELS,
  formatDateTime,
  getOverdueSummary,
  SEVERITY_LABELS,
  STATUS_LABELS,
} from "@/lib/utils/format";
import {
  Alert,
  Button,
  Card,
  SampleBadge,
  SeverityBadge,
  StatusBadge,
} from "@/components/ui/primitives";

export function AuthorityConsole({
  initialAuthenticated,
  departments,
}: {
  initialAuthenticated: boolean;
  departments: DepartmentRecord[];
}) {
  const [authenticated, setAuthenticated] = useState(initialAuthenticated);
  const [passcode, setPasscode] = useState("");
  const [issues, setIssues] = useState<PublicIssueSummary[]>([]);
  const [latestRun, setLatestRun] = useState<AgentRunSummary | null>(null);
  const [selected, setSelected] = useState<PublicIssueSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    tone: "info" | "success" | "warning" | "danger";
    text: string;
  } | null>(null);

  // Filters
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [deptFilter, setDeptFilter] = useState("");
  const [catFilter, setCatFilter] = useState("");
  const [sevFilter, setSevFilter] = useState("");

  // Action inputs
  const [actionNote, setActionNote] = useState("");
  const [afterFile, setAfterFile] = useState<File | null>(null);

  const loadQueue = useCallback(async () => {
    const params = new URLSearchParams();
    params.set("limit", "100");
    if (search.trim()) params.set("q", search.trim());
    if (statusFilter) params.set("status", statusFilter);
    if (deptFilter) params.set("department", deptFilter);
    if (catFilter) params.set("category", catFilter);
    if (sevFilter) params.set("severity", sevFilter);

    const res = await fetch(`/api/v1/authority/issues?${params.toString()}`, {
      cache: "no-store",
    });
    if (res.status === 401) {
      setAuthenticated(false);
      return;
    }
    const json = await res.json();
    if (!res.ok) {
      setMessage({ tone: "danger", text: json?.error?.message ?? "Failed to load queue." });
      return;
    }
    setIssues(json.data.items);
    setLatestRun(json.data.latestAgentRun);
  }, [search, statusFilter, deptFilter, catFilter, sevFilter]);

  useEffect(() => {
    if (!authenticated) return;
    const timer = setTimeout(() => {
      void loadQueue();
    }, 0);
    return () => clearTimeout(timer);
  }, [authenticated, loadQueue]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/authority/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode }),
      });
      const json = await res.json();
      if (!res.ok) {
        setMessage({ tone: "danger", text: json?.error?.message ?? "Login failed." });
        return;
      }
      setPasscode("");
      setAuthenticated(true);
    } catch {
      setMessage({ tone: "danger", text: "Network error during login." });
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/v1/authority/logout", { method: "POST" });
    setAuthenticated(false);
    setSelected(null);
    setIssues([]);
  }

  async function handleStatusAction(
    issueId: string,
    action: "acknowledge" | "start_work" | "reject"
  ) {
    if (action === "reject" && actionNote.trim().length < 5) {
      setMessage({ tone: "warning", text: "Enter a rejection reason (at least 5 characters)." });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/v1/authority/issues/${issueId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, note: actionNote.trim() || undefined }),
      });
      const json = await res.json();
      if (!res.ok) {
        setMessage({ tone: "danger", text: json?.error?.message ?? "Update failed." });
        return;
      }
      setActionNote("");
      setSelected(json.data);
      setMessage({
        tone: "success",
        text: `Updated ${json.data.publicCode} to ${STATUS_LABELS[json.data.status as keyof typeof STATUS_LABELS]}.`,
      });
      await loadQueue();
    } catch {
      setMessage({ tone: "danger", text: "Network error updating case." });
    } finally {
      setBusy(false);
    }
  }

  async function handleResolve(issueId: string) {
    if (!afterFile) {
      setMessage({
        tone: "warning",
        text: "Attach an after-photo before marking resolved claimed.",
      });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const processed = await processUploadImage(afterFile);
      const form = new FormData();
      form.append("file", processed.file);
      form.append("thumbnail", processed.thumbFile);
      form.append("width", String(processed.width));
      form.append("height", String(processed.height));
      form.append("note", actionNote.trim());

      const res = await fetch(`/api/v1/authority/issues/${issueId}/resolve`, {
        method: "POST",
        body: form,
      });
      const json = await res.json();
      URL.revokeObjectURL(processed.previewUrl);

      if (!res.ok) {
        setMessage({
          tone: "danger",
          text: json?.error?.message ?? "Resolution submission failed.",
        });
        return;
      }
      setAfterFile(null);
      setActionNote("");
      setSelected(json.data.issue);
      setMessage({
        tone: json.data.verification?.verdict === "not_fixed" ? "warning" : "success",
        text: `After-photo attached. Verification verdict: ${json.data.verification?.verdict ?? "unsure"} — status is now ${STATUS_LABELS[json.data.issue.status as keyof typeof STATUS_LABELS]}.`,
      });
      await loadQueue();
    } catch (err) {
      setMessage({
        tone: "danger",
        text: err instanceof Error ? err.message : "Could not process after-photo.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleRunAgent() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/authority/run-agent", { method: "POST" });
      const json = await res.json();
      if (!res.ok) {
        setMessage({ tone: "danger", text: json?.error?.message ?? "Agent run failed." });
        return;
      }
      const run = json.data as AgentRunSummary;
      setLatestRun(run);
      setMessage({ tone: run.failureCount > 0 ? "warning" : "success", text: run.summary });
      await loadQueue();
    } catch {
      setMessage({ tone: "danger", text: "Network error running follow-up agent." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 space-y-4">
      <Alert tone="warning" title="DEMO — no government portal connected">
        This Authority Console is an in-app demonstration workflow for testing and live demos. It
        does not represent a real municipal department or official officer portal.
      </Alert>

      {!authenticated ? (
        <Card className="mx-auto max-w-md p-6 space-y-4 mt-8">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" aria-hidden="true" />
            <h1 className="text-lg font-semibold">Authority Console (Demo)</h1>
          </div>
          <p className="text-xs text-muted">
            Enter the server-configured <code>AUTHORITY_PASSCODE</code> to manage demo statuses and
            trigger the follow-up agent.
          </p>
          {message && <Alert tone={message.tone}>{message.text}</Alert>}
          <form onSubmit={handleLogin} className="space-y-3">
            <label className="block text-xs font-medium text-muted">
              Demo passcode
              <input
                type="password"
                autoComplete="current-password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                required
                className="mt-1 block w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
              />
            </label>
            <Button type="submit" disabled={busy || !passcode} className="w-full">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              Sign in to Demo Console
            </Button>
          </form>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
                Authority Console (Demo)
              </h1>
              <p className="text-xs text-muted">
                Sorted by overdue first, then severity, then oldest filed.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" disabled={busy} onClick={handleRunAgent}>
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Bot className="h-4 w-4" aria-hidden="true" />
                )}
                Run agent now
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={handleLogout}>
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Sign out
              </Button>
            </div>
          </div>

          {latestRun && (
            <Card className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>
                <strong>Last agent run ({latestRun.triggerType}):</strong> {latestRun.summary}
              </span>
              <span className="tabular text-muted">
                Processed {latestRun.processedCount} · Escalated {latestRun.successCount} · Skipped{" "}
                {latestRun.skippedCount} · Failed {latestRun.failureCount} ·{" "}
                {formatDateTime(latestRun.startedAt)}
              </span>
            </Card>
          )}

          {message && <Alert tone={message.tone}>{message.text}</Alert>}

          {/* Filters */}
          <Card className="p-3.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
              <label className="relative flex items-center text-xs text-muted">
                <Search
                  className="pointer-events-none absolute left-2.5 h-3.5 w-3.5"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  placeholder="Search public code or title"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="block w-full rounded-lg border border-border bg-surface py-1.5 pl-8 pr-2.5 text-sm text-fg"
                />
              </label>

              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-fg"
              >
                <option value="">All statuses</option>
                {ISSUE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABELS[s]}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by department"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-fg"
              >
                <option value="">All departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by category"
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value)}
                className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-fg"
              >
                <option value="">All categories</option>
                {ISSUE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by severity"
                value={sevFilter}
                onChange={(e) => setSevFilter(e.target.value)}
                className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-fg"
              >
                <option value="">All severities</option>
                {SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {SEVERITY_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Queue list (responsive cards on mobile, table on desktop) */}
            <div className="lg:col-span-7 space-y-2.5">
              <div className="hidden md:block overflow-x-auto rounded-xl border border-border bg-surface">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-elevated text-muted">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Case</th>
                      <th className="px-3 py-2.5 font-medium">Status</th>
                      <th className="px-3 py-2.5 font-medium">Severity</th>
                      <th className="px-3 py-2.5 font-medium">SLA</th>
                      <th className="px-3 py-2.5 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {issues.map((item) => {
                      const overdue = getOverdueSummary(item.slaDueAt, item.status);
                      return (
                        <tr
                          key={item.id}
                          className={
                            selected?.id === item.id ? "bg-primary/5" : "hover:bg-elevated/60"
                          }
                        >
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold tabular text-primary">
                                {item.publicCode}
                              </span>
                              {item.isSample && <SampleBadge />}
                            </div>
                            <div className="font-medium text-fg line-clamp-1">{item.title}</div>
                            <div className="text-muted">{item.departmentName}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            <StatusBadge
                              status={item.status}
                              escalationLevel={item.escalationLevel}
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <SeverityBadge severity={item.severity} />
                          </td>
                          <td className="px-3 py-2.5 tabular">
                            <span
                              className={
                                overdue.isOverdue ? "font-semibold text-danger" : "text-muted"
                              }
                            >
                              {overdue.label}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => setSelected(item)}
                            >
                              Manage
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile card queue */}
              <div className="space-y-2.5 md:hidden">
                {issues.map((item) => {
                  const overdue = getOverdueSummary(item.slaDueAt, item.status);
                  return (
                    <Card key={item.id} className="p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold tabular text-primary">
                          {item.publicCode}
                        </span>
                        <SeverityBadge severity={item.severity} />
                      </div>
                      <p className="text-sm font-medium text-fg">{item.title}</p>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <StatusBadge status={item.status} escalationLevel={item.escalationLevel} />
                        <span
                          className={overdue.isOverdue ? "text-danger font-medium" : "text-muted"}
                        >
                          <Clock className="inline h-3 w-3 mr-1" aria-hidden="true" />
                          {overdue.label}
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="w-full"
                        onClick={() => setSelected(item)}
                      >
                        Manage case
                      </Button>
                    </Card>
                  );
                })}
              </div>
            </div>

            {/* Selected Case Drawer/Panel */}
            <aside className="lg:col-span-5">
              {selected ? (
                <Card className="p-4 space-y-4 sticky top-20">
                  <div className="flex items-start justify-between gap-2 border-b border-border pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold tabular text-primary">
                          {selected.publicCode}
                        </span>
                        <StatusBadge
                          status={selected.status}
                          escalationLevel={selected.escalationLevel}
                        />
                      </div>
                      <h2 className="mt-1 text-base font-semibold">{selected.title}</h2>
                      <p className="text-xs text-muted">{selected.departmentName}</p>
                    </div>
                    <Link
                      href={`/issues/${selected.publicCode}`}
                      className="text-xs font-medium text-primary underline shrink-0"
                    >
                      Public timeline
                    </Link>
                  </div>

                  <label className="block text-xs font-medium text-muted">
                    Operator note (required for reject)
                    <textarea
                      rows={2}
                      maxLength={500}
                      value={actionNote}
                      onChange={(e) => setActionNote(e.target.value)}
                      placeholder="Add a brief factual status update or rejection reason"
                      className="mt-1 block w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
                    />
                  </label>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={
                        busy ||
                        ["verified", "rejected", "resolved_claimed"].includes(selected.status)
                      }
                      onClick={() => handleStatusAction(selected.id, "acknowledge")}
                    >
                      Acknowledge
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={
                        busy ||
                        ["verified", "rejected", "resolved_claimed"].includes(selected.status)
                      }
                      onClick={() => handleStatusAction(selected.id, "start_work")}
                    >
                      Start work
                    </Button>
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      disabled={
                        busy ||
                        ["verified", "rejected", "resolved_claimed"].includes(selected.status)
                      }
                      onClick={() => handleStatusAction(selected.id, "reject")}
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      Reject
                    </Button>
                  </div>

                  <div className="border-t border-border pt-3 space-y-2.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
                      Resolve with after-photo evidence
                    </h3>
                    <p className="text-[11px] text-muted">
                      Sets status to <strong>Resolved Claimed</strong> and runs before/after
                      verification. Cannot mark Verified without citizen confirmation.
                    </p>
                    <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-elevated px-3 py-3 text-xs font-medium text-fg hover:border-primary">
                      <Upload className="h-4 w-4 text-primary" aria-hidden="true" />
                      <span>
                        {afterFile ? afterFile.name : "Choose after-photo (JPEG/PNG/WebP)"}
                      </span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => setAfterFile(e.target.files?.[0] ?? null)}
                        className="sr-only"
                      />
                    </label>
                    <Button
                      type="button"
                      size="sm"
                      className="w-full"
                      disabled={
                        busy ||
                        !afterFile ||
                        ["verified", "rejected", "resolved_claimed"].includes(selected.status)
                      }
                      onClick={() => handleResolve(selected.id)}
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      Upload evidence & mark Resolved Claimed
                    </Button>
                  </div>
                </Card>
              ) : (
                <Card className="p-8 text-center text-xs text-muted">
                  Select a case from the queue to acknowledge, start work, reject, or upload
                  after-photo evidence.
                </Card>
              )}
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
