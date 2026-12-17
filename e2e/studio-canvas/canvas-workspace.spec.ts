import { expect, test, type FrameLocator, type Page } from "@playwright/test";
import { STUDIO_CANVAS_STORAGE_STATE } from "./global-setup";

/**
 * NFT-STUDIO-009-H5 browser specs for the canvas Design workspace.
 *
 * Self-skipping: see playwright.studio-canvas.config.ts for the required
 * operator-provided environment. These specs have NOT been executed in the
 * H5 tranche (no flag-enabled server / editor credentials / disposable H0 DB
 * were provisioned) and must not be reported as passing until they are.
 */

const enabled =
  process.env.STUDIO_CANVAS_E2E === "1" &&
  Boolean(process.env.STUDIO_CANVAS_EMAIL) &&
  Boolean(process.env.STUDIO_CANVAS_PASSWORD);
const h0Applied = process.env.STUDIO_CANVAS_H0_APPLIED === "1";

test.skip(!enabled, "Set STUDIO_CANVAS_E2E=1 plus credentials (see config).");
// One sign-in for the whole run (see global-setup.ts).
test.use({ storageState: enabled ? STUDIO_CANVAS_STORAGE_STATE : undefined });

async function openCanvas(page: Page): Promise<FrameLocator> {
  await page.goto("/admin/studio/canvas");
  await expect(page.getByTestId("canvas-workspace")).toBeVisible();
  await expect(page.getByTestId("canvas-stage")).toHaveAttribute(
    "data-frame-ready",
    "true",
  );
  return page.frameLocator('iframe[title="Homepage Studio private preview"]');
}

