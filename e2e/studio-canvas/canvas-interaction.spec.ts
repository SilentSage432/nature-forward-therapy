import AxeBuilder from "@axe-core/playwright";
import { expect, test, type FrameLocator, type Page } from "@playwright/test";
import {
  STUDIO_CANVAS_DEV_STORAGE_STATE,
  STUDIO_CANVAS_STORAGE_STATE,
} from "./global-setup";

/**
 * NFT-STUDIO-009-H5.2 — interaction, Editor-role, unsaved-change and
 * accessibility specs for the canvas Design workspace.
 *
 * Self-skipping (see playwright.studio-canvas.config.ts). Role-specific groups
 * skip — they are NOT passed — unless the matching credentials/role are given:
 *   - Editor-role group:  STUDIO_CANVAS_ROLE=EDITOR
 *   - Developer group:    STUDIO_CANVAS_DEV_EMAIL / STUDIO_CANVAS_DEV_PASSWORD
 *   - Storage-boundary:   only meaningful while H0 is NOT applied to the
 *                         disposable DB (STUDIO_CANVAS_H0_APPLIED unset)
 * These are browser tests: they say nothing about PostgreSQL concurrency.
 */

const enabled =
  process.env.STUDIO_CANVAS_E2E === "1" &&
  Boolean(process.env.STUDIO_CANVAS_EMAIL) &&
  Boolean(process.env.STUDIO_CANVAS_PASSWORD);
const isEditorRun = process.env.STUDIO_CANVAS_ROLE === "EDITOR";
const hasDeveloper =
  Boolean(process.env.STUDIO_CANVAS_DEV_EMAIL) &&
  Boolean(process.env.STUDIO_CANVAS_DEV_PASSWORD);
const h0Applied = process.env.STUDIO_CANVAS_H0_APPLIED === "1";

test.skip(!enabled, "Set STUDIO_CANVAS_E2E=1 plus credentials (see config).");
test.use({ storageState: enabled ? STUDIO_CANVAS_STORAGE_STATE : undefined });

const SIZES = [
  { name: "1280x800", width: 1280, height: 800 },
  { name: "1440x900", width: 1440, height: 900 },
  { name: "1920x1080", width: 1920, height: 1080 },
] as const;

const DEVELOPER_ONLY_PATHS = [
  "/admin/users",
  "/admin/settings",
  "/admin/support",
  "/admin/activity",
  "/admin/backup",
  "/admin/diagnostics",
  "/admin/cache",
  "/admin/seo",
];

async function openCanvas(page: Page): Promise<FrameLocator> {
  await page.goto("/admin/studio/canvas");
  await expect(page.getByTestId("canvas-workspace")).toBeVisible();
  await expect(page.getByTestId("canvas-stage")).toHaveAttribute(
    "data-frame-ready",
    "true",
  );
  return page.frameLocator('iframe[title="Homepage Studio private preview"]');
}

/** Records every non-GET request except the auth session plumbing. */
function recordWrites(page: Page): string[] {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "GET") return;
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/auth")) return;
    writes.push(`${request.method()} ${url.pathname}`);
  });
  return writes;
}

const taglineBox = (page: Page) =>
  page.getByTestId("inspector-field-hero.tagline").getByRole("textbox");

type Box = { x: number; y: number; width: number; height: number };
function intersects(a: Box, b: Box): boolean {
  return (
    Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0 &&
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0
  );
}

