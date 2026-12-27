import type { Metadata, Viewport } from "next";
import { ThemeProvider } from "@/components/layout/theme-provider";
import { SiteHeader } from "@/components/layout/site-header";
import { DemoBanner } from "@/components/layout/demo-banner";
import { getServerEnv } from "@/lib/env/server";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "NagarNudge — Civic Issue Follow-Up Agent",
  description:
    "Report a civic problem once. Track routing, public timelines, overdue follow-up escalations, and evidence-based repair verification.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F5F7F6" },
    { media: "(prefers-color-scheme: dark)", color: "#101820" },
  ],
};

export const dynamic = "force-dynamic";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const env = getServerEnv();
  const setupRequired = env.dataAdapter === "supabase" && !env.isSupabaseWriteConfigured;

  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen flex flex-col bg-bg text-fg">
        <ThemeProvider>
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-fg"
          >
            Skip to main content
          </a>
          <DemoBanner
            demoMode={env.demoMode}
            adapter={env.dataAdapter}
            setupRequired={setupRequired}
            geminiConfigured={env.isGeminiConfigured}
          />
          <SiteHeader />
          <main id="main-content" className="flex-1 w-full">
            {children}
          </main>
          <footer className="border-t border-border bg-surface py-5 text-xs text-muted">
            <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 sm:flex-row sm:items-center sm:justify-between">
              <p>
                <strong>NagarNudge</strong> — Demo civic follow-up agent (Bengaluru demo city). Not
                connected to or endorsed by BBMP or any government portal.
              </p>
              <p>For immediate emergencies, contact local emergency services directly.</p>
            </div>
          </footer>
        </ThemeProvider>
      </body>
    </html>
  );
}
