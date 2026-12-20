/**
 * NFT-STUDIO-009-H5.6-R browser acceptance.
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

function overlaps(
  a: { x: number; y: number; width: number; height: number } | null,
  b: { x: number; y: number; width: number; height: number } | null,
) {
  if (!a || !b) return false;
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

describe("H5.6-R canvas experience in the browser", { skip: !enabled }, () => {
  let probe: PrismaClient;
  let originalProfile: { id: string; headwayUrl: string; psychologyTodayUrl: string };
  let originalHash = "";
  let originalDraft: unknown = null;
  let hadDraft = false;
  let readyRevision = 0;
  let readyFingerprint = "";
  const password = randomBytes(18).toString("base64url");
  const shots = path.join(process.cwd(), "tmp", "nft-studio-009-h56-r");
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
    if (!ensured.ok || !("document" in ensured.data)) throw new Error("ensure");
    readyRevision = ensured.data.draftRevision;
    readyFingerprint = fingerprintHomepageStudioContent(ensured.data.document.content);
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

  it("keeps buttons, status, and help reachable on a version 2 canvas", async () => {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    async function box(testId: string) {
      return page.locator(`[data-testid=${testId}]:visible`).first().boundingBox();
    }
    try {
      await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
      await page.locator("#email").fill(EDITOR_EMAIL);
      await page.locator("#password").fill(password);
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 20000 });
      await page.goto(`${baseUrl}/admin/studio/canvas`, { waitUntil: "domcontentloaded" });
      await page.locator("[data-testid=canvas-workspace]:visible").first().waitFor({ timeout: 90000 });
      await page.locator("[data-testid=enable-custom-buttons]:visible").waitFor();
      await page.screenshot({ path: path.join(shots, "v1-upgrade.png") });
      assert.equal(await page.locator("[data-testid=placement-editor]").count(), 0);

      const { upgradeHomepageStudioDraftToV2 } = await import("@/lib/homepage-studio/upgrade-draft");
      const upgraded = await upgradeHomepageStudioDraftToV2({
        actor: { id: "h53-editor", email: EDITOR_EMAIL },
        expectedDraftRevision: readyRevision,
        expectedDraftFingerprint: readyFingerprint,
        expectedHeadwayUrl: HEADWAY,
        expectedPsychologyTodayUrl: PSYCHOLOGY_TODAY,
      });
      assert.equal(upgraded.ok, true, upgraded.ok ? "" : upgraded.code);
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.locator("[data-testid=canvas-workspace]:visible").first().waitFor({ timeout: 90000 });
      await page.locator("[data-testid=section-nav-hero]:visible").first().click();
      await page.locator("[data-testid=inspector-tab-content]:visible").first().click();
      const heroPanel = page.locator("[data-testid=inspector-panel-content]:visible");
      const heroOrder = await heroPanel.evaluate((panel) => {
        const name = panel.querySelector("[data-testid='inspector-field-hero.name']");
        const buttons = panel.querySelector("[data-testid=placement-editor]");
        const tagline = panel.querySelector("[data-testid='inspector-field-hero.tagline']");
        if (!name || !buttons || !tagline) return "missing";
        return name.compareDocumentPosition(buttons) & Node.DOCUMENT_POSITION_FOLLOWING &&
          buttons.compareDocumentPosition(tagline) & Node.DOCUMENT_POSITION_FOLLOWING
          ? "buttons-after-name"
          : "buried";
      });
      assert.equal(heroOrder, "buttons-after-name");
      await page.screenshot({ path: path.join(shots, "desktop-hero.png") });

      await page.locator("[data-testid=section-nav-contact]:visible").first().click();
      await page.locator("[data-testid=inspector-tab-content]:visible").first().click();
      const contactOrder = await page.locator("[data-testid=inspector-panel-content]:visible").evaluate((panel) => {
        const buttons = panel.querySelector("[data-testid=placement-editor]");
        const steps = panel.querySelector("[data-testid='inspector-field-contact.processSteps']");
        if (!buttons || !steps) return "missing";
        return buttons.compareDocumentPosition(steps) & Node.DOCUMENT_POSITION_FOLLOWING
          ? "buttons-before-steps"
          : "buried";
      });
      assert.equal(contactOrder, "buttons-before-steps");
      await page.screenshot({ path: path.join(shots, "desktop-contact.png") });

      await page.locator("[data-testid=placement-label-legacy-headway-contact]:visible").fill("Headway visit");
      await page.locator("[data-testid=canvas-tool-buttons]:visible").click();
      await page.locator("[data-placement-surface=article]:visible").waitFor();
      await page.screenshot({ path: path.join(shots, "desktop-buttons.png") });
      await page.locator("[data-testid=section-nav-contact]:visible").first().click();
      assert.equal(
        await page.locator("[data-testid=placement-label-legacy-headway-contact]:visible").inputValue(),
        "Headway visit",
      );

      await page.locator("[data-testid=status-details-toggle]:visible").click();
      await page.locator("[data-testid=status-details]:visible").waitFor();
      assert.match(await page.locator("[data-testid=status-v2-reset]:visible").innerText(), /Reset from the live website/);
      await page.screenshot({ path: path.join(shots, "desktop-status.png") });
      assert.equal(overlaps(await box("status-details"), await box("section-nav-hero")), false);
      assert.equal(overlaps(await box("status-details"), await box("canvas-tool-buttons")), false);
      assert.equal(overlaps(await box("status-details"), await box("placement-add-submit")), false);
      assert.equal(overlaps(await box("status-details"), await box("save-draft")), false);
      await page.locator("[data-testid=section-nav-hero]:visible").click();
      await page.locator("[data-testid=status-details]").waitFor({ state: "hidden" });
      assert.equal(await page.locator("[data-testid=inspector-title]:visible").innerText(), "Hero");

      const help = page.locator("[data-testid=canvas-help-slot] [data-testid=tech-desk-button]");
      await help.waitFor();
      assert.equal(overlaps(await box("tech-desk-button"), await box("save-draft")), false);
      assert.equal(overlaps(await box("tech-desk-button"), await box("canvas-tool-buttons")), false);
      await help.click();
      await page.locator("[aria-labelledby=support-desk-title]").waitFor();
      await page.screenshot({ path: path.join(shots, "desktop-help.png") });
      await page.keyboard.press("Escape");

      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator("[data-testid=section-nav-hero]:visible").first().click();
      await page.locator("[data-testid=inspector-tab-content]:visible").first().click();
      await page.locator("[data-testid=placement-editor]:visible").scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(shots, "narrow-hero.png") });
      await page.locator("[data-testid=section-nav-contact]:visible").first().click();
      await page.locator("[data-testid=inspector-tab-content]:visible").first().click();
      await page.locator("[data-testid=placement-editor]:visible").scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(shots, "narrow-contact.png") });
      assert.equal(overlaps(await box("tech-desk-button"), await box("placement-add-submit")), false);
      await page.locator("[data-testid=canvas-tool-buttons]:visible").click();
      await page.locator("[data-testid=buttons-tool]:visible").waitFor();
      await page.screenshot({ path: path.join(shots, "narrow-buttons.png") });
      await page.locator("[data-testid=status-details-toggle]:visible").click();
      await page.locator("[data-testid=status-details]:visible").waitFor();
      await page.screenshot({ path: path.join(shots, "narrow-status.png") });
      assert.equal(overlaps(await box("status-details"), await box("canvas-tool-buttons")), false);
      assert.equal(overlaps(await box("status-details"), await box("save-draft")), false);
      await page.keyboard.press("Escape");
      await help.click();
      await page.locator("[aria-labelledby=support-desk-title]").waitFor();
      await page.screenshot({ path: path.join(shots, "narrow-help.png") });
      await page.keyboard.press("Escape");
      assert.equal(await page.locator("[data-testid=save-draft]:visible").innerText(), "Save Draft");
      console.log(`screenshots ${shots}`);
    } finally {
      await browser.close();
    }
  });
});
