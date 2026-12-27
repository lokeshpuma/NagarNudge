import { NextResponse } from "next/server";
import { z } from "zod";
import {
  AUTHORITY_COOKIE_NAME,
  buildAuthorityCookieOptions,
  signAuthorityToken,
  verifyPasscodeConstantTime,
} from "@/lib/auth/authority";
import { assertSameOriginIfPresent, extractTrustedSourceKey } from "@/lib/auth/citizen";
import { getServerEnv } from "@/lib/env/server";
import { AppError, createRequestId, fail } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/rate-limit";
import { logEvent } from "@/lib/utils/logger";

export const dynamic = "force-dynamic";

const loginSchema = z.object({
  passcode: z.string().min(1).max(128),
});

export async function POST(req: Request) {
  const requestId = createRequestId();
  try {
    assertSameOriginIfPresent(req);
    const env = getServerEnv();
    if (!env.isAuthorityConfigured || !env.authorityPasscode) {
      throw new AppError({
        code: "SETUP_REQUIRED",
        status: 503,
        message:
          "AUTHORITY_PASSCODE (min 6 chars) and AUTH_COOKIE_SECRET (min 16 chars) must be configured.",
      });
    }

    const body: unknown = await req.json().catch(() => {
      throw new AppError({ code: "BAD_REQUEST", status: 400, message: "Invalid JSON body." });
    });

    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Enter the demo passcode.",
      });
    }

    const sourceKey = extractTrustedSourceKey(req);
    const valid = verifyPasscodeConstantTime(parsed.data.passcode, env.authorityPasscode);

    if (!valid) {
      await enforceRateLimit({
        keyHash: sourceKey,
        routeKey: "authority_login_fail",
        windowSeconds: 900,
        limit: 5,
        message: "Too many failed demo passcode attempts. Wait 15 minutes and try again.",
      });
      logEvent({
        requestId,
        route: "/api/v1/authority/login",
        operation: "login",
        actorType: "authority",
        outcome: "auth_error",
      });
      throw new AppError({
        code: "UNAUTHORIZED",
        status: 401,
        message: "Invalid authority demo passcode.",
      });
    }

    const { token, expiresAt } = await signAuthorityToken();
    const res = NextResponse.json(
      { data: { authenticated: true, role: "authority_demo", expiresAt }, requestId },
      { status: 200, headers: { "x-request-id": requestId, "Cache-Control": "no-store" } }
    );
    res.cookies.set(AUTHORITY_COOKIE_NAME, token, buildAuthorityCookieOptions());

    logEvent({
      requestId,
      route: "/api/v1/authority/login",
      operation: "login",
      actorType: "authority",
      outcome: "success",
    });

    return res;
  } catch (err) {
    return fail(err, requestId);
  }
}