test.describe("canvas workspace", () => {
  test("preview synchronization: inspector edits update the private preview immediately", async ({
    page,
  }) => {
    const frame = await openCanvas(page);
    const tagline = page
      .getByTestId("inspector-field-hero.tagline")
      .getByRole("textbox");
    await tagline.fill("H5 sync check tagline");
    await expect(frame.getByText("H5 sync check tagline")).toBeVisible();
    await expect(page.getByTestId("draft-status-changes")).toContainText(
      "Unsaved changes",
    );
  });

  test("section selection: navigator drives preview + inspector; preview click drives navigator + inspector", async ({
    page,
  }) => {
    const frame = await openCanvas(page);

    await page.getByTestId("section-nav-about").click();
    await expect(page.getByTestId("inspector-title")).toHaveText("About");
    await expect(page.getByTestId("section-nav-about")).toHaveAttribute(
      "aria-current",
      "true",
    );
    await expect(frame.locator("#about")).toBeInViewport();

    // Click inside the Contact section of the preview.
    await frame.locator("#contact").scrollIntoViewIfNeeded();
    await frame.locator("#contact h2").first().click();
    await expect(page.getByTestId("inspector-title")).toHaveText("Contact");
    await expect(page.getByTestId("section-nav-contact")).toHaveAttribute(
      "aria-current",
      "true",
    );
    await expect(page.getByTestId("section-nav-about")).not.toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  test("inspector updates: tabs show only V1 document fields mapped to canonical paths", async ({
    page,
  }) => {
    await openCanvas(page);
    await page.getByTestId("section-nav-specialties").click();
    await expect(page.getByTestId("inspector-tab-content")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(
      page.getByTestId("inspector-field-specialties.items"),
    ).toHaveAttribute("data-path", "content.specialties");

    await page.getByTestId("inspector-tab-appearance").click();
    await expect(
      page.getByTestId("inspector-site-wide-design"),
    ).toBeVisible();

    await page.getByTestId("inspector-tab-settings").click();
    await expect(page.getByTestId("inspector-fixed-facts")).toContainText(
      "Fixed in V1",
    );
    // No ordering / visibility / layout CONTROLS exist (the Settings tab states
    // in prose that those are fixed in V1, which is intentional).
    await expect(
      page.getByRole("button", { name: /reorder|move (up|down)|hide section|section order/i }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("checkbox", { name: /visible|hidden|hide|order|layout/i }),
    ).toHaveCount(0);
  });

  test("desktop/mobile switching changes frame geometry, not the document", async ({
    page,
  }) => {
    const frame = await openCanvas(page);
    const tagline = page
      .getByTestId("inspector-field-hero.tagline")
      .getByRole("textbox");
    await tagline.fill("Viewport stays the same document");

    const stage = page.getByTestId("canvas-stage").locator("[data-viewport-mode]");
    await expect(stage).toHaveAttribute("data-viewport-mode", "desktop");
    await expect(stage).toHaveAttribute("data-viewport-logical-width", "1280");

    await page.getByTestId("viewport-mobile").click();
    await expect(stage).toHaveAttribute("data-viewport-mode", "mobile");
    await expect(stage).toHaveAttribute("data-viewport-logical-width", "390");
    await expect(frame.getByText("Viewport stays the same document")).toBeVisible();
    await expect(tagline).toHaveValue("Viewport stays the same document");

    await page.getByTestId("viewport-desktop").click();
    await expect(stage).toHaveAttribute("data-viewport-mode", "desktop");
    await expect(frame.getByText("Viewport stays the same document")).toBeVisible();
  });

  test("unsaved-change preservation across selection, tab, and viewport changes", async ({
    page,
  }) => {
    await openCanvas(page);
    const name = page.getByTestId("inspector-field-hero.name").getByRole("textbox");
    await name.fill("Preserved Name");
    await page.getByTestId("section-nav-contact").click();
    await page.getByTestId("inspector-tab-settings").click();
    await page.getByTestId("viewport-mobile").click();
    await page.getByTestId("section-nav-hero").click();
    await page.getByTestId("inspector-tab-content").click();
    await expect(name).toHaveValue("Preserved Name");
    await expect(page.getByTestId("draft-status-changes")).toContainText(
      "Unsaved changes",
    );
  });

  test("never claims a save when H0 tables are unavailable", async ({ page }) => {
    test.skip(h0Applied, "Only meaningful against a DB WITHOUT H0 applied.");
    await openCanvas(page);
    await expect(page.getByTestId("notice-unavailable")).toBeVisible();
    await page
      .getByTestId("inspector-field-hero.tagline")
      .getByRole("textbox")
      .fill("Edit while storage unavailable");
    await expect(page.getByTestId("save-draft")).toBeDisabled();
    await expect(page.getByTestId("notice-saved")).toHaveCount(0);
    await expect(page.getByTestId("draft-status-changes")).toContainText(
      "Unsaved changes",
    );
  });

  test("persisted draft: explicit create, save with revision, and no live change", async ({
    page,
  }) => {
    test.skip(!h0Applied, "Requires H0 applied on a disposable DB.");
    await openCanvas(page);

    if (await page.getByTestId("ensure-draft").isVisible()) {
      await page
        .getByTestId("inspector-field-hero.tagline")
        .getByRole("textbox")
        .fill("Edit before draft exists");
      await page.getByTestId("ensure-draft").click();
      await expect(page.getByTestId("draft-status-storage")).toContainText(
        "Draft (private)",
      );
      // Local edit survived initialization.
      await expect(
        page.getByTestId("inspector-field-hero.tagline").getByRole("textbox"),
      ).toHaveValue("Edit before draft exists");
    }

    await page
      .getByTestId("inspector-field-hero.tagline")
      .getByRole("textbox")
      .fill(`H5 saved ${Date.now()}`);
    await page.getByTestId("save-draft").click();
    await expect(page.getByTestId("notice-saved")).toBeVisible();
    await expect(page.getByTestId("draft-status-live")).toContainText(
      "unchanged",
    );
  });

  test("draft conflict: local edits kept, explicit resolution required", async ({
    page,
    browser,
  }) => {
    test.skip(!h0Applied, "Requires H0 applied on a disposable DB.");
    const frameA = await openCanvas(page);
    void frameA;

    // Second editor session saves first.
    const context = await browser.newContext({
      storageState: STUDIO_CANVAS_STORAGE_STATE,
    });
    const other = await context.newPage();
    await openCanvas(other);
    await other
      .getByTestId("inspector-field-hero.tagline")
      .getByRole("textbox")
      .fill(`other session ${Date.now()}`);
    await other.getByTestId("save-draft").click();
    await expect(other.getByTestId("notice-saved")).toBeVisible();
    await context.close();

    await page
      .getByTestId("inspector-field-hero.name")
      .getByRole("textbox")
      .fill("My conflicting edit");
    await page.getByTestId("save-draft").click();
    await expect(page.getByTestId("notice-conflict")).toBeVisible();
    await expect(
      page.getByTestId("inspector-field-hero.name").getByRole("textbox"),
    ).toHaveValue("My conflicting edit");
    await expect(page.getByTestId("save-draft")).toBeDisabled();

    await page.getByTestId("conflict-keep-mine").click();
    await page.getByTestId("conflict-keep-mine-confirm").click();
    await page.getByTestId("save-draft").click();
    await expect(page.getByTestId("notice-saved")).toBeVisible();
  });
});

test.describe("activation safety", () => {
  // Anonymous visitor: no stored session.
  test.use({ storageState: { cookies: [], origins: [] } });
  test("unauthenticated visitors cannot reach the workspace or the document frame", async ({
    page,
  }) => {
    for (const route of [
      "/admin/studio/canvas",
      "/admin/studio/preview-frame/document",
    ]) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/login/);
    }
  });
});
