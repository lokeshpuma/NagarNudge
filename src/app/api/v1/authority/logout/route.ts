import { NextResponse } from "next/server";
import { AUTHORITY_COOKIE_NAME, buildAuthorityCookieOptions } from "@/lib/auth/authority";
import { assertSameOriginIfPresent } from "@/lib/auth/citizen";
import { createRequestId, fail } from "@/lib/errors";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const requestId = createRequestId();
  try {
    assertSameOriginIfPresent(req);
    const res = NextResponse.json(
      { data: { authenticated: false }, requestId },
      { status: 200, headers: { "x-request-id": requestId, "Cache-Control": "no-store" } }
    );
    res.cookies.set(AUTHORITY_COOKIE_NAME, "", buildAuthorityCookieOptions(0));
    return res;
  } catch (err) {
    return fail(err, requestId);
  }
}
