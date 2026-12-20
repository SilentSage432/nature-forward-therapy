/**
 * NFT-STUDIO-009-H5.6-L — Hero and Contact button edits on a version 2 draft.
 * Existing placements only. No new destinations, no URL edits, no article editor.
 */

import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { CanvasContextualInspector } from "@/components/admin/studio/CanvasContextualInspector";
import { HomepageStudioPreviewRenderer } from "@/components/admin/studio/HomepageStudioPreviewRenderer";
import {
  canvasReducer,
  createInitialCanvasState,
  selectIsDirty,
  selectSaveAvailability,
  validateLocalDocument,
  type CanvasState,
} from "@/lib/homepage-studio/canvas-state";
import { interpretVersionedCanvasLoad } from "@/lib/homepage-studio/canvas-load";
import { runCanvasSave } from "@/lib/homepage-studio/canvas-save-flow";
import {
  fingerprintVersionedHomepageStudioDocument,
  parseHomepageStudioDocumentV2,
  type HomepageStudioDocumentV2,
} from "@/lib/homepage-studio/document-version";
import { applyPlacementEdit } from "@/lib/homepage-studio/placement-edits";
import { resolveHomepageStudioPreviewDocument } from "@/lib/homepage-studio/preview-precedence";
import { sampleHomepageStudioDocument } from "@/lib/homepage-studio/test-fixtures";

const root = path.resolve(__dirname, "..", "..");
const portalUrl = "https://portal.example/nicole";
const bookingUrl = "https://booking.example/visit";

