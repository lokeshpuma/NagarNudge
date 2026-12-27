import "server-only";
import { GoogleGenAI, type Schema } from "@google/genai";
import { z } from "zod";
import {
  complaintTranslationSchema,
  fixVerificationSchema,
  followUpRecommendationSchema,
  photoAnalysisSchema,
  type FixVerification,
  type FollowUpRecommendation,
  type IssueCategory,
  type PhotoAnalysis,
} from "@/lib/domain/types";
import { getServerEnv } from "@/lib/env/server";
import { AppError } from "@/lib/errors";
import {
  buildAnalyzePhotoPrompt,
  buildFollowUpPrompt,
  buildTranslatePrompt,
  buildVerifyFixPrompt,
  COMMON_SYSTEM_GUARDRAILS,
} from "@/lib/gemini/prompts";
import {
  fixVerificationResponseSchema,
  followUpResponseSchema,
  photoAnalysisResponseSchema,
  translationResponseSchema,
} from "@/lib/gemini/schemas";
import { logEvent } from "@/lib/utils/logger";

export interface GeminiProvider {
  isAvailable(): boolean;
  getModelName(): string;
  analyzePhoto(input: {
    imageBytes: Uint8Array;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
    userNote?: string;
    requestId: string;
  }): Promise<PhotoAnalysis>;
  translateComplaintToKannada(input: {
    complaintEn: string;
    requestId: string;
  }): Promise<string | null>;
  recommendFollowUp(input: {
    context: {
      publicCode: string;
      status: string;
      severity: string;
      departmentName: string;
      supportCount: number;
      escalationLevel: number;
      overdueHours: number;
      recentEvents: Array<{
        actorType: string;
        eventType: string;
        message: string;
        createdAt: string;
      }>;
    };
    requestId: string;
  }): Promise<FollowUpRecommendation>;
  verifyFix(input: {
    beforeImage: Uint8Array;
    beforeMimeType: "image/jpeg" | "image/png" | "image/webp";
    afterImage: Uint8Array;
    afterMimeType: "image/jpeg" | "image/png" | "image/webp";
    category: IssueCategory;
    originalDescription: string;
    requestId: string;
  }): Promise<FixVerification>;
}

function bytesToBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  if (msg.includes("429") || msg.includes("quota") || msg.includes("resource_exhausted")) {
    return false;
  }
  return (
    msg.includes("timeout") ||
    msg.includes("aborted") ||
    msg.includes("503") ||
    msg.includes("502") ||
    msg.includes("500") ||
    msg.includes("unavailable") ||
    msg.includes("econnreset")
  );
}

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return msg.includes("429") || msg.includes("quota") || msg.includes("resource_exhausted");
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export class LiveGeminiProvider implements GeminiProvider {
  private readonly client: GoogleGenAI | null;
  private readonly model: string;
  private readonly timeoutMs: number;

  constructor(params: { apiKey: string | null; model: string; timeoutMs: number }) {
    this.client = params.apiKey ? new GoogleGenAI({ apiKey: params.apiKey }) : null;
    this.model = params.model;
    this.timeoutMs = params.timeoutMs;
  }

  isAvailable(): boolean {
    return this.client !== null;
  }

  getModelName(): string {
    return this.model;
  }

  private async runStructured<T>(params: {
    operation: string;
    requestId: string;
    contents: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>;
    responseSchema: Schema;
    zodSchema: z.ZodType<T>;
  }): Promise<T> {
    if (!this.client) {
      throw new AppError({
        code: "AI_UNAVAILABLE",
        status: 503,
        message: "Gemini API key is not configured. Continue with manual entry.",
        retryable: false,
      });
    }

    const start = Date.now();
    let lastError: unknown;

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);

        try {
          const response = await this.client.models.generateContent({
            model: this.model,
            contents: params.contents,
            config: {
              systemInstruction: COMMON_SYSTEM_GUARDRAILS,
              responseMimeType: "application/json",
              responseSchema: params.responseSchema,
              abortSignal: controller.signal,
            },
          });

          const rawText = response.text?.trim();
          if (!rawText) {
            throw new Error("Empty model response");
          }

          const json: unknown = JSON.parse(rawText);
          const parsed = params.zodSchema.safeParse(json);
          if (!parsed.success) {
            throw new Error(
              `Schema validation failed: ${parsed.error.issues[0]?.message ?? "invalid"}`
            );
          }

          logEvent({
            requestId: params.requestId,
            route: "gemini",
            operation: params.operation,
            actorType: "system",
            outcome: "success",
            latencyMs: Date.now() - start,
            model: this.model,
          });

          return parsed.data;
        } finally {
          clearTimeout(timer);
        }
      } catch (err) {
        lastError = err;
        if (isQuotaError(err)) {
          logEvent({
            requestId: params.requestId,
            route: "gemini",
            operation: params.operation,
            actorType: "system",
            outcome: "rate_limited",
            latencyMs: Date.now() - start,
            model: this.model,
            code: "GEMINI_QUOTA_EXHAUSTED",
          });
          throw new AppError({
            code: "AI_UNAVAILABLE",
            status: 503,
            message:
              "Gemini free-tier quota is temporarily exhausted. Please complete the form manually.",
            retryable: true,
          });
        }

        if (attempt < 2 && isTransientError(err)) {
          const backoff = 300 * Math.pow(2, attempt) + Math.floor(Math.random() * 150);
          await sleep(backoff);
          continue;
        }
        break;
      }
    }

    logEvent({
      requestId: params.requestId,
      route: "gemini",
      operation: params.operation,
      actorType: "system",
      outcome: "provider_error",
      latencyMs: Date.now() - start,
      model: this.model,
      code: lastError instanceof Error ? lastError.name : "UNKNOWN",
    });

    throw new AppError({
      code: "AI_UNAVAILABLE",
      status: 503,
      message: "AI analysis could not be completed right now. Please continue with manual entry.",
      retryable: true,
    });
  }

  async analyzePhoto(input: {
    imageBytes: Uint8Array;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
    userNote?: string;
    requestId: string;
  }): Promise<PhotoAnalysis> {
    const result = await this.runStructured({
      operation: "analyze_photo",
      requestId: input.requestId,
      contents: [
        {
          inlineData: {
            mimeType: input.mimeType,
            data: bytesToBase64(input.imageBytes),
          },
        },
        { text: buildAnalyzePhotoPrompt(input.userNote) },
      ],
      responseSchema: photoAnalysisResponseSchema,
      zodSchema: photoAnalysisSchema,
    });

    return {
      ...result,
      needsHumanReview: result.needsHumanReview || result.confidence < 0.6,
    };
  }

  async translateComplaintToKannada(input: {
    complaintEn: string;
    requestId: string;
  }): Promise<string | null> {
    try {
      const result = await this.runStructured({
        operation: "translate_kn",
        requestId: input.requestId,
        contents: [{ text: buildTranslatePrompt(input.complaintEn) }],
        responseSchema: translationResponseSchema,
        zodSchema: complaintTranslationSchema,
      });
      return result.complaintKn;
    } catch {
      return null;
    }
  }

  async recommendFollowUp(input: {
    context: {
      publicCode: string;
      status: string;
      severity: string;
      departmentName: string;
      supportCount: number;
      escalationLevel: number;
      overdueHours: number;
      recentEvents: Array<{
        actorType: string;
        eventType: string;
        message: string;
        createdAt: string;
      }>;
    };
    requestId: string;
  }): Promise<FollowUpRecommendation> {
    return this.runStructured({
      operation: "plan_follow_up",
      requestId: input.requestId,
      contents: [{ text: buildFollowUpPrompt(input.context) }],
      responseSchema: followUpResponseSchema,
      zodSchema: followUpRecommendationSchema,
    });
  }

  async verifyFix(input: {
    beforeImage: Uint8Array;
    beforeMimeType: "image/jpeg" | "image/png" | "image/webp";
    afterImage: Uint8Array;
    afterMimeType: "image/jpeg" | "image/png" | "image/webp";
    category: IssueCategory;
    originalDescription: string;
    requestId: string;
  }): Promise<FixVerification> {
    return this.runStructured({
      operation: "verify_fix",
      requestId: input.requestId,
      contents: [
        {
          inlineData: {
            mimeType: input.beforeMimeType,
            data: bytesToBase64(input.beforeImage),
          },
        },
        {
          inlineData: {
            mimeType: input.afterMimeType,
            data: bytesToBase64(input.afterImage),
          },
        },
        {
          text: buildVerifyFixPrompt({
            category: input.category,
            originalDescription: input.originalDescription,
          }),
        },
      ],
      responseSchema: fixVerificationResponseSchema,
      zodSchema: fixVerificationSchema,
    });
  }
}

export function getGeminiProvider(): GeminiProvider {
  const env = getServerEnv();
  return new LiveGeminiProvider({
    apiKey: env.geminiApiKey,
    model: env.geminiModel,
    timeoutMs: env.geminiTimeoutMs,
  });
}
