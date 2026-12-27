import Link from "next/link";
import { MapPinOff } from "lucide-react";

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center justify-center px-4 py-20 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-elevated text-muted">
        <MapPinOff className="h-6 w-6" aria-hidden="true" />
      </div>
      <h1 className="text-xl font-semibold">Page or issue not found</h1>
      <p className="mt-2 text-sm text-muted">
        The issue reference code or page you requested does not exist in this NagarNudge instance.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link
          href="/"
          className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-fg hover:opacity-90"
        >
          Open live map
        </Link>
        <Link
          href="/report"
          className="rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium text-fg hover:bg-elevated"
        >
          Report a problem
        </Link>
      </div>
    </div>
  );
}
