import { NextResponse } from "next/server";

export type ErrorCode =
  | "BAD_REQUEST"
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "ALREADY_SUPPORTED"
  | "PAYLOAD_TOO_LARGE"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "UNPROCESSABLE_ENTITY"
  | "RATE_LIMITED"
  | "AI_UNAVAILABLE"
  | "SETUP_REQUIRED"
  | "INVALID_TRANSITION"
  | "DRAFT_EXPIRED"
  | "PROVIDER_ERROR"
  | "INTERNAL_ERROR";

export interface ErrorOptions {
  code: ErrorCode;
  message: string;
  status: number;
  fieldErrors?: Record<string, string[]>;
  retryable?: boolean;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly fieldErrors?: Record<string, string[]>;
  readonly retryable: boolean;

  constructor(options: ErrorOptions) {
    super(options.message);
    this.name = "AppError";
    this.code = options.code;
    this.status = options.status;
    this.fieldErrors = options.fieldErrors;
    this.retryable = options.retryable ?? false;
  }
}

export interface ApiSuccess<T> {
  data: T;
  requestId: string;
}

export interface ApiFailure {
  error: {
    code: ErrorCode;
    message: string;
    fieldErrors?: Record<string, string[]>;
    retryable?: boolean;
  };
  requestId: string;
}

export function createRequestId(): string {
  return crypto.randomUUID();
}

export function ok<T>(
  data: T,
  status = 200,
  requestId = createRequestId()
): NextResponse<ApiSuccess<T>> {
  return NextResponse.json(
    { data, requestId },
    {
      status,
      headers: {
        "x-request-id": requestId,
        "Cache-Control": "no-store",
      },
    }
  );
}

export function okCached<T>(
  data: T,
  cacheControl = "public, s-maxage=15, stale-while-revalidate=30",
  requestId = createRequestId()
): NextResponse<ApiSuccess<T>> {
  return NextResponse.json(
    { data, requestId },
    {
      status: 200,
      headers: {
        "x-request-id": requestId,
        "Cache-Control": cacheControl,
      },
    }
  );
}

export function fail(error: unknown, requestId = createRequestId()): NextResponse<ApiFailure> {
  if (error instanceof AppError) {
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
          ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}),
          retryable: error.retryable,
        },
        requestId,
      },
      {
        status: error.status,
        headers: {
          "x-request-id": requestId,
          "Cache-Control": "no-store",
        },
      }
    );
  }

  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred. Please try again.",
        retryable: true,
      },
      requestId,
    },
    {
      status: 500,
      headers: {
        "x-request-id": requestId,
        "Cache-Control": "no-store",
      },
    }
  );
}