test.describe("Editor role — Tech Desk and access", () => {
  test.skip(!isEditorRun, "Needs STUDIO_CANVAS_ROLE=EDITOR (an EDITOR account).");

  for (const size of SIZES) {
    test(`Tech Desk does not cover the inspector, toolbar or readout at ${size.name}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: size.width, height: size.height });
      await openCanvas(page);
      const techDesk = page.getByTestId("tech-desk-button");
      await expect(techDesk).toBeVisible();
      const box = (await techDesk.boundingBox()) as Box;
      expect(box).toBeTruthy();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(size.height);
      for (const id of [
        "canvas-inspector",
        "canvas-toolbar",
        "save-draft",
        "back-to-studio",
        "canvas-readout",
        "viewport-desktop",
        "viewport-mobile",
        "preview-zoom",
        "section-nav-hero",
        "section-nav-contact",
        "section-nav-toggle",
      ]) {
        const other = (await page.getByTestId(id).boundingBox()) as Box;
        expect(
          intersects(box, other),
          `Tech Desk overlaps ${id} at ${size.name}`,
        ).toBe(false);
      }
    });
  }

  test("Tech Desk keeps its full accessible name and is absent from the preview frame", async ({
    page,
  }) => {
    await openCanvas(page);
    await expect(page.getByTestId("tech-desk-button")).toHaveAccessibleName(
      "Need Help / Chat with Dev",
    );
    // The private preview must look like the website, not the admin app.
    const frame = page.frames().find((f) => f.url().includes("preview-frame"));
    expect(frame).toBeTruthy();
    expect(
      await frame!.evaluate(() =>
        [...document.querySelectorAll("button")].filter((b) =>
          /Chat with Dev/.test(b.textContent ?? ""),
        ).length,
      ),
    ).toBe(0);
  });

  test("Tech Desk dialog: opens, Escape closes it, focus returns to the button", async ({
    page,
  }) => {
    await openCanvas(page);
    await taglineBox(page).fill("Edit kept while Tech Desk is open");
    const techDesk = page.getByTestId("tech-desk-button");
    await techDesk.click();
    const dialog = page.getByRole("dialog", { name: /Tech Desk/ });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(techDesk).toBeFocused();
    await expect(taglineBox(page)).toHaveValue("Edit kept while Tech Desk is open");
    await expect(page.getByTestId("draft-status-changes")).toContainText(
      "Unsaved changes",
    );
  });

  test("Editor cannot open developer-only pages (existing authorization unchanged)", async ({
    page,
  }) => {
    for (const path of DEVELOPER_ONLY_PATHS) {
      await page.goto(path);
      expect(new URL(page.url()).pathname, path).not.toBe(path);
    }
  });

  test("Editor can use the canvas workspace and nothing offers developer tools there", async ({
    page,
  }) => {
    await openCanvas(page);
    await expect(page.getByTestId("inspector-title")).toHaveText("Hero");
    await expect(page.getByRole("link", { name: /users|diagnostics|backup/i })).toHaveCount(0);
  });
});

test.describe("Developer role — unchanged", () => {
  test.skip(!hasDeveloper, "Needs STUDIO_CANVAS_DEV_EMAIL/PASSWORD (a DEVELOPER account).");
  test.use({ storageState: STUDIO_CANVAS_DEV_STORAGE_STATE });

  test("Developer has no Tech Desk in the canvas and still reaches developer pages", async ({
    page,
  }) => {
    await openCanvas(page);
    await expect(page.getByTestId("tech-desk-button")).toHaveCount(0);
    await page.goto("/admin/users");
    expect(new URL(page.url()).pathname).toBe("/admin/users");
  });
});

test.describe("Interaction", () => {
  test("rail selection drives inspector and preview for every section", async ({
    page,
  }) => {
    const frame = await openCanvas(page);
    for (const id of ["hero", "about", "specialties", "contact"] as const) {
      await page.getByTestId(`section-nav-${id}`).click();
      await expect(page.getByTestId(`section-nav-${id}`)).toHaveAttribute(
        "aria-current",
        "true",
      );
      await expect(page.getByTestId("inspector-title")).toHaveText(
        id[0].toUpperCase() + id.slice(1),
      );
      await expect(frame.locator(`#${id}`)).toBeInViewport();
    }
  });

  test("clicking each section in the preview selects it in rail and inspector", async ({
    page,
  }) => {
    const frame = await openCanvas(page);
    for (const id of ["about", "specialties", "contact", "hero"] as const) {
      const target = frame.locator(`#${id} h1, #${id} h2`).first();
      await target.scrollIntoViewIfNeeded();
      await target.click();
      await expect(page.getByTestId(`section-nav-${id}`)).toHaveAttribute(
        "aria-current",
        "true",
      );
      await expect(page.getByTestId("inspector-title")).toHaveText(
        id[0].toUpperCase() + id.slice(1),
      );
    }
  });

  test("tabs switch with click and with arrow / Home / End keys", async ({ page }) => {
    await openCanvas(page);
    await page.getByTestId("inspector-tab-appearance").click();
    await expect(page.getByTestId("inspector-panel-appearance")).toBeVisible();
    await page.getByTestId("inspector-tab-content").click();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("inspector-tab-appearance")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByTestId("inspector-tab-appearance")).toBeFocused();
    await page.keyboard.press("End");
    await expect(page.getByTestId("inspector-tab-settings")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.keyboard.press("Home");
    await expect(page.getByTestId("inspector-tab-content")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByTestId("inspector-tab-content")).toBeFocused();
  });

  test("edits sync to the preview and survive section, tab, viewport and zoom changes", async ({
    page,
  }) => {
    const frame = await openCanvas(page);
    const writes = recordWrites(page);

    await taglineBox(page).fill("H52 tagline");
    await expect(frame.getByText("H52 tagline").first()).toBeVisible();
    await expect(page.getByTestId("draft-status-changes")).toContainText(
      "Unsaved changes",
    );

    // A second edit in another field/section must not reset the first.
    await page
      .getByTestId("inspector-field-hero.location")
      .getByRole("textbox")
      .fill("H52 location");
    await expect(taglineBox(page)).toHaveValue("H52 tagline");
    await page.getByTestId("section-nav-about").click();
    const about = page
      .locator('[data-testid^="inspector-field-about"]')
      .first()
      .getByRole("textbox");
    await about.fill("H52 about");
    await page.getByTestId("inspector-tab-appearance").click();
    await page.getByTestId("inspector-tab-content").click();
    await expect(about).toHaveValue("H52 about");

    await page.getByTestId("viewport-mobile").click();
    await expect(page.getByTestId("viewport-mobile")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.getByTestId("viewport-desktop").click();
    for (const zoom of ["50", "75", "100", "fit"]) {
      await page.getByTestId("preview-zoom").selectOption(zoom);
    }
    await expect(page.getByTestId("canvas-readout")).toContainText("fit to canvas");

    await page.getByTestId("section-nav-hero").click();
    await expect(taglineBox(page)).toHaveValue("H52 tagline");
    await expect(
      page.getByTestId("inspector-field-hero.location").getByRole("textbox"),
    ).toHaveValue("H52 location");
    await page.getByTestId("section-nav-about").click();
    await expect(about).toHaveValue("H52 about");
    expect(writes, "editing and previewing must not write anywhere").toEqual([]);
  });

  test("viewport, zoom and scrolling behave: mobile 1:1, 100% scrolls sideways, Fit returns", async ({
    page,
  }) => {
    const frame = await openCanvas(page);
    await page.getByTestId("viewport-mobile").click();
    await expect(page.getByTestId("canvas-readout")).toContainText("Page width 390px");
    await page.getByTestId("viewport-desktop").click();
    await page.getByTestId("preview-zoom").selectOption("100");
    const viewport = page.getByTestId("canvas-viewport");
    await expect
      .poll(async () => viewport.evaluate((el) => el.scrollWidth > el.clientWidth))
      .toBe(true);
    await expect(page.getByTestId("canvas-scroll-hint")).toBeVisible();
    await viewport.evaluate((el) => {
      el.scrollLeft = 200;
    });
    expect(await viewport.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await page.getByTestId("preview-zoom").selectOption("fit");
    await expect(page.getByTestId("canvas-scroll-hint")).toHaveCount(0);

    // Wheel-scroll the website preview itself.
    const box = (await page
      .locator('iframe[title="Homepage Studio private preview"]')
      .boundingBox()) as Box;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 600);
    await expect
      .poll(async () => frame.locator("body").evaluate(() => window.scrollY))
      .toBeGreaterThan(100);
  });

  test("a long inspector form scrolls on its own without moving the page", async ({
    page,
  }) => {
    await openCanvas(page);
    await page.getByTestId("inspector-tab-appearance").click();
    const panel = page.getByTestId("inspector-panel-appearance");
    const metrics = await panel.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      return {
        scrolled: el.scrollTop,
        overflow: el.scrollHeight - el.clientHeight,
        page: document.documentElement.scrollHeight - window.innerHeight,
        scrollY: window.scrollY,
      };
    });
    expect(metrics.overflow).toBeGreaterThan(0);
    expect(metrics.scrolled).toBeGreaterThan(0);
    expect(metrics.page).toBeLessThanOrEqual(1);
    expect(metrics.scrollY).toBe(0);
    await expect(page.getByTestId("canvas-toolbar")).toBeInViewport();
  });
});