function read(rel: string): string {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function version2(): HomepageStudioDocumentV2 {
  const base = sampleHomepageStudioDocument();
  const parsed = parseHomepageStudioDocumentV2({
    schemaVersion: 2,
    content: {
      ...base.content,
      profile: {
        ...base.content.profile,
        name: "Stored Version Two",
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
    links: {
      destinations: [
        { id: "portal", url: portalUrl, enabled: true, purpose: "portal" },
        { id: "booking", url: bookingUrl, enabled: true, purpose: "booking" },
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
          id: "hero-booking",
          linkId: "booking",
          surface: "hero",
          label: "Book a visit",
          visible: true,
          sortOrder: 1,
          emphasis: "secondary",
        },
        {
          id: "hero-extra",
          linkId: "booking",
          surface: "hero",
          label: "Extra visit",
          visible: false,
          sortOrder: 2,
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
          id: "contact-booking",
          linkId: "booking",
          surface: "contact",
          label: "Contact booking",
          visible: true,
          sortOrder: 1,
          emphasis: "primary",
        },
        {
          id: "article-portal",
          linkId: "portal",
          surface: "article",
          label: "Essay only",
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
        draftUpdatedByEmail: "n@example.test",
      },
    },
    { liveDocument: sampleHomepageStudioDocument(), liveError: null, drift: null },
  );
  return createInitialCanvasState(load);
}

function v2(state: CanvasState): HomepageStudioDocumentV2 {
  if (state.local?.schemaVersion !== 2) throw new Error("expected version 2");
  return state.local;
}

function placement(document: HomepageStudioDocumentV2, id: string) {
  const found = document.links.placements.find((item) => item.id === id);
  if (!found) throw new Error(id);
  return found;
}

function htmlFor(document: HomepageStudioDocumentV2): string {
  return renderToStaticMarkup(
    createElement(HomepageStudioPreviewRenderer, { document }),
  );
}

describe("Hero and Contact placement edits", () => {
  it("changes a Hero label without changing Contact, the article, or the destination", () => {
    const document = version2();
    const next = applyPlacementEdit(document, {
      kind: "label",
      placementId: "hero-portal",
      label: "Open the portal",
    });
    assert.ok(next);
    if (!next) return;
    assert.equal(placement(next, "hero-portal").label, "Open the portal");
    assert.equal(placement(next, "contact-portal").label, "Contact portal");
    assert.equal(placement(next, "article-portal").label, "Essay only");
    assert.equal(placement(next, "hero-portal").id, "hero-portal");
    assert.equal(next.links.destinations, document.links.destinations);
    assert.equal(placement(next, "hero-portal").linkId, "portal");
    assert.equal(next.links.destinations[0]?.url, portalUrl);
    assert.equal(next.links.destinations[0]?.enabled, true);
    assert.equal(next.links.placements.length, document.links.placements.length);
    assert.equal(next.schemaVersion, 2);
  });

  it("changes a Contact label without changing the Hero label on the same destination", () => {
    const document = version2();
    const article = placement(document, "article-portal");
    const next = applyPlacementEdit(document, {
      kind: "label",
      placementId: "contact-portal",
      label: "Portal from contact",
    });
    assert.ok(next);
    if (!next) return;
    assert.equal(placement(next, "contact-portal").label, "Portal from contact");
    assert.equal(placement(next, "hero-portal").label, "Portal home");
    assert.equal(placement(next, "article-portal"), article);
  });

  it("hides one Hero button and leaves it stored", () => {
    const next = applyPlacementEdit(version2(), {
      kind: "visible",
      placementId: "hero-booking",
      visible: false,
    });
    assert.ok(next);
    if (!next) return;
    assert.equal(placement(next, "hero-booking").visible, false);
    assert.equal(placement(next, "contact-booking").visible, true);
    assert.equal(next.links.destinations[1]?.enabled, true);
  });

  it("changes emphasis on one placement only", () => {
    const next = applyPlacementEdit(version2(), {
      kind: "emphasis",
      placementId: "hero-portal",
      emphasis: "secondary",
    });
    assert.ok(next);
    if (!next) return;
    assert.equal(placement(next, "hero-portal").emphasis, "secondary");
    assert.equal(placement(next, "hero-booking").emphasis, "secondary");
    assert.equal(placement(next, "contact-portal").emphasis, "secondary");
  });

  it("moves a button down and refuses the ends", () => {
    const document = version2();
    const moved = applyPlacementEdit(document, {
      kind: "move",
      placementId: "hero-portal",
      direction: "down",
    });
    assert.ok(moved);
    if (!moved) return;
    const hero = moved.links.placements.filter((item) => item.surface === "hero");
    assert.deepEqual(
      hero.map((item) => item.id),
      ["hero-booking", "hero-portal", "hero-extra"],
    );
    assert.equal(placement(moved, "hero-portal").sortOrder, 1);
    assert.equal(placement(moved, "hero-booking").sortOrder, 0);
    assert.equal(placement(moved, "contact-portal").sortOrder, 0);
    assert.equal(placement(moved, "article-portal").sortOrder, 0);
    assert.equal(
      applyPlacementEdit(document, { kind: "move", placementId: "hero-portal", direction: "up" }),
      null,
    );
    assert.equal(
      applyPlacementEdit(document, { kind: "move", placementId: "hero-extra", direction: "down" }),
      null,
    );
  });

  it("edits an article label without changing Hero, and refuses a missing id and a version 1 document", () => {
    const document = version2();
    const article = applyPlacementEdit(document, {
      kind: "label",
      placementId: "article-portal",
      label: "Essay only",
    });
    assert.ok(article);
    if (!article) return;
    assert.equal(placement(article, "article-portal").label, "Essay only");
    assert.equal(placement(article, "hero-portal").label, "Portal home");
    assert.equal(article.links.destinations, document.links.destinations);
    assert.equal(
      applyPlacementEdit(document, { kind: "label", placementId: "missing", label: "No" }),
      null,
    );
    const state = createInitialCanvasState(
      interpretVersionedCanvasLoad(
        {
          ok: true,
          data: {
            schemaVersion: 1,
            document: sampleHomepageStudioDocument(),
            draftRevision: 1,
            publishedRevision: 0,
            baselineCanonicalEpoch: 1,
            baselineContentFingerprint: "baseline",
            draftFingerprint: "v1",
            draftUpdatedAt: null,
            draftUpdatedByEmail: null,
          },
        },
        { liveDocument: sampleHomepageStudioDocument(), liveError: null, drift: null },
      ),
    );
    const next = canvasReducer(state, {
      type: "edit-placement",
      edit: { kind: "label", placementId: "hero-portal", label: "No" },
    });
    assert.equal(next, state);
    assert.equal(next.local?.schemaVersion, 1);
  });
});

describe("version 2 button edits in the canvas document", () => {
  it("marks the document dirty and keeps one save lifecycle", () => {
    const state = canvasReducer(opened(version2()), {
      type: "edit-placement",
      edit: { kind: "label", placementId: "hero-portal", label: "Open the portal" },
    });
    assert.equal(selectIsDirty(state), true);
    assert.equal(selectSaveAvailability(state).canSave, true);
    assert.equal(v2(state).links.placements.length, 6);
    assert.equal(state.persisted?.draftRevision, 4);
  });

  it("keeps the last valid document when a label is empty and blocks save", () => {
    const state = canvasReducer(opened(version2()), {
      type: "edit-placement",
      edit: { kind: "label", placementId: "hero-portal", label: "" },
    });
    assert.equal(placement(v2(state), "hero-portal").label, "");
    assert.equal(state.lastValidLocal?.schemaVersion, 2);
    if (state.lastValidLocal?.schemaVersion === 2) {
      assert.equal(placement(state.lastValidLocal, "hero-portal").label, "Portal home");
    }
    const validation = validateLocalDocument(state.local);
    assert.equal(validation.valid, false);
    assert.match(validation.issues.join("\n"), /Button label is empty/);
    assert.equal(selectSaveAvailability(state).canSave, false);
  });

  it("rejects a fourth visible Hero button without removing any", () => {
    const document = version2();
    const shown = document.links.placements.map((item) =>
      item.id === "hero-extra" ? { ...item, visible: true } : item,
    );
    const withThree = { ...document, links: { ...document.links, placements: shown } };
    const extra = applyPlacementEdit(withThree, {
      kind: "label",
      placementId: "hero-portal",
      label: "Still here",
    });
    assert.ok(extra);
    const fourth = {
      id: "hero-fourth",
      linkId: "portal",
      surface: "hero" as const,
      label: "Fourth",
      visible: false,
      sortOrder: 3,
      emphasis: "secondary" as const,
    };
    const holding = extra
      ? { ...extra, links: { destinations: extra.links.destinations, placements: [...extra.links.placements, fourth] } }
      : null;
    assert.ok(holding);
    if (!holding) return;
    const parsed = validateLocalDocument(holding);
    assert.equal(parsed.valid, true);
    const state = canvasReducer(opened(holding), {
      type: "edit-placement",
      edit: { kind: "visible", placementId: "hero-fourth", visible: true },
    });
    assert.equal(v2(state).links.placements.length, 7);
    assert.equal(validateLocalDocument(state.local).valid, false);
    assert.match(validateLocalDocument(state.local).issues.join("\n"), /maximum is 3/);
    assert.equal(selectSaveAvailability(state).canSave, false);
  });

  it("rejects a second primary without dropping buttons", () => {
    const state = canvasReducer(opened(version2()), {
      type: "edit-placement",
      edit: { kind: "emphasis", placementId: "hero-booking", emphasis: "primary" },
    });
    assert.equal(v2(state).links.placements.length, 6);
    assert.equal(validateLocalDocument(state.local).valid, false);
    assert.match(validateLocalDocument(state.local).issues.join("\n"), /primary/);
    if (state.lastValidLocal?.schemaVersion === 2) {
      assert.equal(placement(state.lastValidLocal, "hero-booking").emphasis, "secondary");
    }
    assert.equal(selectSaveAvailability(state).canSave, false);
  });

  it("keeps a failed save’s working edits", async () => {
    let state = canvasReducer(opened(version2()), {
      type: "edit-placement",
      edit: { kind: "label", placementId: "hero-portal", label: "Open the portal" },
    });
    let calls = 0;
    await runCanvasSave(
      state,
      {
        saveDraft: async () => {
          calls += 1;
          return { ok: false, code: "ERROR", message: "Storage is down." };
        },
        loadDraft: async () => ({ ok: false, code: "ERROR", message: "no" }),
        ensureDraft: async () => ({ ok: false, code: "ERROR", message: "no" }),
      },
      (action) => {
        state = canvasReducer(state, action);
      },
    );
    assert.equal(calls, 1);
    assert.equal(placement(v2(state), "hero-portal").label, "Open the portal");
    assert.equal(state.save.kind, "error");
  });

  it("does not call save while the working document is invalid", async () => {
    const state = canvasReducer(opened(version2()), {
      type: "edit-placement",
      edit: { kind: "label", placementId: "hero-portal", label: "" },
    });
    let calls = 0;
    await runCanvasSave(
      state,
      {
        saveDraft: async () => {
          calls += 1;
          return { ok: false, code: "ERROR", message: "This save was not expected." };
        },
        loadDraft: async () => ({ ok: false, code: "ERROR", message: "no" }),
        ensureDraft: async () => ({ ok: false, code: "ERROR", message: "no" }),
      },
      () => {},
    );
    assert.equal(calls, 0);
  });
});

describe("private preview of unsaved button edits", () => {
  it("shows a new label, a hidden button, a style, and a new order from the document", () => {
    let document = version2();
    document = applyPlacementEdit(document, {
      kind: "label",
      placementId: "hero-portal",
      label: "Open the portal",
    })!;
    document = applyPlacementEdit(document, {
      kind: "emphasis",
      placementId: "hero-portal",
      emphasis: "secondary",
    })!;
    document = applyPlacementEdit(document, {
      kind: "move",
      placementId: "hero-booking",
      direction: "up",
    })!;
    const shown = htmlFor(document);
    assert.ok(shown.indexOf("Book a visit") < shown.indexOf("Open the portal"));
    assert.match(shown, /data-emphasis="secondary"/);
    assert.match(shown, new RegExp(portalUrl.replaceAll("/", "\\/")));
    assert.doesNotMatch(shown, /https:\/\/profile\.example\/not-used/);
    const hidden = applyPlacementEdit(document, {
      kind: "visible",
      placementId: "hero-booking",
      visible: false,
    })!;
    assert.doesNotMatch(htmlFor(hidden), /Book a visit/);
    assert.match(htmlFor(hidden), /Open the portal/);
    assert.equal(placement(hidden, "article-portal").label, "Essay only");
    assert.doesNotMatch(htmlFor(hidden), /Essay only/);
  });

  it("uses the last valid document when the current edit is invalid", () => {
    const state = canvasReducer(opened(version2()), {
      type: "edit-placement",
      edit: { kind: "label", placementId: "hero-portal", label: "<b>no</b>" },
    });
    const resolved = resolveHomepageStudioPreviewDocument({
      unsavedClientDocument: state.lastValidLocal,
      canonicalLiveDocument: sampleHomepageStudioDocument(),
    });
    assert.equal(resolved.ok, true);
    if (!resolved.ok || resolved.document.schemaVersion !== 2) return;
    assert.equal(placement(resolved.document, "hero-portal").label, "Portal home");
    assert.match(htmlFor(resolved.document), /Portal home/);
    assert.doesNotMatch(htmlFor(resolved.document), /<b>no<\/b>/);
  });
});

describe("version 1 inspector stays free of button controls", () => {
  it("shows the button editor on version 2 Content and not on version 1", () => {
    const v2Markup = renderToStaticMarkup(
      createElement(CanvasContextualInspector, {
        sectionId: "hero",
        tab: "content",
        document: version2(),
        issues: [],
        disabled: false,
        onTabChange: () => {},
        onChange: () => {},
        onPlacementEdit: () => {},
        onOpenButtons: () => {},
      }),
    );
    assert.match(v2Markup, /data-testid="placement-editor"/);
    assert.match(v2Markup, /Button text/);
    assert.match(v2Markup, /Move up/);
    assert.doesNotMatch(v2Markup, /type="url"/);
    const nameAt = v2Markup.indexOf('data-testid="inspector-field-hero.name"');
    const buttonsAt = v2Markup.indexOf('data-testid="placement-editor"');
    const taglineAt = v2Markup.indexOf('data-testid="inspector-field-hero.tagline"');
    assert.ok(nameAt >= 0 && nameAt < buttonsAt && buttonsAt < taglineAt);

    const contactMarkup = renderToStaticMarkup(
      createElement(CanvasContextualInspector, {
        sectionId: "contact",
        tab: "content",
        document: version2(),
        issues: [],
        disabled: false,
        onTabChange: () => {},
        onChange: () => {},
        onPlacementEdit: () => {},
        onOpenButtons: () => {},
      }),
    );
    const contactButtons = contactMarkup.indexOf('data-testid="placement-editor"');
    const stepsAt = contactMarkup.indexOf('data-testid="inspector-field-contact.processSteps"');
    assert.ok(contactButtons >= 0 && contactButtons < stepsAt);

    const v1Markup = renderToStaticMarkup(
      createElement(CanvasContextualInspector, {
        sectionId: "hero",
        tab: "content",
        document: sampleHomepageStudioDocument(),
        issues: [],
        disabled: false,
        onTabChange: () => {},
        onChange: () => {},
        onPlacementEdit: () => {},
        onOpenButtons: () => {},
      }),
    );
    assert.doesNotMatch(v1Markup, /placement-editor/);
    const v1Settings = renderToStaticMarkup(
      createElement(CanvasContextualInspector, {
        sectionId: "hero",
        tab: "settings",
        document: sampleHomepageStudioDocument(),
        issues: [],
        disabled: false,
        onTabChange: () => {},
        onChange: () => {},
        onPlacementEdit: () => {},
        onOpenButtons: () => {},
      }),
    );
    assert.match(v1Settings, /Headway link/);
    assert.doesNotMatch(v1Settings, /placement-editor/);
  });

  it("does not reach the public renderer or the upgrade service", () => {
    for (const rel of [
      "components/Hero.tsx",
      "components/Contact.tsx",
      "components/articles/ArticleHeadwayCta.tsx",
    ]) {
      assert.equal(read(rel).includes("placement-edits"), false, rel);
    }
    assert.equal(read("lib/homepage-studio/placement-edits.ts").includes("upgrade-draft"), false);
    assert.equal(read("components/admin/studio/CanvasPlacementEditor.tsx").includes("upgrade-draft"), false);
  });
});
