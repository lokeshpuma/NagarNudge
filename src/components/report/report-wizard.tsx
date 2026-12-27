"use client";

import { useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Eraser,
  Loader2,
  MapPin,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import {
  ISSUE_CATEGORIES,
  SEVERITIES,
  type IssueCategory,
  type Language,
  type NearbyMatch,
  type PhotoAnalysis,
  type Severity,
} from "@/lib/domain/types";
import { BENGALURU_DEMO_CENTER } from "@/lib/env/client";
import {
  blurRegionOnImage,
  processUploadImage,
  type ProcessedImage,
} from "@/lib/client/image-processing";
import { ensureAnonymousSession } from "@/lib/client/session";
import { CATEGORY_LABELS, formatCoord, formatDateTime, SEVERITY_LABELS } from "@/lib/utils/format";
import {
  Alert,
  Button,
  Card,
  CopyButton,
  SeverityBadge,
  StatusBadge,
} from "@/components/ui/primitives";

const LocationPickerMap = dynamic(
  () => import("@/components/report/location-picker-map").then((m) => m.LocationPickerMap),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-64 items-center justify-center rounded-xl border border-border bg-elevated text-xs text-muted">
        Loading location map…
      </div>
    ),
  }
);

interface AnalyzeResponseData {
  analysisStatus: "ai_complete" | "manual_required" | "rejected";
  aiNotice: string | null;
  modelUsed: string | null;
  analysis: PhotoAnalysis | null;
  suggestedCategory: IssueCategory;
  suggestedSeverity: Severity;
  suggestedTitle: string;
  suggestedDescription: string;
  nearbyMatches: NearbyMatch[];
  department: {
    departmentId: string;
    departmentName: string;
    isDemo: boolean;
    slaHours: number;
    routeReason: string;
  };
  deadline: {
    slaDueAt: string;
    isDemoTime: boolean;
    slaSeconds: number;
  };
  complaintSubject: string;
  complaintEn: string;
  complaintKn: string | null;
}

interface SubmissionSuccess {
  publicCode: string;
  detailUrl: string;
  slaDueAt: string;
  isDemoTime: boolean;
  departmentName: string;
}

