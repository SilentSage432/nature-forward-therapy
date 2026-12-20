/**
 * NFT-STUDIO-009-H5.6-Q — article-page buttons on the existing version 2 draft.
 * The schema is not expanded. Article buttons are not drawn on the homepage preview.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";
import { CanvasButtonsTool } from "@/components/admin/studio/CanvasButtonsTool";
import { HomepageStudioPreviewV2Document } from "@/components/admin/studio/HomepageStudioPreviewV2Document";
import {
  canvasReducer,
  createInitialCanvasState,
  selectIsDirty,
  type CanvasState,
} from "@/lib/homepage-studio/canvas-state";
import { interpretVersionedCanvasLoad } from "@/lib/homepage-studio/canvas-load";
import { runCanvasSave } from "@/lib/homepage-studio/canvas-save-flow";
import { gateButtonsTool } from "@/lib/homepage-studio/buttons-tool";
import {
  fingerprintVersionedHomepageStudioDocument,
  parseHomepageStudioDocumentV2,
  type HomepageStudioDocumentV2,
} from "@/lib/homepage-studio/document-version";
import { applyPlacementEdit, preparePlacementEdit } from "@/lib/homepage-studio/placement-edits";
import {
  homepageStudioPreviewArticlePlacements,
  homepageStudioPreviewLinks,
} from "@/lib/homepage-studio/preview-links";
import { sampleHomepageStudioDocument } from "@/lib/homepage-studio/test-fixtures";

const portalUrl = "https://portal.example/nicole";

function version2(links?: HomepageStudioDocumentV2["links"]): HomepageStudioDocumentV2 {
  const base = sampleHomepageStudioDocument();
  const parsed = parseHomepageStudioDocumentV2({
    schemaVersion: 2,
    content: {
      ...base.content,
      profile: {
        ...base.content.profile,
        headshotPath: "/images/nicole.jpg",
        aboutImageUrl: "/images/nicole.jpg",
        specialtiesImageUrl: "/images/nicole.jpg",
        contactImageUrl: "/images/nicole.jpg",
        heroBackgroundUrl: "/images/hero/forest-1280.webp",
      },
    },
    design: base.design,
    links: links ?? {
      destinations: [
        { id: "portal", url: portalUrl, enabled: true, purpose: "portal" },
        { id: "quiet", url: "https://quiet.example/page", enabled: false, purpose: "resource" },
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
        {
          id: "contact-portal",
          linkId: "portal",
          surface: "contact",
          label: "Contact portal",
          visible: true,
          sortOrder: 0,
          emphasis: "secondary",
        },
        {
          id: "article-portal",
          linkId: "portal",
          surface: "article",
          label: "Essay portal",
          visible: true,
          sortOrder: 0,
          emphasis: "primary",
        },
      ],
    },
  });
  assert.equal(parsed.ok, true, parsed.ok ? "" : parsed.reason);
  if (!parsed.ok || parsed.document.schemaVersion !== 2) throw new Error("fixture");
  return parsed.document;
}

function opened(document: HomepageStudioDocumentV2): CanvasState {
  const load = interpretVersionedCanvasLoad(
    {
      ok: true,
      data: {
        schemaVersion: 2,
        document,
        draftRevision: 4,
        publishedRevision: 0,
        baselineCanonicalEpoch: 1,
        baselineContentFingerprint: "baseline",
        draftFingerprint: fingerprintVersionedHomepageStudioDocument(document),
        draftUpdatedAt: null,
        draftUpdatedByEmail: null,
      },
    },
    { liveDocument: sampleHomepageStudioDocument(), liveError: null, drift: null },
  );
  return createInitialCanvasState(load);
}

function must<T>(value: T | null): T {
  assert.ok(value);
  if (!value) throw new Error("missing");
  return value;
}

describe("article button contract", () => {
  it("stores one shared article surface and does not name an article", () => {
    const detail = readFileSync("app/articles/[slug]/page.tsx", "utf8");
    const listing = readFileSync("app/articles/page.tsx", "utf8");
    const cta = readFileSync("components/articles/ArticleHeadwayCta.tsx", "utf8");
    assert.match(detail, /getPublishedButtons\(\)/);
    assert.match(detail, /publishedButtonsOnSurface\(publishedButtons, "article"\)/);
    assert.equal(listing.includes("ArticleHeadwayCta"), false);
    assert.equal(cta.includes("placement"), false);
    assert.equal(cta.includes("articleId"), false);
    const added = must(
      applyPlacementEdit(version2(), {
        kind: "add",
        surface: "article",
        linkId: "portal",
        label: "Visit the essay",
        visible: true,
      }),
    );
    const placement = added.links.placements.at(-1);
    assert.deepEqual(Object.keys(placement ?? {}).sort(), [
      "emphasis",
      "id",
      "label",
      "linkId",
      "sortOrder",
      "surface",
      "visible",
    ]);
  });
});

describe("article button editing", () => {
  it("adds an article button on an existing address", () => {
    const document = version2();
    const next = must(
      applyPlacementEdit(document, {
        kind: "add",
        surface: "article",
        linkId: "portal",
        label: "  Visit the essay  ",
        visible: true,
      }),
    );
    const added = next.links.placements.at(-1);
    assert.ok(added);
    assert.match(added.id, /^place_[0-9a-f]{24}$/);
    assert.equal(added.linkId, "portal");
    assert.equal(added.surface, "article");
    assert.equal(added.label, "Visit the essay");
    assert.equal(added.emphasis, "secondary");
    assert.equal(added.visible, true);
    assert.equal(added.sortOrder, 1);
    assert.equal(next.links.destinations, document.links.destinations);
    assert.equal(next.links.placements.find((item) => item.id === "hero-portal")?.label, "Portal home");
    assert.equal(
      homepageStudioPreviewLinks(next, "hero").some((link) => link.label === "Visit the essay"),
      false,
    );
    assert.equal(
      homepageStudioPreviewArticlePlacements(next).some((item) => item.id === added.id),
      true,
    );
  });

  it("edits text, visibility, style, and order without changing the address or other surfaces", () => {
    const document = version2();
    const added = must(
      applyPlacementEdit(document, {
        kind: "add",
        surface: "article",
        linkId: "portal",
        label: "Visit the essay",
        visible: true,
      }),
    );
    const id = added.links.placements.at(-1)?.id;
    assert.ok(id);
    const labeled = must(applyPlacementEdit(added, { kind: "label", placementId: id, label: "Essay visit" }));
    const hidden = must(applyPlacementEdit(labeled, { kind: "visible", placementId: id, visible: false }));
    const styled = must(
      applyPlacementEdit(hidden, {
        kind: "emphasis",
        placementId: "article-portal",
        emphasis: "secondary",
      }),
    );
    const primary = must(
      applyPlacementEdit(styled, { kind: "emphasis", placementId: id, emphasis: "primary" }),
    );
    const moved = must(applyPlacementEdit(primary, { kind: "move", placementId: id, direction: "up" }));
    const placement = moved.links.placements.find((item) => item.id === id);
    assert.equal(placement?.label, "Essay visit");
    assert.equal(placement?.visible, false);
    assert.equal(placement?.emphasis, "primary");
    assert.equal(placement?.linkId, "portal");
    assert.equal(placement?.sortOrder, 0);
    assert.equal(moved.links.placements.find((item) => item.id === "article-portal")?.sortOrder, 1);
    assert.equal(moved.links.placements.find((item) => item.id === "hero-portal")?.label, "Portal home");
    assert.equal(moved.links.placements.find((item) => item.id === "contact-portal")?.label, "Contact portal");
    assert.equal(moved.links.destinations[0]?.url, portalUrl);
  });

  it("stops at two shown article buttons and still allows a hidden one", () => {
    const full = version2({
      destinations: [{ id: "busy", url: "https://busy.example/a", enabled: true, purpose: "resource" }],
      placements: [0, 1].map((sortOrder) => ({
        id: `article-${sortOrder}`,
        linkId: "busy",
        surface: "article" as const,
        label: `Essay ${sortOrder}`,
        visible: true,
        sortOrder,
        emphasis: sortOrder === 0 ? ("primary" as const) : ("secondary" as const),
      })),
    });
    const rejected = preparePlacementEdit(full, {
      kind: "add",
      surface: "article",
      linkId: "busy",
      label: "One more",
      visible: true,
    });
    assert.equal(rejected.ok, false);
    if (!rejected.ok) assert.match(rejected.message, /2 shown buttons/);
    assert.equal(full.links.placements.length, 2);
    const hidden = must(
      applyPlacementEdit(full, {
        kind: "add",
        surface: "article",
        linkId: "busy",
        label: "One more",
        visible: false,
      }),
    );
    assert.equal(hidden.links.placements.filter((item) => item.visible).length, 2);
    const off = preparePlacementEdit(version2(), {
      kind: "add",
      surface: "article",
      linkId: "quiet",
      label: "Quiet essay",
      visible: true,
    });
    assert.equal(off.ok, false);
    if (!off.ok) assert.match(off.message, /Off/);
    const quiet = must(
      applyPlacementEdit(version2(), {
        kind: "add",
        surface: "article",
        linkId: "quiet",
        label: "Quiet essay",
        visible: false,
      }),
    );
    assert.equal(quiet.links.destinations.find((item) => item.id === "quiet")?.enabled, false);
  });

  it("removes one article button and keeps the address, Hero, Contact, and the other article button", () => {
    const document = version2();
    const added = must(
      applyPlacementEdit(document, {
        kind: "add",
        surface: "article",
        linkId: "portal",
        label: "Visit the essay",
        visible: true,
      }),
    );
    const id = added.links.placements.at(-1)?.id ?? "";
    const next = must(applyPlacementEdit(added, { kind: "remove", placementId: id }));
    assert.equal(next.links.placements.some((item) => item.id === id), false);
    assert.equal(next.links.placements.find((item) => item.id === "article-portal")?.label, "Essay portal");
    assert.equal(next.links.placements.find((item) => item.id === "article-portal")?.sortOrder, 0);
    assert.equal(next.links.placements.find((item) => item.id === "hero-portal")?.label, "Portal home");
    assert.equal(next.links.placements.find((item) => item.id === "contact-portal")?.label, "Contact portal");
    assert.equal(next.links.destinations, document.links.destinations);
  });
});

describe("article buttons stay on one draft and off the homepage preview", () => {
  it("keeps an article edit across Hero and a failed save", async () => {
    let state = opened(version2());
    state = canvasReducer(state, { type: "select-tool", tool: "buttons" });
    state = canvasReducer(state, {
      type: "edit-placement",
      edit: { kind: "add", surface: "article", linkId: "portal", label: "Visit the essay", visible: true },
    });
    const revision = state.persisted?.draftRevision;
    state = canvasReducer(state, { type: "select-section", sectionId: "hero", origin: "navigator" });
    state = canvasReducer(state, { type: "select-tool", tool: "buttons" });
    assert.equal(selectIsDirty(state), true);
    assert.equal(state.persisted?.draftRevision, revision);
    assert.equal(
      state.local?.schemaVersion === 2 &&
        state.local.links.placements.some((item) => item.label === "Visit the essay"),
      true,
    );
    const captured: { document: HomepageStudioDocumentV2 | null } = { document: null };
    await runCanvasSave(
      state,
      {
        saveDraft: async (input) => {
          captured.document = input.document.schemaVersion === 2 ? input.document : null;
          return { ok: false, code: "ERROR", message: "Storage is down." };
        },
        loadDraft: async () => ({ ok: false, code: "ERROR", message: "no" }),
        ensureDraft: async () => ({ ok: false, code: "ERROR", message: "no" }),
      },
      (action) => {
        state = canvasReducer(state, action);
      },
    );
    assert.equal(
      captured.document?.links.placements.some((item) => item.label === "Visit the essay"),
      true,
    );
    assert.equal(
      state.local?.schemaVersion === 2 &&
        state.local.links.placements.some((item) => item.label === "Visit the essay"),
      true,
    );
  });

  it("does not edit article buttons on a version 1 draft or draw them on the homepage", () => {
    const document = sampleHomepageStudioDocument();
    const state = createInitialCanvasState({
      storage: { kind: "persisted" },
      persisted: {
        document,
        draftRevision: 1,
        draftFingerprint: null,
        publishedRevision: 0,
        baselineCanonicalEpoch: 1,
        baselineContentFingerprint: "baseline",
        draftUpdatedAt: null,
        draftUpdatedByEmail: null,
      },
      liveDocument: document,
      liveError: null,
      drift: null,
    });
    const next = canvasReducer(state, {
      type: "edit-placement",
      edit: { kind: "add", surface: "article", linkId: "portal", label: "Visit the essay", visible: true },
    });
    assert.equal(next, state);
    const v1 = renderToStaticMarkup(
      createElement(CanvasButtonsTool, {
        document,
        gate: gateButtonsTool({ storageKind: "persisted", schemaVersion: 1, valid: true }),
        onEdit: () => {},
        onPlacementEdit: () => {},
      }),
    );
    assert.doesNotMatch(v1, /Buttons shown on article pages/);
    const preview = renderToStaticMarkup(
      createElement(HomepageStudioPreviewV2Document, {
        document: must(
          applyPlacementEdit(version2(), {
            kind: "add",
            surface: "article",
            linkId: "portal",
            label: "Visit the essay",
            visible: true,
          }),
        ),
      }),
    );
    assert.match(preview, /not shown on the homepage/);
    assert.doesNotMatch(preview, /Visit the essay/);
  });
});
