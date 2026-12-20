/**
 * NFT-STUDIO-009-H5.6-N browser acceptance.
 *
 * Skipped unless STUDIO_CANVAS_BROWSER=1 and the disposable database URL is set.
 * The temporary editor password exists only in this process. The previous hash,
 * profile addresses, and homepage draft are restored.
 */

import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { hash } from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { fingerprintHomepageStudioContent } from "@/lib/homepage-studio/fingerprint";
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

describe("H5.6-N buttons tool in the browser", { skip: !enabled }, () => {
  let probe: PrismaClient;
  let originalProfile: { id: string; headwayUrl: string; psychologyTodayUrl: string };
  let originalHash = "";
  let originalDraft: unknown = null;
  let hadDraft = false;
  let linkRowsBefore = 0;
  const password = randomBytes(18).toString("base64url");
  const shots = path.join(process.cwd(), "tmp", "nft-studio-009-h56-n");
  mkdirSync(shots, { recursive: true });

  before(async () => {
    probe = new PrismaClient({ datasourceUrl: rawUrl });
    const { ensureHomepageStudioWorkspace } = await import("@/lib/homepage-studio/service");
    const { upgradeHomepageStudioDraftToV2 } = await import("@/lib/homepage-studio/upgrade-draft");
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
    linkRowsBefore = await probe.externalLink.count();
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
    if (!ensured.ok || !("document" in ensured.data)) throw new Error("ensure");
    const upgraded = await upgradeHomepageStudioDraftToV2({
      actor: { id: "h53-editor", email: EDITOR_EMAIL },
      expectedDraftRevision: ensured.data.draftRevision,
      expectedDraftFingerprint: fingerprintHomepageStudioContent(ensured.data.document.content),
      expectedHeadwayUrl: HEADWAY,
      expectedPsychologyTodayUrl: PSYCHOLOGY_TODAY,
    });
    assert.equal(upgraded.ok, true, upgraded.ok ? "" : upgraded.code);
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

  it("lists addresses without dropping unsaved section edits", async () => {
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

      const toggle = page.locator("[data-testid=section-nav-toggle]:visible");
      await toggle.click();
      assert.equal(
        await page.locator("[data-testid=section-navigator]:visible").getAttribute("data-expanded"),
        "true",
      );
      await toggle.click();

      await page.locator("[data-testid=section-nav-hero]:visible").click();
      await page.locator("[data-testid=inspector-tab-content]:visible").click();
      await page.locator("[data-testid=placement-label-legacy-headway-hero]:visible").fill("Book a private visit");
      await page.locator("[data-testid=canvas-tool-buttons]:visible").click();
      await page.locator("[data-testid=buttons-tool]:visible").waitFor();
      assert.equal(await page.locator("[data-testid=buttons-tool] [data-testid=save-draft]").count(), 0);
      const toolText = await page.locator("[data-testid=buttons-tool]:visible").innerText();
      assert.equal(toolText.includes("Used in Hero, Contact, and Articles"), true);
      assert.equal(toolText.includes("Book a private visit"), true);
      assert.equal(toolText.includes(HEADWAY), true);
      assert.equal(toolText.includes("Address is On."), true);
      assert.equal(await page.getByText("Unsaved changes").count() > 0, true);
      await page.screenshot({ path: path.join(shots, "desktop-buttons.png") });

      await page.locator("[data-testid=section-nav-hero]:visible").click();
      assert.equal(
        await page.locator("[data-testid=placement-label-legacy-headway-hero]:visible").inputValue(),
        "Book a private visit",
      );
      await page.screenshot({ path: path.join(shots, "hero-unsaved-after-buttons.png") });
      await page.locator("[data-testid=section-nav-contact]:visible").click();
      await page.locator("[data-testid=inspector-tab-content]:visible").click();
      await page.locator("[data-testid=placement-label-legacy-headway-contact]:visible").fill("Headway from contact");
      await page.locator("[data-testid=canvas-tool-buttons]:visible").click();
      const again = await page.locator("[data-testid=buttons-tool]:visible").innerText();
      assert.equal(again.includes("Book a private visit"), true);
      assert.equal(again.includes("Headway from contact"), true);
      assert.equal(again.includes("Used in Hero and Contact"), true);

      await page.locator("[data-testid=save-draft]:visible").click();
      await page.locator("[data-testid=notice-saved]:visible").waitFor({ timeout: 20000 });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.locator("[data-testid=canvas-workspace]:visible").first().waitFor({ timeout: 90000 });
      await page.locator("[data-testid=canvas-tool-buttons]:visible").click();
      const saved = await page.locator("[data-testid=buttons-tool]:visible").innerText();
      assert.equal(saved.includes("Book a private visit"), true);
      assert.equal(saved.includes("Headway from contact"), true);

      const stored = await probe.homepageStudioState.findUniqueOrThrow({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      const json = stored.draftJson as {
        links?: { destinations?: Array<{ url: string }> };
      };
      assert.equal(json.links?.destinations?.some((item) => item.url === HEADWAY), true);
      assert.equal(json.links?.destinations?.some((item) => item.url === PSYCHOLOGY_TODAY), true);
      assert.equal(await probe.externalLink.count(), linkRowsBefore);

      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator("[data-testid=buttons-tool]:visible").scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(shots, "narrow-buttons.png") });
      console.log(`screenshots ${shots}`);
    } finally {
      await browser.close();
    }
  });
});
