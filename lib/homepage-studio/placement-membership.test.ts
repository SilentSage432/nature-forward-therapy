/**
 * NFT-STUDIO-009-H5.6-P — add and remove Hero and Contact buttons.
 * Destinations are not created. Removing a Hero button does not remove Article buttons.
 */

import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";
import { CanvasContextualInspector } from "@/components/admin/studio/CanvasContextualInspector";
import {
  canvasReducer,
  createInitialCanvasState,
  selectIsDirty,
  type CanvasState,
} from "@/lib/homepage-studio/canvas-state";
import { interpretVersionedCanvasLoad } from "@/lib/homepage-studio/canvas-load";
import { runCanvasSave } from "@/lib/homepage-studio/canvas-save-flow";
import {
  fingerprintVersionedHomepageStudioDocument,
  parseHomepageStudioDocumentV2,
  type HomepageStudioDocumentV2,
} from "@/lib/homepage-studio/document-version";
import { applyPlacementEdit, preparePlacementEdit } from "@/lib/homepage-studio/placement-edits";
import { homepageStudioPreviewLinks } from "@/lib/homepage-studio/preview-links";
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

function heroButtons(count: number, linkId = "busy") {
  return Array.from({ length: count }, (_, sortOrder) => ({
    id: `hero-${sortOrder}`,
    linkId,
    surface: "hero" as const,
    label: `Hero ${sortOrder}`,
    visible: true,
    sortOrder,
    emphasis: sortOrder === 0 ? ("primary" as const) : ("secondary" as const),
  }));
}

describe("adding a homepage button", () => {
  it("adds a Hero button and a Contact button on the same address", () => {
    const document = version2();
    const hero = must(
      applyPlacementEdit(document, {
        kind: "add",
        surface: "hero",
        linkId: "portal",
        label: "  Visit again  ",
        visible: true,
      }),
    );
    const added = hero.links.placements.at(-1);
    assert.ok(added);
    assert.match(added.id, /^place_[0-9a-f]{24}$/);
    assert.equal(added.id.includes("Visit"), false);
    assert.equal(added.id.includes("portal.example"), false);
    assert.equal(added.linkId, "portal");
    assert.equal(added.surface, "hero");
    assert.equal(added.label, "Visit again");
    assert.equal(added.emphasis, "secondary");
    assert.equal(added.visible, true);
    assert.equal(added.sortOrder, 1);
    assert.equal(hero.links.destinations, document.links.destinations);
    assert.equal(hero.links.placements.find((item) => item.id === "article-portal")?.label, "Essay portal");

    const contact = must(
      applyPlacementEdit(hero, {
        kind: "add",
        surface: "contact",
        linkId: "portal",
        label: "Visit from contact",
        visible: true,
      }),
    );
    const contactButton = contact.links.placements.find((item) => item.label === "Visit from contact");
    assert.equal(contactButton?.surface, "contact");
    assert.equal(contactButton?.linkId, "portal");
    assert.notEqual(contactButton?.id, added.id);
    assert.equal(
      homepageStudioPreviewLinks(contact, "hero").find((link) => link.placementId === added.id)?.href,
      portalUrl,
    );
    assert.equal(
      homepageStudioPreviewLinks(contact, "contact").find((link) => link.label === "Visit from contact")?.href,
      portalUrl,
    );
    assert.equal(contact.content.profile.headwayUrl, document.content.profile.headwayUrl);
  });

  it("refuses a missing address, an unsafe id, and a shown button on an Off address", () => {
    const document = version2();
    assert.equal(
      applyPlacementEdit(document, {
        kind: "add",
        surface: "hero",
        linkId: "missing",
        label: "Hello",
        visible: true,
      }),
      null,
    );
    assert.equal(
      applyPlacementEdit(document, {
        kind: "add",
        surface: "hero",
        linkId: "portal",
        label: "Hello",
        visible: true,
        id: "legacy-new",
      }),
      null,
    );
    const off = preparePlacementEdit(document, {
      kind: "add",
      surface: "hero",
      linkId: "quiet",
      label: "Quiet visit",
      visible: true,
    });
    assert.equal(off.ok, false);
    if (!off.ok) assert.match(off.message, /Off/);
    const hidden = must(
      applyPlacementEdit(document, {
        kind: "add",
        surface: "hero",
        linkId: "quiet",
        label: "Quiet visit",
        visible: false,
      }),
    );
    assert.equal(hidden.links.destinations.find((item) => item.id === "quiet")?.enabled, false);
    assert.equal(
      homepageStudioPreviewLinks(hidden, "hero").some((link) => link.label === "Quiet visit"),
      false,
    );
  });

  it("explains a full section and still allows a hidden button", () => {
    const full = version2({
      destinations: [{ id: "busy", url: "https://busy.example/a", enabled: true, purpose: "resource" }],
      placements: heroButtons(3),
    });
    const rejected = preparePlacementEdit(full, {
      kind: "add",
      surface: "hero",
      linkId: "busy",
      label: "One more",
      visible: true,
    });
    assert.equal(rejected.ok, false);
    if (!rejected.ok) assert.match(rejected.message, /3 shown buttons/);
    assert.equal(full.links.placements.length, 3);
    const hidden = must(
      applyPlacementEdit(full, {
        kind: "add",
        surface: "hero",
        linkId: "busy",
        label: "One more",
        visible: false,
      }),
    );
    assert.equal(hidden.links.placements.filter((item) => item.visible).length, 3);
    assert.equal(hidden.links.placements.length, 4);
    const contactFull = version2({
      destinations: [{ id: "busy", url: "https://busy.example/a", enabled: true, purpose: "resource" }],
      placements: [0, 1, 2, 3].map((sortOrder) => ({
        id: `contact-${sortOrder}`,
        linkId: "busy",
        surface: "contact" as const,
        label: `Contact ${sortOrder}`,
        visible: true,
        sortOrder,
        emphasis: sortOrder === 0 ? ("primary" as const) : ("secondary" as const),
      })),
    });
    const contactRejected = preparePlacementEdit(contactFull, {
      kind: "add",
      surface: "contact",
      linkId: "busy",
      label: "Another",
      visible: true,
    });
    assert.equal(contactRejected.ok, false);
    if (!contactRejected.ok) assert.match(contactRejected.message, /4 shown buttons/);
    assert.equal(contactFull.links.placements.length, 4);
  });

  it("does not count an Off address toward the shown limit", () => {
    const document = version2({
      destinations: [
        { id: "busy", url: "https://busy.example/a", enabled: true, purpose: "resource" },
        { id: "quiet", url: "https://quiet.example/page", enabled: false, purpose: "resource" },
      ],
      placements: heroButtons(2).concat({
        id: "hero-quiet",
        linkId: "quiet",
        surface: "hero",
        label: "Quiet",
        visible: true,
        sortOrder: 2,
        emphasis: "secondary",
      }),
    });
    const next = must(
      applyPlacementEdit(document, {
        kind: "add",
        surface: "hero",
        linkId: "busy",
        label: "Still room",
        visible: true,
      }),
    );
    assert.equal(next.links.placements.some((item) => item.label === "Still room"), true);
  });

  it("shows guidance when the draft has no web addresses", () => {
    const markup = renderToStaticMarkup(
      createElement(CanvasContextualInspector, {
        sectionId: "hero",
        tab: "content",
        document: version2({ destinations: [], placements: [] }),
        issues: [],
        disabled: false,
        onTabChange: () => {},
        onChange: () => {},
        onPlacementEdit: () => {},
        onOpenButtons: () => {},
      }),
    );
    assert.match(markup, /Add a web address in Buttons/);
    assert.match(markup, /placement-open-buttons/);
    assert.doesNotMatch(markup, /placement-add-submit/);
  });
});

