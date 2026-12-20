/**
 * NFT-STUDIO-009-H6-L — cache-only recovery.
 * No database. The refresh function is injected. Publication is not called.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import {
  HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV,
} from "@/lib/homepage-studio/flags";
import {
  PUBLISHED_BUTTON_REFRESH_FORBIDDEN,
  PUBLISHED_BUTTON_REFRESH_REQUESTED,
  PUBLISHED_BUTTON_REFRESH_UNAUTHENTICATED,
  PUBLISHED_BUTTON_REFRESH_UNCERTAIN,
  recoverPublishedButtonCaches,
} from "@/lib/published-button-recovery";
import {
  PUBLISHED_BUTTON_CACHE_PATHS,
  PUBLISHED_BUTTON_CACHE_TAG,
} from "@/lib/published-button-refresh";

const editor = { user: { id: "editor-1", email: "editor@example.test", role: "EDITOR" as const } };
const developer = { user: { id: "dev-1", email: "dev@example.test", role: "DEVELOPER" as const } };

describe("published button cache recovery", () => {
  it("rejects a signed-out session and does not refresh", () => {
    let calls = 0;
    const result = recoverPublishedButtonCaches(null, () => {
      calls += 1;
      return "requested";
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "UNAUTHENTICATED");
    assert.equal(result.message, PUBLISHED_BUTTON_REFRESH_UNAUTHENTICATED);
    assert.equal(calls, 0);
  });

  it("rejects a role that cannot edit and does not refresh", () => {
    let calls = 0;
    const result = recoverPublishedButtonCaches(
      { user: { id: "reader-1", email: "reader@example.test", role: "READER" } },
      () => {
        calls += 1;
        return "requested";
      },
    );
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "FORBIDDEN");
    assert.equal(result.message, PUBLISHED_BUTTON_REFRESH_FORBIDDEN);
    assert.equal(calls, 0);
  });

  it("lets an editor or a developer request the fixed caches once", () => {
    let calls = 0;
    for (const session of [editor, developer]) {
      const result = recoverPublishedButtonCaches(session, () => {
        calls += 1;
        return "requested";
      });
      assert.equal(result.ok, true);
      if (result.ok) assert.equal(result.code, "REQUESTED");
      assert.equal(result.message, PUBLISHED_BUTTON_REFRESH_REQUESTED);
      assert.match(result.message, /not been independently confirmed/);
    }
    assert.equal(calls, 2);
    assert.equal(PUBLISHED_BUTTON_CACHE_TAG, "published-buttons");
    assert.deepEqual(
      PUBLISHED_BUTTON_CACHE_PATHS.map((target) => target.path),
      ["/", "/articles/[slug]"],
    );
  });

  it("reports a failed refresh without asking for another publication", () => {
    const thrown = recoverPublishedButtonCaches(editor, () => {
      throw new Error("revalidate failed: postgres password=secret");
    });
    const uncertain = recoverPublishedButtonCaches(editor, () => "uncertain");
    for (const result of [thrown, uncertain]) {
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.code, "UNCERTAIN");
      assert.equal(result.message, PUBLISHED_BUTTON_REFRESH_UNCERTAIN);
      assert.equal(result.message.includes("secret"), false);
      assert.equal(result.message.includes("republish"), false);
    }
  });

  it("stays available when the publication flag is off", () => {
    const previous = process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV];
    delete process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV];
    try {
      const result = recoverPublishedButtonCaches(editor, () => "requested");
      assert.equal(result.ok, true);
    } finally {
      if (previous === undefined) delete process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV];
      else process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV] = previous;
    }
  });

  it("does not publish, and the visible controls send no cache target", () => {
    const action = fs.readFileSync("lib/actions/published-button-recovery.ts", "utf8");
    const recovery = fs.readFileSync("lib/published-button-recovery.ts", "utf8");
    const button = fs.readFileSync("components/admin/RefreshPublicButtonCache.tsx", "utf8");
    const route = fs.readFileSync("app/api/admin/revalidate/route.ts", "utf8");
    const workspace = fs.readFileSync("components/admin/studio/CanvasDesignWorkspace.tsx", "utf8");
    for (const source of [action, recovery, button]) {
      assert.equal(source.includes("publishHomepageStudioButtons"), false);
      assert.equal(source.includes("commitButtonsPublication"), false);
      assert.equal(source.includes("HOMEPAGE_STUDIO_BUTTONS_PUBLISH"), false);
    }
    assert.match(action, /refreshPublishedButtonsCacheAction\(\)/);
    assert.match(button, /refreshPublishedButtonsCacheAction\(\)/);
    assert.equal(button.includes("generation"), false);
    assert.match(route, /invalidatePublishedButtonCaches\(\)/);
    assert.match(workspace, /<RefreshPublicButtonCache \/>/);
    const commitGate = workspace.indexOf("buttonsCommit ?");
    const refresh = workspace.indexOf("<RefreshPublicButtonCache />");
    assert.ok(commitGate > -1 && refresh > commitGate);
  });
});
