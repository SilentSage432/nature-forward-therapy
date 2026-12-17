import { expect, test, type Page } from "@playwright/test";
import { STUDIO_CANVAS_STORAGE_STATE } from "./global-setup";
import {
  h53DbEnabled,
  h53Epoch,
  h53LiveDigest,
  h53Scalar,
  h53Sql,
} from "./h53-db";

/**
 * NFT-STUDIO-009-H5.3 — persisted private-draft behaviour in a real browser
 * against a real (disposable, local) PostgreSQL database with H0 applied.
 *
 * Proves: explicit create, save, reload survival, saved-vs-unsaved
 * distinguishability, drift visibility without auto-merge, revision conflict
 * with local-edit preservation and explicit resolution, and that nothing is
 * ever published or written to the live site.
 *
 * Self-skipping: needs STUDIO_CANVAS_E2E=1, an EDITOR account, and
 * STUDIO_CANVAS_H53_DB_URL naming nft_h53_integration_test.
 */

const enabled =
  process.env.STUDIO_CANVAS_E2E === "1" &&
  Boolean(process.env.STUDIO_CANVAS_EMAIL) &&
  Boolean(process.env.STUDIO_CANVAS_PASSWORD) &&
  h53DbEnabled &&
  process.env.STUDIO_CANVAS_H0_APPLIED === "1";

test.skip(!enabled, "Needs E2E env, editor credentials, H0-applied disposable DB URL.");
test.use({ storageState: enabled ? STUDIO_CANVAS_STORAGE_STATE : undefined });
test.describe.configure({ mode: "serial" });

const MARK = `H53-DRAFT-${Date.now()}`;

async function openCanvas(page: Page) {
  await page.goto("/admin/studio/canvas");
  await expect(page.getByTestId("canvas-workspace")).toBeVisible();
  await expect(page.getByTestId("canvas-stage")).toHaveAttribute(
    "data-frame-ready",
    "true",
  );
}

function taglineBox(page: Page) {
  return page.getByTestId("inspector-field-hero.tagline").getByRole("textbox");
}

async function leaveWithUnsavedEdits(page: Page, to: string) {
  page.once("dialog", (dialog) => void dialog.accept());
  await page.goto(to);
}

async function draftRow() {
  const rows = await h53Sql(`
    SELECT "draftRevision", "draftJson"->'content'->'profile'->>'tagline',
           "publishedRevision", coalesce("publishedAt"::text,''),
           ("lastPublishedDocumentJson" IS NOT NULL)::text, "baselineCanonicalEpoch"
    FROM "HomepageStudioState" WHERE "key"='default'`);
  const r = rows[0];
  return r
    ? {
        revision: Number(r[0]),
        tagline: r[1],
        publishedRevision: Number(r[2]),
        publishedAt: r[3],
        hasLastPublished: r[4] === "true",
        baselineEpoch: Number(r[5]),
      }
    : null;
}

async function publicHtml(baseURL: string, path: string): Promise<string> {
  const res = await fetch(new URL(path, baseURL), { redirect: "manual" });
  return res.status === 200 ? await res.text() : `STATUS:${res.status}`;
}