describe("removing a homepage button", () => {
  it("removes one Hero button and keeps the address, Contact, and Articles", () => {
    const document = version2();
    const added = must(
      applyPlacementEdit(document, {
        kind: "add",
        surface: "hero",
        linkId: "portal",
        label: "Visit again",
        visible: true,
      }),
    );
    const next = must(applyPlacementEdit(added, { kind: "remove", placementId: "hero-portal" }));
    assert.equal(next.links.placements.some((item) => item.id === "hero-portal"), false);
    assert.equal(next.links.placements.some((item) => item.label === "Visit again"), true);
    assert.equal(next.links.placements.find((item) => item.surface === "hero")?.sortOrder, 0);
    assert.equal(next.links.destinations, document.links.destinations);
    assert.equal(next.links.placements.find((item) => item.id === "contact-portal")?.label, "Contact portal");
    assert.equal(next.links.placements.find((item) => item.id === "article-portal")?.label, "Essay portal");
    assert.equal(
      homepageStudioPreviewLinks(next, "hero").some((link) => link.placementId === "hero-portal"),
      false,
    );
    assert.equal(applyPlacementEdit(document, { kind: "remove", placementId: "missing-button" }), null);
  });
});

describe("homepage button edits stay on one draft", () => {
  it("keeps an added button across navigation and a failed save", async () => {
    let state = opened(version2());
    state = canvasReducer(state, {
      type: "edit-placement",
      edit: { kind: "add", surface: "hero", linkId: "portal", label: "Visit again", visible: true },
    });
    const revision = state.persisted?.draftRevision;
    state = canvasReducer(state, { type: "select-tool", tool: "buttons" });
    state = canvasReducer(state, { type: "select-section", sectionId: "contact", origin: "navigator" });
    assert.equal(selectIsDirty(state), true);
    assert.equal(state.persisted?.draftRevision, revision);
    assert.equal(
      state.local?.schemaVersion === 2 &&
        state.local.links.placements.some((item) => item.label === "Visit again"),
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
      captured.document?.links.placements.some((item) => item.label === "Visit again"),
      true,
    );
    assert.equal(
      state.local?.schemaVersion === 2 &&
        state.local.links.placements.some((item) => item.label === "Visit again"),
      true,
    );
  });

  it("does not add a button on a version 1 draft", () => {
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
      edit: { kind: "add", surface: "hero", linkId: "portal", label: "Visit again", visible: true },
    });
    assert.equal(next, state);
  });
});
