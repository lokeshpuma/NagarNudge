import { expect, test } from "@playwright/test";

const TEST_PASSCODE = "e2e-demo-pass-2026";
const TEST_CRON_SECRET = "e2e-cron-secret-at-least-32-chars-long";

// 1x1 valid JPEG bytes for upload testing
const VALID_JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
  0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
]);

test.describe("NagarNudge core E2E & responsive checks", () => {
  test("home loads public seeded issues with no horizontal overflow at 360px, 768px, 1280px", async ({
    page,
  }) => {
    for (const width of [360, 768, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/");
      await expect(page.getByText("Report it. Track it. Make sure it gets fixed.")).toBeVisible();
      await expect(page.getByText("NN-000101").first()).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
      );
      expect(overflow, `Horizontal overflow detected at ${width}px`).toBe(false);
    }
  });

  test("complete API + UI lifecycle: report -> support -> authority -> agent escalation -> verify", async ({
    page,
    request,
  }) => {
    // 1. Health check reports memory adapter and never leaks secrets
    const healthRes = await request.get("/api/v1/health");
    expect(healthRes.ok()).toBe(true);
    const healthJson = await healthRes.json();
    expect(healthJson.data.status).toBe("ok");
    expect(JSON.stringify(healthJson)).not.toContain(TEST_PASSCODE);
    expect(JSON.stringify(healthJson)).not.toContain(TEST_CRON_SECRET);

    // 2. Unauthorized authority access and cron access are rejected
    expect((await request.get("/api/v1/authority/issues")).status()).toBe(401);
    expect((await request.post("/api/v1/agent/tick")).status()).toBe(401);

    // 3. Create anonymous session, draft, upload, analyze (manual fallback), file report
    const ctx = page.context();
    const sessRes = await ctx.request.post("http://127.0.0.1:3100/api/v1/session");
    expect(sessRes.ok()).toBe(true);

    const draftRes = await ctx.request.post("http://127.0.0.1:3100/api/v1/report-drafts", {
      data: {
        lat: 12.9716,
        lng: 77.5946,
        addressLabel: "E2E Test Crossing",
        userNote: "Broken curb and pothole",
        locale: "en",
      },
    });
    expect(draftRes.status()).toBe(201);
    const draftJson = await draftRes.json();
    const draftId = draftJson.data.id as string;

    const upRes = await ctx.request.post(
      `http://127.0.0.1:3100/api/v1/report-drafts/${draftId}/upload`,
      {
        multipart: {
          file: { name: "test.jpg", mimeType: "image/jpeg", buffer: VALID_JPEG },
          width: "640",
          height: "480",
        },
      }
    );
    expect(upRes.ok()).toBe(true);
    const upJson = await upRes.json();

    const analyzeRes = await ctx.request.post(
      `http://127.0.0.1:3100/api/v1/report-drafts/${draftId}/analyze`,
      {
        data: {
          imagePath: upJson.data.imagePath,
          imageChecksum: upJson.data.imageChecksum,
          locale: "en",
          manualCategory: "pothole",
          manualSeverity: "high",
        },
      }
    );
    expect(analyzeRes.ok()).toBe(true);
    const analyzeJson = await analyzeRes.json();
    expect(analyzeJson.data.analysisStatus).toBe("manual_required");
    expect(analyzeJson.data.department.departmentName).toContain("Roads & Footpaths");

    const fileRes = await ctx.request.post("http://127.0.0.1:3100/api/v1/issues", {
      data: {
        draftId,
        submissionId: crypto.randomUUID(),
        category: "pothole",
        severity: "high",
        title: "E2E pothole near crossing",
        description: "Wide pothole created during end-to-end automated verification test.",
        complaintLanguage: "en",
        complaintEn: analyzeJson.data.complaintEn,
        privacyConfirmed: true,
        blurConfirmed: false,
      },
    });
    expect(fileRes.status()).toBe(201);
    const filed = (await fileRes.json()).data;

    // 4. Open issue detail page in browser and verify timeline + honest copy
    await page.goto(filed.detailUrl);
    await expect(page.getByText(filed.publicCode, { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "E2E pothole near crossing" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Public timeline" })).toBeVisible();

    // Verify theme toggle switches class on <html>
    await page.getByRole("button", { name: "Dark theme" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.getByRole("button", { name: "Light theme" }).click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);

    // 5. Login to Authority Console in browser
    await page.goto("/authority");
    await expect(
      page.getByText("DEMO — no government portal connected", { exact: true })
    ).toBeVisible();
    await page.getByLabel("Demo passcode").fill(TEST_PASSCODE);
    await page.getByRole("button", { name: "Sign in to Demo Console" }).click();
    await expect(page.getByRole("button", { name: "Run agent now" })).toBeVisible();

    // 6. Trigger follow-up agent manually and verify summary renders
    await page.getByRole("button", { name: "Run agent now" }).click();
    await expect(page.getByText(/Last agent run/)).toBeVisible();

    // 7. Verify cron endpoint rejects bad secret and succeeds with valid secret
    const badCron = await request.post("/api/v1/agent/tick", {
      headers: { Authorization: "Bearer wrong-secret-value" },
    });
    expect(badCron.status()).toBe(401);

    const goodCron = await request.post("/api/v1/agent/tick", {
      headers: { Authorization: `Bearer ${TEST_CRON_SECRET}` },
    });
    expect(goodCron.ok()).toBe(true);

    // 8. Check Impact and How it works pages render real data & honest disclaimers
    await page.goto("/impact");
    await expect(page.getByText("Impact dashboard")).toBeVisible();
    await expect(page.getByText("Total filed")).toBeVisible();

    await page.goto("/how-it-works");
    await expect(page.getByText("How NagarNudge works")).toBeVisible();
    await expect(page.getByText("Honest boundaries & limitations")).toBeVisible();

    // 9. Verify citizen confirm fix reaches verified on seeded resolved_claimed NN-000106
    await page.goto("/issues/NN-000106");
    await page.getByRole("button", { name: /Confirm fixed/i }).click();
    await expect(page.getByText("Thank you — issue marked Verified.")).toBeVisible();
  });
});
