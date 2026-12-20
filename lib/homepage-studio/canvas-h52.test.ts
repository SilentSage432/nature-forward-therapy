import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  HOMEPAGE_STUDIO_PREVIEW_FRAME_PATH,
  supportDeskPlacementForPath,
} from "@/lib/homepage-studio/canvas-layout";

/**
 * NFT-STUDIO-009-H5.2 — Editor-role clearance, history guard and accessibility
 * corrections. Pure placement logic plus source-contract checks. These do NOT
 * prove rendered behaviour; the Playwright specs in e2e/studio-canvas do.
 */

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
function read(rel: string): string {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}
function readCode(rel: string): string {
  return read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("H5.2 Tech Desk placement", () => {
  it("moves to the section rail only on the canvas editor", () => {
    assert.equal(supportDeskPlacementForPath("/admin/studio/canvas"), "canvas-rail");
    assert.equal(supportDeskPlacementForPath("/admin/studio/canvas/"), "canvas-rail");
  });

  it("never renders admin chrome inside the private preview frame", () => {
    assert.equal(HOMEPAGE_STUDIO_PREVIEW_FRAME_PATH, "/admin/studio/preview-frame");
    assert.equal(
      supportDeskPlacementForPath("/admin/studio/preview-frame/document"),
      "hidden",
    );
    assert.equal(supportDeskPlacementForPath("/admin/studio/preview-frame"), "hidden");
  });

  it("keeps the existing pill everywhere else (and for look-alike paths)", () => {
    for (const p of [
      "/admin",
      "/admin/studio",
      "/admin/studio/design",
      "/admin/studio/canvas-old",
      "/admin/studio/preview-framework",
      "/admin/profile",
      "",
      null,
      undefined,
    ]) {
      assert.equal(supportDeskPlacementForPath(p), "default", String(p));
    }
  });

  it("authorization is untouched: the host still gates on EDITOR / Preview Editor View", () => {
    const host = readCode("components/admin/AdminSupportChatHost.tsx");
    assert.match(host, /session\?\.user\?\.role === "EDITOR"/);
    assert.match(host, /mustChangePassword === true/);
    assert.match(host, /\(isEditor \|\| previewEditor\)/);
    // placement is decided only AFTER the authorization early-return
    assert.ok(host.indexOf("if (!show) return null") < host.indexOf("const placement = supportDeskPlacementForPath"));
  });

  it("drawer: compact rail button keeps the full accessible name and a stable test id", () => {
    const drawer = read("components/admin/SupportChatDrawer.tsx");
    assert.match(drawer, /aria-label="Need Help \/ Chat with Dev"/);
    assert.match(drawer, /data-testid="tech-desk-button"/);
    assert.match(drawer, /canvas-rail/);
  });

  it("drawer: Escape closes and focus returns to the opener", () => {
    const drawer = readCode("components/admin/SupportChatDrawer.tsx");
    assert.match(drawer, /event\.key === "Escape"/);
    assert.match(drawer, /triggerRef\.current\?\.focus\(\)/);
    assert.match(drawer, /closeRef\.current\?\.focus\(\)/);
  });
});

describe("H5.2 unsaved-change navigation guard", () => {
  const ws = readCode("components/admin/studio/CanvasDesignWorkspace.tsx");

  it("guards browser Back/Forward only while edits are unsaved", () => {
    assert.match(ws, /addEventListener\("popstate"/);
    assert.match(ws, /removeEventListener\("popstate"/);
    assert.match(ws, /if \(!dirty\) return;[\s\S]{0,200}pushGuardEntry/);
    assert.match(ws, /\}, \[dirty\]\);/);
  });

  it("asks before leaving through history and does not double-prompt afterwards", () => {
    assert.match(ws, /setConfirm\("leave-history"\)/);
    assert.match(ws, /window\.history\.go\(-2\)/);
    assert.match(ws, /leavingRef\.current = true/);
    assert.match(ws, /if \(leavingRef\.current\) return;/);
  });

  it("does not touch application-wide navigation", () => {
    for (const rel of [
      "components/admin/AdminShell.tsx",
      "components/admin/AdminSidebar.tsx",
      "components/admin/AdminHeader.tsx",
    ]) {
      assert.doesNotMatch(read(rel), /popstate|nftCanvasLeaveGuard/, rel);
    }
  });

  it("no browser storage substitute for drafts", () => {
    for (const rel of [
      "components/admin/studio/CanvasDesignWorkspace.tsx",
      "components/admin/studio/CanvasContextualInspector.tsx",
      "components/admin/studio/CanvasPlacementEditor.tsx",
      "components/admin/studio/CanvasButtonsTool.tsx",
      "components/admin/studio/CanvasInspectorField.tsx",
    ]) {
      assert.doesNotMatch(readCode(rel), /localStorage|sessionStorage|indexedDB/, rel);
    }
  });
});

describe("H5.2 accessibility corrections", () => {
  it("inspector helper text and counters use the readable sage token (no sage-dark text)", () => {
    for (const rel of [
      "components/admin/studio/CanvasInspectorField.tsx",
      "components/admin/studio/CanvasContextualInspector.tsx",
      "components/admin/studio/CanvasPlacementEditor.tsx",
      "components/admin/studio/CanvasSectionNavigator.tsx",
      "components/admin/studio/CanvasButtonsTool.tsx",
      "components/admin/studio/HomepageStudioArticlePreview.tsx",
    ]) {
      assert.doesNotMatch(readCode(rel), /text-sage-dark/, rel);
    }
  });

  it("inspector inputs show a real focus ring (outline-none kills outline utilities in Tailwind v4)", () => {
    const field = readCode("components/admin/studio/CanvasInspectorField.tsx");
    assert.match(field, /focus-visible:ring-2/);
    assert.doesNotMatch(field, /outline-none[^"]*focus-visible:outline /);
  });

  it("inspector tabs support Home and End as well as arrows", () => {
    const inspector = readCode("components/admin/studio/CanvasContextualInspector.tsx");
    assert.match(inspector, /event\.key === "Home"/);
    assert.match(inspector, /event\.key === "End"/);
  });

  it("the read-only preview is skipped by Tab and its inert links are not tabbable inside the frame", () => {
    const frame = readCode("components/admin/studio/HomepageStudioPreviewFrameClient.tsx");
    assert.match(frame, /element\.tabIndex = -1/);
    assert.match(frame, /new MutationObserver\(removeTabStops\)/);
    assert.match(frame, /observer\.disconnect\(\)/);
    // The frame is skipped only because nothing inside it is tabbable (axe
    // `frame-focusable-content`), and only in canvas mode.
    const pane = readCode("components/admin/studio/HomepageStudioPreviewPane.tsx");
    assert.match(pane, /tabIndex=\{isCanvas \? -1 : undefined\}/);
  });

  it("an expanded rail button is named by its visible text (label-in-name)", () => {
    const nav = readCode("components/admin/studio/CanvasSectionNavigator.tsx");
    assert.match(nav, /aria-label=\{expanded \? undefined :/);
  });
});
