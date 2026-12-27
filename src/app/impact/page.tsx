import { getServerEnv } from "@/lib/env/server";
import { getStore } from "@/lib/storage/store";
import { CATEGORY_LABELS } from "@/lib/utils/format";
import { Alert, Card } from "@/components/ui/primitives";
import type { ImpactMetrics } from "@/lib/domain/types";

export const dynamic = "force-dynamic";

export default async function ImpactPage() {
  const env = getServerEnv();
  let metrics: ImpactMetrics | null = null;
  let error: string | null = null;

  try {
    if (env.dataAdapter === "supabase" && !env.isSupabaseWriteConfigured) {
      error = "Connect Supabase in .env.local to view database-derived impact metrics.";
    } else {
      metrics = await getStore().getImpactMetrics();
    }
  } catch {
    error = "Impact metrics could not be loaded right now.";
  }

  const maxCat = Math.max(1, ...(metrics?.byCategory.map((c) => c.count) ?? [1]));
  const maxDept = Math.max(1, ...(metrics?.byDepartment.map((d) => d.count) ?? [1]));
  const maxEsc = Math.max(1, ...(metrics?.byEscalationLevel.map((e) => e.count) ?? [1]));

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Impact dashboard</h1>
        <p className="mt-1 text-xs text-muted sm:text-sm">
          Live database-derived metrics. Zero hard-coded statistics or fabricated averages.
        </p>
      </div>

      {error && <Alert tone="warning">{error}</Alert>}

      {metrics && (
        <>
          {metrics.sampleReports > 0 && (
            <Alert tone="info">
              Includes <strong>{metrics.sampleReports}</strong> seeded <strong>Sample</strong> demo
              reports out of <strong>{metrics.totalReports}</strong> total records.
            </Alert>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {[
              { label: "Total filed", value: metrics.totalReports, tone: "text-fg" },
              { label: "Open", value: metrics.openReports, tone: "text-info" },
              { label: "Overdue", value: metrics.overdueReports, tone: "text-danger" },
              { label: "Resolved claimed", value: metrics.resolvedClaimed, tone: "text-warning" },
              { label: "Verified", value: metrics.verifiedReports, tone: "text-success" },
            ].map((stat) => (
              <Card key={stat.label} className="p-4">
                <div className="text-xs font-medium text-muted">{stat.label}</div>
                <div className={`mt-1 text-2xl font-semibold tabular ${stat.tone}`}>
                  {stat.value}
                </div>
              </Card>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Card className="p-4">
              <div className="text-xs font-medium text-muted">Median time to acknowledgement</div>
              <div className="mt-1 text-xl font-semibold tabular">
                {metrics.medianHoursToAcknowledge !== null
                  ? `${metrics.medianHoursToAcknowledge} hrs`
                  : "Not enough data yet"}
              </div>
            </Card>
            <Card className="p-4">
              <div className="text-xs font-medium text-muted">
                Median time to verified resolution
              </div>
              <div className="mt-1 text-xl font-semibold tabular">
                {metrics.medianHoursToVerify !== null
                  ? `${metrics.medianHoursToVerify} hrs`
                  : "Not enough data yet"}
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card className="p-4 space-y-3">
              <h2 className="text-sm font-semibold">Reports by category</h2>
              <div className="space-y-2.5">
                {metrics.byCategory.map((row) => (
                  <div key={row.category} className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span>{CATEGORY_LABELS[row.category]}</span>
                      <span className="font-semibold tabular">{row.count}</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-elevated overflow-hidden">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${(row.count / maxCat) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="p-4 space-y-3">
              <h2 className="text-sm font-semibold">Reports by department</h2>
              <div className="space-y-2.5">
                {metrics.byDepartment.map((row) => (
                  <div key={row.departmentName} className="space-y-1 text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="truncate">{row.departmentName}</span>
                      <span className="font-semibold tabular shrink-0">{row.count}</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-elevated overflow-hidden">
                      <div
                        className="h-full rounded-full bg-info"
                        style={{ width: `${(row.count / maxDept) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="p-4 space-y-3">
              <h2 className="text-sm font-semibold">Escalation distribution</h2>
              <div className="space-y-2.5">
                {metrics.byEscalationLevel.map((row) => (
                  <div key={row.level} className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span>Level {row.level}</span>
                      <span className="font-semibold tabular">{row.count}</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-elevated overflow-hidden">
                      <div
                        className={`h-full rounded-full ${row.level > 0 ? "bg-danger" : "bg-success"}`}
                        style={{ width: `${(row.count / maxEsc) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
