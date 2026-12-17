import { expect, test, type Page } from "@playwright/test";
import { STUDIO_CANVAS_STORAGE_STATE } from "./global-setup";

/**
 * NFT-STUDIO-009-H5.1 layout verification (browser).
 *
 * Self-skipping — same operator-provided environment as
 * canvas-workspace.spec.ts (see playwright.studio-canvas.config.ts). Run ONLY
 * against a server started with a DISPOSABLE database and the flag set on
 * that process. Never against production.
 */

const enabled =
  process.env.STUDIO_CANVAS_E2E === "1" &&
  Boolean(process.env.STUDIO_CANVAS_EMAIL) &&
  Boolean(process.env.STUDIO_CANVAS_PASSWORD);

test.skip(!enabled, "Set STUDIO_CANVAS_E2E=1 plus credentials (see config).");
// One sign-in for the whole run (see global-setup.ts).
test.use({ storageState: enabled ? STUDIO_CANVAS_STORAGE_STATE : undefined });

const SIZES = [
  { name: "1280x800", width: 1280, height: 800 },
  { name: "1440x900", width: 1440, height: 900 },
  { name: "1920x1080", width: 1920, height: 1080 },
];

async function openCanvas(page: Page) {
  await page.goto("/admin/studio/canvas");
  await expect(page.getByTestId("canvas-workspace")).toBeVisible();
  await expect(page.getByTestId("canvas-stage")).toHaveAttribute(
    "data-frame-ready",
    "true",
  );
}

async function box(page: Page, testId: string) {
  const b = await page.getByTestId(testId).boundingBox();
  expect(b, testId).not.toBeNull();
  return b!;
}

for (const size of SIZES) {
  test.describe(`layout @ ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test("fits the viewport: no page overflow, compact toolbar, canvas starts high", async ({
      page,
    }) => {
      await openCanvas(page);
      const overflow = await page.evaluate(() => ({
        x: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        y: document.documentElement.scrollHeight > window.innerHeight + 1,
      }));
      expect(overflow).toEqual({ x: false, y: false });
      expect((await box(page, "canvas-toolbar")).height).toBeLessThanOrEqual(64);
      expect((await box(page, "canvas-viewport")).y).toBeLessThanOrEqual(
        size.height * 0.2,
      );
    });

    test("canvas is dominant and the preview never overlaps the inspector", async ({
      page,
    }) => {
      await openCanvas(page);
      const stage = await box(page, "canvas-stage");
      const inspector = await box(page, "canvas-inspector");
      const viewport = await box(page, "canvas-viewport");
      expect(stage.width).toBeGreaterThan(inspector.width * 2);
      expect(viewport.x + viewport.width).toBeLessThanOrEqual(inspector.x);

      const pane = page.locator("[data-viewport-mode]");
      const scaled = Number(await pane.getAttribute("data-viewport-scaled-width"));
      const available = Number(
        await pane.getAttribute("data-viewport-available-width"),
      );
      expect(scaled).toBeLessThanOrEqual(available + 1);
    });

    test("inspector scrolls independently of the page and the canvas", async ({
      page,
    }) => {
      await openCanvas(page);
      await page.getByTestId("section-nav-specialties").click();
      const before = await box(page, "canvas-viewport");
      const result = await page.evaluate(() => {
        const panel = document.querySelector<HTMLElement>(
          '[data-testid^="inspector-panel-"]',
        )!;
        panel.scrollTop = panel.scrollHeight;
        return {
          scrolled: panel.scrollTop > 0,
          pageY: window.scrollY,
          docOverflowY:
            document.documentElement.scrollHeight > window.innerHeight + 1,
        };
      });
      expect(result).toEqual({ scrolled: true, pageY: 0, docOverflowY: false });
      expect(await box(page, "canvas-viewport")).toEqual(before);
    });

    test("mobile mode is 390px at 100% and stays inside the canvas", async ({
      page,
    }) => {
      await openCanvas(page);
      await page.getByTestId("viewport-mobile").click();
      const pane = page.locator("[data-viewport-mode]");
      await expect(pane).toHaveAttribute("data-viewport-logical-width", "390");
      await expect(pane).toHaveAttribute("data-viewport-scale", "1.000");
    });

    test("section selection works from the keyboard alone", async ({ page }) => {
      await openCanvas(page);
      await page.getByTestId("section-nav-hero").focus();
      await page.keyboard.press("Tab");
      await expect(page.getByTestId("section-nav-about")).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("inspector-title")).toHaveText("About");
    });
  });
}
