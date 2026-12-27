import "server-only";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { getServerEnv } from "@/lib/env/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { AppError } from "@/lib/errors";

export const MEMORY_SESSION_COOKIE = "nn_test_uid";

export async function getOptionalCitizenUserId(): Promise<string | null> {
  const env = getServerEnv();
  if (env.dataAdapter === "memory") {
    const cookieStore = await cookies();
    const uid = cookieStore.get(MEMORY_SESSION_COOKIE)?.value;
    return uid && /^[0-9a-f-]{36}$/i.test(uid) ? uid : null;
  }

  const supabase = await getSupabaseServerClient();
  if (!supabase) return null;

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) return null;
  return user.id;
}

export async function requireCitizenUserId(): Promise<string> {
  const uid = await getOptionalCitizenUserId();
  if (!uid) {
    throw new AppError({
      code: "UNAUTHORIZED",
      status: 401,
      message: "An anonymous session is required before performing this action. Please retry.",
      retryable: true,
    });
  }
  return uid;
}

export function hashSourceIdentifier(rawSource: string): string {
  const env = getServerEnv();
  const salt = env.authCookieSecret ?? "nagarnudge-local-salt";
  return createHash("sha256").update(`${salt}:${rawSource}`).digest("hex").slice(0, 32);
}

export function extractTrustedSourceKey(req: Request): string {
  const forwarded = req.headers.get("x-vercel-forwarded-for") ?? req.headers.get("x-real-ip") ?? "";
  const candidate = forwarded.split(",")[0]?.trim() || "local";
  return hashSourceIdentifier(candidate);
}

export function assertSameOriginIfPresent(req: Request): void {
  const origin = req.headers.get("origin");
  if (!origin) return;
  const host = req.headers.get("host");
  try {
    const originUrl = new URL(origin);
    if (host && originUrl.host === host) return;
    const env = getServerEnv();
    const appOrigin = new URL(env.appUrl).origin;
    if (originUrl.origin === appOrigin) return;
  } catch {
    // fall through to throw
  }
  throw new AppError({
    code: "FORBIDDEN",
    status: 403,
    message: "Cross-origin state-changing request rejected.",
  });
}
