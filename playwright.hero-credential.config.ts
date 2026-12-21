import { defineConfig } from "@playwright/test";

/**
 * Local line-box check for the hero credential.
 * Uses installed Chrome. Does not start Next or touch a database.
 */
export default defineConfig({
  testDir: "./e2e/hero-credential",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  outputDir: "tmp/hero-credential/test-results",
  use: {
    channel: process.env.HERO_CREDENTIAL_BROWSER_CHANNEL || "chrome",
    viewport: { width: 390, height: 900 },
  },
});
