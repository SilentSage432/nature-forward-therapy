import { defineConfig, devices } from "@playwright/test";

/**
 * NFT-STUDIO-009-H5 — authenticated canvas workspace browser tests.
 *
 * NOT part of the default test scripts and SELF-SKIPPING. These specs need an
 * operator-provided environment that this tranche did not create:
 *
 *   STUDIO_CANVAS_E2E=1
 *   STUDIO_CANVAS_BASE_URL   a running server started with
 *                            HOMEPAGE_STUDIO_PRIVATE_PREVIEW=1 against a
 *                            DISPOSABLE database
 *   STUDIO_CANVAS_EMAIL / STUDIO_CANVAS_PASSWORD   an EDITOR/DEVELOPER account
 *   STUDIO_CANVAS_BROWSER_CHANNEL=chrome   (optional, use installed Chrome)
 *   STUDIO_CANVAS_ROLE=EDITOR|DEVELOPER   (H5.2) role of STUDIO_CANVAS_EMAIL; the
 *                            Editor-role specs only run when this is EDITOR
 *   STUDIO_CANVAS_DEV_EMAIL / STUDIO_CANVAS_DEV_PASSWORD   (H5.2, optional) a
 *                            DEVELOPER account for the developer-unchanged specs
 *   STUDIO_CANVAS_H0_APPLIED=1   (optional) H0 SQL applied to that disposable
 *                            DB; enables the persistence/conflict specs
 *
 * Never point this at production. The specs create a PRIVATE draft only and
 * never publish; they do not touch public CMS content.
 */

const baseURL = process.env.STUDIO_CANVAS_BASE_URL || "http://127.0.0.1:3000";

export default defineConfig({
  testDir: "./e2e/studio-canvas",
  globalSetup: "./e2e/studio-canvas/global-setup.ts",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  outputDir: "tmp/studio-canvas/test-results",
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    ...devices["Desktop Chrome"],
    // Optional: e.g. STUDIO_CANVAS_BROWSER_CHANNEL=chrome to use installed Chrome.
    channel: process.env.STUDIO_CANVAS_BROWSER_CHANNEL || undefined,
    viewport: { width: 1440, height: 900 },
  },
});
