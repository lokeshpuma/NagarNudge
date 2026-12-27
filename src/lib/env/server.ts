import "server-only";
import { z } from "zod";

const booleanString = z
  .enum(["true", "false", "1", "0", ""])
  .optional()
  .transform((v) => v === "true" || v === "1");

const optionalPositiveInt = (fallback: number, max = 100000) =>
  z
    .string()
    .optional()
    .transform((v) => {
      if (!v || v.trim() === "") return fallback;
      const n = Number(v);
      return Number.isInteger(n) && n > 0 && n <= max ? n : fallback;
    });

const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional().or(z.literal("")),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().optional().or(z.literal("")),
  SUPABASE_SECRET_KEY: z.string().optional().or(z.literal("")),
  GEMINI_API_KEY: z.string().optional().or(z.literal("")),
  GEMINI_MODEL: z.string().min(1).default("gemini-3.5-flash-lite"),
  GEMINI_FALLBACK_MODEL: z.string().optional().or(z.literal("")),
  AUTHORITY_PASSCODE: z.string().optional().or(z.literal("")),
  AUTH_COOKIE_SECRET: z.string().optional().or(z.literal("")),
  CRON_SECRET: z.string().optional().or(z.literal("")),
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_DEFAULT_CITY: z.string().min(1).max(64).default("bengaluru-demo"),
  DEMO_MODE: z
    .enum(["true", "false", "1", "0", ""])
    .optional()
    .transform((v) => (v === undefined || v === "" ? true : v === "true" || v === "1")),
  AI_USER_HOURLY_CAP: optionalPositiveInt(5, 1000),
  AI_DAILY_CAP: optionalPositiveInt(100, 100000),
  MAX_AGENT_ISSUES_PER_TICK: optionalPositiveInt(10, 50),
  AGENT_LOCK_TTL_SECONDS: optionalPositiveInt(120, 3600),
  GEMINI_TIMEOUT_MS: optionalPositiveInt(12000, 60000),
  DATA_ADAPTER: z.enum(["", "supabase", "memory"]).optional().default(""),
  ALLOW_DEMO_RESET: booleanString,
  ALLOW_IN_MEMORY_ADAPTER: booleanString,
});

export interface ServerEnv {
  nodeEnv: "development" | "test" | "production";
  supabaseUrl: string | null;
  supabasePublishableKey: string | null;
  supabaseSecretKey: string | null;
  geminiApiKey: string | null;
  geminiModel: string;
  geminiFallbackModel: string | null;
  authorityPasscode: string | null;
  authCookieSecret: string | null;
  cronSecret: string | null;
  appUrl: string;
  defaultCity: string;
  demoMode: boolean;
  aiUserHourlyCap: number;
  aiDailyCap: number;
  maxAgentIssuesPerTick: number;
  agentLockTtlSeconds: number;
  geminiTimeoutMs: number;
  dataAdapter: "supabase" | "memory";
  allowDemoReset: boolean;
  isSupabaseReadConfigured: boolean;
  isSupabaseWriteConfigured: boolean;
  isGeminiConfigured: boolean;
  isAuthorityConfigured: boolean;
  isCronConfigured: boolean;
}

export function parseServerEnv(raw: Record<string, string | undefined>): ServerEnv {
  const parsed = serverEnvSchema.safeParse(raw);
  if (!parsed.success) {
    const errors = Object.entries(parsed.error.flatten().fieldErrors)
      .map(([k, v]) => `${k}: ${(v ?? []).join(", ")}`)
      .join("; ");
    throw new Error(`Invalid server environment configuration (${errors})`);
  }

  const d = parsed.data;
  const supabaseUrl = d.NEXT_PUBLIC_SUPABASE_URL || null;
  const supabasePublishableKey = d.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || null;
  const supabaseSecretKey = d.SUPABASE_SECRET_KEY || null;
  const geminiApiKey = d.GEMINI_API_KEY || null;
  const authorityPasscode = d.AUTHORITY_PASSCODE || null;
  const authCookieSecret = d.AUTH_COOKIE_SECRET || null;
  const cronSecret = d.CRON_SECRET || null;

  const isMemoryAllowed =
    d.DATA_ADAPTER === "memory" && (d.NODE_ENV !== "production" || d.ALLOW_IN_MEMORY_ADAPTER);

  if (d.DATA_ADAPTER === "memory" && !isMemoryAllowed) {
    throw new Error(
      "DATA_ADAPTER=memory is disabled in production unless ALLOW_IN_MEMORY_ADAPTER=true is explicitly set for isolated E2E testing."
    );
  }

  const dataAdapter: "supabase" | "memory" = isMemoryAllowed ? "memory" : "supabase";

  return {
    nodeEnv: d.NODE_ENV,
    supabaseUrl,
    supabasePublishableKey,
    supabaseSecretKey,
    geminiApiKey,
    geminiModel: d.GEMINI_MODEL,
    geminiFallbackModel: d.GEMINI_FALLBACK_MODEL || null,
    authorityPasscode,
    authCookieSecret,
    cronSecret,
    appUrl: d.NEXT_PUBLIC_APP_URL,
    defaultCity: d.NEXT_PUBLIC_DEFAULT_CITY,
    demoMode: d.DEMO_MODE,
    aiUserHourlyCap: d.AI_USER_HOURLY_CAP,
    aiDailyCap: d.AI_DAILY_CAP,
    maxAgentIssuesPerTick: d.MAX_AGENT_ISSUES_PER_TICK,
    agentLockTtlSeconds: d.AGENT_LOCK_TTL_SECONDS,
    geminiTimeoutMs: d.GEMINI_TIMEOUT_MS,
    dataAdapter,
    allowDemoReset: d.ALLOW_DEMO_RESET,
    isSupabaseReadConfigured: Boolean(supabaseUrl && supabasePublishableKey),
    isSupabaseWriteConfigured: Boolean(supabaseUrl && supabasePublishableKey && supabaseSecretKey),
    isGeminiConfigured: Boolean(geminiApiKey),
    isAuthorityConfigured: Boolean(
      authorityPasscode &&
      authorityPasscode.length >= 6 &&
      authCookieSecret &&
      authCookieSecret.length >= 16
    ),
    isCronConfigured: Boolean(cronSecret && cronSecret.length >= 16),
  };
}

let cachedServerEnv: ServerEnv | null = null;

export function getServerEnv(): ServerEnv {
  if (cachedServerEnv && process.env.NODE_ENV === "production") {
    return cachedServerEnv;
  }
  const env = parseServerEnv(process.env);
  if (process.env.NODE_ENV === "production") {
    cachedServerEnv = env;
  }
  return env;
}

export function resetServerEnvCache(): void {
  cachedServerEnv = null;
}
