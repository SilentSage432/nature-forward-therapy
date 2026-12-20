/**
 * NFT-STUDIO-009-H5.6-O browser acceptance.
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
const UPDATED = "https://headway.example.test/nicole/updated";
const ADDED = "https://notes.example.test/visit";
const PSYCHOLOGY_TODAY = "https://psychologytoday.example.test/nicole";

describe("H5.6-O web address editing in the browser", { skip: !enabled }, () => {
  let probe: PrismaClient;
  let originalProfile: { id: string; headwayUrl: string; psychologyTodayUrl: string };
  let originalHash = "";
  let originalDraft: unknown = null;
  let hadDraft = false;
  let linkRowsBefore = 0;
  const password = randomBytes(18).toString("base64url");
  const shots = path.join(process.cwd(), "tmp", "nft-studio-009-h56-o");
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

  it("edits web addresses on the open draft and saves once", async () => {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const frame = page
      .locator("[data-testid=canvas-workspace]:visible")
      .first()
      .frameLocator('iframe[title="Homepage Studio private preview"]');
    const hero = frame.locator('[data-placement-id="legacy-headway-hero"]');
    const contact = frame.locator('[data-placement-id="legacy-headway-contact"]');
    try {
      await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
      await page.locator("#email").fill(EDITOR_EMAIL);
      await page.locator("#password").fill(password);
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 20000 });
      await page.goto(`${baseUrl}/admin/studio/canvas`, { waitUntil: "domcontentloaded" });
      await page.locator("[data-testid=canvas-workspace]:visible").first().waitFor({ timeout: 90000 });
      await hero.waitFor({ timeout: 20000 });

      await page.locator("[data-testid=canvas-tool-buttons]:visible").click();
      await page.locator("[data-testid=add-web-address-form]:visible").waitFor();
      await page.locator("[data-testid=add-web-address-url]:visible").fill(ADDED);
      await page.screenshot({ path: path.join(shots, "add-web-address.png") });
      await page.locator("[data-testid=add-web-address]:visible").click();
      await page.getByText("It is not used by any buttons yet.").waitFor();
      const addedTestId = await page.evaluate((url) => {
        const fields = [...document.querySelectorAll("textarea[data-testid^='destination-url-input-']")];
        const match = fields.find((field) => field instanceof HTMLTextAreaElement && field.value === url);
        return match?.getAttribute("data-testid") ?? "";
      }, ADDED);
      assert.match(addedTestId, /^destination-url-input-addr_/);
      const addedId = addedTestId.slice("destination-url-input-".length);
      const addedCard = page.locator("[data-testid=destination-card]").filter({
        has: page.locator(`[data-testid="${addedTestId}"]`),
      });
      assert.match(await addedCard.innerText(), /Not used by any buttons/);
      assert.equal(await addedCard.locator("[data-testid=destination-placement]").count(), 0);

      const urlField = page.locator("[data-testid=destination-url-input-legacy-headway]:visible");
      await urlField.fill(UPDATED);
      await page.locator("[data-testid=destination-update-legacy-headway]:visible").click();
      await page.locator("[data-testid=destination-url-review]:visible").waitFor();
      assert.match(await page.locator("[data-testid=destination-url-review]:visible").innerText(), /used by 3 buttons/);
      await page.screenshot({ path: path.join(shots, "url-impact.png") });
      await page.locator("[data-testid=cancel-destination-url]:visible").click();
      assert.equal(await hero.getAttribute("href"), HEADWAY);

      await page.locator("[data-testid=destination-update-legacy-headway]:visible").click();
      await page.locator("[data-testid=confirm-destination-url]:visible").click();
      const deadline = Date.now() + 8000;
      let href = "";
      while (Date.now() < deadline) {
        href = (await hero.getAttribute("href")) ?? "";
        if (href === UPDATED) break;
        await page.waitForTimeout(200);
      }
      assert.equal(href, UPDATED);
      assert.equal(await contact.getAttribute("href"), UPDATED);
      assert.match(await hero.innerText(), /^Book via Headway\s+opens in a new tab$/);

      await page.locator("[data-testid=destination-enabled-legacy-headway]:visible").uncheck();
      const hiddenDeadline = Date.now() + 8000;
      let hidden = false;
      while (Date.now() < hiddenDeadline) {
        hidden = (await hero.count()) === 0 && (await contact.count()) === 0;
        if (hidden) break;
        await page.waitForTimeout(200);
      }
      assert.equal(hidden, true);
      assert.equal(await frame.locator('[data-placement-id="legacy-psychology-today-hero"]').count(), 1);
      await page.locator("[data-testid=destination-card]").first().screenshot({
        path: path.join(shots, "disabled-destination.png"),
      });

      await page.locator("[data-testid=destination-enabled-legacy-headway]:visible").check();
      const backDeadline = Date.now() + 8000;
      let restored = "";
      while (Date.now() < backDeadline) {
        restored = (await hero.getAttribute("href")) ?? "";
        if (restored === UPDATED) break;
        await page.waitForTimeout(200);
      }
      assert.equal(restored, UPDATED);

      assert.equal(await page.locator("[data-testid=destination-remove-legacy-headway]").count(), 0);
      const blocked = page.locator("[data-testid=destination-remove-blocked-legacy-headway]:visible");
      assert.match(await blocked.innerText(), /used by 3 buttons/);
      await blocked.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(shots, "removal-blocked.png") });

      await page.locator(`[data-testid=destination-remove-${addedId}]:visible`).click();
      await page.locator("[data-testid=cancel-destination-remove]:visible").click();
      assert.equal(await page.locator(`[data-testid="${addedTestId}"]`).count(), 1);
      await page.locator(`[data-testid=destination-remove-${addedId}]:visible`).click();
      await page.locator("[data-testid=confirm-destination-remove]:visible").click();
      await page.locator(`[data-testid="${addedTestId}"]`).waitFor({ state: "detached" });

      await page.locator("[data-testid=save-draft]:visible").click();
      await page.locator("[data-testid=notice-saved]:visible").waitFor({ timeout: 20000 });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.locator("[data-testid=canvas-workspace]:visible").first().waitFor({ timeout: 90000 });
      await page.locator("[data-testid=canvas-tool-buttons]:visible").click();
      assert.equal(
        await page.locator("[data-testid=destination-url-input-legacy-headway]:visible").inputValue(),
        UPDATED,
      );
      assert.equal(
        await page.locator("textarea[data-testid^='destination-url-input-']").evaluateAll(
          (fields, url) => fields.some((field) => field instanceof HTMLTextAreaElement && field.value === url),
          ADDED,
        ),
        false,
      );

      const stored = await probe.homepageStudioState.findUniqueOrThrow({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      const json = stored.draftJson as {
        links?: { destinations?: Array<{ id: string; url: string }> };
      };
      assert.equal(json.links?.destinations?.find((item) => item.id === "legacy-headway")?.url, UPDATED);
      assert.equal(json.links?.destinations?.some((item) => item.url === ADDED), false);
      assert.equal(await probe.externalLink.count(), linkRowsBefore);
      const profile = await probe.practitionerProfile.findUniqueOrThrow({
        where: { id: originalProfile.id },
        select: { headwayUrl: true, psychologyTodayUrl: true },
      });
      assert.equal(profile.headwayUrl, HEADWAY);
      assert.equal(profile.psychologyTodayUrl, PSYCHOLOGY_TODAY);

      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator("[data-testid=destination-enabled-legacy-headway]:visible").evaluate((element) => {
        const scroller = element.closest(".overflow-y-auto");
        if (!(scroller instanceof HTMLElement)) return;
        const scrollerTop = scroller.getBoundingClientRect().top;
        scroller.scrollTop += element.getBoundingClientRect().top - scrollerTop - 16;
      });
      await page.locator("[data-testid=buttons-tool]:visible").screenshot({
        path: path.join(shots, "narrow-editing.png"),
      });
      console.log(`screenshots ${shots}`);
    } finally {
      await browser.close();
    }
  });
});
