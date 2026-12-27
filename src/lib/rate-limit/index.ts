import "server-only";
import { getStore } from "@/lib/storage/store";
import { AppError } from "@/lib/errors";

export async function enforceRateLimit(params: {
  keyHash: string;
  routeKey: string;
  windowSeconds: number;
  limit: number;
  message?: string;
}): Promise<void> {
  const store = getStore();
  const allowed = await store.consumeRateLimit({
    keyHash: params.keyHash,
    routeKey: params.routeKey,
    windowSeconds: params.windowSeconds,
    limit: params.limit,
  });

  if (!allowed) {
    throw new AppError({
      code: "RATE_LIMITED",
      status: 429,
      message:
        params.message ??
        "Too many requests in a short window. Please wait a moment and try again.",
      retryable: true,
    });
  }
}
