import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import {
  assertSameOriginIfPresent,
  getOptionalCitizenUserId,
  MEMORY_SESSION_COOKIE,
} from "@/lib/auth/citizen";
import { getServerEnv } from "@/lib/env/server";
import { createRequestId, fail, ok } from "@/lib/errors";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const requestId = createRequestId();
  try {
    assertSameOriginIfPresent(req);
    const env = getServerEnv();

    if (env.dataAdapter === "memory") {
      const existing = await getOptionalCitizenUserId();
      const uid = existing ?? randomUUID();
      const res = NextResponse.json(
        { data: { authenticated: true, anonymous: true, mode: "memory" }, requestId },
        { status: 200, headers: { "x-request-id": requestId, "Cache-Control": "no-store" } }
      );
      res.cookies.set(MEMORY_SESSION_COOKIE, uid, {
        httpOnly: true,
        sameSite: "lax",
        secure: false,
        path: "/",
        maxAge: 60 * 60 * 24 * 30,
      });
      return res;
    }

    const uid = await getOptionalCitizenUserId();
    return ok({ authenticated: Boolean(uid), anonymous: true, mode: "supabase" }, 200, requestId);
  } catch (err) {
    return fail(err, requestId);
  }
}
