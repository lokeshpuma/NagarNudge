import "server-only";
import { verifyPasscodeConstantTime } from "@/lib/auth/authority";
import { getServerEnv } from "@/lib/env/server";
import { AppError } from "@/lib/errors";

export function requireCronSecret(req: Request): void {
  const env = getServerEnv();
  if (!env.cronSecret || env.cronSecret.length < 16) {
    throw new AppError({
      code: "SETUP_REQUIRED",
      status: 503,
      message: "CRON_SECRET is not configured on the server.",
    });
  }

  const header = req.headers.get("authorization") ?? "";
  const expectedPrefix = "Bearer ";
  if (!header.startsWith(expectedPrefix)) {
    throw new AppError({
      code: "UNAUTHORIZED",
      status: 401,
      message: "Missing or invalid cron authorization header.",
    });
  }

  const supplied = header.slice(expectedPrefix.length).trim();
  if (!supplied || !verifyPasscodeConstantTime(supplied, env.cronSecret)) {
    throw new AppError({
      code: "UNAUTHORIZED",
      status: 401,
      message: "Missing or invalid cron authorization header.",
    });
  }
}