export function ReportWizard() {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step 1 — Photo
  const [processed, setProcessed] = useState<ProcessedImage | null>(null);
  const [blurMode, setBlurMode] = useState(false);

  // Step 2 — Location
  const [lat, setLat] = useState<number>(BENGALURU_DEMO_CENTER.lat);
  const [lng, setLng] = useState<number>(BENGALURU_DEMO_CENTER.lng);
  const [addressLabel, setAddressLabel] = useState("");
  const [wardCode, setWardCode] = useState("");
  const [userNote, setUserNote] = useState("");
  const [locale, setLocale] = useState<Language>("en");
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);

  // Server draft state
  const [draftId, setDraftId] = useState<string | null>(null);
  const [submissionId] = useState<string>(() => crypto.randomUUID());

  // Progress steps (real backend states)
  const [progress, setProgress] = useState<
    Array<{ label: string; state: "pending" | "active" | "done" | "fallback" | "error" }>
  >([]);

  // Step 3 — Review & Edit
  const [analysisResult, setAnalysisResult] = useState<AnalyzeResponseData | null>(null);
  const [category, setCategory] = useState<IssueCategory>("pothole");
  const [severity, setSeverity] = useState<Severity>("medium");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [complaintEn, setComplaintEn] = useState("");
  const [complaintKn, setComplaintKn] = useState("");
  const [privacyConfirmed, setPrivacyConfirmed] = useState(false);
  const [blurConfirmed, setBlurConfirmed] = useState(false);
  const [submitted, setSubmitted] = useState<SubmissionSuccess | null>(null);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const next = await processUploadImage(file);
      if (processed?.previewUrl) URL.revokeObjectURL(processed.previewUrl);
      setProcessed(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not process selected photo.");
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  }

  async function handleQuickBlur(e: React.MouseEvent<HTMLImageElement>) {
    if (!blurMode || !processed) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, (e.clientX - rect.left) / rect.width - 0.12);
    const y = Math.max(0, (e.clientY - rect.top) / rect.height - 0.12);
    setBusy(true);
    try {
      const updated = await blurRegionOnImage(processed.previewUrl, { x, y, w: 0.24, h: 0.24 });
      URL.revokeObjectURL(processed.previewUrl);
      setProcessed(updated);
      setBlurConfirmed(true);
    } catch {
      setError("Could not apply blur region.");
    } finally {
      setBusy(false);
    }
  }

  function handleUseMyLocation() {
    if (typeof window !== "undefined" && !window.isSecureContext) {
      setGpsStatus(
        "Mobile browsers block GPS over plain HTTP. Open the HTTPS Vercel URL on your phone for live GPS, or drag the pin / enter coordinates below."
      );
      return;
    }
    if (!navigator.geolocation) {
      setGpsStatus("Geolocation is unavailable in this browser. Drag the pin or type coordinates.");
      return;
    }

    const onSuccess = (pos: GeolocationPosition, approx: boolean) => {
      setLat(Number(pos.coords.latitude.toFixed(6)));
      setLng(Number(pos.coords.longitude.toFixed(6)));
      setGpsStatus(
        `Location detected (±${Math.round(pos.coords.accuracy)} m${approx ? ", network estimate — adjust pin if needed" : ""}).`
      );
    };

    const onFinalError = (err: GeolocationPositionError) => {
      if (err.code === err.PERMISSION_DENIED) {
        setGpsStatus(
          "Location permission was denied. Enable it in browser settings, drag the pin on the map, or type coordinates."
        );
      } else {
        setGpsStatus(
          "Could not determine location automatically. Drag the pin on the map or enter coordinates manually."
        );
      }
    };

    setGpsStatus("Detecting your location…");
    navigator.geolocation.getCurrentPosition(
      (pos) => onSuccess(pos, false),
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          onFinalError(err);
          return;
        }
        // Fallback to network/Wi-Fi location (much more reliable indoors and on laptops)
        setGpsStatus("High-accuracy GPS timed out — trying network location…");
        navigator.geolocation.getCurrentPosition(
          (pos) => onSuccess(pos, true),
          onFinalError,
          { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
        );
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
    );
  }

  async function handleRunDraftAnalysis() {
    if (!processed) {
      setError("Please add a photo before continuing.");
      return;
    }
    if (
      !Number.isFinite(lat) ||
      lat < -90 ||
      lat > 90 ||
      !Number.isFinite(lng) ||
      lng < -180 ||
      lng > 180
    ) {
      setError("Enter valid latitude (-90 to 90) and longitude (-180 to 180).");
      return;
    }

    setError(null);
    setBusy(true);
    setStep(3);
    setProgress([
      { label: "Creating private draft & anonymous session", state: "active" },
      { label: "Uploading EXIF-stripped photo", state: "pending" },
      { label: "Checking image with Gemini (or manual fallback)", state: "pending" },
      { label: "Searching nearby issues & routing department", state: "pending" },
      { label: "Preparing complaint draft", state: "pending" },
    ]);

    try {
      const hasSession = await ensureAnonymousSession();
      if (!hasSession) {
        throw new Error(
          "Could not start an anonymous session. Check Supabase anonymous auth settings and try again."
        );
      }

      let currentDraftId = draftId;
      if (!currentDraftId) {
        const draftRes = await fetch("/api/v1/report-drafts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            lat,
            lng,
            addressLabel: addressLabel.trim() || undefined,
            wardCode: wardCode.trim() || undefined,
            userNote: userNote.trim() || undefined,
            locale,
          }),
        });
        const draftJson = await draftRes.json();
        if (!draftRes.ok) {
          throw new Error(draftJson?.error?.message ?? "Failed to create report draft.");
        }
        currentDraftId = draftJson.data.id as string;
        setDraftId(currentDraftId);
      } else {
        await fetch(`/api/v1/report-drafts/${currentDraftId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            lat,
            lng,
            addressLabel: addressLabel.trim() || null,
            wardCode: wardCode.trim() || null,
            userNote: userNote.trim() || null,
            locale,
          }),
        });
      }

      setProgress((prev) =>
        prev.map((item, idx) =>
          idx === 0 ? { ...item, state: "done" } : idx === 1 ? { ...item, state: "active" } : item
        )
      );

      const form = new FormData();
      form.append("file", processed.file);
      form.append("thumbnail", processed.thumbFile);
      form.append("width", String(processed.width));
      form.append("height", String(processed.height));

      const upRes = await fetch(`/api/v1/report-drafts/${currentDraftId}/upload`, {
        method: "POST",
        body: form,
      });
      const upJson = await upRes.json();
      if (!upRes.ok) {
        throw new Error(upJson?.error?.message ?? "Failed to upload private draft photo.");
      }

      setProgress((prev) =>
        prev.map((item, idx) =>
          idx <= 1 ? { ...item, state: "done" } : idx === 2 ? { ...item, state: "active" } : item
        )
      );

      const analyzeRes = await fetch(`/api/v1/report-drafts/${currentDraftId}/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imagePath: upJson.data.imagePath,
          imageChecksum: upJson.data.imageChecksum,
          locale,
        }),
      });
      const analyzeJson = await analyzeRes.json();
      if (!analyzeRes.ok) {
        throw new Error(analyzeJson?.error?.message ?? "Failed to analyze draft.");
      }

      const data = analyzeJson.data as AnalyzeResponseData;
      setAnalysisResult(data);
      setCategory(data.suggestedCategory);
      setSeverity(data.suggestedSeverity);
      setTitle(data.suggestedTitle);
      setDescription(data.suggestedDescription);
      setComplaintEn(data.complaintEn);
      setComplaintKn(data.complaintKn ?? "");

      setProgress([
        { label: "Creating private draft & anonymous session", state: "done" },
        { label: "Uploading EXIF-stripped photo", state: "done" },
        {
          label:
            data.analysisStatus === "ai_complete"
              ? `Image classified by ${data.modelUsed ?? "Gemini"}`
              : data.analysisStatus === "rejected"
                ? "Image flagged as non-civic (you can still review)"
                : "Manual entry fallback ready",
          state: data.analysisStatus === "ai_complete" ? "done" : "fallback",
        },
        {
          label: `Nearby check (${data.nearbyMatches.length} match${data.nearbyMatches.length === 1 ? "" : "es"}) & routed to ${data.department.departmentName}`,
          state: "done",
        },
        { label: "Complaint draft prepared", state: "done" },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not complete draft preparation.";
      setError(msg);
      setProgress((prev) =>
        prev.map((item) => (item.state === "active" ? { ...item, state: "error" } : item))
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDiscardDraft() {
    if (draftId) {
      await fetch(`/api/v1/report-drafts/${draftId}`, { method: "DELETE" }).catch(() => undefined);
    }
    if (processed?.previewUrl) URL.revokeObjectURL(processed.previewUrl);
    setProcessed(null);
    setDraftId(null);
    setAnalysisResult(null);
    setProgress([]);
    setStep(1);
    setError(null);
  }

  async function handleSubmitIssue() {
    if (!draftId || !privacyConfirmed) {
      setError("Please confirm the public-report privacy checkbox before submitting.");
      return;
    }
    if (analysisResult?.analysis?.containsFacesOrPlates && !blurConfirmed) {
      setError("Please blur or confirm no identifying faces/plates remain before publishing.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/issues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          draftId,
          submissionId,
          category,
          severity,
          title: title.trim(),
          description: description.trim(),
          complaintLanguage: locale,
          complaintEn: complaintEn.trim(),
          complaintKn: complaintKn.trim() || undefined,
          privacyConfirmed: true,
          blurConfirmed,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error?.message ?? "Could not file report.");
      }
      setSubmitted(json.data as SubmissionSuccess);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Submission failed. Please retry.");
    } finally {
      setBusy(false);
    }
  }

  if (submitted) {
    const shareUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}${submitted.detailUrl}`
        : submitted.detailUrl;

    return (
      <div className="mx-auto max-w-2xl px-4 py-10">
        <Card className="p-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-success-bg text-success">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-semibold">Report filed in NagarNudge</h1>
          <p className="mt-1 text-sm text-muted">
            Public reference code:{" "}
            <strong className="font-semibold tabular text-primary">{submitted.publicCode}</strong>
          </p>

          <div className="mt-4 rounded-lg border border-border bg-elevated p-3.5 text-left text-xs space-y-1">
            <p>
              <strong>Status:</strong> Filed
            </p>
            <p>
              <strong>Configured desk:</strong> {submitted.departmentName}
            </p>
            <p>
              <strong>Expected response deadline:</strong> {formatDateTime(submitted.slaDueAt)}
              {submitted.isDemoTime ? " (Demo time)" : ""}
            </p>
          </div>

          <Alert tone="warning" className="mt-4 text-left">
            Stored inside NagarNudge only — <strong>not automatically submitted</strong> to BBMP or
            any government portal. Anonymous sessions can be lost if you clear browser storage or
            change devices.
          </Alert>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              href={submitted.detailUrl}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-fg hover:opacity-90"
            >
              Open issue timeline
            </Link>
            <CopyButton text={shareUrl} label="Copy share link" />
            <Link
              href="/"
              className="rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium text-fg hover:bg-elevated"
            >
              Back to map
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-6">
      <div className="mb-5">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Report a civic problem</h1>
        <p className="mt-1 text-xs text-muted sm:text-sm">
          Three quick steps. AI suggestions are always editable before you publish.
        </p>
      </div>

      {/* Step Indicator */}
      <ol aria-label="Report steps" className="mb-6 grid grid-cols-3 gap-2">
        {[
          { id: 1, title: "1. Add photo" },
          { id: 2, title: "2. Confirm location" },
          { id: 3, title: "3. Review & file" },
        ].map((s) => (
          <li
            key={s.id}
            className={`rounded-lg border px-3 py-2 text-center text-xs font-medium ${
              step === s.id
                ? "border-primary bg-primary/10 text-primary"
                : step > s.id
                  ? "border-success/40 bg-success-bg text-success"
                  : "border-border bg-surface text-muted"
            }`}
          >
            {s.title}
          </li>
        ))}
      </ol>

      {error && (
        <Alert tone="danger" title="Action needed" className="mb-4">
          {error}
        </Alert>
      )}

      {/* Step 1 — Photo */}
      {step === 1 && (
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">Add a photo of the issue</h2>
              <p className="text-xs text-muted mt-0.5">
                JPEG, PNG, or WebP. Photos are resized and EXIF metadata is stripped on your device.
              </p>
            </div>
            {processed && (
              <Button
                type="button"
                variant={blurMode ? "primary" : "secondary"}
                size="sm"
                onClick={() => setBlurMode((b) => !b)}
              >
                <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
                {blurMode ? "Blur active (click photo)" : "Blur faces/plates"}
              </Button>
            )}
          </div>

          {!processed ? (
            <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-elevated px-4 py-10 text-center">
              <Upload className="h-8 w-8 text-primary mb-2" aria-hidden="true" />
              <p className="text-sm font-medium text-fg">Capture or choose a photo</p>
              <p className="mt-1 text-xs text-muted">
                Target under 500 KB after compression · max 5 MB
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-fg hover:opacity-90">
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  Take photo
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    capture="environment"
                    onChange={handleFileSelect}
                    className="sr-only"
                  />
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface px-4 py-2 text-xs font-medium text-fg hover:bg-elevated">
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  Choose file
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleFileSelect}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="relative overflow-hidden rounded-xl border border-border bg-elevated">
                <img
                  src={processed.previewUrl}
                  alt="Preview of civic issue photo to upload"
                  onClick={handleQuickBlur}
                  className={`max-h-[380px] w-full object-contain ${
                    blurMode ? "cursor-crosshair ring-2 ring-primary" : ""
                  }`}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                <span className="tabular">
                  {processed.width}×{processed.height} px · {(processed.byteSize / 1024).toFixed(0)}{" "}
                  KB (EXIF stripped)
                </span>
                <div className="flex items-center gap-2">
                  <label className="cursor-pointer rounded-md border border-border bg-surface px-2.5 py-1 font-medium text-fg hover:bg-elevated">
                    Replace photo
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleFileSelect}
                      className="sr-only"
                    />
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      URL.revokeObjectURL(processed.previewUrl);
                      setProcessed(null);
                      setBlurMode(false);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Remove
                  </Button>
                </div>
              </div>
            </div>
          )}

          <Alert tone="info" title="Privacy notice">
            This photo stays in private draft storage until you confirm submission. After
            confirmation it will be visible on the public issue page. Check for faces, vehicle
            plates, phone numbers, or private interiors. Free-tier Gemini prompts/images may be used
            by Google to improve its products; do not include personal data.
          </Alert>

          <div className="flex justify-end pt-2">
            <Button
              type="button"
              disabled={!processed || busy}
              onClick={() => {
                setError(null);
                setStep(2);
              }}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              Next: Confirm location
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </Card>
      )}

      {/* Step 2 — Location */}
      {step === 2 && (
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">Confirm location</h2>
              <p className="text-xs text-muted mt-0.5">
                Use GPS after tapping below, drag the pin, or enter coordinates manually.
              </p>
            </div>
            <Button type="button" variant="secondary" size="sm" onClick={handleUseMyLocation}>
              <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
              Use my location
            </Button>
          </div>

          {gpsStatus && <p className="text-xs text-primary">{gpsStatus}</p>}

          <LocationPickerMap
            lat={lat}
            lng={lng}
            onChange={(coords) => {
              setLat(coords.lat);
              setLng(coords.lng);
            }}
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-muted">
              Latitude
              <input
                type="number"
                step="0.00001"
                value={lat}
                onChange={(e) => setLat(Number(e.target.value))}
                className="mt-1 block w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm tabular text-fg"
              />
            </label>
            <label className="text-xs font-medium text-muted">
              Longitude
              <input
                type="number"
                step="0.00001"
                value={lng}
                onChange={(e) => setLng(Number(e.target.value))}
                className="mt-1 block w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm tabular text-fg"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-muted">
              Landmark / area label (optional)
              <input
                type="text"
                maxLength={180}
                placeholder="e.g., Near bus stop opposite park gate"
                value={addressLabel}
                onChange={(e) => setAddressLabel(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
              />
            </label>
            <label className="text-xs font-medium text-muted">
              Ward code (optional)
              <input
                type="text"
                maxLength={40}
                placeholder="e.g., WARD-80"
                value={wardCode}
                onChange={(e) => setWardCode(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="text-xs font-medium text-muted sm:col-span-2">
              Short note (optional, no personal data)
              <input
                type="text"
                maxLength={500}
                placeholder="Briefly describe what makes this urgent or hard to spot"
                value={userNote}
                onChange={(e) => setUserNote(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
              />
            </label>
            <label className="text-xs font-medium text-muted">
              Complaint language
              <select
                value={locale}
                onChange={(e) => setLocale(e.target.value as Language)}
                className="mt-1 block w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
              >
                <option value="en">English</option>
                <option value="kn">English + Kannada (when AI enabled)</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setStep(1)}>
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              Back
            </Button>
            <Button type="button" disabled={busy} onClick={handleRunDraftAnalysis}>
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              Prepare agent draft
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </Card>
      )}

      {/* Step 3 — Progress + Review */}
      {step === 3 && (
        <div className="space-y-4">
          {/* Real progress list */}
          <Card className="p-4">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted mb-2.5">
              Preparation status
            </h2>
            <ul className="space-y-1.5 text-xs">
              {progress.map((p, idx) => (
                <li key={idx} className="flex items-center gap-2">
                  {p.state === "done" && (
                    <CheckCircle2
                      className="h-3.5 w-3.5 text-success shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  {p.state === "active" && (
                    <Loader2
                      className="h-3.5 w-3.5 text-primary animate-spin shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  {p.state === "fallback" && (
                    <ShieldAlert className="h-3.5 w-3.5 text-warning shrink-0" aria-hidden="true" />
                  )}
                  {p.state === "error" && (
                    <XCircle className="h-3.5 w-3.5 text-danger shrink-0" aria-hidden="true" />
                  )}
                  {p.state === "pending" && (
                    <span
                      className="h-2.5 w-2.5 rounded-full bg-border shrink-0 ml-0.5 mr-0.5"
                      aria-hidden="true"
                    />
                  )}
                  <span className={p.state === "pending" ? "text-muted" : "text-fg"}>
                    {p.label}
                  </span>
                </li>
              ))}
            </ul>
            {!busy && !analysisResult && (
              <div className="mt-4 flex flex-wrap gap-2">
                <Button type="button" variant="secondary" size="sm" onClick={() => setStep(2)}>
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  Back to location
                </Button>
                <Button type="button" size="sm" onClick={handleRunDraftAnalysis}>
                  Retry draft preparation
                </Button>
              </div>
            )}
          </Card>

          {analysisResult && (
            <>
              {analysisResult.aiNotice && (
                <Alert tone="warning" title="Manual entry mode">
                  {analysisResult.aiNotice}
                </Alert>
              )}

              {analysisResult.analysis?.isCivicIssue === false && (
                <Alert tone="danger" title="Photo may not show a civic issue">
                  {analysisResult.analysis.rejectionReason ??
                    "The model was unsure this image shows a public issue."}{" "}
                  You can go back to replace the photo or continue editing manually if this is a
                  real issue.
                </Alert>
              )}

              {analysisResult.analysis?.needsHumanReview && (
                <Alert tone="warning" title="Low confidence — please review category">
                  Model confidence is{" "}
                  <strong className="tabular">
                    {Math.round(analysisResult.analysis.confidence * 100)}%
                  </strong>
                  . Confirm or change the category and severity below before submitting.
                </Alert>
              )}

              {analysisResult.nearbyMatches.length > 0 && (
                <Card className="p-4 space-y-2">
                  <h2 className="text-sm font-semibold">
                    Possible nearby duplicate reports (within 50 m)
                  </h2>
                  <p className="text-xs text-muted">
                    Consider supporting an existing report instead of creating a duplicate.
                  </p>
                  <div className="space-y-2">
                    {analysisResult.nearbyMatches.map((m) => (
                      <div
                        key={m.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-elevated p-2.5 text-xs"
                      >
                        <div>
                          <span className="font-semibold tabular text-primary">{m.publicCode}</span>{" "}
                          <span className="text-muted">· {m.distanceMeters} m away</span>
                          <p className="font-medium text-fg">{m.title}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusBadge status={m.status} />
                          <SeverityBadge severity={m.severity} />
                          <Link
                            href={`/issues/${m.publicCode}`}
                            className="rounded-md border border-border bg-surface px-2.5 py-1 font-medium text-primary hover:bg-elevated"
                          >
                            View & Me too
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>
              )}

              <Card className="p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                  <div>
                    <h2 className="text-base font-semibold">Review & edit draft</h2>
                    <p className="text-xs text-muted">
                      Coordinates:{" "}
                      <span className="tabular">
                        {formatCoord(lat)}, {formatCoord(lng)}
                      </span>
                    </p>
                  </div>
                  <div className="text-right text-xs">
                    <div className="font-semibold text-fg">
                      {analysisResult.department.departmentName}
                    </div>
                    <div className="text-muted">
                      Due: {formatDateTime(analysisResult.deadline.slaDueAt)}
                      {analysisResult.deadline.isDemoTime ? " (Demo time)" : ""}
                    </div>
                  </div>
                </div>

                <div className="rounded-lg bg-elevated p-3 text-xs text-muted flex items-start gap-2">
                  <MapPin className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    <strong className="text-fg">Routing rule:</strong>{" "}
                    {analysisResult.department.routeReason} Department selection is always driven by
                    the database, never by the AI model.
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="text-xs font-medium text-muted">
                    Category
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value as IssueCategory)}
                      className="mt-1 block w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
                    >
                      {ISSUE_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {CATEGORY_LABELS[c]}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-xs font-medium text-muted">
                    Severity (advisory — not an emergency dispatch)
                    <select
                      value={severity}
                      onChange={(e) => setSeverity(e.target.value as Severity)}
                      className="mt-1 block w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
                    >
                      {SEVERITIES.map((s) => (
                        <option key={s} value={s}>
                          {SEVERITY_LABELS[s]}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block text-xs font-medium text-muted">
                  Title
                  <input
                    type="text"
                    maxLength={100}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
                  />
                </label>

                <label className="block text-xs font-medium text-muted">
                  Description (visible evidence only)
                  <textarea
                    rows={3}
                    maxLength={1000}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
                  />
                </label>

                {analysisResult.analysis && analysisResult.analysis.visibleHazards.length > 0 && (
                  <div className="text-xs">
                    <span className="font-medium text-muted">Visible hazards noted:</span>{" "}
                    <span className="text-fg">
                      {analysisResult.analysis.visibleHazards.join(" · ")}
                    </span>
                  </div>
                )}

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label htmlFor="complaint-en" className="text-xs font-medium text-muted">
                      Formal complaint draft (English)
                    </label>
                    <CopyButton text={complaintEn} label="Copy draft" />
                  </div>
                  <textarea
                    id="complaint-en"
                    rows={6}
                    maxLength={3000}
                    value={complaintEn}
                    onChange={(e) => setComplaintEn(e.target.value)}
                    className="block w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg leading-relaxed"
                  />
                </div>

                {(locale === "kn" || complaintKn) && (
                  <label className="block text-xs font-medium text-muted">
                    Kannada translation draft (optional — review before use)
                    <textarea
                      rows={4}
                      maxLength={3500}
                      value={complaintKn}
                      onChange={(e) => setComplaintKn(e.target.value)}
                      placeholder="Translation unavailable when Gemini is disabled; you may enter Kannada text manually."
                      className="mt-1 block w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg leading-relaxed"
                    />
                  </label>
                )}

                {analysisResult.analysis?.containsFacesOrPlates && (
                  <label className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning-bg p-3 text-xs text-fg cursor-pointer">
                    <input
                      type="checkbox"
                      checked={blurConfirmed}
                      onChange={(e) => setBlurConfirmed(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-primary"
                    />
                    <span>
                      The analysis flagged possible faces or vehicle plates. I blurred or reviewed
                      the photo and confirm no identifying details remain.
                    </span>
                  </label>
                )}

                <label className="flex items-start gap-2 rounded-lg border border-border bg-elevated p-3 text-xs text-fg cursor-pointer">
                  <input
                    type="checkbox"
                    checked={privacyConfirmed}
                    onChange={(e) => setPrivacyConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-primary"
                  />
                  <span>
                    I understand this report and photo will be <strong>publicly visible</strong> on
                    NagarNudge and will <strong>not</strong> be sent automatically to a government
                    portal.
                  </span>
                </label>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <div className="flex items-center gap-2">
                    <Button type="button" variant="secondary" onClick={() => setStep(2)}>
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                      Back
                    </Button>
                    <Button type="button" variant="ghost" onClick={handleDiscardDraft}>
                      Discard
                    </Button>
                  </div>
                  <Button
                    type="button"
                    size="lg"
                    disabled={busy || !privacyConfirmed}
                    onClick={handleSubmitIssue}
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                    Submit report
                  </Button>
                </div>
              </Card>
            </>
          )}
        </div>
      )}
    </div>
  );
}
