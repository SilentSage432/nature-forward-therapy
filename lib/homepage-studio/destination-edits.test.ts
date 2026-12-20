/**
 * NFT-STUDIO-009-H5.6-O — web addresses on the open version 2 draft.
 * No destination name. No new buttons. No database writes in this file.
 */

import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { CanvasButtonsTool } from "@/components/admin/studio/CanvasButtonsTool";
import {
  canvasReducer,
  createInitialCanvasState,
  selectIsDirty,
  selectSaveAvailability,
  type CanvasState,
} from "@/lib/homepage-studio/canvas-state";
import { interpretVersionedCanvasLoad } from "@/lib/homepage-studio/canvas-load";
import { runCanvasSave } from "@/lib/homepage-studio/canvas-save-flow";
import { gateButtonsTool } from "@/lib/homepage-studio/buttons-tool";
import {
  applyDestinationEdit,
  mintDestinationId,
  NEW_DESTINATION_ENABLED,
  NEW_DESTINATION_PURPOSE,
  prepareDestinationEdit,
} from "@/lib/homepage-studio/destination-edits";
import {
  fingerprintVersionedHomepageStudioDocument,
  parseHomepageStudioDocumentV2,
  type HomepageStudioDocumentV2,
} from "@/lib/homepage-studio/document-version";
import { homepageStudioPreviewLinks } from "@/lib/homepage-studio/preview-links";
import { sampleHomepageStudioDocument } from "@/lib/homepage-studio/test-fixtures";

const root = path.resolve(__dirname, "..", "..");
const portalUrl = "https://portal.example/nicole";
const bookingUrl = "https://booking.example/visit";
const nextUrl = "https://portal.example/nicole/updated";

