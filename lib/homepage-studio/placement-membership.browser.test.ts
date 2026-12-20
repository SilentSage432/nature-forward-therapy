/**
 * NFT-STUDIO-009-H5.6-P browser acceptance.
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

describe("H5.6-P homepage button membership in the browser", { skip: !enabled }, () => {
  let probe: PrismaClient;
  let originalProfile: { id: string; headwayUrl: string; psychologyTodayUrl: string };
  let originalHash = "";
  let originalDraft: unknown = null;
  let hadDraft = false;
  let linkRowsBefore = 0;
  const password = randomBytes(18).toString("base64url");
  const shots = path.join(process.cwd(), "tmp", "nft-studio-009-h56-p");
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

  it("adds and removes Hero and Contact buttons on one private draft", async () => {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const frame = page
      .locator("[data-testid=canvas-workspace]:visible")
      .first()
      .frameLocator('iframe[title="Homepage Studio private preview"]');
    async function placementId(label: string): Promise<string> {
      const inputs = page.locator("input[data-testid^='placement-label-']:visible");
      const count = await inputs.count();
      for (let index = 0; index < count; index += 1) {
        const input = inputs.nth(index);
        if ((await input.inputValue()) === label) {
          return ((await input.getAttribute("data-testid")) ?? "").replace("placement-label-", "");
        }
      }
      throw new Error(`No visible button named ${label}`);
    }
    async function waitForLink(label: string) {
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        const count = await frame.locator("a").filter({ hasText: label }).count();
        if (count === 1) return;
        await page.waitForTimeout(200);
      }
      assert.equal(await frame.locator("a").filter({ hasText: label }).count(), 1);
    }
    try {
      await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
      await page.locator("#email").fill(EDITOR_EMAIL);
      await page.locator("#password").fill(password);
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 20000 });
      await page.goto(`${baseUrl}/admin/studio/canvas`, { waitUntil: "domcontentloaded" });
      await page.locator("[data-testid=canvas-workspace]:visible").first().waitFor({ timeout: 90000 });
      await frame.locator('[data-placement-id="legacy-headway-hero"]').waitFor({ timeout: 20000 });

      await page.locator("[data-testid=section-nav-hero]:visible").first().click();
      await page.locator("[data-testid=inspector-tab-content]:visible").first().click();
      await page.locator("[data-testid=placement-add]:visible").waitFor();
      await page.locator("[data-testid=placement-add-destination]:visible").selectOption("legacy-headway");
      await page.locator("[data-testid=placement-add-label]:visible").fill("Visit again");
      await page.locator("[data-testid=placement-add]:visible").screenshot({
        path: path.join(shots, "add-hero.png"),
      });
      await page.locator("[data-testid=placement-add-submit]:visible").click();
      const heroId = await placementId("Visit again");
      assert.match(heroId, /^place_[0-9a-f]{24}$/);
      await waitForLink("Visit again");
      assert.equal(
        await frame.locator(`[data-placement-id="${heroId}"]`).getAttribute("href"),
        HEADWAY,
      );

      await page.locator(`[data-testid=placement-label-${heroId}]:visible`).fill("Visit again soon");
      await page.locator(`[data-testid=placement-label-${heroId}]:visible`).blur();
      await page.locator("[data-testid=placement-emphasis-legacy-headway-hero-secondary]:visible").check();
      await page.locator(`[data-testid=placement-emphasis-${heroId}-primary]:visible`).check();
      const emphasisDeadline = Date.now() + 8000;
      let emphasis = "";
      while (Date.now() < emphasisDeadline) {
        emphasis = (await frame.locator(`[data-placement-id="${heroId}"]`).getAttribute("data-emphasis")) ?? "";
        if (emphasis === "primary") break;
        await page.waitForTimeout(200);
      }
      assert.equal(emphasis, "primary");
      await waitForLink("Visit again soon");

      await page.locator("[data-testid=section-nav-contact]:visible").first().click();
      await page.locator("[data-testid=inspector-tab-content]:visible").first().click();
      await page.locator("[data-testid=placement-add]:visible").waitFor();
      await page.locator("[data-testid=placement-add-destination]:visible").selectOption("legacy-headway");
      await page.locator("[data-testid=placement-add-label]:visible").fill("Visit from contact");
      await page.locator("[data-testid=placement-add]:visible").screenshot({
        path: path.join(shots, "add-contact.png"),
      });
      await page.locator("[data-testid=placement-add-submit]:visible").click();
      const contactId = await placementId("Visit from contact");
      assert.notEqual(contactId, heroId);
      await waitForLink("Visit from contact");
      assert.equal(
        await frame.locator(`[data-placement-id="${contactId}"]`).getAttribute("href"),
        HEADWAY,
      );
      await page.locator("[data-testid=placement-editor]:visible").screenshot({
        path: path.join(shots, "shared-destination.png"),
      });

      await page.locator("[data-testid=section-nav-hero]:visible").first().click();
      await page.locator("[data-testid=inspector-tab-content]:visible").first().click();
      await page.locator(`[data-testid=placement-remove-${heroId}]:visible`).click();
      await page.locator("[data-testid=placement-remove-review]:visible").waitFor();
      assert.match(
        await page.locator("[data-testid=placement-remove-review]:visible").innerText(),
        /web address stays/,
      );
      await page.screenshot({ path: path.join(shots, "remove-confirmation.png") });
      await page.locator("[data-testid=cancel-placement-remove]:visible").click();
      assert.equal(
        await page.locator(`[data-testid=placement-label-${heroId}]:visible`).inputValue(),
        "Visit again soon",
      );
      await page.locator(`[data-testid=placement-remove-${heroId}]:visible`).click();
      await page.locator("[data-testid=confirm-placement-remove]:visible").click();
      await page.locator(`[data-testid=placement-label-${heroId}]`).waitFor({ state: "detached" });
      await page.locator("[data-testid=section-nav-contact]:visible").first().click();
      await page.locator("[data-testid=inspector-tab-content]:visible").first().click();
      assert.equal(
        await page.locator(`[data-testid=placement-label-${contactId}]:visible`).inputValue(),
        "Visit from contact",
      );
      await page.locator("[data-testid=canvas-tool-buttons]:visible").click();
      assert.equal(
        await page.locator("[data-testid=destination-url-input-legacy-headway]:visible").inputValue(),
        HEADWAY,
      );

      await page.locator("[data-testid=save-draft]:visible").click();
      await page.locator("[data-testid=notice-saved]:visible").waitFor({ timeout: 20000 });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.locator("[data-testid=canvas-workspace]:visible").first().waitFor({ timeout: 90000 });
      await page.locator("[data-testid=section-nav-contact]:visible").first().click();
      await page.locator("[data-testid=inspector-tab-content]:visible").first().click();
      assert.equal(
        await page.locator(`[data-testid=placement-label-${contactId}]:visible`).inputValue(),
        "Visit from contact",
      );
      await page.locator("[data-testid=section-nav-hero]:visible").first().click();
      await page.locator("[data-testid=inspector-tab-content]:visible").first().click();
      assert.equal(await page.locator(`[data-testid=placement-label-${heroId}]`).count(), 0);

      const stored = await probe.homepageStudioState.findUniqueOrThrow({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      const json = stored.draftJson as {
        links?: {
          destinations?: Array<{ id: string; url: string; enabled: boolean }>;
          placements?: Array<{ id: string; surface: string; label: string; linkId: string }>;
        };
      };
      assert.equal(json.links?.placements?.some((item) => item.id === heroId), false);
      assert.equal(
        json.links?.placements?.find((item) => item.id === contactId)?.linkId,
        "legacy-headway",
      );
      assert.equal(json.links?.destinations?.find((item) => item.id === "legacy-headway")?.url, HEADWAY);
      assert.equal(json.links?.destinations?.find((item) => item.id === "legacy-headway")?.enabled, true);
      assert.equal(await probe.externalLink.count(), linkRowsBefore);
      const profile = await probe.practitionerProfile.findUniqueOrThrow({
        where: { id: originalProfile.id },
        select: { headwayUrl: true, psychologyTodayUrl: true },
      });
      assert.equal(profile.headwayUrl, HEADWAY);
      assert.equal(profile.psychologyTodayUrl, PSYCHOLOGY_TODAY);

      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator("[data-testid=placement-add-submit]:visible").evaluate((element) => {
        const scroller = element.closest(".overflow-y-auto");
        if (!(scroller instanceof HTMLElement)) return;
        const scrollerTop = scroller.getBoundingClientRect().top;
        scroller.scrollTop += element.getBoundingClientRect().top - scrollerTop - 16;
      });
      await page.locator("[data-testid=placement-editor]:visible").screenshot({
        path: path.join(shots, "narrow-controls.png"),
      });
      console.log(`screenshots ${shots}`);
    } finally {
      await browser.close();
    }
  });
});