test.describe("Unsaved-change protection", () => {
  test("unsaved changes appear immediately; Discard needs a deliberate second step", async ({
    page,
  }) => {
    await openCanvas(page);
    await expect(page.getByTestId("draft-status-changes")).toContainText(
      "No unsaved changes",
    );
    await taglineBox(page).fill("Unsaved H52");
    await expect(page.getByTestId("draft-status-changes")).toContainText(
      "Unsaved changes",
    );
    await page.getByTestId("discard-local").click();
    await expect(page.getByTestId("confirm-discard-local")).toBeVisible();
    await expect(taglineBox(page)).toHaveValue("Unsaved H52");
    await page.getByTestId("discard-local-confirm").click();
    await expect(page.getByTestId("draft-status-changes")).toContainText(
      "No unsaved changes",
    );
    await expect(taglineBox(page)).not.toHaveValue("Unsaved H52");
  });

  test("Studio Overview link warns (mouse and keyboard) and Stay keeps the edit", async ({
    page,
  }) => {
    await openCanvas(page);
    await taglineBox(page).fill("Leave guard H52");
    await page.getByTestId("back-to-studio").click();
    await expect(page.getByTestId("confirm-leave")).toBeVisible();
    await page.getByTestId("leave-stay").click();
    await expect(page).toHaveURL(/\/admin\/studio\/canvas$/);
    await expect(taglineBox(page)).toHaveValue("Leave guard H52");

    await page.getByTestId("back-to-studio").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("confirm-leave")).toBeVisible();
    await page.getByTestId("leave-confirm").click();
    await expect(page).toHaveURL(/\/admin\/studio$/);
  });

  test("browser Back (client-side history) with edits asks first; Stay keeps edits; Leave goes back", async ({
    page,
  }) => {
    page.on("dialog", (dialog) => void dialog.dismiss());
    await page.goto("/admin/studio");
    // Client-side entry (as an in-app link would do): no document unload.
    await page.evaluate(() =>
      (window as unknown as { next: { router: { push: (u: string) => void } } }).next.router.push(
        "/admin/studio/canvas",
      ),
    );
    await expect(page.getByTestId("canvas-stage")).toHaveAttribute(
      "data-frame-ready",
      "true",
    );
    await taglineBox(page).fill("History guard H52");
    await page.goBack();
    await expect(page.getByTestId("confirm-leave")).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/studio\/canvas$/);
    await expect(taglineBox(page)).toHaveValue("History guard H52");

    await page.getByTestId("leave-stay").click();
    await page.goBack();
    await expect(page.getByTestId("confirm-leave")).toBeVisible();
    await page.getByTestId("leave-confirm").click();
    await expect(page).toHaveURL(/\/admin\/studio$/);
  });

  test("browser Back without edits is not intercepted", async ({ page }) => {
    await page.goto("/admin/studio");
    await page.evaluate(() =>
      (window as unknown as { next: { router: { push: (u: string) => void } } }).next.router.push(
        "/admin/studio/canvas",
      ),
    );
    await expect(page.getByTestId("canvas-stage")).toHaveAttribute(
      "data-frame-ready",
      "true",
    );
    await page.goBack();
    await expect(page).toHaveURL(/\/admin\/studio$/);
  });

  test("a hard refresh with edits triggers the browser's own leave prompt", async ({
    page,
  }) => {
    const dialogs: string[] = [];
    page.on("dialog", (dialog) => {
      dialogs.push(dialog.type());
      void dialog.dismiss();
    });
    await openCanvas(page);
    await taglineBox(page).fill("Refresh guard H52");
    // The prompt is dismissed ("stay"), so the navigation never completes and
    // reload() rejects after the short timeout; that is the expected outcome.
    await page
      .reload({ waitUntil: "domcontentloaded", timeout: 5000 })
      .catch(() => undefined);
    expect(dialogs).toContain("beforeunload");
    await expect(taglineBox(page)).toHaveValue("Refresh guard H52");
  });

  test("validation errors keep what the user typed and everything else", async ({
    page,
  }) => {
    await openCanvas(page);
    await taglineBox(page).fill("Kept next to an invalid name");
    const name = page.getByTestId("inspector-field-hero.name").getByRole("textbox");
    await name.fill("");
    await expect(page.getByTestId("notice-validation")).toBeVisible();
    await expect(name).toHaveValue("");
    await expect(taglineBox(page)).toHaveValue("Kept next to an invalid name");
    await expect(page.getByTestId("save-draft")).toBeDisabled();
    await name.fill("Nicole Garcia");
    await expect(page.getByTestId("notice-validation")).toHaveCount(0);
    await expect(taglineBox(page)).toHaveValue("Kept next to an invalid name");
  });
});