function read(rel: string): string {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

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
        headwayUrl: "https://profile.example/not-used",
        psychologyTodayUrl: "https://profile.example/also-not-used",
      },
    },
    design: base.design,
    links: links ?? {
      destinations: [
        { id: "portal", url: portalUrl, enabled: true, purpose: "portal" },
        { id: "booking", url: bookingUrl, enabled: true, purpose: "booking" },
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
        {
          id: "hero-booking",
          linkId: "booking",
          surface: "hero",
          label: "Book a visit",
          visible: true,
          sortOrder: 2,
          emphasis: "secondary",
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

function must<T>(value: T | null): T {
  assert.ok(value);
  if (!value) throw new Error("missing");
  return value;
}

describe("web address edits", () => {
  it("adds an address with a new id, the default purpose, and no buttons", () => {
    const document = version2();
    const next = must(
      applyDestinationEdit(document, { kind: "add", url: "https://notes.example/visit" }),
    );
    const added = next.links.destinations.at(-1);
    assert.ok(added);
    assert.match(added.id, /^addr_[0-9a-f]{24}$/);
    assert.equal(added.id.startsWith("legacy-"), false);
    assert.equal(added.id.includes("notes.example"), false);
    assert.equal(added.url, "https://notes.example/visit");
    assert.equal(added.enabled, NEW_DESTINATION_ENABLED);
    assert.equal(added.purpose, NEW_DESTINATION_PURPOSE);
    assert.equal(next.links.placements, document.links.placements);
    assert.equal(
      next.links.placements.some((placement) => placement.linkId === added.id),
      false,
    );
    assert.equal(next.content.profile.headwayUrl, document.content.profile.headwayUrl);
  });

  it("rejects an unsafe or duplicate id and does not deduplicate by URL", () => {
    const document = version2();
    assert.equal(
      applyDestinationEdit(document, { kind: "add", url: "javascript:alert(1)" }),
      null,
    );
    assert.equal(
      applyDestinationEdit(document, { kind: "add", url: "https://user:secret@example.test/in" }),
      null,
    );
    assert.equal(applyDestinationEdit(document, { kind: "add", url: "ftp://example.test/file" }), null);
    assert.equal(
      applyDestinationEdit(document, {
        kind: "add",
        url: "https://notes.example/other",
        id: "portal",
      }),
      null,
    );
    assert.equal(
      applyDestinationEdit(document, {
        kind: "add",
        url: "https://notes.example/other",
        id: "legacy-notes",
      }),
      null,
    );
    const duplicateUrl = must(
      applyDestinationEdit(document, { kind: "add", url: portalUrl }),
    );
    assert.equal(duplicateUrl.links.destinations.filter((item) => item.url === portalUrl).length, 2);
    assert.equal(document.links.destinations.length, 3);
    const minted = mintDestinationId(new Set(["addr_unused"]));
    assert.ok(minted);
    assert.equal(minted?.startsWith("legacy-"), false);
  });

  it("changes a referenced URL without moving placements or other addresses", () => {
    const document = version2();
    const next = must(
      applyDestinationEdit(document, { kind: "set-url", destinationId: "portal", url: `  ${nextUrl}  ` }),
    );
    const portal = next.links.destinations.find((item) => item.id === "portal");
    const booking = next.links.destinations.find((item) => item.id === "booking");
    assert.equal(portal?.url, nextUrl);
    assert.equal(portal?.id, "portal");
    assert.equal(portal?.purpose, "portal");
    assert.equal(portal?.enabled, true);
    assert.equal(booking?.url, bookingUrl);
    assert.deepEqual(next.links.placements, document.links.placements);
    const preview = homepageStudioPreviewLinks(next, "hero");
    assert.equal(preview.find((link) => link.placementId === "hero-portal")?.href, nextUrl);
    assert.equal(preview.find((link) => link.placementId === "hero-booking")?.href, bookingUrl);
    assert.equal(preview.find((link) => link.placementId === "hero-portal")?.label, "Portal home");
    assert.equal(homepageStudioPreviewLinks(next, "contact")[0]?.href, nextUrl);
    assert.equal(homepageStudioPreviewLinks(document, "hero").find((link) => link.placementId === "hero-portal")?.href, portalUrl);
  });

  it("hides preview buttons while Off and restores them without changing visibility", () => {
    const document = version2();
    const hidden = must(
      applyDestinationEdit(document, { kind: "set-enabled", destinationId: "portal", enabled: false }),
    );
    assert.equal(hidden.links.placements, document.links.placements);
    assert.equal(
      homepageStudioPreviewLinks(hidden, "hero").some((link) => link.placementId === "hero-portal"),
      false,
    );
    assert.equal(
      homepageStudioPreviewLinks(hidden, "contact").some((link) => link.href === portalUrl),
      false,
    );
    assert.equal(
      homepageStudioPreviewLinks(hidden, "hero").some((link) => link.placementId === "hero-booking"),
      true,
    );
    const restored = must(
      applyDestinationEdit(hidden, { kind: "set-enabled", destinationId: "portal", enabled: true }),
    );
    assert.equal(homepageStudioPreviewLinks(restored, "hero").find((link) => link.placementId === "hero-portal")?.href, portalUrl);
    assert.equal(
      restored.links.placements.find((item) => item.id === "hero-hidden")?.visible,
      false,
    );
    assert.equal(
      restored.links.placements.find((item) => item.id === "hero-portal")?.emphasis,
      "primary",
    );
  });

  it("refuses to turn an address On when that would pass the visible button limit", () => {
    const document = version2({
      destinations: [
        { id: "busy", url: "https://busy.example/a", enabled: true, purpose: "resource" },
        { id: "extra", url: "https://extra.example/a", enabled: false, purpose: "resource" },
      ],
      placements: [0, 1, 2].map((sortOrder) => ({
        id: `hero-${sortOrder}`,
        linkId: "busy",
        surface: "hero" as const,
        label: `Busy ${sortOrder}`,
        visible: true,
        sortOrder,
        emphasis: sortOrder === 0 ? ("primary" as const) : ("secondary" as const),
      })).concat({
        id: "hero-extra",
        linkId: "extra",
        surface: "hero",
        label: "Extra",
        visible: true,
        sortOrder: 3,
        emphasis: "secondary",
      }),
    });
    const prepared = prepareDestinationEdit(document, {
      kind: "set-enabled",
      destinationId: "extra",
      enabled: true,
    });
    assert.equal(prepared.ok, false);
    if (!prepared.ok) assert.match(prepared.message, /Hero has 4 visible buttons/);
    assert.equal(document.links.destinations[1]?.enabled, false);
  });

  it("removes only an unused address and counts hidden and article buttons", () => {
    const document = version2();
    assert.equal(applyDestinationEdit(document, { kind: "remove", destinationId: "portal" }), null);
    const hiddenOnly = version2({
      destinations: [{ id: "quiet", url: "https://quiet.example/page", enabled: false, purpose: "resource" }],
      placements: [
        {
          id: "hero-hidden",
          linkId: "quiet",
          surface: "hero",
          label: "Still here",
          visible: false,
          sortOrder: 0,
          emphasis: "primary",
        },
      ],
    });
    assert.equal(applyDestinationEdit(hiddenOnly, { kind: "remove", destinationId: "quiet" }), null);
    const articleOnly = version2({
      destinations: [{ id: "essay", url: "https://essay.example/page", enabled: true, purpose: "resource" }],
      placements: [
        {
          id: "article-essay",
          linkId: "essay",
          surface: "article",
          label: "Essay",
          visible: true,
          sortOrder: 0,
          emphasis: "primary",
        },
      ],
    });
    assert.equal(applyDestinationEdit(articleOnly, { kind: "remove", destinationId: "essay" }), null);
    const removed = must(applyDestinationEdit(document, { kind: "remove", destinationId: "quiet" }));
    assert.equal(removed.links.destinations.some((item) => item.id === "quiet"), false);
    assert.equal(removed.links.placements, document.links.placements);
  });
});

describe("web address editing stays on one draft", () => {
  it("keeps an unsaved URL across navigation and a failed save", async () => {
    let state = opened(version2());
    state = canvasReducer(state, { type: "set-tab", tab: "appearance" });
    state = canvasReducer(state, {
      type: "edit-destination",
      edit: { kind: "set-url", destinationId: "portal", url: nextUrl },
    });
    const revision = state.persisted?.draftRevision;
    const fingerprint = state.persisted?.draftFingerprint;
    state = canvasReducer(state, { type: "select-section", sectionId: "hero", origin: "navigator" });
    state = canvasReducer(state, { type: "select-tool", tool: "buttons" });
    assert.equal(state.selection, "hero");
    assert.equal(state.tab, "appearance");
    assert.equal(selectIsDirty(state), true);
    assert.equal(state.persisted?.draftRevision, revision);
    assert.equal(state.persisted?.draftFingerprint, fingerprint);
    assert.equal(state.local?.schemaVersion === 2 && state.local.links.destinations[0]?.url, nextUrl);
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
    assert.equal(captured.document?.links.destinations[0]?.url, nextUrl);
    assert.equal(state.local?.schemaVersion === 2 && state.local.links.destinations[0]?.url, nextUrl);
    assert.equal(selectSaveAvailability(state).canSave, true);
  });

  it("does not edit addresses on a version 1 draft", () => {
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
      type: "edit-destination",
      edit: { kind: "add", url: "https://notes.example/visit" },
    });
    assert.equal(next, state);
    const markup = renderToStaticMarkup(
      createElement(CanvasButtonsTool, {
        document,
        disabled: false,
        gate: gateButtonsTool({ storageKind: "persisted", schemaVersion: 1, valid: true }),
        onEdit: () => {},
      }),
    );
    assert.doesNotMatch(markup, /add-web-address/);
    assert.match(markup, /Enable custom buttons/);
    const editor = renderToStaticMarkup(
      createElement(CanvasButtonsTool, {
        document: version2(),
        disabled: false,
        gate: gateButtonsTool({ storageKind: "persisted", schemaVersion: 2, valid: true }),
        onEdit: () => {},
      }),
    );
    assert.match(editor, /Add web address/);
    assert.match(editor, /does not place a button/);
    assert.match(editor, /destination-remove-blocked-portal/);
    assert.doesNotMatch(editor, /Display name/);
    assert.equal(read("components/Hero.tsx").includes("destination-edits"), false);
    assert.equal(read("components/Contact.tsx").includes("destination-edits"), false);
    assert.equal(read("components/articles/ArticleHeadwayCta.tsx").includes("destination-edits"), false);
    assert.equal(read("lib/homepage-studio/destination-edits.ts").includes("@/lib/prisma"), false);
  });
});
