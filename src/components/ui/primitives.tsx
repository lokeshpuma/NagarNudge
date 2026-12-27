"use client";

import { useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  FileText,
  RotateCcw,
  ShieldAlert,
  Wrench,
  XCircle,
} from "lucide-react";
import type { IssueStatus, Severity } from "@/lib/domain/types";
import { SEVERITY_LABELS, STATUS_LABELS } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";

export function Button({
  className,
  variant = "primary",
  size = "md",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  size?: "sm" | "md" | "lg";
}) {
  return (
    <button
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        variant === "primary" && "bg-primary text-primary-fg hover:opacity-90",
        variant === "secondary" && "border border-border bg-surface text-fg hover:bg-elevated",
        variant === "danger" && "bg-danger text-white hover:opacity-90",
        variant === "ghost" && "text-muted hover:bg-elevated hover:text-fg",
        size === "sm" && "px-2.5 py-1.5 text-xs",
        size === "md" && "px-3.5 py-2 text-sm",
        size === "lg" && "px-5 py-2.5 text-sm font-semibold",
        className
      )}
      {...props}
    />
  );
}

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-xl border border-border bg-surface text-fg shadow-xs", className)}
      {...props}
    />
  );
}

export function StatusBadge({
  status,
  escalationLevel = 0,
}: {
  status: IssueStatus;
  escalationLevel?: number;
}) {
  const styles: Record<IssueStatus, { cls: string; Icon: React.ElementType }> = {
    filed: { cls: "bg-info-bg text-info border-info/25", Icon: FileText },
    acknowledged: { cls: "bg-info-bg text-info border-info/25", Icon: Eye },
    in_progress: { cls: "bg-warning-bg text-warning border-warning/25", Icon: Wrench },
    escalated: { cls: "bg-danger-bg text-danger border-danger/25", Icon: ArrowUpCircle },
    resolved_claimed: { cls: "bg-warning-bg text-warning border-warning/25", Icon: Clock },
    verified: { cls: "bg-success-bg text-success border-success/25", Icon: CheckCircle2 },
    reopened: { cls: "bg-danger-bg text-danger border-danger/25", Icon: RotateCcw },
    rejected: { cls: "bg-elevated text-muted border-border", Icon: XCircle },
  };
  const { cls, Icon } = styles[status];
  const label =
    status === "escalated" && escalationLevel > 0
      ? `Escalated L${escalationLevel}`
      : STATUS_LABELS[status];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        cls
      )}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  const styles: Record<Severity, { cls: string; Icon: React.ElementType }> = {
    low: { cls: "bg-elevated text-muted border-border", Icon: Clock },
    medium: { cls: "bg-info-bg text-info border-info/25", Icon: AlertCircle },
    high: { cls: "bg-warning-bg text-warning border-warning/25", Icon: AlertTriangle },
    critical: { cls: "bg-danger-bg text-danger border-danger/30", Icon: ShieldAlert },
  };
  const { cls, Icon } = styles[severity];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        cls
      )}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {SEVERITY_LABELS[severity]}
    </span>
  );
}

export function SampleBadge() {
  return (
    <span className="inline-flex items-center rounded border border-border bg-elevated px-1.5 py-0.5 text-[11px] font-medium text-muted">
      Sample
    </span>
  );
}

export function CopyButton({
  text,
  label = "Copy",
  copiedLabel = "Copied",
  className,
}: {
  text: string;
  label?: string;
  copiedLabel?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Button type="button" variant="secondary" size="sm" onClick={handleCopy} className={className}>
      {copied ? (
        <>
          <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
          {copiedLabel}
        </>
      ) : (
        <>
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          {label}
        </>
      )}
    </Button>
  );
}

export function Alert({
  tone = "info",
  title,
  children,
  className,
}: {
  tone?: "info" | "warning" | "danger" | "success";
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  const tones = {
    info: "border-info/30 bg-info-bg text-fg",
    warning: "border-warning/30 bg-warning-bg text-fg",
    danger: "border-danger/30 bg-danger-bg text-fg",
    success: "border-success/30 bg-success-bg text-fg",
  };
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("rounded-lg border px-3.5 py-2.5 text-sm", tones[tone], className)}
    >
      {title && <p className="font-semibold mb-0.5">{title}</p>}
      <div className="text-xs sm:text-sm leading-relaxed">{children}</div>
    </div>
  );
}
