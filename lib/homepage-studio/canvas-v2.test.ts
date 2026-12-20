/**
 * NFT-STUDIO-009-H5.6-J — version-aware canvas foundation.
 * Enable custom buttons arrived in H5.6-K.
 * Hero and Contact button editing arrived in H5.6-L.
 */

import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { HomepageStudioPreviewRenderer } from "@/components/admin/studio/HomepageStudioPreviewRenderer";
import {
  CANVAS_V2_RESET_UNAVAILABLE_MESSAGE,
  canvasReducer,
  canvasResetFromLiveAllowed,
  createInitialCanvasState,
  selectIsDirty,
  selectSaveAvailability,
  type CanvasAction,
  type CanvasState,
} from "@/lib/homepage-studio/canvas-state";
import { interpretVersionedCanvasLoad } from "@/lib/homepage-studio/canvas-load";
import { runCanvasSave } from "@/lib/homepage-studio/canvas-save-flow";
import {
  fingerprintVersionedHomepageStudioDocument,
  parseHomepageStudioDocumentV2,
  type HomepageStudioDocumentV2,
} from "@/lib/homepage-studio/document-version";
import type { HomepageStudioDocument } from "@/lib/homepage-studio/schema";
import type { VersionedHomepageStudioDraft } from "@/lib/homepage-studio/types";
import { resolveHomepageStudioPreviewDocument } from "@/lib/homepage-studio/preview-precedence";
import { sampleHomepageStudioDocument } from "@/lib/homepage-studio/test-fixtures";
import { SITE_THEME_PRESET_IDS } from "@/lib/site-design/palette-registry";

const root = path.resolve(__dirname, "..", "..");
const portalUrl = "https://portal.example/nicole";

