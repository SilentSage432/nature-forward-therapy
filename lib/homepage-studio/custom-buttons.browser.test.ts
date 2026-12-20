/**
 * NFT-STUDIO-009-H5.6-K browser acceptance.
 *
 * Skipped unless STUDIO_CANVAS_BROWSER=1 and the disposable database URL is set.
 * The temporary editor password exists only in this process and the previous
 * hash is restored. Profile URLs and the homepage draft are restored too.
 */

import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { hash } from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import {
  H53_DISPOSABLE_DATABASE_NAME,
  assertH53ProcessDatabaseEnvironment,
} from "@/lib/homepage-studio/test-db-guard";
import { HOMEPAGE_STUDIO_STATE_KEY } from "@/lib/homepage-studio/types";
import { fingerprintDatabaseUrl } from "@/lib/site-design/test-db-guard";

const rawUrl = process.env.HOMEPAGE_STUDIO_TEST_DATABASE_URL?.trim() || "";
const baseUrl = process.env.STUDIO_CANVAS_BASE_URL?.trim() || "";
const enabled =
  process.env.STUDIO_CANVAS_BROWSER === "1" &&
  Boolean(baseUrl) &&
  (() => {
    try {
      return fingerprintDatabaseUrl(rawUrl).database === H53_DISPOSABLE_DATABASE_NAME;
    } catch {
      return false;
    }
  })();

if (enabled) {
  process.env.DATABASE_URL = rawUrl;
  process.env.DIRECT_URL = rawUrl;
  assertH53ProcessDatabaseEnvironment(process.env);
}

const EDITOR_EMAIL = "h53-editor@example.test";
const HEADWAY = "https://headway.example.test/nicole";
const PSYCHOLOGY_TODAY = "https://psychologytoday.example.test/nicole";

