/**
 * NFT-STUDIO-009-H5.6-L browser acceptance.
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
const HERO_ID = "legacy-headway-hero";
const HERO_OTHER_ID = "legacy-psychology-today-hero";
const CONTACT_ID = "legacy-headway-contact";
const CONTACT_OTHER_ID = "legacy-psychology-today-contact";

describe("H5.6-L button editing in the browser", { skip: !enabled }, () => {
  let probe: PrismaClient;
  let originalProfile: { id: string; headwayUrl: string; psychologyTodayUrl: string };
  let originalHash = "";
  let originalDraft: unknown = null;
  let hadDraft = false;
  let linkRowsBefore = 0;
  const password = randomBytes(18).toString("base64url");
  const shots = path.join(process.cwd(), "tmp", "nft-studio-009-h56-l");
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

  it("edits Hero and Contact buttons, previews them, and saves the same draft", async () => {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const preview = page.frameLocator('iframe[title="Homepage Studio private preview"]');
    try {
      await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
      await page.locator("#email").fill(EDITOR_EMAIL);
      await page.locator("#password").fill(password);
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 20000 });
      await page.goto(`${baseUrl}/admin/studio/canvas`, { waitUntil: "domcontentloaded" });
      await page.locator("[data-testid=canvas-workspace]:visible").first().waitFor({ timeout: 90000 });
      await page.locator("[data-testid=section-nav-hero]:visible").first().click();
      await page.locator("[data-testid=inspector-tab-content]:visible").first().click();
      const editor = page.locator("[data-testid=placement-editor]:visible");
      await editor.waitFor();
      assert.equal(await editor.locator("input[type=url]").count(), 0);
      assert.equal(await page.locator(`[data-testid=placement-url-${HERO_ID}]:visible`).innerText(), `Web address: ${HEADWAY}`);
      await page.locator(`[data-testid=placement-move-down-${HERO_ID}]:visible`).scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(shots, "hero-buttons.png") });

      const label = page.locator(`[data-testid=placement-label-${HERO_ID}]:visible`);
      await label.fill("Book a private visit");
      await preview.locator(`[data-placement-id="${HERO_ID}"]`).waitFor({ timeout: 20000 });
      await preview.locator(`[data-placement-id="${HERO_ID}"]`).scrollIntoViewIfNeeded();
      assert.equal(
        (await preview.locator(`[data-placement-id="${HERO_ID}"]`).innerText()).includes("Book a private visit"),
        true,
      );
      const secondary = page.locator(`[data-testid=placement-emphasis-${HERO_ID}-secondary]:visible`);
      await secondary.check();
      assert.equal(await secondary.isChecked(), true);
      await preview
        .locator(`[data-placement-id="${HERO_ID}"][data-emphasis="secondary"]`)
        .waitFor({ timeout: 10000 });
      await page.locator(`[data-testid=placement-move-up-${HERO_OTHER_ID}]:visible`).click();
      const deadline = Date.now() + 8000;
      let order: Array<string | null> = [];
      while (Date.now() < deadline) {
        order = await preview.locator("[data-surface=hero]").evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute("data-placement-id")),
        );
        if (order[0] === HERO_OTHER_ID) break;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert.deepEqual(order, [HERO_OTHER_ID, HERO_ID]);
      await page.screenshot({ path: path.join(shots, "unsaved-preview.png") });
      await page.locator(`[data-testid=placement-visible-${HERO_OTHER_ID}]:visible`).click();
      await preview.locator(`[data-placement-id="${HERO_OTHER_ID}"]`).waitFor({ state: "detached", timeout: 20000 });

      await page.locator("[data-testid=section-nav-contact]:visible").first().click();
      await page.locator("[data-testid=inspector-tab-content]:visible").first().click();
      assert.equal(
        await page.locator(`[data-testid=placement-label-${CONTACT_OTHER_ID}]:visible`).inputValue(),
        "Psychology Today",
      );
      assert.equal(
        await page.locator(`[data-testid=placement-label-${CONTACT_ID}]:visible`).inputValue(),
        "Headway",
      );
      await page.screenshot({ path: path.join(shots, "contact-buttons.png") });
      await page.locator(`[data-testid=placement-label-${CONTACT_ID}]:visible`).fill("Headway from contact");

      await page.locator("[data-testid=save-draft]:visible").click();
      await page.locator("[data-testid=notice-saved]:visible").waitFor({ timeout: 20000 });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.locator("[data-testid=canvas-workspace]:visible").first().waitFor({ timeout: 90000 });
      await page.locator("[data-testid=section-nav-hero]:visible").first().click();
      await page.locator("[data-testid=inspector-tab-content]:visible").first().click();
      assert.equal(
        await page.locator(`[data-testid=placement-label-${HERO_ID}]:visible`).inputValue(),
        "Book a private visit",
      );
      assert.equal(
        await page.locator(`[data-testid=placement-visible-${HERO_OTHER_ID}]:visible`).isChecked(),
        false,
      );
      await page.locator("[data-testid=section-nav-contact]:visible").first().click();
      await page.locator("[data-testid=inspector-tab-content]:visible").first().click();
      assert.equal(
        await page.locator(`[data-testid=placement-label-${CONTACT_ID}]:visible`).inputValue(),
        "Headway from contact",
      );
      await page.locator("[data-testid=status-details-toggle]:visible").click();
      assert.match(
        await page.locator("[data-testid=status-v2-reset]:visible").innerText(),
        /Reset from the live website/,
      );
      await page.keyboard.press("Escape");

      const stored = await probe.homepageStudioState.findUniqueOrThrow({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      const json = stored.draftJson as {
        schemaVersion?: number;
        links?: {
          destinations?: Array<{ id: string; url: string; enabled: boolean }>;
          placements?: Array<{ id: string; surface: string; label: string; linkId: string }>;
        };
      };
      assert.equal(json.schemaVersion, 2);
      assert.equal(json.links?.destinations?.find((item) => item.id === "legacy-headway")?.url, HEADWAY);
      assert.equal(json.links?.destinations?.find((item) => item.id === "legacy-headway")?.enabled, true);
      assert.equal(
        json.links?.placements?.find((item) => item.id === "legacy-headway-article")?.label,
        "Book a Consultation on Headway",
      );
      assert.equal(await probe.externalLink.count(), linkRowsBefore);
      const profile = await probe.practitionerProfile.findUniqueOrThrow({
        where: { id: originalProfile.id },
        select: { headwayUrl: true, psychologyTodayUrl: true },
      });
      assert.equal(profile.headwayUrl, HEADWAY);
      assert.equal(profile.psychologyTodayUrl, PSYCHOLOGY_TODAY);

      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator("[data-testid=inspector-panel-content]:visible").evaluate((node) => {
        node.scrollTop = node.scrollHeight;
      });
      await page.screenshot({ path: path.join(shots, "narrow-buttons.png") });
      console.log(`screenshots ${shots}`);
    } finally {
      await browser.close();
    }
  });
});
