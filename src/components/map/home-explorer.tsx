"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  Clock,
  Filter,
  List,
  Map as MapIcon,
  PlusCircle,
  RotateCcw,
  ThumbsUp,
  X,
} from "lucide-react";
import {
  ISSUE_CATEGORIES,
  ISSUE_STATUSES,
  SEVERITIES,
  type DepartmentRecord,
  type PublicIssueSummary,
} from "@/lib/domain/types";
import {
  CATEGORY_LABELS,
  getOverdueSummary,
  isIssueOverdue,
  SEVERITY_LABELS,
  STATUS_LABELS,
} from "@/lib/utils/format";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import { Alert, Button, SampleBadge, SeverityBadge, StatusBadge } from "@/components/ui/primitives";

const IssueMap = dynamic(() => import("@/components/map/issue-map").then((m) => m.IssueMap), {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-[300px] items-center justify-center rounded-xl border border-border bg-elevated text-xs text-muted">
      Initializing map…
    </div>
  ),
});

export function HomeExplorer({
  initialIssues,
  departments,
  setupError,
}: {
  initialIssues: PublicIssueSummary[];
  departments: DepartmentRecord[];
  setupError: string | null;
}) {
  const [issues, setIssues] = useState<PublicIssueSummary[]>(initialIssues);
  const [viewMode, setViewMode] = useState<"split" | "list">("split");
  const [filterOpen, setFilterOpen] = useState(false);
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(setupError);
  const [bbox, setBbox] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [statusFilter, setStatusFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [severityFilter, setSeverityFilter] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [overdueOnly, setOverdueOnly] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const fetchIssues = useCallback(async () => {
    if (setupError) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const params = new URLSearchParams();
    params.set("limit", "100");
    if (bbox) params.set("bbox", bbox);
    if (statusFilter) params.set("status", statusFilter);
    if (categoryFilter) params.set("category", categoryFilter);
    if (severityFilter) params.set("severity", severityFilter);
    if (departmentFilter) params.set("department", departmentFilter);
    if (overdueOnly) params.set("overdue", "true");

    setLoading(true);
    try {
      const res = await fetch(`/api/v1/issues?${params.toString()}`, {
        signal: controller.signal,
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? "Could not load issues.");
        return;
      }
      setError(null);
      setIssues(json.data.items);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError("Network error while refreshing issues.");
    } finally {
      setLoading(false);
    }
  }, [
    bbox,
    statusFilter,
    categoryFilter,
    severityFilter,
    departmentFilter,
    overdueOnly,
    setupError,
  ]);

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchIssues();
    }, 150);
    return () => clearTimeout(t);
  }, [fetchIssues]);

  // Realtime subscription with 25s polling fallback
  useEffect(() => {
    if (setupError) return;
    const supabase = getSupabaseBrowserClient();
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    if (supabase) {
      const channel = supabase
        .channel("public-issues-feed")
        .on("postgres_changes", { event: "*", schema: "public", table: "issues" }, () => {
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => void fetchIssues(), 600);
        })
        .subscribe();

      return () => {
        if (debounceTimer) clearTimeout(debounceTimer);
        void supabase.removeChannel(channel);
      };
    }

    const interval = setInterval(() => void fetchIssues(), 25000);
    return () => clearInterval(interval);
  }, [fetchIssues, setupError]);

  const metrics = useMemo(() => {
    return {
      open: issues.filter((i) => !["verified", "rejected"].includes(i.status)).length,
      overdue: issues.filter((i) => isIssueOverdue(i.slaDueAt, i.status, nowMs)).length,
      resolved: issues.filter((i) => i.status === "resolved_claimed" || i.status === "verified")
        .length,
    };
  }, [issues, nowMs]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const activeFilterCount = [
    statusFilter,
    categoryFilter,
    severityFilter,
    departmentFilter,
    overdueOnly ? "1" : "",
  ].filter(Boolean).length;

  const resetFilters = () => {
    setStatusFilter("");
    setCategoryFilter("");
    setSeverityFilter("");
    setDepartmentFilter("");
    setOverdueOnly(false);
    setBbox(null);
  };

  const filterPanel = (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        <label className="text-xs font-medium text-muted">
          Status
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-fg"
          >
            <option value="">All statuses</option>
            {ISSUE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </label>

        <label className="text-xs font-medium text-muted">
          Category
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-fg"
          >
            <option value="">All categories</option>
            {ISSUE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </label>

        <label className="text-xs font-medium text-muted">
          Severity
          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-fg"
          >
            <option value="">All severities</option>
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {SEVERITY_LABELS[s]}
              </option>
            ))}
          </select>
        </label>

        <label className="text-xs font-medium text-muted">
          Department
          <select
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-fg"
          >
            <option value="">All departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex items-center gap-2 text-xs font-medium text-fg cursor-pointer">
          <input
            type="checkbox"
            checked={overdueOnly}
            onChange={(e) => setOverdueOnly(e.target.checked)}
            className="h-4 w-4 rounded border-border accent-primary"
          />
          Overdue only
        </label>

        {activeFilterCount > 0 && (
          <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset filters
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-4 pb-24 sm:pb-6">
      {/* Intro & Live Metrics */}
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            Report it. Track it. Make sure it gets fixed.
          </h1>
          <p className="mt-1 text-xs text-muted sm:text-sm">
            Reports and photos become public after you confirm. Follow overdue escalations and
            evidence checks on the live Bengaluru demo map.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="rounded-lg border border-border bg-surface px-3 py-1.5 text-center">
            <div className="text-[11px] font-medium text-muted">Open</div>
            <div className="text-base font-semibold tabular text-fg">{metrics.open}</div>
          </div>
          <div className="rounded-lg border border-border bg-surface px-3 py-1.5 text-center">
            <div className="text-[11px] font-medium text-muted">Overdue</div>
            <div className="text-base font-semibold tabular text-danger">{metrics.overdue}</div>
          </div>
          <div className="rounded-lg border border-border bg-surface px-3 py-1.5 text-center">
            <div className="text-[11px] font-medium text-muted">Resolved / Verified</div>
            <div className="text-base font-semibold tabular text-success">{metrics.resolved}</div>
          </div>
        </div>
      </div>

      {/* Controls bar */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="View mode"
            className="inline-flex rounded-lg border border-border bg-elevated p-0.5"
          >
            <button
              type="button"
              onClick={() => setViewMode("split")}
              aria-pressed={viewMode === "split"}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
                viewMode === "split" ? "bg-surface text-primary shadow-xs" : "text-muted"
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
              Map
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              aria-pressed={viewMode === "list"}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
                viewMode === "list" ? "bg-surface text-primary shadow-xs" : "text-muted"
              }`}
            >
              <List className="h-3.5 w-3.5" aria-hidden="true" />
              List view
            </button>
          </div>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setFilterOpen((o) => !o)}
            className="lg:hidden"
          >
            <Filter className="h-3.5 w-3.5" aria-hidden="true" />
            Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
          </Button>
        </div>

        <Link
          href="/report"
          className="hidden sm:inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-fg hover:opacity-90"
        >
          <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
          Report a problem
        </Link>
      </div>

      {/* Mobile collapsible filters */}
      {filterOpen && (
        <div className="mb-3 rounded-xl border border-border bg-surface p-3 lg:hidden">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold">Filters</span>
            <button
              type="button"
              onClick={() => setFilterOpen(false)}
              aria-label="Close filters"
              className="rounded p-1 text-muted hover:text-fg"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          {filterPanel}
        </div>
      )}

      {error && (
        <Alert tone="warning" title="Data source notice" className="mb-4">
          {error}
        </Alert>
      )}

      <div
        className={viewMode === "split" ? "grid grid-cols-1 gap-4 lg:grid-cols-12" : "space-y-4"}
      >
        {/* Map surface */}
        {viewMode === "split" && (
          <div className="lg:col-span-7 xl:col-span-8 flex flex-col gap-2">
            <div className="h-[44vh] min-h-[300px] lg:h-[620px] w-full">
              <IssueMap
                issues={issues}
                onBboxChange={setBbox}
                selectedCode={selectedCode}
                onSelectIssue={setSelectedCode}
                onSwitchToList={() => setViewMode("list")}
              />
            </div>

            {/* Map Legend */}
            <div
              aria-label="Map status legend"
              className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-border bg-surface px-3 py-2 text-[11px] text-muted"
            >
              <span className="font-semibold text-fg">Legend:</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-info" aria-hidden="true" />
                Filed / Acknowledged
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-warning" aria-hidden="true" />
                In progress / Resolved claimed
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-danger" aria-hidden="true" />
                Escalated / Reopened
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-success" aria-hidden="true" />
                Verified
              </span>
            </div>
          </div>
        )}

        {/* Side panel: desktop filters + issue feed */}
        <aside
          className={
            viewMode === "split" ? "lg:col-span-5 xl:col-span-4 flex flex-col gap-3" : "space-y-4"
          }
        >
          <div className="hidden lg:block rounded-xl border border-border bg-surface p-3.5">
            <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-muted">
              Filter reports
            </h2>
            {filterPanel}
          </div>

          <div className="flex items-center justify-between text-xs text-muted px-0.5">
            <span>
              Showing <strong className="tabular text-fg">{issues.length}</strong>{" "}
              {issues.length === 1 ? "issue" : "issues"}
              {loading ? " · Updating…" : ""}
            </span>
            {bbox && (
              <button
                type="button"
                onClick={() => setBbox(null)}
                className="text-primary underline hover:opacity-80"
              >
                Show all Bengaluru demo
              </button>
            )}
          </div>

          {issues.length === 0 ? (
            <div className="rounded-xl border border-border bg-surface p-8 text-center">
              <p className="font-medium text-fg">No matching reports</p>
              <p className="mt-1 text-xs text-muted">
                Try resetting filters or zooming out on the map.
              </p>
              {activeFilterCount > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={resetFilters}
                  className="mt-3"
                >
                  Reset filters
                </Button>
              )}
            </div>
          ) : (
            <div
              className={
                viewMode === "list"
                  ? "grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3"
                  : "flex flex-col gap-2.5 lg:max-h-[455px] lg:overflow-y-auto lg:pr-1"
              }
            >
              {issues.map((issue) => {
                const overdue = getOverdueSummary(issue.slaDueAt, issue.status);
                const selected = selectedCode === issue.publicCode;
                return (
                  <article
                    key={issue.id}
                    onClick={() => setSelectedCode(issue.publicCode)}
                    className={`rounded-xl border bg-surface p-3 transition-colors cursor-pointer ${
                      selected
                        ? "border-primary ring-1 ring-primary/30"
                        : "border-border hover:border-primary/50"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      {issue.thumbnailUrl ? (
                        <img
                          src={issue.thumbnailUrl}
                          alt={`${CATEGORY_LABELS[issue.category]} report ${issue.publicCode}`}
                          width={72}
                          height={54}
                          className="h-14 w-18 shrink-0 rounded-lg border border-border object-cover bg-elevated"
                        />
                      ) : (
                        <div className="h-14 w-18 shrink-0 rounded-lg border border-border bg-elevated" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="text-xs font-semibold tabular text-primary">
                            {issue.publicCode}
                          </span>
                          <div className="flex items-center gap-1">
                            {issue.isSample && <SampleBadge />}
                            <SeverityBadge severity={issue.severity} />
                          </div>
                        </div>
                        <Link
                          href={`/issues/${issue.publicCode}`}
                          className="mt-1 block text-sm font-semibold text-fg hover:text-primary line-clamp-2"
                        >
                          {issue.title}
                        </Link>
                      </div>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <StatusBadge status={issue.status} escalationLevel={issue.escalationLevel} />
                      <span
                        className={`inline-flex items-center gap-1 tabular ${
                          overdue.isOverdue ? "font-medium text-danger" : "text-muted"
                        }`}
                      >
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {overdue.label}
                        {issue.isDemoTime ? " · Demo time" : ""}
                      </span>
                    </div>

                    <div className="mt-2 flex items-center justify-between border-t border-border/60 pt-2 text-[11px] text-muted">
                      <span className="truncate pr-2">
                        {CATEGORY_LABELS[issue.category]} · {issue.departmentName}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular shrink-0">
                        <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                        {issue.supportCount}
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </aside>
      </div>

      {/* Sticky mobile Report CTA */}
      <div className="fixed bottom-4 right-4 z-30 sm:hidden">
        <Link
          href="/report"
          className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-3 text-sm font-semibold text-primary-fg shadow-lg hover:opacity-90"
        >
          <PlusCircle className="h-4 w-4" aria-hidden="true" />
          Report a problem
        </Link>
      </div>
    </div>
  );
}