describe("H5.6-K custom buttons in the browser", { skip: !enabled }, () => {
  let probe: PrismaClient;
  let originalProfile: { id: string; headwayUrl: string; psychologyTodayUrl: string };
  let originalHash = "";
  let originalDraft: unknown = null;
  let hadDraft = false;
    const password = randomBytes(18).toString("base64url");
    const shots = path.join(process.cwd(), "tmp", "nft-studio-009-h56-k");
    mkdirSync(shots, { recursive: true });

  before(async () => {
    probe = new PrismaClient({ datasourceUrl: rawUrl });
    const { ensureHomepageStudioWorkspace } = await import("@/lib/homepage-studio/service");
    originalProfile = await probe.practitionerProfile.findFirstOrThrow({
      orderBy: { createdAt: "asc" },
      select: { id: true, headwayUrl: true, psychologyTodayUrl: true },
    });
    const editor = await probe.user.findUniqueOrThrow({
      where: { email: EDITOR_EMAIL },
      select: { passwordHash: true },
    });
    originalHash = editor.passwordHash;
    const draft = await probe.homepageStudioState.findUnique({
      where: { key: HOMEPAGE_STUDIO_STATE_KEY },
    });
    hadDraft = Boolean(draft);
    originalDraft = draft?.draftJson ?? null;
    await probe.practitionerProfile.update({
      where: { id: originalProfile.id },
      data: { headwayUrl: HEADWAY, psychologyTodayUrl: PSYCHOLOGY_TODAY },
    });
    await probe.homepageStudioState.deleteMany();
    const ensured = await ensureHomepageStudioWorkspace({
      id: "h53-editor",
      email: EDITOR_EMAIL,
    });
    assert.equal(ensured.ok, true, ensured.ok ? "" : ensured.message);
    await probe.user.update({
      where: { email: EDITOR_EMAIL },
      data: { passwordHash: await hash(password, 12), mustChangePassword: false, role: "EDITOR" },
    });
  });

  after(async () => {
    if (!probe) return;
    await probe.practitionerProfile.update({
      where: { id: originalProfile.id },
      data: {
        headwayUrl: originalProfile.headwayUrl,
        psychologyTodayUrl: originalProfile.psychologyTodayUrl,
      },
    });
    await probe.user.update({
      where: { email: EDITOR_EMAIL },
      data: { passwordHash: originalHash, mustChangePassword: false, role: "EDITOR" },
    });
    if (hadDraft) {
      await probe.homepageStudioState.update({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
        data: { draftJson: originalDraft as never },
      });
    } else {
      await probe.homepageStudioState.deleteMany();
    }
    await probe.$disconnect();
  });

  it("reviews, cancels, upgrades, saves, and keeps version 2 links", async () => {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    try {
      await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
      await page.locator("#email").fill(EDITOR_EMAIL);
      await page.locator("#password").fill(password);
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 20000 });
      await page.goto(`${baseUrl}/admin/studio/canvas`, { waitUntil: "domcontentloaded" });
      await page.locator("[data-testid=canvas-workspace]:visible").first().waitFor({ timeout: 90000 });
      const enableButtons = page.locator("[data-testid=enable-custom-buttons]:visible");
      assert.equal(await enableButtons.count(), 1);
      await enableButtons.click();
      await page.getByTestId("enable-custom-buttons-dialog").waitFor();
      assert.equal(await page.getByTestId("review-headway-url").innerText(), HEADWAY);
      assert.equal(await page.getByTestId("review-psychology-today-url").innerText(), PSYCHOLOGY_TODAY);
      await page.screenshot({ path: path.join(shots, "desktop-review.png") });
      await page.keyboard.press("Escape");
      await page.getByTestId("enable-custom-buttons-dialog").waitFor({ state: "hidden" });
      const cancelled = await probe.homepageStudioState.findUniqueOrThrow({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      assert.equal((cancelled.draftJson as { schemaVersion?: number }).schemaVersion, 1);

      await page.getByTestId("enable-custom-buttons").click();
      await page.getByTestId("custom-buttons-confirm").click();
      await page.getByTestId("notice-custom-buttons-enabled").waitFor();
      await page.screenshot({ path: path.join(shots, "desktop-enabled.png") });
      const upgraded = await probe.homepageStudioState.findUniqueOrThrow({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      const stored = upgraded.draftJson as {
        schemaVersion?: number;
        links?: { destinations?: Array<{ url: string }> };
      };
      assert.equal(stored.schemaVersion, 2);
      assert.equal(stored.links?.destinations?.some((item) => item.url === PSYCHOLOGY_TODAY), true);

      await page.getByTestId("section-nav-hero").click();
      await page.getByTestId("inspector-tab-settings").click();
      assert.equal(await page.getByTestId("v2-button-editing-later").count(), 1);
      assert.equal(await page.getByLabel("Headway link").count(), 0);
      await page.getByTestId("section-nav-contact").click();
      await page.getByTestId("inspector-tab-settings").click();
      assert.equal(await page.getByTestId("v2-button-editing-later").count(), 1);
      await page.getByTestId("status-details-toggle").click();
      assert.match(await page.getByTestId("status-v2-reset").innerText(), /Reset from the live website/);
      await page.keyboard.press("Escape");

      await page.locator("[data-testid=section-nav-hero]:visible").first().click();
      await page.locator("[data-testid=inspector-tab-content]:visible").first().click();
      const tagline = page.locator("[data-testid='inspector-field-hero.tagline'] textarea");
      await tagline.fill("A private draft sentence");
      await page.getByTestId("save-draft").click();
      await page.getByTestId("notice-saved").waitFor({ timeout: 20000 });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.locator("[data-testid=canvas-workspace]:visible").first().waitFor({ timeout: 90000 });
      const enabledNotice = page.locator("[data-testid=notice-custom-buttons-enabled]:visible");
      await enabledNotice.first().waitFor();
      assert.equal(await enabledNotice.count(), 1);
      const reloaded = await probe.homepageStudioState.findUniqueOrThrow({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      const again = reloaded.draftJson as {
        schemaVersion?: number;
        content?: { profile?: { tagline?: string } };
        links?: { destinations?: Array<{ url: string }> };
      };
      assert.equal(again.schemaVersion, 2);
      assert.equal(again.content?.profile?.tagline, "A private draft sentence");
      assert.equal(again.links?.destinations?.some((item) => item.url === PSYCHOLOGY_TODAY), true);
      assert.equal(again.links?.destinations?.some((item) => item.url === HEADWAY), true);

      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: path.join(shots, "narrow-enabled.png") });
      console.log(`screenshots ${shots}`);
    } finally {
      await browser.close();
    }
  });
});