test.describe("Draft storage boundary (H0 not applied)", () => {
  test.skip(h0Applied, "Only meaningful while draft storage is unavailable.");

  test("Save Draft is off, nothing claims success, nothing is written, nothing can publish", async ({
    page,
  }) => {
    const writes = recordWrites(page);
    await openCanvas(page);
    await expect(page.getByTestId("draft-status-storage")).toContainText(
      "storage unavailable",
    );
    await taglineBox(page).fill("Local only H52");
    const save = page.getByTestId("save-draft");
    await expect(save).toBeDisabled();
    await expect(page.getByTestId("notice-saved")).toHaveCount(0);
    await expect(page.getByTestId("draft-status-changes")).not.toContainText("Saved as");
    await expect(page.getByTestId("draft-status-live")).toContainText("unchanged");
    // No control whose accessible name offers to publish.
    await expect(page.getByRole("button", { name: /^publish/i })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /^publish/i })).toHaveCount(0);
    // Edits are held in memory only (no browser-storage substitute).
    const stored = await page.evaluate(
      () => localStorage.length + sessionStorage.length,
    );
    expect(stored).toBe(0);
    expect(writes).toEqual([]);
  });
});

test.describe("Keyboard and accessibility", () => {
  test("Tab order: toolbar → notices → rail → zoom → inspector (the read-only preview and its links are not tab stops)", async ({
    page,
  }) => {
    await openCanvas(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    const order: string[] = [];
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      const stop = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return "(body)";
        if (el.tagName === "IFRAME") return "IFRAME";
        return el.getAttribute("data-testid") ?? el.tagName.toLowerCase();
      });
      order.push(stop);
      if (stop === "(body)" || stop === "tech-desk-button") break;
    }
    // The preview is a picture of the site: no stop for it or for its inert links.
    expect(order).not.toContain("IFRAME");
    const idx = (id: string) => order.indexOf(id);
    expect(idx("back-to-studio")).toBeGreaterThanOrEqual(0);
    expect(idx("back-to-studio")).toBeLessThan(idx("viewport-desktop"));
    expect(idx("viewport-mobile")).toBeLessThan(idx("section-nav-hero"));
    expect(idx("section-nav-toggle")).toBeLessThan(idx("preview-zoom"));
    expect(idx("preview-zoom")).toBeLessThan(idx("inspector-tab-content"));
    expect(idx("inspector-tab-content")).toBeLessThan(
      idx("inspector-panel-content"),
    );
    // No trap: a bounded number of presses always leaves the workspace.
    expect(order.length).toBeLessThan(40);
  });

  test("every keyboard stop in the workspace shows a visible focus indicator", async ({
    page,
  }) => {
    await openCanvas(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    const missing: string[] = [];
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      const probe = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const cs = getComputedStyle(el);
        const outline =
          cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2;
        const ring = cs.boxShadow !== "none";
        return {
          id: el.getAttribute("data-testid") ?? el.tagName.toLowerCase(),
          visible: outline || ring,
        };
      });
      if (!probe) break;
      if (!probe.visible) missing.push(probe.id);
    }
    expect(missing, "stops without a visible focus indicator").toEqual([]);
  });

  test("axe frame-focusable-content: skipping the preview frame hides no keyboard-operable content", async ({
    page,
  }) => {
    await openCanvas(page);
    const results = await new AxeBuilder({ page })
      .withRules(["frame-focusable-content"])
      .analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
    // Inside the frame nothing is tabbable.
    const frame = page.frames().find((f) => f.url().includes("preview-frame"));
    const tabbable = await frame!.evaluate(
      () =>
        [...document.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, summary")].filter(
          (el) => el.tabIndex >= 0,
        ).length,
    );
    expect(tabbable).toBe(0);
  });

  test("section rail is operable with Enter and Space and exposes its state", async ({
    page,
  }) => {
    await openCanvas(page);
    await page.getByTestId("section-nav-about").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("inspector-title")).toHaveText("About");
    await page.getByTestId("section-nav-contact").focus();
    await page.keyboard.press("Space");
    await expect(page.getByTestId("inspector-title")).toHaveText("Contact");
    await expect(page.getByTestId("section-nav-contact")).toHaveAttribute(
      "aria-current",
      "true",
    );
    await expect(page.getByRole("navigation", { name: "Homepage sections" })).toBeVisible();
    await expect(page.getByTestId("section-nav-toggle")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await expect(page.getByTestId("section-nav-toggle")).toHaveAccessibleName(
      "Expand section list",
    );
  });

  test("toolbar controls have accessible names and the status popover closes with Escape", async ({
    page,
  }) => {
    await openCanvas(page);
    await expect(page.getByTestId("back-to-studio")).toHaveAccessibleName(/Studio Overview/);
    await expect(page.getByTestId("viewport-desktop")).toHaveAccessibleName("desktop preview");
    await expect(page.getByTestId("viewport-mobile")).toHaveAccessibleName("mobile preview");
    await expect(page.getByTestId("status-details-toggle")).toHaveAccessibleName(
      /Status details/,
    );
    await expect(page.getByRole("group", { name: "Preview size" })).toBeVisible();
    await page.getByTestId("status-details-toggle").click();
    await expect(page.getByTestId("status-details")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("status-details")).toHaveCount(0);
  });

  for (const [section, tab] of [
    ["hero", "content"],
    ["hero", "appearance"],
    ["specialties", "content"],
    ["contact", "content"],
    ["contact", "settings"],
  ] as const) {
    test(`axe (WCAG 2.x A/AA): no violations in the workspace — ${section}/${tab}`, async ({
      page,
    }) => {
      await openCanvas(page);
      await page.getByTestId(`section-nav-${section}`).click();
      await page.getByTestId(`inspector-tab-${tab}`).click();
      const results = await new AxeBuilder({ page })
        .include('[data-testid="canvas-workspace"]')
        // The iframe renders the public website; the editor UI is what is audited here.
        .exclude("iframe")
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(
        results.violations.map((v) => ({
          id: v.id,
          nodes: v.nodes.slice(0, 3).map((n) => n.target.join(" ")),
        })),
      ).toEqual([]);
    });
  }

  test("axe: expanded section rail and open status popover have no violations", async ({
    page,
  }) => {
    await openCanvas(page);
    await page.getByTestId("section-nav-toggle").click();
    await page.getByTestId("status-details-toggle").click();
    const results = await new AxeBuilder({ page })
      .include('[data-testid="canvas-workspace"]')
      .exclude("iframe")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });

  test("browser zoom 200%: toolbar actions stay reachable and the page does not scroll sideways", async ({
    page,
  }) => {
    // 200% browser zoom at 1440x900 ≈ a 720x450 CSS viewport.
    await page.setViewportSize({ width: 720, height: 450 });
    await openCanvas(page);
    for (const id of [
      "back-to-studio",
      "viewport-desktop",
      "viewport-mobile",
      "save-draft",
    ]) {
      await page.getByTestId(id).scrollIntoViewIfNeeded();
      await expect(page.getByTestId(id)).toBeVisible();
    }
    const overflowX = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    );
    expect(overflowX).toBe(false);
  });
});
