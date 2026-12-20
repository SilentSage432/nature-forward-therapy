/**
 * NFT-STUDIO-009-H7-F — Studio navigation.
 *
 * Homepage appears only when the existing private-preview gate is on.
 * Theme keeps the Design route. No database and no publication.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import {
  studioHomepageEntry,
  studioNavigationItems,
} from "@/components/admin/studio/studio-navigation";
import { isStudioHomepageNavEnabled } from "@/components/admin/studio/studio-navigation-gate";
import { HOMEPAGE_STUDIO_PRIVATE_PREVIEW_ENV } from "@/lib/homepage-studio/flags";
import { assertHomepageStudioPrivatePreviewMountReady } from "@/lib/homepage-studio/preview-activation";
import { canAccessAdminPath } from "@/lib/rbac";

const ORIGINAL_PREVIEW = process.env[HOMEPAGE_STUDIO_PRIVATE_PREVIEW_ENV];

function read(rel: string): string {
  return readFileSync(rel, "utf8");
}

function labels(enabled: boolean): string[] {
  return studioNavigationItems(enabled).map((item) => item.label);
}

afterEach(() => {
  if (ORIGINAL_PREVIEW === undefined) {
    delete process.env[HOMEPAGE_STUDIO_PRIVATE_PREVIEW_ENV];
  } else {
    process.env[HOMEPAGE_STUDIO_PRIVATE_PREVIEW_ENV] = ORIGINAL_PREVIEW;
  }
});

describe("H7-F studio navigation items", () => {
  it("shows Homepage and links it to the canvas when the gate is on", () => {
    process.env[HOMEPAGE_STUDIO_PRIVATE_PREVIEW_ENV] = "1";
    assert.equal(isStudioHomepageNavEnabled(), true);
    const items = studioNavigationItems(isStudioHomepageNavEnabled());
    assert.deepEqual(labels(true), [
      "Overview",
      "Homepage",
      "Theme",
      "Media",
      "History",
    ]);
    const homepage = items.find((item) => item.id === "homepage");
    assert.equal(homepage?.href, "/admin/studio/canvas");
    assert.equal(homepage?.label, "Homepage");
    const entry = studioHomepageEntry(true);
    assert.equal(entry?.title, "Homepage");
    assert.equal(entry?.href, "/admin/studio/canvas");
    assert.match(entry?.summary ?? "", /Visual homepage editing/);
    assert.match(entry?.detail ?? "", /Private draft/);
    assert.match(entry?.detail ?? "", /does not change the live site/);
  });

  it("hides Homepage from navigation and Overview when the gate is off", () => {
    delete process.env[HOMEPAGE_STUDIO_PRIVATE_PREVIEW_ENV];
    assert.equal(isStudioHomepageNavEnabled(), false);
    assert.equal(studioHomepageEntry(false), null);
    assert.deepEqual(labels(false), ["Overview", "Theme", "Media", "History"]);
    assert.equal(
      studioNavigationItems(false).some((item) => item.id === "homepage"),
      false,
    );
    const mount = assertHomepageStudioPrivatePreviewMountReady();
    assert.equal(mount.ok, false);
    if (!mount.ok) assert.equal(mount.code, "PRIVATE_PREVIEW_FLAG_DISABLED");
  });

  it("uses the canvas flag parser: 1 and surrounding spaces enable; true, unset, and quoted 1 do not", () => {
    const disabled = [undefined, "true", '"1"', "0", ""] as const;
    for (const value of disabled) {
      if (value === undefined) {
        delete process.env[HOMEPAGE_STUDIO_PRIVATE_PREVIEW_ENV];
      } else {
        process.env[HOMEPAGE_STUDIO_PRIVATE_PREVIEW_ENV] = value;
      }
      assert.equal(isStudioHomepageNavEnabled(), false, `value ${value}`);
      assert.equal(studioHomepageEntry(isStudioHomepageNavEnabled()), null);
    }

    process.env[HOMEPAGE_STUDIO_PRIVATE_PREVIEW_ENV] = " 1 ";
    assert.equal(isStudioHomepageNavEnabled(), true);
    assert.equal(assertHomepageStudioPrivatePreviewMountReady().ok, true);
    assert.equal(
      studioNavigationItems(isStudioHomepageNavEnabled()).some(
        (item) => item.href === "/admin/studio/canvas",
      ),
      true,
    );

    process.env[HOMEPAGE_STUDIO_PRIVATE_PREVIEW_ENV] = "1";
    assert.equal(isStudioHomepageNavEnabled(), true);
  });

  it("keeps Theme on the existing Design route and keeps the other sections", () => {
    const items = studioNavigationItems(true);
    const theme = items.find((item) => item.id === "theme");
    assert.equal(theme?.label, "Theme");
    assert.equal(theme?.href, "/admin/studio/design");
    assert.equal(items.some((item) => item.label === "Design"), false);
    assert.equal(items.find((item) => item.id === "overview")?.href, "/admin/studio");
    assert.equal(items.find((item) => item.id === "media")?.href, "/admin/studio/media");
    assert.equal(items.find((item) => item.id === "history")?.href, "/admin/studio/history");
  });
});

describe("H7-F navigation source contracts", () => {
  it("reads the flag on the server and passes a boolean into the client nav", () => {
    const subnav = read("components/admin/studio/StudioSubnav.tsx");
    const header = read("components/admin/studio/StudioShellHeader.tsx");
    const gate = read("components/admin/studio/studio-navigation-gate.ts");
    const pure = read("components/admin/studio/studio-navigation.ts");
    const overview = read("app/admin/studio/page.tsx");
    const design = read("app/admin/studio/design/page.tsx");

    assert.match(gate, /isHomepageStudioPrivatePreviewEnabled\(\)/);
    assert.doesNotMatch(pure, /process\.env|isHomepageStudioPrivatePreviewEnabled/);
    assert.doesNotMatch(subnav, /process\.env|studio-navigation-gate/);
    assert.doesNotMatch(header, /process\.env|studio-navigation-gate/);
    assert.match(overview, /isStudioHomepageNavEnabled\(\)/);
    assert.match(overview, /<StudioHomepageEntry/);
    assert.match(design, /isStudioHomepageNavEnabled\(\)/);
    assert.match(design, /title="Theme"/);
    assert.doesNotMatch(design, /canvas/i);
    assert.doesNotMatch(overview, /homepage-studio/);
    assert.doesNotMatch(design, /homepage-studio/);
  });

  it("does not grant access by itself; Studio role checks stay in place", () => {
    const layout = read("app/admin/studio/layout.tsx");
    const canvas = read("app/admin/studio/canvas/page.tsx");
    const gate = read("components/admin/studio/studio-navigation-gate.ts");
    assert.match(layout, /isEditor\(session\?\.user\?\.role\)/);
    assert.match(layout, /redirect\("\/login"\)/);
    assert.match(canvas, /requireHomepageStudioCanvasAccess\("\/admin\/studio\/canvas"\)/);
    assert.doesNotMatch(gate, /canAccessAdminPath|redirect\(/);
    assert.equal(canAccessAdminPath("EDITOR", "/admin/studio/canvas"), true);
    assert.equal(canAccessAdminPath("EDITOR", "/admin/studio/design"), true);
    assert.equal(canAccessAdminPath("DEVELOPER", "/admin/studio"), true);
    assert.equal(canAccessAdminPath(null, "/admin/studio/canvas"), false);
  });

  it("leaves the canvas full-width with its Overview return link", () => {
    const shell = read("components/admin/AdminShell.tsx");
    const workspace = read("components/admin/studio/CanvasDesignWorkspace.tsx");
    const layout = read("app/admin/studio/layout.tsx");
    const branch = shell.indexOf("isHomepageStudioCanvasPath(pathname)");
    const sidebar = shell.indexOf("<AdminSidebar");
    assert.ok(branch > 0 && sidebar > branch);
    assert.match(layout, /isHomepageStudioCanvasPath\(pathname\)/);
    assert.match(workspace, /lg:h-dvh/);
    assert.match(workspace, /data-testid="back-to-studio"/);
    assert.match(workspace, /Studio Overview/);
    assert.doesNotMatch(workspace, /StudioSubnav/);
  });

  it("does not add a homepage publication control", () => {
    const files = [
      "components/admin/studio/studio-navigation.ts",
      "components/admin/studio/studio-navigation-gate.ts",
      "components/admin/studio/StudioSubnav.tsx",
      "components/admin/studio/StudioShellHeader.tsx",
      "components/admin/studio/StudioHomepageEntry.tsx",
      "app/admin/studio/page.tsx",
    ];
    for (const file of files) {
      const source = read(file);
      assert.doesNotMatch(
        source,
        /publishSiteDesign|publishHomepageStudio|commitButtons|buttonsCommit|HOMEPAGE_STUDIO_PUBLISH|HOMEPAGE_STUDIO_BUTTONS_PUBLISH/,
        file,
      );
    }
    const canvas = read("app/admin/studio/canvas/page.tsx");
    assert.match(canvas, /isHomepageStudioButtonsPublishEnabled\(\)/);
    assert.match(canvas, /: null/);
    const editor = read("components/admin/studio/DesignEditor.tsx");
    assert.match(editor, /homepageNavEnabled/);
    assert.match(editor, /title="Theme"/);
    assert.doesNotMatch(editor, /studio-navigation-gate/);
  });
});
