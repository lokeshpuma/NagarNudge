import { CheckCircle2, CircleAlert, Shield, Sparkles } from "lucide-react";
import { getServerEnv } from "@/lib/env/server";
import { Alert, Card } from "@/components/ui/primitives";

export const dynamic = "force-dynamic";

const STEPS = [
  {
    n: "1",
    title: "Capture evidence & location",
    text: "Take or choose a photo. Your browser strips EXIF metadata and compresses it before uploading to a private draft bucket. Use GPS after tapping or drag the map pin manually.",
  },
  {
    n: "2",
    title: "Advisory AI classification + human review",
    text: "Server-side Gemini checks whether the photo shows a civic issue, suggests category/severity/hazards, and flags visible faces or plates. If Gemini is unavailable or hits free-tier limits, manual entry works seamlessly.",
  },
  {
    n: "3",
    title: "Database-driven department routing",
    text: "The model never invents departments or officials. A transparent Postgres routing table selects the configured demo desk and computes the response deadline.",
  },
  {
    n: "4",
    title: "Append-only public timeline",
    text: "Once you confirm privacy review, the report is saved inside NagarNudge with a public reference code, map pin, and timestamped timeline updated via Realtime (or polling fallback).",
  },
  {
    n: "5",
    title: "Policy-guarded follow-up agent",
    text: "Scheduled or manual ticks claim overdue cases with SKIP LOCKED concurrency control. Deterministic policy enforces deadlines, grace periods, max escalation level 3, and idempotency.",
  },
  {
    n: "6",
    title: "Evidence-backed repair verification",
    text: "Marking a case resolved requires an after-photo. Before/after comparison can reopen a false fix; plausible fixes remain Resolved Claimed until a citizen confirms Verified.",
  },
];

export default function HowItWorksPage() {
  const env = getServerEnv();
  const checks = [
    {
      label: "Supabase read/write connection",
      ready: env.dataAdapter === "memory" ? true : env.isSupabaseWriteConfigured,
      detail:
        env.dataAdapter === "memory"
          ? "Using explicit in-memory test adapter (not persistent Postgres)."
          : env.isSupabaseWriteConfigured
            ? "Configured."
            : "Add NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SECRET_KEY in .env.local.",
    },
    {
      label: "Gemini Developer API (Free tier)",
      ready: env.isGeminiConfigured,
      detail: env.isGeminiConfigured
        ? `Configured (model: ${env.geminiModel}).`
        : "Optional at boot — manual entry fallback is active until GEMINI_API_KEY is set.",
    },
    {
      label: "Demo Authority Console passcode",
      ready: env.isAuthorityConfigured,
      detail: env.isAuthorityConfigured
        ? "Configured."
        : "Set AUTHORITY_PASSCODE (min 6 chars) and AUTH_COOKIE_SECRET (min 16 chars).",
    },
    {
      label: "Cron scheduler secret",
      ready: env.isCronConfigured,
      detail: env.isCronConfigured
        ? "Configured for /api/v1/agent/tick."
        : "Set CRON_SECRET (min 16 chars) for optional Supabase Cron triggers.",
    },
  ];

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">How NagarNudge works</h1>
        <p className="mt-1 text-sm text-muted">
          Most civic apps stop after a report is submitted. NagarNudge is built around routing,
          follow-up, and verification.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {STEPS.map((s) => (
          <Card key={s.n} className="p-4 flex gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
              {s.n}
            </span>
            <div>
              <h2 className="text-sm font-semibold text-fg">{s.title}</h2>
              <p className="mt-1 text-xs text-muted leading-relaxed">{s.text}</p>
            </div>
          </Card>
        ))}
      </div>

      <Card className="p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-primary" aria-hidden="true" />
          <h2 className="text-base font-semibold">Honest boundaries & limitations</h2>
        </div>
        <ul className="list-disc pl-5 space-y-1.5 text-xs text-muted leading-relaxed">
          <li>
            <strong>No government portal integration:</strong> NagarNudge does not submit complaints
            to BBMP or any municipal/state/national portal and claims no official endorsement.
          </li>
          <li>
            <strong>No automatic email/SMS/WhatsApp:</strong> “Open in email” only launches your
            local mail client via a prefilled <code>mailto:</code> link.
          </li>
          <li>
            <strong>AI suggestions can be wrong:</strong> Photos cannot conclusively prove
            structural safety. Citizen review and confirmation are required.
          </li>
          <li>
            <strong>External dependencies:</strong> Map tiles come from OpenFreeMap (no API key
            needed, requires internet). Free-tier Gemini quotas may pause AI analysis temporarily.
          </li>
          <li>
            <strong>Emergencies:</strong> Contact local emergency services directly for immediate
            life-safety threats.
          </li>
        </ul>
      </Card>

      <Card id="setup" className="p-5 space-y-3 scroll-mt-20">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
          <h2 className="text-base font-semibold">Environment setup status</h2>
        </div>
        <p className="text-xs text-muted">
          No secret values are ever displayed here — only boolean configuration readiness.
        </p>
        <ul className="space-y-2">
          {checks.map((c) => (
            <li
              key={c.label}
              className="flex items-start gap-2.5 rounded-lg border border-border bg-elevated p-3 text-xs"
            >
              {c.ready ? (
                <CheckCircle2 className="h-4 w-4 text-success shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <CircleAlert className="h-4 w-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div>
                <div className="font-semibold text-fg">{c.label}</div>
                <div className="text-muted">{c.detail}</div>
              </div>
            </li>
          ))}
        </ul>
        <Alert tone="info">
          This app requires only two external service integrations: <strong>Supabase Free</strong>{" "}
          and <strong>Google Gemini Developer API (free tier)</strong>. Map rendering uses
          OpenFreeMap with no API key.
        </Alert>
      </Card>
    </div>
  );
}
