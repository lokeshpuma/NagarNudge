import { z } from "zod";

const clientEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional().or(z.literal("")),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1).optional().or(z.literal("")),
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_DEFAULT_CITY: z.string().min(1).max(64).default("bengaluru-demo"),
});

export interface ClientEnv {
  supabaseUrl: string | null;
  supabasePublishableKey: string | null;
  appUrl: string;
  defaultCity: string;
  isSupabaseConfigured: boolean;
}

let cachedClientEnv: ClientEnv | null = null;

export function getClientEnv(): ClientEnv {
  if (cachedClientEnv) return cachedClientEnv;

  const parsed = clientEnvSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
    NEXT_PUBLIC_DEFAULT_CITY: process.env.NEXT_PUBLIC_DEFAULT_CITY ?? "bengaluru-demo",
  });

  if (!parsed.success) {
    throw new Error(
      `Invalid public environment configuration: ${JSON.stringify(parsed.error.flatten().fieldErrors)}`
    );
  }

  const supabaseUrl = parsed.data.NEXT_PUBLIC_SUPABASE_URL || null;
  const supabasePublishableKey = parsed.data.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || null;

  cachedClientEnv = {
    supabaseUrl,
    supabasePublishableKey,
    appUrl: parsed.data.NEXT_PUBLIC_APP_URL,
    defaultCity: parsed.data.NEXT_PUBLIC_DEFAULT_CITY,
    isSupabaseConfigured: Boolean(supabaseUrl && supabasePublishableKey),
  };

  return cachedClientEnv;
}

export const OPENFREEMAP_STYLES = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
} as const;

export const BENGALURU_DEMO_CENTER = {
  lat: 12.9716,
  lng: 77.5946,
  zoom: 12,
} as const;
