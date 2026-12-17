import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  CANVAS_INSPECTOR_MAX_PX,
  CANVAS_INSPECTOR_MIN_PX,
  CANVAS_NAV_COLLAPSED_PX,
  CANVAS_NAV_EXPANDED_PX,
  HOMEPAGE_STUDIO_CANVAS_PATH,
  canvasColumnBudget,
  canvasInspectorWidthPx,
  isHomepageStudioCanvasPath,
} from "@/lib/homepage-studio/canvas-layout";
import {
  HOMEPAGE_STUDIO_PREVIEW_ZOOM_OPTIONS,
  computeHomepageStudioPreviewLayout,
  getHomepageStudioPreviewViewport,
  isHomepageStudioPreviewZoomId,
} from "@/lib/homepage-studio/preview-viewport";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
function read(rel: string): string {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}
/** Source with comments removed so contract checks inspect real code only. */
function readCode(rel: string): string {
  return read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const DESKTOP = getHomepageStudioPreviewViewport("desktop").logicalWidthPx;
const MOBILE = getHomepageStudioPreviewViewport("mobile").logicalWidthPx;

describe("H5.1 preview layout (scaling)", () => {
  it("fit scale honours the measured width exactly — no floor that overflows", () => {
    for (const available of [200, 280, 320, 500, 880, 1014, 1280, 1424, 2400]) {
      const layout = computeHomepageStudioPreviewLayout({
        availableWidthPx: available,
        availableHeightPx: 700,
        logicalWidthPx: DESKTOP,
        zoomId: "fit",
      });
      assert.ok(layout.scaledWidthPx <= available + 0.0001, `overflow at ${available}`);
      assert.equal(layout.needsHorizontalScroll, false);
      assert.ok(layout.scale <= 1);
    }
  });

  it("regression: a 280px canvas no longer produces a 320px frame", () => {
    const layout = computeHomepageStudioPreviewLayout({
      availableWidthPx: 280,
      availableHeightPx: 700,
      logicalWidthPx: DESKTOP,
      zoomId: "fit",
    });
    assert.ok(layout.scaledWidthPx <= 280);
    assert.ok(layout.scale < 0.25);
  });

  it("distinguishes page width, scale factor, and available canvas width", () => {
    const layout = computeHomepageStudioPreviewLayout({
      availableWidthPx: 880,
      availableHeightPx: 640,
      logicalWidthPx: DESKTOP,
      zoomId: "fit",
    });
    assert.equal(layout.logicalWidthPx, 1280);
    assert.equal(layout.availableWidthPx, 880);
    assert.equal(layout.scale, 880 / 1280);
    assert.equal(layout.scaledWidthPx, 880);
    assert.equal(layout.fitScale, layout.scale);
  });

  it("never upscales in fit mode; wide canvases centre a 1:1 page", () => {
    const layout = computeHomepageStudioPreviewLayout({
      availableWidthPx: 1900,
      availableHeightPx: 900,
      logicalWidthPx: DESKTOP,
      zoomId: "fit",
    });
    assert.equal(layout.scale, 1);
    assert.equal(layout.scaledWidthPx, 1280);
  });

  it("mobile preview keeps 390px logical width and renders 1:1 when it fits", () => {
    const layout = computeHomepageStudioPreviewLayout({
      availableWidthPx: 880,
      availableHeightPx: 640,
      logicalWidthPx: MOBILE,
      zoomId: "fit",
    });
    assert.equal(layout.logicalWidthPx, 390);
    assert.equal(layout.scale, 1);
    assert.equal(layout.needsHorizontalScroll, false);
  });

  it("fills the measured height: logical frame height = visual height / scale", () => {
    const layout = computeHomepageStudioPreviewLayout({
      availableWidthPx: 640,
      availableHeightPx: 600,
      logicalWidthPx: DESKTOP,
      zoomId: "fit",
    });
    assert.equal(layout.visualHeightPx, 600);
    assert.equal(layout.logicalHeightPx, 600 / 0.5);
  });

  it("explicit zoom is honoured and reports horizontal scroll instead of clipping silently", () => {
    const zoom100 = computeHomepageStudioPreviewLayout({
      availableWidthPx: 880,
      availableHeightPx: 640,
      logicalWidthPx: DESKTOP,
      zoomId: "100",
    });
    assert.equal(zoom100.scale, 1);
    assert.equal(zoom100.needsHorizontalScroll, true);
    assert.equal(zoom100.fitScale, 880 / 1280);

    const zoom50 = computeHomepageStudioPreviewLayout({
      availableWidthPx: 880,
      availableHeightPx: 640,
      logicalWidthPx: DESKTOP,
      zoomId: "50",
    });
    assert.equal(zoom50.scale, 0.5);
    assert.equal(zoom50.needsHorizontalScroll, false);
  });

  it("is explicitly unmeasured until both dimensions are known", () => {
    for (const [w, h] of [
      [0, 0],
      [800, 0],
      [0, 600],
    ]) {
      const layout = computeHomepageStudioPreviewLayout({
        availableWidthPx: w,
        availableHeightPx: h,
        logicalWidthPx: DESKTOP,
        zoomId: "fit",
      });
      assert.equal(layout.measured, false);
    }
    assert.equal(
      computeHomepageStudioPreviewLayout({
        availableWidthPx: 800,
        availableHeightPx: 600,
        logicalWidthPx: DESKTOP,
        zoomId: "fit",
      }).measured,
      true,
    );
  });

  it("tolerates invalid measurements without NaN", () => {
    const layout = computeHomepageStudioPreviewLayout({
      availableWidthPx: Number.NaN,
      availableHeightPx: Number.POSITIVE_INFINITY,
      logicalWidthPx: DESKTOP,
      zoomId: "fit",
    });
    assert.equal(Number.isFinite(layout.scale), true);
    assert.equal(layout.measured, false);
  });

  it("zoom ids are a closed set", () => {
    assert.deepEqual(
      HOMEPAGE_STUDIO_PREVIEW_ZOOM_OPTIONS.map((option) => option.id),
      ["fit", "50", "75", "100"],
    );
    assert.equal(isHomepageStudioPreviewZoomId("fit"), true);
    assert.equal(isHomepageStudioPreviewZoomId("200"), false);
    assert.equal(isHomepageStudioPreviewZoomId(undefined), false);
  });
});

describe("H5.1 spatial budget at the supported laptop/desktop sizes", () => {
  const sizes = [1280, 1440, 1920];

  it("the canvas is the dominant column (≥ 65% of the window) at every supported width", () => {
    for (const width of sizes) {
      const budget = canvasColumnBudget(width, false);
      assert.ok(
        budget.canvasColumnPx / width >= 0.65,
        `${width}: canvas ${budget.canvasColumnPx}px is ${(budget.canvasColumnPx / width).toFixed(2)}`,
      );
      assert.equal(
        budget.navPx + budget.inspectorPx + budget.canvasColumnPx,
        width,
      );
    }
  });

  it("the canvas stays dominant even with the section list expanded", () => {
    for (const width of sizes) {
      const budget = canvasColumnBudget(width, true);
      assert.ok(budget.canvasColumnPx / width >= 0.55, `${width}`);
    }
  });

  it("a desktop preview is legible (≥ 65% scale) at 1280 and larger", () => {
    for (const width of sizes) {
      const budget = canvasColumnBudget(width, false);
      const layout = computeHomepageStudioPreviewLayout({
        availableWidthPx: budget.previewAvailablePx,
        availableHeightPx: 640,
        logicalWidthPx: DESKTOP,
        zoomId: "fit",
      });
      assert.ok(layout.scale >= 0.65, `${width}: scale ${layout.scale}`);
      assert.ok(layout.scaledWidthPx <= budget.previewAvailablePx);
    }
  });

  it("preview never overlaps the inspector: scaled width ≤ available canvas width", () => {
    for (let width = 1024; width <= 2560; width += 64) {
      const budget = canvasColumnBudget(width, false);
      const layout = computeHomepageStudioPreviewLayout({
        availableWidthPx: budget.previewAvailablePx,
        availableHeightPx: 600,
        logicalWidthPx: DESKTOP,
        zoomId: "fit",
      });
      assert.ok(layout.scaledWidthPx <= budget.previewAvailablePx + 0.0001, `${width}`);
    }
  });

  it("the inspector is clamped, so it cannot swallow the canvas on wide screens", () => {
    assert.equal(canvasInspectorWidthPx(800), CANVAS_INSPECTOR_MIN_PX);
    assert.equal(canvasInspectorWidthPx(3840), CANVAS_INSPECTOR_MAX_PX);
    assert.ok(canvasInspectorWidthPx(1440) > CANVAS_INSPECTOR_MIN_PX);
    assert.ok(CANVAS_NAV_COLLAPSED_PX < CANVAS_NAV_EXPANDED_PX);
  });
});

describe("H5.1 dedicated editing shell — route scoping", () => {
  it("matches only the canvas route and its sub-paths", () => {
    assert.equal(isHomepageStudioCanvasPath("/admin/studio/canvas"), true);
    assert.equal(isHomepageStudioCanvasPath("/admin/studio/canvas/"), true);
    assert.equal(isHomepageStudioCanvasPath("/admin/studio/canvas/anything"), true);
  });

  it("does not match any other route (Overview, Design, frames, admin, look-alikes)", () => {
    for (const other of [
      "/admin",
      "/admin/studio",
      "/admin/studio/design",
      "/admin/studio/history",
      "/admin/studio/media",
      "/admin/studio/preview-frame",
      "/admin/studio/preview-frame/document",
      "/admin/studio/canvasx",
      "/admin/studio/canvas-old",
      "/admin/users",
      "/",
      "",
    ]) {
      assert.equal(isHomepageStudioCanvasPath(other), false, other);
    }
    assert.equal(isHomepageStudioCanvasPath(null), false);
    assert.equal(isHomepageStudioCanvasPath(undefined), false);
    assert.equal(HOMEPAGE_STUDIO_CANVAS_PATH, "/admin/studio/canvas");
  });

  it("AdminShell keeps its global layout and only adds a path-scoped branch", () => {
    const shell = readCode("components/admin/AdminShell.tsx");
    // Global admin layout untouched.
    assert.match(shell, /mx-auto grid max-w-6xl/);
    assert.match(shell, /lg:grid-cols-\[240px_1fr\]/);
    assert.match(shell, /<AdminSidebar/);
    assert.match(shell, /<AdminHeader/);
    // New branch is route-scoped via the shared helper and precedes the admin chrome.
    assert.match(shell, /isHomepageStudioCanvasPath\(pathname\)/);
    const branchIdx = shell.indexOf("isHomepageStudioCanvasPath(pathname)");
    const headerIdx = shell.indexOf("<AdminHeader");
    assert.ok(branchIdx > 0 && branchIdx < headerIdx);
    // The branch keeps the same auth/loading gates (they run before it).
    assert.ok(shell.indexOf('status === "unauthenticated"') < branchIdx);
    assert.ok(shell.indexOf("showForcePassword ? <ForcePasswordModal") > 0);
    // No second auth system.
    assert.doesNotMatch(shell, /from "@\/lib\/auth"/);
  });

  it("Studio layout keeps its role gate and gives the canvas a bare wrapper", () => {
    const layout = readCode("app/admin/studio/layout.tsx");
    assert.match(layout, /isEditor\(session\?\.user\?\.role\)/);
    assert.match(layout, /redirect\("\/login"\)/);
    assert.match(layout, /isHomepageStudioCanvasPath\(pathname\)/);
    assert.match(layout, /space-y-6/); // other Studio routes keep stacked spacing
  });

  it("the canvas page keeps flag-first gating and still never replaces Design", () => {
    const page = readCode("app/admin/studio/canvas/page.tsx");
    assert.match(page, /requireHomepageStudioCanvasAccess\("\/admin\/studio\/canvas"\)/);
    const design = readCode("app/admin/studio/design/page.tsx");
    assert.doesNotMatch(design, /canvas/i);
    const flags = readCode("lib/homepage-studio/flags.ts");
    assert.match(flags, /HOMEPAGE_STUDIO_PRIVATE_PREVIEW/);
  });
});

describe("H5.1 workspace layout contracts (source)", () => {
  const workspace = readCode("components/admin/studio/CanvasDesignWorkspace.tsx");
  const inspector = readCode("components/admin/studio/CanvasContextualInspector.tsx");
  const navigator = readCode("components/admin/studio/CanvasSectionNavigator.tsx");
  const pane = readCode("components/admin/studio/HomepageStudioPreviewPane.tsx");

  it("the editor is viewport-bound with no width cap and no stacked page scroll", () => {
    assert.doesNotMatch(workspace, /max-w-6xl/);
    assert.match(workspace, /lg:h-dvh/);
    assert.match(workspace, /lg:overflow-hidden/);
  });

  it("has a compact toolbar with a route back to Studio Overview", () => {
    assert.match(workspace, /data-testid="canvas-toolbar"/);
    assert.match(workspace, /HOMEPAGE_STUDIO_OVERVIEW_PATH/);
    assert.match(workspace, /data-testid="back-to-studio"/);
  });

  it("guards in-app navigation away from unsaved edits", () => {
    assert.match(workspace, /if \(dirty\)/);
    assert.match(workspace, /setConfirm\("leave"\)/);
    assert.match(workspace, /data-testid="leave-confirm"/);
  });

  it("always shows draft-vs-live state and never implies saving publishes", () => {
    assert.match(workspace, /data-testid="draft-status-storage"/);
    assert.match(workspace, /data-testid="draft-status-live"/);
    assert.match(workspace, /Live site: unchanged/);
    assert.match(workspace, /Draft \(private\)/);
    assert.match(workspace, /This does not publish anything|never publishes/);
    assert.doesNotMatch(workspace, /Publish(?! anything)/);
  });

  it("keeps every H5 notice and action test id (state semantics unchanged)", () => {
    for (const id of [
      "notice-invalid-draft",
      "notice-unauthorized",
      "notice-unavailable",
      "notice-not-initialized",
      "notice-drift",
      "notice-saved",
      "notice-save-unavailable",
      "notice-save-error",
      "notice-conflict",
      "notice-validation",
      "ensure-draft",
      "save-draft",
      "discard-local",
      "conflict-use-remote",
      "conflict-keep-mine",
      "viewport-",
    ]) {
      assert.ok(workspace.includes(id), id);
    }
  });

  it("the inspector scrolls independently and has no viewport-height guess", () => {
    assert.doesNotMatch(inspector, /calc\(100dvh-16rem\)/);
    assert.match(inspector, /overflow-y-auto/);
    assert.match(inspector, /flex h-full min-h-0 flex-col/);
    // Positioned scroll container: contains the sr-only radio inputs used by the
    // design controls, which would otherwise inflate the document's scroll height.
    assert.match(inspector, /relative min-h-0 flex-1 space-y-5 overflow-y-auto/);
  });

  it("the preview pane no longer guesses a viewport-based stage height or floors the scale", () => {
    assert.doesNotMatch(pane, /clamp\(640px/);
    assert.match(pane, /canvasLayout/);
    const viewport = readCode("lib/homepage-studio/preview-viewport.ts");
    assert.doesNotMatch(viewport, /Math\.max\(0\.25/);
  });

  it("the section rail is keyboard-operable with labelled, stateful controls", () => {
    assert.match(navigator, /<button/);
    // H5.2: expanded buttons are named by their visible text (label-in-name).
    assert.match(navigator, /aria-label=\{expanded \? undefined : `\$\{entry\.label\}/);
    assert.match(navigator, /aria-current=/);
    assert.match(navigator, /aria-expanded=\{expanded\}/);
    assert.match(navigator, /aria-controls=\{listId\}/);
    assert.match(navigator, /focus-visible:outline/);
    assert.doesNotMatch(navigator, /onMouse|onPointer/);
  });

  it("toolbar controls expose focus indicators and accessible names", () => {
    assert.match(workspace, /focus-visible:outline-gold/);
    assert.match(workspace, /aria-pressed=\{active\}/);
    assert.match(workspace, /aria-label="Preview size"/);
    assert.match(workspace, /aria-expanded=\{detailsOpen\}/);
    assert.match(workspace, /<select/);
  });

  it("layout work did not touch protocol, document model, or draft service semantics", () => {
    const protocol = readCode("lib/homepage-studio/preview-protocol.ts");
    assert.match(protocol, /nft-homepage-studio-preview/);
    assert.match(protocol, /HOMEPAGE_STUDIO_PREVIEW_SET_SELECTION/);
    assert.doesNotMatch(workspace, /@\/lib\/prisma|from "@prisma\/client"/);
    assert.doesNotMatch(workspace, /revalidate|publish\(/i);
  });
});
