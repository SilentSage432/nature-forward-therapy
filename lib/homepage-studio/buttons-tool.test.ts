/**
 * NFT-STUDIO-009-H5.6-N — read-only Buttons tool.
 * Lists destinations on the open version 2 draft. Does not edit them.
 */

import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";
import { CanvasButtonsTool } from "@/components/admin/studio/CanvasButtonsTool";
import { CanvasSectionNavigator } from "@/components/admin/studio/CanvasSectionNavigator";
import {
  canvasReducer,
  createInitialCanvasState,
  selectIsDirty,
  type CanvasState,
} from "@/lib/homepage-studio/canvas-state";
import { interpretVersionedCanvasLoad } from "@/lib/homepage-studio/canvas-load";
import { runCanvasSave } from "@/lib/homepage-studio/canvas-save-flow";
import {
  describeDestinations,
  gateButtonsTool,
  usagePhrase,
} from "@/lib/homepage-studio/buttons-tool";
import {
  fingerprintVersionedHomepageStudioDocument,
  parseHomepageStudioDocumentV2,
  type HomepageStudioDocumentV2,
} from "@/lib/homepage-studio/document-version";
import { HOMEPAGE_STUDIO_SECTION_IDS } from "@/lib/homepage-studio/sections";
import { sampleHomepageStudioDocument } from "@/lib/homepage-studio/test-fixtures";

const longUrl = `https://example.test/${"a".repeat(180)}?kept=1#place`;

function version2(options?: {
  destinations?: HomepageStudioDocumentV2["links"]["destinations"];
  placements?: HomepageStudioDocumentV2["links"]["placements"];
}): HomepageStudioDocumentV2 {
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
    links: {
      destinations: options?.destinations ?? [
        { id: "portal", url: "https://portal.example/nicole", enabled: true, purpose: "portal" },
        { id: "quiet", url: longUrl, enabled: false, purpose: "resource" },
      ],
      placements: options?.placements ?? [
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
          id: "hero-hidden",
          linkId: "portal",
          surface: "hero",
          label: "Quiet portal",
          visible: false,
          sortOrder: 1,
          emphasis: "secondary",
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
  const fingerprint = fingerprintVersionedHomepageStudioDocument(document);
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
        draftFingerprint: fingerprint,
        draftUpdatedAt: null,
        draftUpdatedByEmail: null,
      },
    },
    { liveDocument: sampleHomepageStudioDocument(), liveError: null, drift: null },
  );
  return createInitialCanvasState(load);
}

