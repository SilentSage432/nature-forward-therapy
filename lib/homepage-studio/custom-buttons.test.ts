/**
 * NFT-STUDIO-009-H5.6-K — Enable custom buttons eligibility and canvas transition.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  canvasReducer,
  canvasResetFromLiveAllowed,
  createInitialCanvasState,
  selectCustomButtonsOffer,
  selectIsDirty,
  selectSaveAvailability,
  type CanvasInitialLoad,
  type CanvasState,
  type HomepageStudioCanvasDocument,
} from "@/lib/homepage-studio/canvas-state";
import {
  CUSTOM_BUTTONS_ENABLED,
  CUSTOM_BUTTONS_NEED_DRAFT,
  CUSTOM_BUTTONS_NEEDS_ATTENTION,
  CUSTOM_BUTTONS_SAVE_FIRST,
  ENABLE_CUSTOM_BUTTONS_BODY,
  ENABLE_CUSTOM_BUTTONS_LABEL,
  ENABLE_CUSTOM_BUTTONS_TITLE,
  customButtonsFailureMessage,
  headwayReviewNote,
} from "@/lib/homepage-studio/custom-buttons";
import {
  fingerprintVersionedHomepageStudioDocument,
  parseHomepageStudioDocumentV2,
} from "@/lib/homepage-studio/document-version";
import { inspectorFieldsFor } from "@/lib/homepage-studio/inspector-fields";
import type { HomepageStudioDocument } from "@/lib/homepage-studio/schema";
import { sampleHomepageStudioDocument } from "@/lib/homepage-studio/test-fixtures";

const root = path.resolve(__dirname, "..", "..");

function read(rel: string): string {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function version1(): HomepageStudioDocument {
  return sampleHomepageStudioDocument();
}

function stateFor(load: Partial<CanvasInitialLoad> & Pick<CanvasInitialLoad, "storage">): CanvasState {
  return createInitialCanvasState({
    persisted: null,
    liveDocument: version1(),
    liveError: null,
    drift: null,
    ...load,
  });
}

function persisted(document: HomepageStudioCanvasDocument = version1()): CanvasState {
  return stateFor({
    storage: { kind: "persisted" },
    persisted: {
      document,
      draftRevision: 4,
      draftFingerprint: "stored-fp",
      publishedRevision: 0,
      baselineCanonicalEpoch: 2,
      baselineContentFingerprint: "live-fp",
      draftUpdatedAt: null,
      draftUpdatedByEmail: null,
    },
    liveDocument: document.schemaVersion === 1 ? document : version1(),
  });
}

describe("Enable custom buttons eligibility", () => {
  it("asks for a private draft when none exists", () => {
    const offer = selectCustomButtonsOffer(
      stateFor({ storage: { kind: "not-initialized", message: "none" } }),
    );
    assert.equal(offer.kind, "need-draft");
    if (offer.kind === "need-draft") assert.equal(offer.message, CUSTOM_BUTTONS_NEED_DRAFT);
  });

  it("offers the control for a clean valid version 1 draft", () => {
    assert.equal(selectCustomButtonsOffer(persisted()).kind, "ready");
  });

  it("shows custom buttons enabled for a version 2 draft and does not offer another upgrade", () => {
    const base = version1();
    const document = {
      schemaVersion: 2 as const,
      content: base.content,
      design: base.design,
      links: {
        destinations: [
          {
            id: "legacy-psychology-today",
            url: "https://psychologytoday.example/profile",
            purpose: "resource" as const,
            enabled: true,
          },
        ],
        placements: [
          {
            id: "legacy-psychology-today-hero",
            linkId: "legacy-psychology-today",
            surface: "hero" as const,
            label: "View Psychology Today Profile",
            visible: true,
            sortOrder: 0,
            emphasis: "secondary" as const,
          },
        ],
      },
    };
    const offer = selectCustomButtonsOffer(persisted(document));
    assert.equal(offer.kind, "enabled");
    if (offer.kind === "enabled") assert.equal(offer.message, CUSTOM_BUTTONS_ENABLED);
  });

  it("requires a save before enabling custom buttons", () => {
    const dirty = canvasReducer(persisted(), {
      type: "edit",
      path: "content.profile.name",
      value: "Unsaved Name",
    });
    assert.equal(selectIsDirty(dirty), true);
    const offer = selectCustomButtonsOffer(dirty);
    assert.equal(offer.kind, "save-first");
    if (offer.kind === "save-first") assert.equal(offer.message, CUSTOM_BUTTONS_SAVE_FIRST);
  });

  it("explains an invalid stored draft instead of offering the control", () => {
    const offer = selectCustomButtonsOffer(
      stateFor({
        storage: { kind: "invalid-draft", message: "bad", issues: ["name"] },
        liveDocument: null,
      }),
    );
    assert.equal(offer.kind, "blocked");
    if (offer.kind === "blocked") assert.equal(offer.message, CUSTOM_BUTTONS_NEEDS_ATTENTION);
  });

  it("hides the control when the operator is not authorized", () => {
    const offer = selectCustomButtonsOffer(
      stateFor({
        storage: { kind: "unauthorized", message: "Sign in." },
        liveDocument: null,
      }),
    );
    assert.equal(offer.kind, "hidden");
  });
});

describe("Enable custom buttons canvas transition", () => {
  it("replaces the working document with the upgraded draft and keeps the section", () => {
    const started = canvasReducer(persisted(), {
      type: "select-section",
      sectionId: "contact",
      origin: "navigator",
    });
    const base = version1();
    const parsed = parseHomepageStudioDocumentV2({
      schemaVersion: 2,
      content: { ...base.content, profile: { ...base.content.profile, name: "Kept Name" } },
      design: base.design,
      links: {
        destinations: [
          {
            id: "legacy-psychology-today",
            url: "https://psychologytoday.example/profile",
            purpose: "resource",
            enabled: true,
          },
        ],
        placements: [
          {
            id: "legacy-psychology-today-hero",
            linkId: "legacy-psychology-today",
            surface: "hero",
            label: "View Psychology Today Profile",
            visible: true,
            sortOrder: 0,
            emphasis: "secondary",
          },
          {
            id: "legacy-psychology-today-contact",
            linkId: "legacy-psychology-today",
            surface: "contact",
            label: "Psychology Today",
            visible: true,
            sortOrder: 0,
            emphasis: "secondary",
          },
        ],
      },
    });
    assert.equal(parsed.ok, true, parsed.ok ? "" : parsed.reason);
    if (!parsed.ok || parsed.document.schemaVersion !== 2) return;
    const document = parsed.document;
    const fingerprint = fingerprintVersionedHomepageStudioDocument(document);
    const next = canvasReducer(started, {
      type: "custom-buttons-enabled",
      document,
      draftRevision: 5,
      draftFingerprint: fingerprint,
    });
    assert.equal(next.selection, "contact");
    assert.equal(next.local?.schemaVersion, 2);
    assert.equal(next.local?.content.profile.name, "Kept Name");
    assert.equal(next.persisted?.draftRevision, 5);
    assert.equal(next.persisted?.draftFingerprint, fingerprint);
    assert.equal(next.save.kind, "custom-buttons-enabled");
    assert.equal(canvasResetFromLiveAllowed(next.local), false);
    if (next.local?.schemaVersion === 2) {
      assert.equal(next.local.links.placements.length, 2);
    }
    const edited = canvasReducer(next, {
      type: "edit",
      path: "content.profile.tagline",
      value: "A saved page edit",
    });
    assert.equal(selectSaveAvailability(edited).canSave, true);
    assert.equal(edited.local?.content.profile.tagline, "A saved page edit");
    if (edited.local?.schemaVersion === 2) {
      assert.equal(edited.local.links.placements[0]?.label, "View Psychology Today Profile");
    }
  });

  it("does not apply an upgraded document whose fingerprint does not match", () => {
    const before = persisted();
    const next = canvasReducer(before, {
      type: "custom-buttons-enabled",
      document: before.local!,
      draftRevision: 5,
      draftFingerprint: "not-the-document",
    });
    assert.equal(next, before);
  });

  it("ignores legacy address edits on a version 2 draft", () => {
    const base = version1();
    const document = {
      schemaVersion: 2 as const,
      content: base.content,
      design: base.design,
      links: {
        destinations: [
          {
            id: "legacy-psychology-today",
            url: "https://psychologytoday.example/profile",
            purpose: "resource" as const,
            enabled: true,
          },
        ],
        placements: [
          {
            id: "legacy-psychology-today-hero",
            linkId: "legacy-psychology-today",
            surface: "hero" as const,
            label: "View Psychology Today Profile",
            visible: true,
            sortOrder: 0,
            emphasis: "secondary" as const,
          },
        ],
      },
    };
    const current = persisted(document);
    const next = canvasReducer(current, {
      type: "edit",
      path: "content.profile.headwayUrl",
      value: "https://changed.example/headway",
    });
    assert.equal(next, current);
    assert.equal(inspectorFieldsFor("hero", "settings", 1).some((field) => field.path.endsWith("headwayUrl")), true);
    assert.equal(inspectorFieldsFor("hero", "settings", 2).some((field) => field.path.endsWith("headwayUrl")), false);
    assert.equal(inspectorFieldsFor("contact", "settings", 2).some((field) => field.path.endsWith("psychologyTodayUrl")), false);
    assert.equal(inspectorFieldsFor("hero", "content", 2).some((field) => field.path === "content.profile.name"), true);
  });
});

describe("Enable custom buttons copy and action boundary", () => {
  it("uses the approved words and does not name schema versions", () => {
    const spoken = [
      ENABLE_CUSTOM_BUTTONS_LABEL,
      ENABLE_CUSTOM_BUTTONS_TITLE,
      ENABLE_CUSTOM_BUTTONS_BODY,
      customButtonsFailureMessage("STALE_CANONICAL_SOURCE"),
      customButtonsFailureMessage("PSYCHOLOGY_TODAY_REQUIRED"),
      headwayReviewNote("absent"),
      headwayReviewNote("invalid"),
    ].join("\n");
    assert.match(spoken, /Enable custom buttons/);
    assert.match(spoken, /does not change your live website/i);
    assert.match(spoken, /cannot be undone/);
    assert.match(spoken, /No Headway button will be carried/);
    assert.doesNotMatch(spoken, /schemaVersion|fingerprint|version 2/i);
  });

  it("keeps the upgrade call inside the authenticated action", () => {
    const actions = read("lib/actions/homepage-studio.ts");
    assert.match(actions, /isHomepageStudioPrivatePreviewEnabled\(\)/);
    assert.match(actions, /expectedHeadwayUrl/);
    assert.match(actions, /expectedPsychologyTodayUrl/);
    assert.match(actions, /expectedDraftFingerprint/);
    assert.doesNotMatch(actions, /from ["']@\/lib\/prisma["']/);
    assert.doesNotMatch(actions, /externalLink\.(create|update|upsert|delete)/);
    assert.doesNotMatch(actions, /practitionerProfile\.update/);
    assert.match(read("components/admin/studio/CanvasCustomButtons.tsx"), /Enable custom buttons/);
    assert.match(read("components/admin/studio/CanvasCustomButtons.tsx"), /role="dialog"/);
    assert.doesNotMatch(read("components/admin/studio/CanvasContextualInspector.tsx"), /enable-custom-buttons/);
  });
});
