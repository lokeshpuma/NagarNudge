import Link from "next/link";
import { Info, TriangleAlert } from "lucide-react";

export function DemoBanner({
  demoMode,
  adapter,
  setupRequired,
  geminiConfigured,
}: {
  demoMode: boolean;
  adapter: "supabase" | "memory";
  setupRequired: boolean;
  geminiConfigured: boolean;
}) {
  if (setupRequired) {
    return (
      <div className="border-b border-warning/30 bg-warning-bg px-4 py-1.5 text-xs text-warning">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Setup required: connect Supabase credentials in <code>.env.local</code> to enable live
            persistence.
          </span>
          <Link href="/how-it-works#setup" className="underline font-semibold hover:opacity-80">
            View setup checklist
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="border-b border-border bg-elevated px-4 py-1.5 text-xs text-muted">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span className="inline-flex items-center gap-1.5">
          <Info className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
          <span>
            <strong className="text-fg">DEMO</strong> — no government portal connected. Reports are
            stored inside NagarNudge only.
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          {demoMode && (
            <span className="rounded bg-warning-bg px-1.5 py-0.5 font-medium text-warning">
              Demo time active
            </span>
          )}
          {adapter === "memory" && (
            <span className="rounded bg-info-bg px-1.5 py-0.5 font-medium text-info">
              In-memory test mode
            </span>
          )}
          {!geminiConfigured && (
            <span className="rounded border border-border bg-surface px-1.5 py-0.5 font-medium text-muted">
              Manual AI fallback mode
            </span>
          )}
        </span>
      </div>
    </div>
  );
}
