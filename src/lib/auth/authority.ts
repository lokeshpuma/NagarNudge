import "server-only";
import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { jwtVerify, SignJWT } from "jose";
import { getServerEnv } from "@/lib/env/server";
import { AppError } from "@/lib/errors";

export const AUTHORITY_COOKIE_NAME = "nn_authority_session";
const AUTHORITY_ISSUER = "nagarnudge";
const AUTHORITY_AUDIENCE = "nagarnudge-authority-demo";
const AUTHORITY_TTL_SECONDS = 60 * 60 * 4; // 4 hours

function getSecretBytes(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

export function verifyPasscodeConstantTime(supplied: string, expected: string): boolean {
  const a = Buffer.from(supplied, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) {
    // Compare against expected anyway to avoid early length leakage timing signal
    timingSafeEqual(b, b);
    return false;
  }
  return timingSafeEqual(a, b);
}

export async function signAuthorityToken(): Promise<{ token: string; expiresAt: number }> {
  const env = getServerEnv();
  if (!env.authCookieSecret || env.authCookieSecret.length < 16) {
    throw new AppError({
      code: "SETUP_REQUIRED",
      status: 503,
      message: "AUTHORITY_PASSCODE and AUTH_COOKIE_SECRET must be configured on the server.",
    });
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + AUTHORITY_TTL_SECONDS;
  const token = await new SignJWT({ role: "authority_demo" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(AUTHORITY_ISSUER)
    .setAudience(AUTHORITY_AUDIENCE)
    .setSubject("demo-operator")
    .setIssuedAt(nowSec)
    .setExpirationTime(expSec)
    .sign(getSecretBytes(env.authCookieSecret));

  return { token, expiresAt: expSec * 1000 };
}

export async function verifyAuthorityToken(token: string | undefined): Promise<boolean> {
  if (!token) return false;
  const env = getServerEnv();
  if (!env.authCookieSecret || env.authCookieSecret.length < 16) return false;

  try {
    const { payload } = await jwtVerify(token, getSecretBytes(env.authCookieSecret), {
      issuer: AUTHORITY_ISSUER,
      audience: AUTHORITY_AUDIENCE,
    });
    return payload.role === "authority_demo" && payload.sub === "demo-operator";
  } catch {
    return false;
  }
}

export async function isAuthorityAuthenticated(): Promise<boolean> {
  const cookieStore = await cookies();
  const token = cookieStore.get(AUTHORITY_COOKIE_NAME)?.value;
  return verifyAuthorityToken(token);
}

export async function requireAuthoritySession(): Promise<void> {
  const ok = await isAuthorityAuthenticated();
  if (!ok) {
    throw new AppError({
      code: "UNAUTHORIZED",
      status: 401,
      message: "Authority demo authentication is required.",
    });
  }
}

export function buildAuthorityCookieOptions(maxAgeSeconds = AUTHORITY_TTL_SECONDS) {
  const env = getServerEnv();
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: env.nodeEnv === "production" && env.appUrl.startsWith("https://"),
    path: "/",
    maxAge: maxAgeSeconds,
  };
}