function read(rel: string): string {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function version2(name = "Stored Version Two"): HomepageStudioDocumentV2 {
  const base = sampleHomepageStudioDocument();
  const parsed = parseHomepageStudioDocumentV2({
    schemaVersion: 2,
    content: {
      ...base.content,
      profile: {
        ...base.content.profile,
        name,
        headshotPath: "/images/nicole.jpg",
        aboutImageUrl: "/images/nicole.jpg",
        specialtiesImageUrl: "/images/nicole.jpg",
        contactImageUrl: "/images/nicole.jpg",
        heroBackgroundUrl: "/images/hero/forest-1280.webp",
        headwayUrl: "https://booking.example/from-profile",
      },
    },
    design: base.design,
    links: {
      destinations: [
        { id: "portal", url: portalUrl, enabled: true, purpose: "resource" },
      ],
      placements: [
        {
          id: "hero-portal",
          linkId: "portal",
          surface: "hero",
          label: "Portal home",
          visible: true,
          sortOrder: 0,
          emphasis: "primary",
        },
      ],
    },
  });
  assert.equal(parsed.ok, true, parsed.ok ? "" : parsed.reason);
  if (!parsed.ok || parsed.document.schemaVersion !== 2) {
    throw new Error("fixture was not version 2");
  }
  return parsed.document;
}

function version1(name = "Stored Version One") {
  const base = sampleHomepageStudioDocument();
  return {
    ...base,
    content: {
      ...base.content,
      profile: { ...base.content.profile, name },
    },
  };
}

function livePage() {
  return version1("Live Homepage");
}

function stored(
  document: HomepageStudioDocument | HomepageStudioDocumentV2,
  fingerprint: string,
): VersionedHomepageStudioDraft {
  const meta = {
    draftRevision: 4,
    publishedRevision: 0,
    baselineCanonicalEpoch: 1,
    baselineContentFingerprint: "baseline",
    draftFingerprint: fingerprint,
    draftUpdatedAt: null,
    draftUpdatedByEmail: "n@example.test",
  };
  if (document.schemaVersion === 2) {
    return { schemaVersion: 2, document, ...meta };
  }
  return { schemaVersion: 1, document, ...meta };
}

function opened(document: HomepageStudioDocumentV2) {
  const fingerprint = fingerprintVersionedHomepageStudioDocument(document);
  const load = interpretVersionedCanvasLoad(
    { ok: true, data: stored(document, fingerprint) },
    { liveDocument: livePage(), liveError: null, drift: null },
  );
  return createInitialCanvasState(load);
}

function reduce(state: CanvasState, ...actions: CanvasAction[]) {
  return actions.reduce(canvasReducer, state);
}

describe("version-aware canvas initialization", () => {
  const liveDocument = livePage();
  const context = { liveDocument, liveError: null, drift: null };

  it("keeps an absent draft on the live page and does not invent storage", () => {
    const load = interpretVersionedCanvasLoad(
      { ok: false, code: "NOT_FOUND", message: "none" },
      context,
    );
    assert.equal(load.storage.kind, "not-initialized");
    const state = createInitialCanvasState(load);
    assert.equal(state.local?.schemaVersion, 1);
    assert.equal(state.local?.content.profile.name, "Live Homepage");
  });

  it("loads a valid version 1 draft as version 1", () => {
    const document = version1();
    const load = interpretVersionedCanvasLoad(
      { ok: true, data: stored(document, "v1-fp") },
      context,
    );
    assert.equal(load.storage.kind, "persisted");
    const state = createInitialCanvasState(load);
    assert.equal(state.local?.schemaVersion, 1);
    assert.equal(state.local?.content.profile.name, "Stored Version One");
    assert.equal("links" in (state.local ?? {}), false);
  });

  it("loads a valid version 2 draft as version 2 and does not open the live page", () => {
    const state = opened(version2());
    assert.equal(state.storage.kind, "persisted");
    assert.equal(state.local?.schemaVersion, 2);
    assert.equal(state.local?.content.profile.name, "Stored Version Two");
    if (state.local?.schemaVersion === 2) {
      assert.equal(state.local.links.placements[0]?.label, "Portal home");
    }
    assert.notEqual(state.local?.content.profile.name, liveDocument.content.profile.name);
    assert.equal(selectIsDirty(state), false);
  });

  it("locks a corrupt draft, an unsupported version, a read failure, and an authorization failure", () => {
    const cases = [
      interpretVersionedCanvasLoad(
        { ok: false, code: "INVALID_DRAFT", message: "bad", issues: ["links: broken"] },
        context,
      ),
      interpretVersionedCanvasLoad(
        { ok: false, code: "UNSUPPORTED_SCHEMA_VERSION", message: "no" },
        context,
      ),
      interpretVersionedCanvasLoad(
        { ok: false, code: "ERROR", message: "down" },
        context,
      ),
      interpretVersionedCanvasLoad(
        { ok: false, code: "UNAUTHORIZED", message: "Sign in." },
        context,
      ),
    ];
    const kinds = ["invalid-draft", "unsupported-version", "unreadable", "unauthorized"];
    cases.forEach((load, index) => {
      assert.equal(load.storage.kind, kinds[index]);
      assert.equal(load.persisted, null);
      const state = createInitialCanvasState(load);
      assert.equal(state.local, null);
      assert.equal(selectSaveAvailability(state).canSave, false);
    });
    assert.equal(cases[3]?.liveDocument, null);
  });

  it("treats missing tables as unavailable storage, not as an empty draft", () => {
    const load = interpretVersionedCanvasLoad(
      { ok: false, code: "TABLES_MISSING", message: "Apply H0 SQL." },
      context,
    );
    assert.equal(load.storage.kind, "unavailable");
    if (load.storage.kind === "unavailable") assert.equal(load.storage.code, "TABLES_MISSING");
    const state = createInitialCanvasState(load);
    assert.equal(state.local?.content.profile.name, "Live Homepage");
    assert.equal(selectSaveAvailability(state).canSave, false);
  });
});

describe("version 2 canvas edits, save, and preview", () => {
  it("keeps links through content and appearance edits and marks the whole document dirty", () => {
    let state = opened(version2());
    state = reduce(state, {
      type: "edit",
      path: "content.profile.name",
      value: "Nora Edited",
    });
    const palette = SITE_THEME_PRESET_IDS.find((id) => id !== state.local?.design.theme.presetId);
    assert.ok(palette);
    state = reduce(state, {
      type: "edit",
      path: "design.theme.presetId",
      value: palette,
    });
    state = reduce(state, { type: "select-section", sectionId: "contact", origin: "navigator" });
    assert.equal(state.selection, "contact");
    assert.equal(state.local?.content.profile.name, "Nora Edited");
    assert.equal(state.local?.design.theme.presetId, palette);
    assert.equal(state.local?.schemaVersion, 2);
    if (state.local?.schemaVersion === 2) {
      assert.equal(state.local.links.destinations[0]?.url, portalUrl);
      assert.equal(state.local.links.placements[0]?.label, "Portal home");
    }
    assert.equal(selectIsDirty(state), true);
    assert.equal(selectSaveAvailability(state).canSave, true);
  });

  it("routes a version 2 save with the stored fingerprint and reopens the saved document", async () => {
    let state = opened(version2());
    state = reduce(state, {
      type: "edit",
      path: "content.profile.name",
      value: "Nora Edited",
    });
    const seen: Array<{ fingerprint: string | null; version: number | undefined }> = [];
    const actions: CanvasAction[] = [];
    await runCanvasSave(
      state,
      {
        saveDraft: async (input) => {
          seen.push({
            fingerprint: input.expectedDraftFingerprint,
            version: input.document.schemaVersion,
          });
          assert.equal(input.document.schemaVersion, 2);
          if (input.document.schemaVersion !== 2) throw new Error("version");
          const saved = structuredClone(input.document);
          return {
            ok: true,
            data: {
              document: saved,
              draftRevision: input.expectedDraftRevision + 1,
              draftFingerprint: fingerprintVersionedHomepageStudioDocument(saved),
              publishedRevision: 0,
              baselineCanonicalEpoch: 1,
              baselineContentFingerprint: "baseline",
            },
          };
        },
        loadDraft: async () => ({ ok: false, code: "ERROR", message: "unused" }),
        ensureDraft: async () => ({ ok: false, code: "ERROR", message: "unused" }),
      },
      (action) => actions.push(action),
    );
    assert.equal(seen[0]?.version, 2);
    assert.equal(seen[0]?.fingerprint, state.persisted?.draftFingerprint);
    state = actions.reduce(canvasReducer, state);
    assert.equal(state.persisted?.draftRevision, 5);
    assert.equal(state.local?.content.profile.name, "Nora Edited");
    const reopened = createInitialCanvasState({
      storage: { kind: "persisted" },
      persisted: state.persisted,
      liveDocument: livePage(),
      liveError: null,
      drift: null,
    });
    assert.equal(reopened.local?.content.profile.name, "Nora Edited");
    if (reopened.local?.schemaVersion === 2) {
      assert.equal(reopened.local.links.placements[0]?.label, "Portal home");
    }
  });

  it("keeps local edits when the save is stale or rejected", async () => {
    let state = opened(version2());
    state = reduce(state, {
      type: "edit",
      path: "content.profile.name",
      value: "Unsaved Nora",
    });
    const actions: CanvasAction[] = [];
    await runCanvasSave(
      state,
      {
        saveDraft: async () => ({
          ok: false,
          code: "STALE_FINGERPRINT",
          message: "stale",
        }),
        loadDraft: async () => ({ ok: false, code: "ERROR", message: "unused" }),
        ensureDraft: async () => ({ ok: false, code: "ERROR", message: "unused" }),
      },
      (action) => actions.push(action),
    );
    state = actions.reduce(canvasReducer, state);
    assert.equal(state.save.kind, "stale-fingerprint");
    assert.equal(state.local?.content.profile.name, "Unsaved Nora");
    if (state.local?.schemaVersion === 2) {
      assert.equal(state.local.links.placements[0]?.label, "Portal home");
    }
    assert.equal(selectSaveAvailability(state).canSave, false);

    let conflicted = opened(version2());
    conflicted = reduce(conflicted, {
      type: "edit",
      path: "content.profile.name",
      value: "Keep mine",
    });
    const conflictActions: CanvasAction[] = [];
    await runCanvasSave(
      conflicted,
      {
        saveDraft: async () => ({
          ok: false,
          code: "CONFLICT",
          message: "revision",
          actualDraftRevision: 9,
        }),
        loadDraft: async () => ({
          ok: true,
          data: {
            document: version2("Remote"),
            draftRevision: 9,
            draftFingerprint: "remote-fp",
          },
        }),
        ensureDraft: async () => ({ ok: false, code: "ERROR", message: "unused" }),
      },
      (action) => conflictActions.push(action),
    );
    conflicted = conflictActions.reduce(canvasReducer, conflicted);
    conflicted = reduce(conflicted, { type: "conflict-keep-mine" });
    assert.equal(conflicted.local?.content.profile.name, "Keep mine");
    assert.equal(conflicted.persisted?.draftRevision, 9);
    assert.equal(conflicted.persisted?.draftFingerprint, "remote-fp");
    if (conflicted.local?.schemaVersion === 2) {
      assert.equal(conflicted.local.links.placements[0]?.label, "Portal home");
    }
  });

  it("previews the working version 2 document and blocks reset", () => {
    let state = opened(version2());
    state = reduce(state, {
      type: "edit",
      path: "content.profile.name",
      value: "Nora Edited",
    });
    const resolved = resolveHomepageStudioPreviewDocument({
      unsavedClientDocument: state.lastValidLocal,
      persistedDraftDocument: state.persisted?.document,
      canonicalLiveDocument: state.liveDocument,
    });
    assert.equal(resolved.ok, true);
    if (!resolved.ok) return;
    assert.equal(resolved.source, "unsaved-client");
    assert.equal(resolved.document.schemaVersion, 2);
    assert.equal(resolved.document.content.profile.name, "Nora Edited");
    const html = renderToStaticMarkup(
      createElement(HomepageStudioPreviewRenderer, { document: resolved.document }),
    );
    assert.match(html, /Nora Edited/);
    assert.match(html, /Portal home/);
    assert.match(html, new RegExp(portalUrl.replaceAll("/", "\\/")));
    assert.doesNotMatch(html, /Book via Headway/);
    assert.equal(canvasResetFromLiveAllowed(state.local), false);
    assert.equal(canvasResetFromLiveAllowed(version1()), true);
    assert.doesNotMatch(
      read("components/admin/studio/CanvasDesignWorkspace.tsx"),
      /resetHomepageStudioDraftFromLive/,
    );
    assert.match(
      read("components/admin/studio/CanvasDesignWorkspace.tsx"),
      /CANVAS_V2_RESET_UNAVAILABLE_MESSAGE/,
    );
    assert.match(html, /Nora Edited/);
    assert.equal(CANVAS_V2_RESET_UNAVAILABLE_MESSAGE.includes("Reset from the live website"), true);
  });
});

describe("version 2 canvas preview in a browser", () => {
  it("shows the unsaved version 2 page and its document link", async () => {
    let state = opened(version2());
    state = reduce(state, {
      type: "edit",
      path: "content.profile.name",
      value: "Nora Edited",
    });
    const resolved = resolveHomepageStudioPreviewDocument({
      unsavedClientDocument: state.lastValidLocal,
      canonicalLiveDocument: livePage(),
    });
    assert.equal(resolved.ok, true);
    if (!resolved.ok) return;
    const markup = renderToStaticMarkup(
      createElement(HomepageStudioPreviewRenderer, { document: resolved.document }),
    );
    const { chromium } = await import("@playwright/test");
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    try {
      const page = await browser.newPage();
      await page.setContent(
        `<!doctype html><html><body>${markup}<p>${CANVAS_V2_RESET_UNAVAILABLE_MESSAGE}</p></body></html>`,
      );
      assert.equal(await page.locator("#hero").getByText("Nora Edited").count(), 1);
      const link = page.locator("#hero a[data-homepage-studio-preview-link]");
      assert.equal(await link.count(), 1);
      assert.equal(await link.getAttribute("href"), portalUrl);
      assert.equal(await page.getByText("Book via Headway").count(), 0);
      assert.equal(await page.getByText("Live Homepage").count(), 0);
      assert.match(
        await page.locator("body").innerText(),
        /Reset from the live website is not available/,
      );
    } finally {
      await browser.close();
    }
  });
});