test.describe("persisted private draft (real PostgreSQL)", () => {
  let liveDigest0 = "";
  let liveTagline0 = "";
  let epoch0 = 0;

  test("setup: fresh state — no draft exists, live digest recorded", async ({ request }) => {
    await h53Sql(`DELETE FROM "HomepageStudioState"`);
    liveTagline0 = await h53Scalar(
      `SELECT "tagline" FROM "PractitionerProfile" ORDER BY "createdAt" LIMIT 1`,
    );
    // Re-save the SAME live value through the real route so public caches are
    // revalidated (earlier runs may have left stale static HTML).
    const normalize = await request.put("/api/cms/profile", { data: { tagline: liveTagline0 } });
    expect(normalize.status()).toBe(200);
    liveDigest0 = await h53LiveDigest();
    epoch0 = await h53Epoch();
    expect(await draftRow()).toBeNull();
  });

  test("explicit create keeps the local edit; nothing is created by merely visiting", async ({ page }) => {
    await openCanvas(page);
    expect(await draftRow(), "visiting the canvas must not create a draft").toBeNull();
    await expect(page.getByTestId("notice-not-initialized")).toBeVisible();

    await taglineBox(page).fill(`${MARK} before create`);
    await expect(page.getByTestId("draft-status-changes")).toContainText("Unsaved changes");
    await page.getByTestId("ensure-draft").click();
    await expect(page.getByTestId("draft-status-storage")).toContainText("Draft (private) · revision 0");
    await expect(taglineBox(page)).toHaveValue(`${MARK} before create`);
    await expect(page.getByTestId("draft-status-changes")).toContainText("Unsaved changes");

    const row = await draftRow();
    expect(row?.revision).toBe(0);
    expect(row?.tagline, "stored draft is the live baseline, not the local edit").toBe(liveTagline0);
  });

  test("save persists, status distinguishes saved vs unsaved, and the draft survives reload", async ({ page }) => {
    await openCanvas(page);
    const value = `${MARK} saved v1`;
    await taglineBox(page).fill(value);
    await expect(page.getByTestId("draft-status-changes")).toContainText("Unsaved changes");
    await expect(page.getByTestId("notice-saved")).toHaveCount(0);

    await page.getByTestId("save-draft").click();
    await expect(page.getByTestId("notice-saved")).toBeVisible();
    await expect(page.getByTestId("draft-status-changes")).toContainText("Saved as revision 1");
    expect(await draftRow()).toMatchObject({ revision: 1, tagline: value });

    // Edit again: unsaved is visibly distinct from saved again.
    await taglineBox(page).fill(`${MARK} local only`);
    await expect(page.getByTestId("draft-status-changes")).toContainText("Unsaved changes");
    expect((await draftRow())?.tagline).toBe(value);

    // Leave without saving: only the saved draft remains.
    await leaveWithUnsavedEdits(page, "/admin/studio/canvas");
    await expect(page.getByTestId("canvas-stage")).toHaveAttribute("data-frame-ready", "true");
    await expect(taglineBox(page)).toHaveValue(value);
    await expect(page.getByTestId("draft-status-storage")).toContainText("Draft (private) · revision 1");
    await expect(page.getByTestId("draft-status-changes")).toContainText("No unsaved changes");
    expect(await draftRow()).toMatchObject({ revision: 1, tagline: value });
  });

  test("the live website and public routes are unchanged by draft saves", async ({ page }, testInfo) => {
    const baseURL = String(testInfo.project.use.baseURL);
    expect(await h53LiveDigest(), "no CMS/SiteDesign row changed").toBe(liveDigest0);
    expect(await h53Epoch(), "draft operations never bump the canonical epoch").toBe(epoch0);
    const home = await publicHtml(baseURL, "/");
    expect(home).toContain(liveTagline0);
    for (const path of ["/", "/articles", "/bookshelf"]) {
      expect(await publicHtml(baseURL, path), `${path} must not contain draft text`).not.toContain(MARK);
    }
    // The canvas itself repeats the truth: preview is private.
    await openCanvas(page);
    await expect(page.getByTestId("draft-status-live")).toContainText("unchanged");
  });

  test("live drift is surfaced, never auto-merged, and the draft stays intact", async ({ page, request }) => {
    // A legitimate LIVE edit (not draft text): must never carry the draft marker.
    const driftTagline = `H53-LIVE-EDIT-${Date.now()}`;
    const res = await request.put("/api/cms/profile", { data: { tagline: driftTagline } });
    expect(res.status()).toBe(200);
    const saved = await draftRow();

    await openCanvas(page);
    await expect(page.getByTestId("notice-drift")).toBeVisible();
    await expect(taglineBox(page)).not.toHaveValue(driftTagline);
    expect(await draftRow(), "drift must not rewrite the draft").toEqual(saved);
    // Restore live content through the REAL route so public caches revalidate too.
    const restore = await request.put("/api/cms/profile", { data: { tagline: liveTagline0 } });
    expect(restore.status()).toBe(200);
    liveDigest0 = await h53LiveDigest();
  });

  test("revision conflict: local edits survive; use-remote and keep-mine are explicit", async ({ page, browser }) => {
    await openCanvas(page);

    async function otherSessionSaves(value: string) {
      const context = await browser.newContext({ storageState: STUDIO_CANVAS_STORAGE_STATE });
      const other = await context.newPage();
      await openCanvas(other);
      await taglineBox(other).fill(value);
      await other.getByTestId("save-draft").click();
      await expect(other.getByTestId("notice-saved")).toBeVisible();
      await context.close();
    }

    // --- Conflict #1: resolve by explicitly taking the remote draft.
    const remote1 = `${MARK} remote-1`;
    await otherSessionSaves(remote1);
    const mine1 = `${MARK} mine-1`;
    await taglineBox(page).fill(mine1);
    await page.getByTestId("save-draft").click();
    await expect(page.getByTestId("notice-conflict")).toBeVisible();
    await expect(taglineBox(page), "local edit survives the conflict").toHaveValue(mine1);
    await expect(page.getByTestId("save-draft")).toBeDisabled();
    expect((await draftRow())?.tagline, "conflicting save wrote nothing").toBe(remote1);

    await page.getByTestId("conflict-use-remote").click();
    await page.getByTestId("conflict-use-remote-confirm").click();
    await expect(taglineBox(page)).toHaveValue(remote1);
    await expect(page.getByTestId("notice-conflict")).toHaveCount(0);
    await expect(page.getByTestId("draft-status-changes")).toContainText("No unsaved changes");

    // --- Conflict #2: resolve by explicitly keeping mine, then save.
    const remote2 = `${MARK} remote-2`;
    await otherSessionSaves(remote2);
    const mine2 = `${MARK} mine-2`;
    await taglineBox(page).fill(mine2);
    await page.getByTestId("save-draft").click();
    await expect(page.getByTestId("notice-conflict")).toBeVisible();
    await expect(taglineBox(page)).toHaveValue(mine2);
    await page.getByTestId("conflict-keep-mine").click();
    await page.getByTestId("conflict-keep-mine-confirm").click();
    await page.getByTestId("save-draft").click();
    await expect(page.getByTestId("notice-saved")).toBeVisible();
    expect((await draftRow())?.tagline).toBe(mine2);
  });

  test("nothing publishes: no publication state, no live/design change, no draft leakage", async ({ page }, testInfo) => {
    const baseURL = String(testInfo.project.use.baseURL);
    const row = await draftRow();
    expect(row).toMatchObject({ publishedRevision: 0, publishedAt: "", hasLastPublished: false });
    expect(await h53Scalar(`SELECT count(*) FROM "HomepageStudioVersion"`)).toBe("0");
    expect(await h53LiveDigest(), "live CMS + SiteDesign unchanged").toBe(liveDigest0);
    expect(
      await h53Scalar(`SELECT count(*) FROM "AuditLog" WHERE "action" ILIKE '%PUBLISH%'`),
    ).toBe("0");
    for (const path of ["/", "/articles", "/bookshelf"]) {
      expect(await publicHtml(baseURL, path)).not.toContain(MARK);
    }
    // Anonymous visitors cannot read the private preview document.
    const anonymous = await fetch(new URL("/admin/studio/preview-frame/document", baseURL), {
      redirect: "manual",
    });
    expect([301, 302, 303, 307, 308, 401, 403, 404]).toContain(anonymous.status);
    // No Publish action exists in the canvas ("Status details: draft and published" is an informational toggle).
    await openCanvas(page);
    await expect(page.getByRole("button", { name: /^publish\b/i })).toHaveCount(0);
  });
});
