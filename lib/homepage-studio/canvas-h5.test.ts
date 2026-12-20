import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  getAtDocumentPath,
  parseDocumentPath,
  setAtDocumentPath,
} from "@/lib/homepage-studio/document-paths";
import {
  HOMEPAGE_STUDIO_EDITABLE_PATHS,
  INSPECTOR_FIELDS,
  INSPECTOR_TAB_IDS,
  SECTION_NAVIGATOR_ENTRIES,
  SITE_WIDE_DESIGN_PATHS,
  inspectorFieldsFor,
  isHomepageStudioEditablePath,
  issuesForPath,
} from "@/lib/homepage-studio/inspector-fields";
import {
  appendObjectListItem,
  removeListItem,
  toggleAllowlistValue,
} from "@/lib/homepage-studio/inspector-list-ops";
import {
  canvasReducer,
  createInitialCanvasState,
  selectDraftVsLive,
  selectIsDirty,
  selectSaveAvailability,
  validateLocalDocument,
  type CanvasAction,
  type CanvasInitialLoad,
  type CanvasState,
  type EnsureOutcome,
  type PersistedCanvasDraft,
} from "@/lib/homepage-studio/canvas-state";
import {
  runCanvasEnsure,
  runCanvasSave,
  type CanvasServerCallbacks,
} from "@/lib/homepage-studio/canvas-save-flow";
import {
  HOMEPAGE_STUDIO_PREVIEW_SOURCE,
  createHomepageStudioPreviewSetSelectionMessage,
  parseHomepageStudioPreviewMessage,
  shouldApplyHomepageStudioPreviewSequence,
} from "@/lib/homepage-studio/preview-protocol";
import {
  computeHomepageStudioViewportScale,
  getHomepageStudioPreviewViewport,
} from "@/lib/homepage-studio/preview-viewport";
import { HOMEPAGE_STUDIO_SECTION_IDS } from "@/lib/homepage-studio/sections";
import type { HomepageStudioCanvasDocument } from "@/lib/homepage-studio/canvas-state";
import { sampleHomepageStudioDocument } from "@/lib/homepage-studio/test-fixtures";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
function read(rel: string): string {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

/** Source with comments removed so boundary checks inspect real code only. */
function readCode(rel: string): string {
  return read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function persisted(
  document: HomepageStudioCanvasDocument,
  draftRevision = 3,
): PersistedCanvasDraft {
  return {
    document,
    draftRevision,
    draftFingerprint: null,
    publishedRevision: 0,
    baselineCanonicalEpoch: 0,
    baselineContentFingerprint: "fp",
    draftUpdatedAt: null,
    draftUpdatedByEmail: "nicole@example.test",
  };
}

function persistedLoad(
  draft = sampleHomepageStudioDocument(),
  live = sampleHomepageStudioDocument(),
): CanvasInitialLoad {
  return {
    storage: { kind: "persisted" },
    persisted: persisted(draft),
    liveDocument: live,
    liveError: null,
    drift: null,
  };
}

function reduce(state: CanvasState, ...actions: CanvasAction[]): CanvasState {
  return actions.reduce(canvasReducer, state);
}

describe("H5 inspector field map (document-path coverage)", () => {
  const doc = sampleHomepageStudioDocument();

  it("maps every editable field to an existing canonical document path", () => {
    for (const field of INSPECTOR_FIELDS) {
      assert.ok(parseDocumentPath(field.path), `valid path syntax: ${field.path}`);
      assert.notEqual(
        getAtDocumentPath(doc, field.path),
        undefined,
        `${field.id} -> ${field.path} must resolve in HomepageStudioDocument V1`,
      );
      assert.ok(field.path.startsWith("content."), `${field.id} is a content path`);
    }
    for (const sitePath of SITE_WIDE_DESIGN_PATHS) {
      assert.notEqual(getAtDocumentPath(doc, sitePath), undefined, sitePath);
    }
  });

  it("never exposes order, visibility, layout, focal point, or media slot paths", () => {
    const forbidden = [
      "design.sections",
      "design.hero",
      "design.media",
      "sections.order",
      "visibility",
      "layout",
    ];
    for (const editable of HOMEPAGE_STUDIO_EDITABLE_PATHS) {
      for (const bad of forbidden) {
        assert.equal(editable.includes(bad), false, `${editable} must not include ${bad}`);
      }
    }
    assert.equal(isHomepageStudioEditablePath("design.sections.order"), false);
    assert.equal(isHomepageStudioEditablePath("design.sections.visibility.hero"), false);
    assert.equal(isHomepageStudioEditablePath("design.hero.focalPoint"), false);
    assert.equal(isHomepageStudioEditablePath("design.media.slots"), false);
    assert.equal(isHomepageStudioEditablePath("schemaVersion"), false);
    assert.equal(isHomepageStudioEditablePath("content.profile.footerCredit"), false);
  });

  it("covers every HomepageStudioDocument content field exactly via the map", () => {
    const covered = new Set(INSPECTOR_FIELDS.map((field) => field.path));
    for (const key of Object.keys(doc.content.profile)) {
      assert.ok(covered.has(`content.profile.${key}`), `profile.${key} editable`);
    }
    for (const key of Object.keys(doc.content.practice)) {
      assert.ok(covered.has(`content.practice.${key}`), `practice.${key} editable`);
    }
    assert.ok(covered.has("content.specialties"));
    assert.ok(covered.has("content.focusTags"));
  });

  it("supports exactly the four sections with Content/Appearance/Settings tabs", () => {
    assert.deepEqual(
      SECTION_NAVIGATOR_ENTRIES.map((entry) => entry.id),
      [...HOMEPAGE_STUDIO_SECTION_IDS],
    );
    assert.deepEqual([...INSPECTOR_TAB_IDS], ["content", "appearance", "settings"]);
    for (const section of HOMEPAGE_STUDIO_SECTION_IDS) {
      assert.ok(
        inspectorFieldsFor(section, "content").length > 0,
        `${section} has content fields`,
      );
    }
    const ids = INSPECTOR_FIELDS.map((field) => field.id);
    assert.equal(new Set(ids).size, ids.length, "field ids are unique");
  });

  it("maps issues to field paths", () => {
    const issues = [
      "content.profile.name: Too small",
      "content.specialties.0.title: Too small",
    ];
    assert.deepEqual(issuesForPath(issues, "content.profile.name"), [issues[0]]);
    assert.deepEqual(issuesForPath(issues, "content.specialties"), [issues[1]]);
    assert.deepEqual(issuesForPath(issues, "content.profile.bio"), []);
  });
});

describe("H5 document path edits", () => {
  it("sets values immutably at existing paths only", () => {
    const doc = sampleHomepageStudioDocument();
    const next = setAtDocumentPath(doc, "content.profile.name", "Edited");
    assert.equal(next.ok, true);
    if (next.ok) {
      assert.equal(next.document.content.profile.name, "Edited");
      assert.notEqual(next.document, doc);
      assert.notEqual(doc.content.profile.name, "Edited");
    }
    assert.equal(setAtDocumentPath(doc, "content.profile.invented", "x").ok, false);
    assert.equal(setAtDocumentPath(doc, "content.specialties.99.title", "x").ok, false);
    assert.equal(setAtDocumentPath(doc, "__proto__.polluted", "x").ok, false);
    assert.equal(setAtDocumentPath(doc, "content.constructor", "x").ok, false);
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
  });

  it("list helpers return new arrays and honour limits", () => {
    const field = INSPECTOR_FIELDS.find((f) => f.id === "specialties.items")!;
    const list = sampleHomepageStudioDocument().content.specialties;
    const appended = appendObjectListItem(list, field);
    assert.equal(appended.length, list.length + 1);
    assert.equal(list.length, sampleHomepageStudioDocument().content.specialties.length);
    const maxSort = Math.max(...list.map((item) => item.sortOrder));
    assert.equal(appended[appended.length - 1].sortOrder, maxSort + 1);
    assert.equal(removeListItem(appended, 0).length, list.length);
    assert.deepEqual(
      toggleAllowlistValue(["B"], "A", true, ["A", "B", "C"]),
      ["A", "B"],
    );
  });
});

describe("H5 single authoritative selection", () => {
  it("navigator and preview selections both drive the same state", () => {
    let state = createInitialCanvasState(persistedLoad());
    assert.equal(state.selection, "hero");

    state = reduce(state, {
      type: "select-section",
      sectionId: "about",
      origin: "navigator",
    });
    assert.equal(state.selection, "about");
    assert.equal(state.selectionOrigin, "navigator"); // frame will reveal

    state = reduce(state, {
      type: "select-section",
      sectionId: "contact",
      origin: "preview",
    });
    assert.equal(state.selection, "contact");
    assert.equal(state.selectionOrigin, "preview"); // frame must NOT scroll
  });

  it("selection never mutates the document", () => {
    const initial = createInitialCanvasState(persistedLoad());
    const after = reduce(
      initial,
      { type: "select-section", sectionId: "specialties", origin: "preview" },
      { type: "set-tab", tab: "appearance" },
    );
    assert.equal(after.local, initial.local);
    assert.equal(after.tab, "appearance");
  });
});

describe("H5 private editing state", () => {
  it("local edits update the preview source immediately and mark dirty", () => {
    let state = createInitialCanvasState(persistedLoad());
    assert.equal(selectIsDirty(state), false);
    state = reduce(state, {
      type: "edit",
      path: "content.profile.tagline",
      value: "A brand new tagline",
    });
    assert.equal(state.local?.content.profile.tagline, "A brand new tagline");
    assert.equal(state.lastValidLocal?.content.profile.tagline, "A brand new tagline");
    assert.equal(selectIsDirty(state), true);
    // Persisted draft is untouched until an explicit save.
    assert.notEqual(
      state.persisted?.document.content.profile.tagline,
      "A brand new tagline",
    );
  });

  it("ignores edits to paths outside HomepageStudioDocument V1 editable fields", () => {
    const state = createInitialCanvasState(persistedLoad());
    const after = reduce(
      state,
      { type: "edit", path: "design.sections.order", value: ["contact", "hero", "about", "specialties"] },
      { type: "edit", path: "content.profile.invented", value: "x" },
    );
    assert.equal(after.local, state.local);
  });

  it("invalid edits keep the last valid preview document and block saving", () => {
    let state = createInitialCanvasState(persistedLoad());
    state = reduce(state, { type: "edit", path: "content.profile.name", value: "Good" });
    const lastValid = state.lastValidLocal;
    state = reduce(state, { type: "edit", path: "content.profile.name", value: "" });
    const validation = validateLocalDocument(state.local);
    assert.equal(validation.valid, false);
    assert.ok(
      validation.issues.some((issue) => issue.startsWith("content.profile.name")),
    );
    assert.equal(state.lastValidLocal, lastValid);
    const availability = selectSaveAvailability(state);
    assert.equal(availability.canSave, false);
    if (!availability.canSave) assert.equal(availability.reason, "invalid");
  });

  it("viewport mode changes never change the document", () => {
    let state = createInitialCanvasState(persistedLoad());
    state = reduce(state, { type: "edit", path: "content.profile.name", value: "Keep Me" });
    const before = JSON.stringify(state.local);
    state = reduce(state, { type: "set-viewport", mode: "mobile" });
    assert.equal(state.viewport, "mobile");
    assert.equal(JSON.stringify(state.local), before);
    state = reduce(state, { type: "set-viewport", mode: "desktop" });
    assert.equal(JSON.stringify(state.local), before);
  });

  it("blank optional contact edits are not reported dirty against a normalized saved draft", () => {
    // Saved drafts are normalized by schema (blank contact -> null).
    const doc = sampleHomepageStudioDocument();
    let state = createInitialCanvasState(persistedLoad(doc, doc));
    state = reduce(state, { type: "edit", path: "content.profile.fax", value: "" });
    const normalizedSaved = sampleHomepageStudioDocument();
    normalizedSaved.content.profile.fax = null;
    state = {
      ...state,
      persisted: persisted(normalizedSaved, 4),
    };
    assert.equal(selectIsDirty(state), false);
  });

  it("discard-local restores the persisted draft with no server mutation", () => {
    let state = createInitialCanvasState(persistedLoad());
    state = reduce(state, { type: "edit", path: "content.profile.name", value: "Temp" });
    assert.equal(selectIsDirty(state), true);
    state = reduce(state, { type: "discard-local" });
    assert.equal(selectIsDirty(state), false);
    assert.equal(state.persisted?.draftRevision, 3);
  });

  it("compares against live without treating the draft as published", () => {
    const live = sampleHomepageStudioDocument();
    let state = createInitialCanvasState(persistedLoad(live, live));
    assert.equal(selectDraftVsLive(state), "matches-live");
    state = reduce(state, { type: "edit", path: "content.profile.tagline", value: "Different" });
    assert.equal(selectDraftVsLive(state), "differs-from-live");
  });
});

describe("H5 storage states and explicit unavailable behavior", () => {
  const live = sampleHomepageStudioDocument();

  it("H0 tables unavailable: local editing only, explicit state, save disabled", () => {
    const state = createInitialCanvasState({
      storage: {
        kind: "unavailable",
        code: "TABLES_MISSING",
        message: "Homepage Studio tables are missing.",
      },
      persisted: null,
      liveDocument: live,
      liveError: null,
      drift: null,
    });
    assert.ok(state.local, "local editing against live baseline is allowed");
    const edited = reduce(state, { type: "edit", path: "content.profile.name", value: "Local" });
    assert.equal(edited.local?.content.profile.name, "Local");
    const availability = selectSaveAvailability(edited);
    assert.equal(availability.canSave, false);
    if (!availability.canSave) {
      assert.equal(availability.reason, "unavailable");
      assert.match(availability.message, /not saved/i);
    }
  });

  it("never invokes the server when storage is unavailable", async () => {
    let called = 0;
    const callbacks: CanvasServerCallbacks = {
      saveDraft: async () => {
        called += 1;
        return { ok: false, code: "ERROR", message: "x" };
      },
      loadDraft: async () => ({ ok: false, code: "ERROR", message: "x" }),
      ensureDraft: async () => ({ ok: false, code: "ERROR", message: "x" }),
    };
    let state = createInitialCanvasState({
      storage: { kind: "unavailable", code: "TABLES_MISSING", message: "missing" },
      persisted: null,
      liveDocument: live,
      liveError: null,
      drift: null,
    });
    state = reduce(state, { type: "edit", path: "content.profile.name", value: "Local" });
    await runCanvasSave(state, callbacks, () => {});
    assert.equal(called, 0);
  });

  it("invalid stored draft locks editing and never falls back to live", () => {
    const state = createInitialCanvasState({
      storage: { kind: "invalid-draft", message: "bad", issues: ["content: x"] },
      persisted: null,
      liveDocument: live,
      liveError: null,
      drift: null,
    });
    assert.equal(state.local, null);
    assert.equal(state.lastValidLocal, null);
    const after = reduce(state, { type: "edit", path: "content.profile.name", value: "x" });
    assert.equal(after.local, null);
    assert.equal(selectSaveAvailability(state).canSave, false);
  });

  it("not-initialized: save requires explicit ensure and preserves local edits", async () => {
    let state = createInitialCanvasState({
      storage: { kind: "not-initialized", message: "none" },
      persisted: null,
      liveDocument: live,
      liveError: null,
      drift: null,
    });
    state = reduce(state, { type: "edit", path: "content.profile.name", value: "Mine" });
    const availability = selectSaveAvailability(state);
    assert.equal(availability.canSave, false);
    if (!availability.canSave) assert.equal(availability.reason, "not-initialized");

    const created = sampleHomepageStudioDocument();
    const ensureOutcome: EnsureOutcome = {
      ok: true,
      data: {
        document: created,
        draftRevision: 0,
        publishedRevision: 0,
        baselineCanonicalEpoch: 0,
        baselineContentFingerprint: "fp",
        draftUpdatedAt: null,
        draftUpdatedByEmail: "n@example.test",
      },
    };
    const actions: CanvasAction[] = [];
    await runCanvasEnsure(
      {
        saveDraft: async () => ({ ok: false, code: "ERROR", message: "x" }),
        loadDraft: async () => ({ ok: false, code: "ERROR", message: "x" }),
        ensureDraft: async () => ensureOutcome,
      },
      (action) => actions.push(action),
    );
    state = actions.reduce(canvasReducer, state);
    assert.equal(state.storage.kind, "persisted");
    assert.equal(state.persisted?.draftRevision, 0);
    assert.equal(state.local?.content.profile.name, "Mine", "local edits preserved");
    assert.equal(selectSaveAvailability(state).canSave, true);
  });
});

function makeCallbacks(overrides: Partial<CanvasServerCallbacks>) {
  const calls = {
    save: [] as Array<{
      expectedDraftRevision: number;
      expectedDraftFingerprint: string | null;
      document: HomepageStudioCanvasDocument;
    }>,
    load: 0,
  };
  const callbacks: CanvasServerCallbacks = {
    saveDraft: async (input) => {
      calls.save.push(input);
      return {
        ok: true,
        data: {
          document: input.document,
          draftRevision: input.expectedDraftRevision + 1,
          draftFingerprint: "fp",
          publishedRevision: 0,
          baselineCanonicalEpoch: 0,
          baselineContentFingerprint: "fp",
        },
      };
    },
    loadDraft: async () => {
      calls.load += 1;
      return { ok: false, code: "ERROR", message: "unused" };
    },
    ensureDraft: async () => ({ ok: false, code: "ERROR", message: "unused" }),
    ...overrides,
  };
  return { callbacks, calls };
}

async function save(state: CanvasState, callbacks: CanvasServerCallbacks) {
  const actions: CanvasAction[] = [];
  await runCanvasSave(state, callbacks, (action) => actions.push(action));
  return actions.reduce(canvasReducer, state);
}

describe("H5 Save Draft integration (H3 contract, injected)", () => {
  it("saves with the persisted revision as the concurrency token and does not auto-publish", async () => {
    let state = createInitialCanvasState(persistedLoad());
    state = reduce(state, { type: "edit", path: "content.profile.name", value: "Saved Name" });
    const { callbacks, calls } = makeCallbacks({});
    state = await save(state, callbacks);

    assert.equal(calls.save.length, 1);
    assert.equal(calls.save[0].expectedDraftRevision, 3);
    assert.equal(state.persisted?.draftRevision, 4);
    assert.equal(state.persisted?.publishedRevision, 0);
    assert.equal(state.save.kind, "saved");
    assert.equal(selectIsDirty(state), false);
    // The live comparison document is never replaced by a save.
    assert.notEqual(state.liveDocument?.content.profile.name, "Saved Name");
  });

  it("does not call the server for clean or invalid documents", async () => {
    const { callbacks, calls } = makeCallbacks({});
    const clean = createInitialCanvasState(persistedLoad());
    await runCanvasSave(clean, callbacks, () => {});
    const invalid = reduce(clean, { type: "edit", path: "content.profile.name", value: "" });
    await runCanvasSave(invalid, callbacks, () => {});
    assert.equal(calls.save.length, 0);
  });

  it("edits made while a save is in flight stay unsaved", async () => {
    let state = createInitialCanvasState(persistedLoad());
    state = reduce(state, { type: "edit", path: "content.profile.name", value: "First" });
    const savingDoc = state.local!;
    state = reduce(state, { type: "save-start", snapshotJson: JSON.stringify(savingDoc) });
    state = reduce(state, { type: "edit", path: "content.profile.name", value: "Second" });
    state = reduce(state, {
      type: "save-result",
      outcome: {
        ok: true,
        data: {
          document: savingDoc,
          draftRevision: 4,
          draftFingerprint: "fp",
          publishedRevision: 0,
          baselineCanonicalEpoch: 0,
          baselineContentFingerprint: "fp",
        },
      },
    });
    assert.equal(state.local?.content.profile.name, "Second");
    assert.equal(selectIsDirty(state), true);
  });

  it("TABLES_MISSING on save: explicit unavailable, nothing claimed persisted, edits preserved", async () => {
    let state = createInitialCanvasState(persistedLoad());
    state = reduce(state, { type: "edit", path: "content.profile.name", value: "Unsaved" });
    const { callbacks } = makeCallbacks({
      saveDraft: async () => ({
        ok: false,
        code: "TABLES_MISSING",
        message: "Homepage Studio tables are missing. Apply H0 SQL before saving drafts.",
      }),
    });
    state = await save(state, callbacks);
    assert.equal(state.save.kind, "unavailable");
    assert.equal(state.persisted?.draftRevision, 3, "revision unchanged");
    assert.equal(state.local?.content.profile.name, "Unsaved");
    assert.equal(selectIsDirty(state), true);
  });

  it("network failure never reports success and preserves edits", async () => {
    let state = createInitialCanvasState(persistedLoad());
    state = reduce(state, { type: "edit", path: "content.profile.name", value: "Offline" });
    const { callbacks } = makeCallbacks({
      saveDraft: async () => {
        throw new Error("network down");
      },
    });
    state = await save(state, callbacks);
    assert.equal(state.save.kind, "error");
    assert.equal(state.persisted?.draftRevision, 3);
    assert.equal(selectIsDirty(state), true);
  });

  it("server-side INVALID_DOCUMENT is surfaced and not treated as saved", async () => {
    let state = createInitialCanvasState(persistedLoad());
    state = reduce(state, { type: "edit", path: "content.profile.name", value: "X" });
    const { callbacks } = makeCallbacks({
      saveDraft: async () => ({
        ok: false,
        code: "INVALID_DOCUMENT",
        message: "failed",
        issues: ["content.profile.name: bad"],
      }),
    });
    state = await save(state, callbacks);
    assert.equal(state.save.kind, "invalid");
    assert.equal(selectIsDirty(state), true);
  });
});

describe("H5 draft conflict handling", () => {
  const remoteDoc = (() => {
    const doc = sampleHomepageStudioDocument();
    doc.content.profile.tagline = "Saved by someone else";
    return doc;
  })();

  async function conflicted() {
    let state = createInitialCanvasState(persistedLoad());
    state = reduce(state, { type: "edit", path: "content.profile.name", value: "Mine" });
    const { callbacks, calls } = makeCallbacks({
      saveDraft: async () => ({
        ok: false,
        code: "CONFLICT",
        message: "Draft was updated elsewhere.",
        actualDraftRevision: 7,
      }),
      loadDraft: async () => ({
        ok: true,
        data: { document: remoteDoc, draftRevision: 7, draftFingerprint: "remote-fp" },
      }),
    });
    state = await save(state, callbacks);
    return { state, calls };
  }

  it("preserves local edits, never overwrites, and loads the remote draft for comparison", async () => {
    const { state } = await conflicted();
    assert.equal(state.save.kind, "conflict");
    assert.equal(state.local?.content.profile.name, "Mine");
    assert.equal(state.persisted?.draftRevision, 3, "not silently advanced");
    assert.equal(state.conflict?.remote?.draftRevision, 7);
    assert.equal(selectSaveAvailability(state).canSave, false);
  });

  it("use-remote requires an explicit action and discards local edits only then", async () => {
    const { state } = await conflicted();
    const after = reduce(state, { type: "conflict-use-remote" });
    assert.equal(after.conflict, null);
    assert.equal(after.persisted?.draftRevision, 7);
    assert.equal(after.local?.content.profile.tagline, "Saved by someone else");
    assert.equal(selectIsDirty(after), false);
  });

  it("keep-mine advances the revision and stored fingerprint; the local document stays", async () => {
    const { state } = await conflicted();
    const kept = reduce(state, { type: "conflict-keep-mine" });
    assert.equal(kept.local?.content.profile.name, "Mine");
    assert.equal(kept.persisted?.draftRevision, 7);
    assert.equal(kept.persisted?.draftFingerprint, "remote-fp");
    assert.equal(kept.conflict, null);
    assert.equal(selectIsDirty(kept), true);

    const { callbacks, calls } = makeCallbacks({});
    const saved = await save(kept, callbacks);
    assert.equal(calls.save[0].expectedDraftRevision, 7);
    assert.equal(saved.persisted?.draftRevision, 8);
    assert.equal(saved.save.kind, "saved");
  });

  it("surfaces a remote-load failure without losing local edits", async () => {
    let state = createInitialCanvasState(persistedLoad());
    state = reduce(state, { type: "edit", path: "content.profile.name", value: "Mine" });
    const { callbacks } = makeCallbacks({
      saveDraft: async () => ({ ok: false, code: "CONFLICT", message: "c", actualDraftRevision: 9 }),
      loadDraft: async () => ({ ok: false, code: "ERROR", message: "Could not load." }),
    });
    state = await save(state, callbacks);
    assert.equal(state.conflict?.remote, null);
    assert.equal(state.conflict?.remoteLoadError, "Could not load.");
    assert.equal(state.local?.content.profile.name, "Mine");
    assert.equal(
      reduce(state, { type: "conflict-use-remote" }).conflict !== null,
      true,
      "cannot use a remote draft that was never loaded",
    );
  });
});

describe("H5 preview protocol additions", () => {
  const parent = {};
  const frame = {};

  it("SET_SELECTION round-trips with origin/source validation and the reveal flag", () => {
    const message = createHomepageStudioPreviewSetSelectionMessage({
      sequence: 5,
      sectionId: "specialties",
      reveal: true,
    });
    const ok = parseHomepageStudioPreviewMessage(message, {
      expectedOrigin: "https://studio.example",
      actualOrigin: "https://studio.example",
      eventSource: parent as MessageEventSource,
      expectedSource: parent as MessageEventSource,
    });
    assert.equal(ok.ok, true);
    if (ok.ok && ok.message.type === "HOMEPAGE_STUDIO_PREVIEW_SET_SELECTION") {
      assert.equal(ok.message.sectionId, "specialties");
      assert.equal(ok.message.reveal, true);
    }

    const wrongOrigin = parseHomepageStudioPreviewMessage(message, {
      expectedOrigin: "https://studio.example",
      actualOrigin: "https://evil.example",
      eventSource: parent as MessageEventSource,
      expectedSource: parent as MessageEventSource,
    });
    assert.equal(wrongOrigin.ok, false);

    const wrongSource = parseHomepageStudioPreviewMessage(message, {
      expectedOrigin: "https://studio.example",
      actualOrigin: "https://studio.example",
      eventSource: frame as MessageEventSource,
      expectedSource: parent as MessageEventSource,
    });
    assert.equal(wrongSource.ok, false);
  });

  it("rejects unknown section ids and malformed sequence", () => {
    const bad = parseHomepageStudioPreviewMessage({
      source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
      protocolVersion: 1,
      type: "HOMEPAGE_STUDIO_PREVIEW_SET_SELECTION",
      sequence: 1,
      sectionId: "footer",
      reveal: false,
    });
    assert.equal(bad.ok, false);
    const noSeq = parseHomepageStudioPreviewMessage({
      source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
      protocolVersion: 1,
      type: "HOMEPAGE_STUDIO_PREVIEW_SET_SELECTION",
      sequence: -1,
      sectionId: "hero",
      reveal: false,
    });
    assert.equal(noSeq.ok, false);
  });

  it("stale selection sequences cannot overwrite newer state", () => {
    assert.equal(shouldApplyHomepageStudioPreviewSequence(10, 9), false);
    assert.equal(shouldApplyHomepageStudioPreviewSequence(10, 10), false);
    assert.equal(shouldApplyHomepageStudioPreviewSequence(10, 11), true);
  });
});

describe("H5 desktop/mobile canvas viewport", () => {
  it("desktop is laid out at 1280px logical width and scaled to fit, mobile at 390px", () => {
    assert.equal(getHomepageStudioPreviewViewport("desktop").logicalWidthPx, 1280);
    assert.equal(getHomepageStudioPreviewViewport("mobile").logicalWidthPx, 390);
    assert.equal(computeHomepageStudioViewportScale(640, 1280), 0.5);
    assert.equal(computeHomepageStudioViewportScale(2000, 1280), 1);
    assert.equal(computeHomepageStudioViewportScale(0, 1280), 1);
    // H5.1: the old 0.25 floor made the frame wider than its container; fit is exact.
    assert.equal(computeHomepageStudioViewportScale(320, 1280), 0.25);
    assert.equal(computeHomepageStudioViewportScale(10, 1280), 10 / 1280);
    assert.equal(computeHomepageStudioViewportScale(500, 390), 1);
  });
});

describe("H5 activation, security, and isolation (source contracts)", () => {
  it("canvas routes are flag-gated first and require an editor session", () => {
    const access = read("lib/homepage-studio/canvas-access.ts");
    const enabledIdx = access.indexOf("requireHomepageStudioCanvasEnabled();");
    const authIdx = access.indexOf("await auth()");
    assert.ok(enabledIdx > -1 && authIdx > enabledIdx, "flag check precedes auth()");
    assert.match(access, /notFound\(\)/);
    assert.match(access, /isEditor\(session\.user\.role\)/);

    for (const file of [
      "app/admin/studio/canvas/page.tsx",
      "app/admin/studio/preview-frame/document/page.tsx",
    ]) {
      const source = read(file);
      assert.match(source, /requireHomepageStudioCanvasAccess/);
      const accessIdx = source.indexOf("await requireHomepageStudioCanvasAccess");
      assert.ok(accessIdx > -1, `${file} awaits access gate`);
      const afterAccess = source.slice(accessIdx);
      assert.doesNotMatch(
        source.slice(0, accessIdx),
        /loadHomepageStudioCanvasInitial\(|prisma\./,
        `${file} does no data access before the gate`,
      );
      assert.ok(afterAccess.length > 0);
    }
  });

  it("the document frame route loads no content server-side", () => {
    const frame = read("app/admin/studio/preview-frame/document/page.tsx");
    assert.doesNotMatch(frame, /prisma|loadLive|loadHomepageStudio|homepage-studio\/service/);
    assert.match(frame, /HomepageStudioPreviewFrameClient/);
  });

  it("existing Design route, Design preview-frame, Overview, and public page are untouched by H5", () => {
    const forbidden = [
      "CanvasDesignWorkspace",
      "CanvasContextualInspector",
      "CanvasSectionNavigator",
      "HomepageStudioPreview",
      "homepage-studio",
    ];
    for (const file of [
      "app/admin/studio/design/page.tsx",
      "app/admin/studio/page.tsx",
      "app/admin/studio/preview-frame/page.tsx",
      "components/admin/studio/DesignEditor.tsx",
      "components/admin/studio/DesignPreviewPane.tsx",
      "components/admin/studio/StudioPreviewFrameClient.tsx",
      "components/site/HomePresentation.tsx",
      "app/page.tsx",
    ]) {
      const source = read(file);
      for (const symbol of forbidden) {
        assert.equal(source.includes(symbol), false, `${file} must not reference ${symbol}`);
      }
    }
    assert.match(read("app/admin/studio/design/page.tsx"), /DesignEditor/);
    assert.match(read("app/admin/studio/preview-frame/page.tsx"), /StudioPreviewFrameClient/);
  });

  it("client workspace never imports server-only H3, prisma, CMS, or SiteDesign writers", () => {
    const files = [
      "components/admin/studio/CanvasDesignWorkspace.tsx",
      "components/admin/studio/CanvasContextualInspector.tsx",
      "components/admin/studio/CanvasPlacementEditor.tsx",
      "components/admin/studio/CanvasInspectorField.tsx",
      "components/admin/studio/CanvasSectionNavigator.tsx",
      "components/admin/studio/CanvasButtonsTool.tsx",
      "components/admin/studio/HomepageStudioArticlePreview.tsx",
      "lib/homepage-studio/buttons-tool.ts",
      "lib/homepage-studio/destination-edits.ts",
      "lib/homepage-studio/canvas-state.ts",
      "lib/homepage-studio/canvas-save-flow.ts",
      "lib/homepage-studio/inspector-fields.ts",
      "lib/homepage-studio/inspector-list-ops.ts",
      "lib/homepage-studio/document-paths.ts",
    ];
    const banned = [
      /from ["']@\/lib\/prisma["']/,
      /from ["']@\/lib\/homepage-studio\/service["']/,
      /from ["']@\/lib\/homepage-studio\/canvas-load["']/,
      /from ["']@\/lib\/actions\//,
      /from ["']@\/lib\/site-design\/service["']/,
      /runHomepageCmsMutation|publishSiteDesign|saveSiteDesignDraft|updateProfile|revalidate/,
    ];
    for (const file of files) {
      const source = readCode(file);
      for (const pattern of banned) {
        assert.doesNotMatch(source, pattern, `${file} matched ${pattern}`);
      }
    }
  });

  it("server actions re-check the flag + editor session and touch only the H3 draft service", () => {
    const actions = readCode("lib/actions/homepage-studio.ts");
    assert.match(actions, /isHomepageStudioPrivatePreviewEnabled\(\)/);
    assert.match(actions, /resolveDesignActor\(await auth\(\)\)/);
    assert.doesNotMatch(
      actions,
      /resetHomepageStudioDraftFromLive|runHomepageCmsMutation|publishSiteDesign|saveSiteDesignDraft|updateProfile|revalidate|@\/lib\/prisma/,
    );
    assert.match(actions, /saveHomepageStudioDraft\(/);
    assert.match(actions, /saveVersionedHomepageStudioDraft\(/);
    assert.match(actions, /upgradeHomepageStudioDraftToV2/);
    assert.match(actions, /reviewHomepageStudioDraftUpgrade/);
  });

  it("initial load is read-only: no ensure, save, or reset, and no CMS/SiteDesign writers", () => {
    const load = readCode("lib/homepage-studio/canvas-load.ts");
    assert.doesNotMatch(
      load,
      /ensureHomepageStudioWorkspace|saveHomepageStudioDraft|resetHomepageStudioDraftFromLive|runHomepageCmsMutation|publishSiteDesign|\.create\(|\.update\(|\.upsert\(|\.delete\(|revalidate/,
    );
    assert.match(load, /loadVersionedHomepageStudioDraft/);
    assert.doesNotMatch(load, /loadHomepageStudioWorkspace/);
  });

  it("only the explicit ensure action may create H3 rows, and only from a button", () => {
    const workspace = read("components/admin/studio/CanvasDesignWorkspace.tsx");
    assert.match(workspace, /data-testid="ensure-draft"/);
    assert.match(workspace, /onClick=\{onEnsure\}/);
    const page = read("app/admin/studio/canvas/page.tsx");
    assert.doesNotMatch(page, /ensureHomepageStudioDraftAction\(\)/);
  });

  it("iframe framing is SAMEORIGIN only for the new frame route; default stays DENY", () => {
    const config = read("next.config.ts");
    assert.match(config, /source: "\/admin\/studio\/preview-frame\/document"/);
    assert.match(config, /X-Frame-Options", value: "DENY"/);
  });

  it("preview is mounted only inside the authenticated workspace with selection + sequencing", () => {
    const pane = read("components/admin/studio/HomepageStudioPreviewPane.tsx");
    assert.match(pane, /expectedOrigin: window\.location\.origin/);
    assert.match(pane, /expectedSource: frameWindow/);
    assert.doesNotMatch(pane, /postMessage\([^)]*"\*"/);
    const frame = read("components/admin/studio/HomepageStudioPreviewFrameClient.tsx");
    assert.match(frame, /expectedSource: window\.parent/);
    assert.match(frame, /shouldApplyHomepageStudioPreviewSequence/);
    assert.doesNotMatch(frame, /postMessage\([^)]*"\*"/);
  });
});