describe("Buttons tool usage", () => {
  it("counts every reference, including hidden and article, and does not name a provider", () => {
    const described = describeDestinations(version2());
    const portal = described[0];
    const quiet = described[1];
    assert.ok(portal && quiet);
    assert.equal(portal.usage, "Used in Hero, Contact, and Articles");
    assert.equal(portal.referenceCount, 4);
    assert.equal(portal.placements.filter((item) => item.surface === "hero").length, 2);
    assert.equal(portal.placements.some((item) => item.label === "Quiet portal" && !item.visible), true);
    assert.equal(quiet.usage, "Not used by any buttons");
    assert.equal(quiet.referenceCount, 0);
    assert.equal(quiet.stateLabel, "Off");
    assert.equal(quiet.url, longUrl);
    assert.equal(portal.usage.includes("Headway"), false);
    assert.equal(portal.usage.includes("Psychology"), false);
  });

  it("describes one surface, two surfaces, and an empty address list", () => {
    assert.equal(usagePhrase(["contact"]), "Used in Contact");
    assert.equal(usagePhrase(["article", "hero"]), "Used in Hero and Articles");
    assert.equal(usagePhrase([]), "Not used by any buttons");
    const empty = describeDestinations(
      version2({ destinations: [], placements: [] }),
    );
    assert.deepEqual(empty, []);
  });

  it("keeps a disabled address that is still referenced", () => {
    const described = describeDestinations(
      version2({
        destinations: [
          { id: "portal", url: "https://portal.example/nicole", enabled: false, purpose: "portal" },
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
      }),
    );
    assert.equal(described[0]?.stateLabel, "Off");
    assert.equal(described[0]?.usage, "Used in Hero");
    assert.equal(described[0]?.referenceCount, 1);
  });
});

describe("Buttons tool gates", () => {
  it("opens a management list only for a valid version 2 draft", () => {
    assert.deepEqual(
      gateButtonsTool({ storageKind: "persisted", schemaVersion: 2, valid: true }),
      { kind: "ready" },
    );
    const v1 = gateButtonsTool({ storageKind: "persisted", schemaVersion: 1, valid: true });
    assert.equal(v1.kind, "explain");
    if (v1.kind === "explain") assert.match(v1.message, /Enable custom buttons/);
    const missing = gateButtonsTool({ storageKind: "not-initialized", schemaVersion: null, valid: false });
    assert.equal(missing.kind, "explain");
    if (missing.kind === "explain") assert.match(missing.message, /Create a private draft/);
    for (const storageKind of ["invalid-draft", "unsupported-version", "unreadable", "unauthorized"] as const) {
      const gate = gateButtonsTool({ storageKind, schemaVersion: null, valid: false });
      assert.equal(gate.kind, "explain");
    }
    const broken = gateButtonsTool({ storageKind: "persisted", schemaVersion: 2, valid: false });
    assert.equal(broken.kind, "explain");
    if (broken.kind === "explain") assert.match(broken.message, /Nothing was changed/);
  });

  it("does not render destination rows for a version 1 explanation", () => {
    const markup = renderToStaticMarkup(
      createElement(CanvasButtonsTool, {
        document: sampleHomepageStudioDocument(),
        gate: gateButtonsTool({ storageKind: "persisted", schemaVersion: 1, valid: true }),
        onEdit: () => {},
      }),
    );
    assert.match(markup, /Enable custom buttons/);
    assert.doesNotMatch(markup, /destination-card/);
    assert.doesNotMatch(markup, /https:\/\/portal\.example/);
  });
});

describe("Buttons navigation keeps one document", () => {
  it("is not a homepage section and leaves the section-list toggle in place", () => {
    assert.equal((HOMEPAGE_STUDIO_SECTION_IDS as readonly string[]).includes("buttons"), false);
    const markup = renderToStaticMarkup(
      createElement(CanvasSectionNavigator, {
        selection: "contact",
        expanded: false,
        buttonsOpen: true,
        onSelect: () => {},
        onToggleExpanded: () => {},
        onOpenButtons: () => {},
      }),
    );
    assert.ok(markup.indexOf('data-testid="section-nav-toggle"') < markup.indexOf('data-testid="canvas-tool-buttons"'));
    assert.match(markup, /Expand section list/);
    assert.match(markup, /aria-pressed="true"/);
    assert.match(markup, />Buttons</);
    assert.equal(markup.includes("section-nav-buttons"), false);
  });

  it("returns to the same section and tab with the unsaved edit intact", async () => {
    let state = opened(version2());
    state = canvasReducer(state, { type: "set-tab", tab: "appearance" });
    state = canvasReducer(state, {
      type: "edit-placement",
      edit: { kind: "label", placementId: "hero-portal", label: "Open the portal" },
    });
    state = canvasReducer(state, { type: "select-section", sectionId: "contact", origin: "navigator" });
    state = canvasReducer(state, {
      type: "edit-placement",
      edit: { kind: "label", placementId: "contact-portal", label: "Portal from contact" },
    });
    const revision = state.persisted?.draftRevision;
    const fingerprint = state.persisted?.draftFingerprint;
    state = canvasReducer(state, { type: "select-tool", tool: "buttons" });
    assert.equal(state.tool, "buttons");
    assert.equal(state.selection, "contact");
    assert.equal(state.tab, "appearance");
    assert.equal(selectIsDirty(state), true);
    assert.equal(state.persisted?.draftRevision, revision);
    assert.equal(state.persisted?.draftFingerprint, fingerprint);
    if (state.local?.schemaVersion === 2) {
      const described = describeDestinations(state.local);
      assert.equal(described[0]?.placements.some((item) => item.label === "Open the portal"), true);
      assert.equal(described[0]?.placements.some((item) => item.label === "Portal from contact"), true);
    }
    state = canvasReducer(state, { type: "select-section", sectionId: "hero", origin: "navigator" });
    assert.equal(state.tool, "section");
    assert.equal(state.selection, "hero");
    assert.equal(state.tab, "appearance");
    if (state.local?.schemaVersion === 2) {
      assert.equal(
        state.local.links.placements.find((item) => item.id === "hero-portal")?.label,
        "Open the portal",
      );
    }
    let saved: unknown = null;
    await runCanvasSave(
      state,
      {
        saveDraft: async (input) => {
          saved = input.document;
          return { ok: false, code: "ERROR", message: "stopped" };
        },
        loadDraft: async () => ({ ok: false, code: "ERROR", message: "no" }),
        ensureDraft: async () => ({ ok: false, code: "ERROR", message: "no" }),
      },
      (action) => {
        state = canvasReducer(state, action);
      },
    );
    assert.equal(
      (saved as HomepageStudioDocumentV2).links.placements.find((item) => item.id === "hero-portal")?.label,
      "Open the portal",
    );
  });
});
