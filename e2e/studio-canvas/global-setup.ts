import { chromium, type FullConfig } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

/**
 * Signs in ONCE and saves the session so specs do not hammer the login
 * endpoint (the app rate-limits logins to 10 per 15 minutes per IP).
 * Runs only when the operator-provided environment is present.
 */
export const STUDIO_CANVAS_STORAGE_STATE = path.resolve(
  "tmp/studio-canvas/auth-state.json",
);

/** Optional second sign-in (DEVELOPER) used to assert developer behaviour. */
export const STUDIO_CANVAS_DEV_STORAGE_STATE = path.resolve(
  "tmp/studio-canvas/auth-state-developer.json",
);

export default async function globalSetup(config: FullConfig) {
  if (
    process.env.STUDIO_CANVAS_E2E !== "1" ||
    !process.env.STUDIO_CANVAS_EMAIL ||
    !process.env.STUDIO_CANVAS_PASSWORD
  ) {
    return;
  }
  const baseURL =
    config.projects[0]?.use.baseURL ??
    process.env.STUDIO_CANVAS_BASE_URL ??
    "http://127.0.0.1:3000";
  const browser = await chromium.launch({
    channel: process.env.STUDIO_CANVAS_BROWSER_CHANNEL || undefined,
  });
  const page = await browser.newPage({ baseURL });
  await page.goto("/login");
  await page.getByLabel("Email").fill(process.env.STUDIO_CANVAS_EMAIL);
  await page.locator("#password").fill(process.env.STUDIO_CANVAS_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/admin/, { timeout: 30_000 });
  fs.mkdirSync(path.dirname(STUDIO_CANVAS_STORAGE_STATE), { recursive: true });
  await page.context().storageState({ path: STUDIO_CANVAS_STORAGE_STATE });
  await page.close();

  if (process.env.STUDIO_CANVAS_DEV_EMAIL && process.env.STUDIO_CANVAS_DEV_PASSWORD) {
    const devPage = await browser.newPage({ baseURL });
    await devPage.goto("/login");
    await devPage.getByLabel("Email").fill(process.env.STUDIO_CANVAS_DEV_EMAIL);
    await devPage.locator("#password").fill(process.env.STUDIO_CANVAS_DEV_PASSWORD);
    await devPage.getByRole("button", { name: "Sign in" }).click();
    await devPage.waitForURL(/\/admin/, { timeout: 30_000 });
    await devPage.context().storageState({ path: STUDIO_CANVAS_DEV_STORAGE_STATE });
  }
  await browser.close();
}
