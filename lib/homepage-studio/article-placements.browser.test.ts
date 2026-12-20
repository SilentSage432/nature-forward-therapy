/**
 * NFT-STUDIO-009-H5.6-Q browser acceptance.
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

describe("H5.6-Q article buttons in the browser", { skip: !enabled }, () => {
  let probe: PrismaClient;
  let originalProfile: { id: string; headwayUrl: string; psychologyTodayUrl: string };
  let originalHash = "";
  let originalDraft: unknown = null;
  let hadDraft = false;
  let linkRowsBefore = 0;
  const password = randomBytes(18).toString("base64url");
  const shots = path.join(process.cwd(), "tmp", "nft-studio-009-h56-q");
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

  it("adds, edits, and removes an article button on one private draft", async () => {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const frame = page
      .locator("[data-testid=canvas-workspace]:visible")
      .first()
      .frameLocator('iframe[title="Homepage Studio private preview"]');
    const article = page.locator("[data-placement-surface=article]:visible");
    async function placementId(label: string): Promise<string> {
      const inputs = article.locator("input[data-testid^='placement-label-']");
      const count = await inputs.count();
      for (let index = 0; index < count; index += 1) {
        const input = inputs.nth(index);
        if ((await input.inputValue()) === label) {
          return ((await input.getAttribute("data-testid")) ?? "").replace("placement-label-", "");
        }
      }
      throw new Error(`No article button named ${label}`);
    }
    async function reveal(testId: string) {
      await page.locator(`[data-testid=${testId}]:visible`).evaluate((element) => {
        const scroller = element.closest(".overflow-y-auto");
        if (!(scroller instanceof HTMLElement)) return;
        const scrollerTop = scroller.getBoundingClientRect().top;
        scroller.scrollTop += element.getBoundingClientRect().top - scrollerTop - 16;
      });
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

      await page.locator("[data-testid=canvas-tool-buttons]:visible").click();
      await article.waitFor();
      await reveal("placement-add-submit");
      await article.screenshot({ path: path.join(shots, "article-management.png") });
      assert.match(await article.innerText(), /Buttons shown on article pages/);
      assert.match(await article.innerText(), /homepage preview does not show them/);
      assert.equal(await frame.getByText("Book a Consultation on Headway").count(), 0);

      await article.locator("[data-testid=placement-add-destination]").selectOption("legacy-headway");
      await article.locator("[data-testid=placement-add-label]").fill("Read next");
      await article.locator("[data-testid=placement-add-submit]").click();
      const addedId = await placementId("Read next");
      assert.match(addedId, /^place_[0-9a-f]{24}$/);
      assert.match(await article.innerText(), /already have 2 shown buttons/);
      await reveal("placement-add-visible");
      await article.locator("[data-testid=placement-add]").screenshot({
        path: path.join(shots, "visible-cap.png"),
      });
      assert.equal(await article.locator("[data-testid=placement-add-visible]").isDisabled(), true);

      await article.locator(`[data-testid=placement-label-${addedId}]`).fill("Read next soon");
      await article.locator(`[data-testid=placement-label-${addedId}]`).blur();
      await article.locator("[data-testid=placement-emphasis-legacy-headway-article-secondary]").check();
      await article.locator(`[data-testid=placement-emphasis-${addedId}-primary]`).check();
      await article.locator(`[data-testid=placement-visible-${addedId}]`).uncheck();
      await article.locator(`[data-testid=placement-visible-${addedId}]`).check();
      await article.locator(`[data-testid=placement-move-up-${addedId}]`).click();
      assert.equal(await article.locator(`[data-testid=placement-move-up-${addedId}]`).isDisabled(), true);
      await reveal(`placement-label-${addedId}`);
      await article.screenshot({ path: path.join(shots, "article-editing.png") });
      assert.equal(await frame.getByText("Read next soon").count(), 0);

      await page.locator("[data-testid=section-nav-hero]:visible").first().click();
      await page.locator("[data-testid=inspector-tab-content]:visible").first().click();
      assert.equal(
        await page.locator("[data-testid=placement-label-legacy-headway-hero]:visible").inputValue(),
        "Book via Headway",
      );
      await page.locator("[data-testid=section-nav-contact]:visible").first().click();
      await page.locator("[data-testid=inspector-tab-content]:visible").first().click();
      assert.equal(
        await page.locator("[data-testid=placement-label-legacy-headway-contact]:visible").inputValue(),
        "Headway",
      );
      await page.locator("[data-testid=canvas-tool-buttons]:visible").click();
      assert.equal(
        await article.locator(`[data-testid=placement-label-${addedId}]`).inputValue(),
        "Read next soon",
      );
      assert.equal(
        await page.locator("[data-testid=destination-url-input-legacy-headway]:visible").inputValue(),
        HEADWAY,
      );

      await article.locator(`[data-testid=placement-remove-${addedId}]`).click();
      await page.locator("[data-testid=placement-remove-review]:visible").waitFor();
      assert.match(
        await page.locator("[data-testid=placement-remove-review]:visible").innerText(),
        /article pages/,
      );
      await page.screenshot({ path: path.join(shots, "remove-confirmation.png") });
      await page.locator("[data-testid=cancel-placement-remove]:visible").click();
      assert.equal(
        await article.locator(`[data-testid=placement-label-${addedId}]`).inputValue(),
        "Read next soon",
      );
      await article.locator(`[data-testid=placement-remove-${addedId}]`).click();
      await page.locator("[data-testid=confirm-placement-remove]:visible").click();
      await article.locator(`[data-testid=placement-label-${addedId}]`).waitFor({ state: "detached" });
      assert.equal(
        await article.locator("[data-testid=placement-label-legacy-headway-article]").inputValue(),
        "Book a Consultation on Headway",
      );

      await page.locator("[data-testid=save-draft]:visible").click();
      await page.locator("[data-testid=notice-saved]:visible").waitFor({ timeout: 20000 });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.locator("[data-testid=canvas-workspace]:visible").first().waitFor({ timeout: 90000 });
      await page.locator("[data-testid=canvas-tool-buttons]:visible").click();
      await article.waitFor();
      assert.equal(await article.locator(`[data-testid=placement-label-${addedId}]`).count(), 0);
      assert.equal(
        await article.locator("[data-testid=placement-label-legacy-headway-article]").inputValue(),
        "Book a Consultation on Headway",
      );

      const stored = await probe.homepageStudioState.findUniqueOrThrow({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      const json = stored.draftJson as {
        links?: {
          destinations?: Array<{ id: string; url: string }>;
          placements?: Array<{ id: string; surface: string; label: string }>;
        };
      };
      assert.equal(json.links?.placements?.some((item) => item.id === addedId), false);
      assert.equal(
        json.links?.placements?.find((item) => item.id === "legacy-headway-article")?.label,
        "Book a Consultation on Headway",
      );
      assert.equal(
        json.links?.placements?.find((item) => item.id === "legacy-headway-hero")?.label,
        "Book via Headway",
      );
      assert.equal(json.links?.destinations?.find((item) => item.id === "legacy-headway")?.url, HEADWAY);
      assert.equal(await probe.externalLink.count(), linkRowsBefore);
      const profile = await probe.practitionerProfile.findUniqueOrThrow({
        where: { id: originalProfile.id },
        select: { headwayUrl: true, psychologyTodayUrl: true },
      });
      assert.equal(profile.headwayUrl, HEADWAY);
      assert.equal(profile.psychologyTodayUrl, PSYCHOLOGY_TODAY);

      await page.setViewportSize({ width: 390, height: 844 });
      await reveal("placement-add-submit");
      await article.screenshot({ path: path.join(shots, "narrow-controls.png") });
      console.log(`screenshots ${shots}`);
    } finally {
      await browser.close();
    }
  });
});
