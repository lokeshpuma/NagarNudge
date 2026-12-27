import { defineConfig, devices } from "@playwright/test";

const TEST_PASSCODE = "e2e-demo-pass-2026";
const TEST_COOKIE_SECRET = "e2e-cookie-secret-at-least-32-chars-long";
const TEST_CRON_SECRET = "e2e-cron-secret-at-least-32-chars-long";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "npm run start -- -p 3100 -H 127.0.0.1",
    url: "http://127.0.0.1:3100/api/v1/health",
    reuseExistingServer: false,
    timeout: 60000,
    env: {
      NODE_ENV: "production",
      DATA_ADAPTER: "memory",
      ALLOW_IN_MEMORY_ADAPTER: "true",
      DEMO_MODE: "true",
      ALLOW_DEMO_RESET: "true",
      AUTHORITY_PASSCODE: TEST_PASSCODE,
      AUTH_COOKIE_SECRET: TEST_COOKIE_SECRET,
      CRON_SECRET: TEST_CRON_SECRET,
      NEXT_PUBLIC_APP_URL: "http://127.0.0.1:3100",
    },
  },
});
