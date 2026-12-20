import {
  CUSTOM_BUTTONS_ENABLED,
  CUSTOM_BUTTONS_LATER,
  CUSTOM_BUTTONS_NEED_DRAFT,
  CUSTOM_BUTTONS_NEEDS_ATTENTION,
  CUSTOM_BUTTONS_SAVE_FIRST,
  CUSTOM_BUTTONS_UNAVAILABLE,
} from "@/lib/homepage-studio/custom-buttons";
import { setAtDocumentPath } from "@/lib/homepage-studio/document-paths";
import {
  fingerprintVersionedHomepageStudioDocument,
  parseHomepageStudioDocumentByVersion,
  type HomepageStudioDocumentVersioned,
} from "@/lib/homepage-studio/document-version";
import {
  isHomepageStudioEditablePath,
  isLegacyProfileUrlPath,
} from "@/lib/homepage-studio/inspector-fields";
import type { InspectorTabId } from "@/lib/homepage-studio/inspector-fields";
import type { HomepageStudioPreviewView } from "@/lib/homepage-studio/preview-protocol";
import type { HomepageStudioPreviewViewportMode } from "@/lib/homepage-studio/preview-viewport";
import type { HomepageStudioDocument } from "@/lib/homepage-studio/schema";
import {
  applyDestinationEdit,
  type DestinationEdit,
} from "@/lib/homepage-studio/destination-edits";
import {
  applyPlacementEdit,
  type PlacementEdit,
} from "@/lib/homepage-studio/placement-edits";
import type { HomepageStudioSectionId } from "@/lib/homepage-studio/sections";

/**
 * Canvas Design workspace state (H5).
 *
 * Pure and framework-free so selection, editing, draft revision, conflict and
 * unavailable handling are all unit-testable without a browser.
 *
 * Ownership:
 * - This module owns CLIENT workspace state only.
 * - Persisted drafts are owned by the H3 service (via injected callbacks).
 * - Live content/design remain owned by the CMS / SiteDesign.
 * Nothing here writes anywhere.
 */

/** One working document. Version 2 keeps its links on this same object. */
export type HomepageStudioCanvasDocument = HomepageStudioDocumentVersioned;

export const CANVAS_V2_RESET_UNAVAILABLE_MESSAGE =
  "Reset from the live website is not available for this draft. The live website does not store these buttons, so Reset would not know which button text to keep.";

export type PersistedCanvasDraft = {
  document: HomepageStudioCanvasDocument;
  draftRevision: number;
  /**
   * Hash of the stored draft under its own version.
   * Version 2 saves send this back. Null until a versioned load or save provides it.
   */
  draftFingerprint: string | null;
  publishedRevision: number;
  baselineCanonicalEpoch: number;
  baselineContentFingerprint: string;
  draftUpdatedAt: string | null;
  draftUpdatedByEmail: string | null;
};

export type CanvasStorage =
  | { kind: "persisted" }
  /** H0 tables exist but no private draft row yet (explicit init required). */
  | { kind: "not-initialized"; message: string }
  /** H0 tables are absent. Local editing of the live page is explicit and unsaved. */
  | { kind: "unavailable"; code: string; message: string }
  /** Stored draft failed validation. Editing locked; raw draft preserved. */
  | { kind: "invalid-draft"; message: string; issues: string[] }
  /** Stored schemaVersion is neither 1 nor 2. Editing locked. */
  | { kind: "unsupported-version"; message: string }
  /** The saved draft could not be read. Editing locked. The live page is not opened instead. */
  | { kind: "unreadable"; message: string }
  | { kind: "unauthorized"; message: string };

export type CanvasDriftStatus = {
  contentFingerprintDrift: boolean;
  canonicalEpochDrift: boolean;
  liveCanonicalEpoch: number | null;
};

/** Serializable server → client initial load. */
export type CanvasInitialLoad = {
  storage: CanvasStorage;
  persisted: PersistedCanvasDraft | null;
  liveDocument: HomepageStudioDocument | null;
  liveError: string | null;
  drift: CanvasDriftStatus | null;
};

export type CanvasSaveState =
  | { kind: "idle" }
  | { kind: "saving"; snapshotJson: string }
  | { kind: "saved"; draftRevision: number }
  | { kind: "custom-buttons-enabled" }
  | { kind: "conflict" }
  | { kind: "stale-fingerprint"; message: string }
  | { kind: "unavailable"; code: string; message: string }
  | { kind: "invalid"; message: string; issues: string[] }
  | { kind: "error"; message: string };

export type CanvasConflict = {
  actualRevision: number | null;
  remote: {
    document: HomepageStudioCanvasDocument;
    draftRevision: number;
    draftFingerprint: string;
  } | null;
  remoteLoadError: string | null;
};

export type SelectionOrigin = "navigator" | "preview" | "inspector";

/** A canvas tool is not a homepage section. */
export type CanvasTool = "section" | "buttons";

export type CanvasState = {
  storage: CanvasStorage;
  persisted: PersistedCanvasDraft | null;
  liveDocument: HomepageStudioDocument | null;
  liveError: string | null;
  drift: CanvasDriftStatus | null;
  /** Local editable document. Null when editing is blocked. */
  local: HomepageStudioCanvasDocument | null;
  /** Latest local document that passed schema validation (preview source). */
  lastValidLocal: HomepageStudioCanvasDocument | null;
  /** The single authoritative section selection. */
  selection: HomepageStudioSectionId | null;
  selectionOrigin: SelectionOrigin | null;
  /** Which surface the inspector shows. Independent of the section id. */
  tool: CanvasTool;
  /** Which private picture the center frame shows. Not part of the document. */
  previewView: HomepageStudioPreviewView;
  tab: InspectorTabId;
  viewport: HomepageStudioPreviewViewportMode;
  save: CanvasSaveState;
  conflict: CanvasConflict | null;
};

function clone<T>(value: T): T {
  return structuredClone(value);
}

/**
 * Reset from the live website is only defined for a version 1 draft.
 * A version 2 draft has no published button list to restore.
 */
export function canvasResetFromLiveAllowed(
  document: HomepageStudioCanvasDocument | null,
): boolean {
  return document?.schemaVersion === 1;
}

export function createInitialCanvasState(load: CanvasInitialLoad): CanvasState {
  let local: HomepageStudioCanvasDocument | null = null;

  if (load.storage.kind === "persisted" && load.persisted) {
    local = clone(load.persisted.document);
  } else if (
    (load.storage.kind === "not-initialized" ||
      load.storage.kind === "unavailable") &&
    load.liveDocument
  ) {
    // Local-only editing against the live baseline. Explicit in the UI.
    local = clone(load.liveDocument);
  }

  return {
    storage: load.storage,
    persisted: load.persisted,
    liveDocument: load.liveDocument,
    liveError: load.liveError,
    drift: load.drift,
    local,
    lastValidLocal: local,
    selection: "hero",
    selectionOrigin: null,
    tool: "section",
    previewView: "homepage",
    tab: "content",
    viewport: "desktop",
    save: { kind: "idle" },
    conflict: null,
  };
}

// ── Selectors ────────────────────────────────────────────────────────────

export type CanvasValidation =
  | { valid: true; issues: [] }
  | { valid: false; issues: string[] };

export function validateLocalDocument(
  local: HomepageStudioCanvasDocument | null,
): CanvasValidation {
  if (!local) return { valid: false, issues: ["No editable document."] };
  const parsed = parseHomepageStudioDocumentByVersion(local);
  if (parsed.ok) return { valid: true, issues: [] };
  return {
    valid: false,
    issues: parsed.issues ?? [parsed.reason],
  };
}

/**
 * Schema normalization (trim, blank-contact -> null) is applied only for
 * COMPARISON so typing is never rewritten under the cursor, yet a saved
 * (normalized) draft is not reported dirty against the raw local text.
 */
function normalizedForCompare(document: unknown): unknown {
  const parsed = parseHomepageStudioDocumentByVersion(document);
  return parsed.ok ? parsed.document : document;
}

function sameDocument(a: unknown, b: unknown): boolean {
  return (
    JSON.stringify(normalizedForCompare(a)) ===
    JSON.stringify(normalizedForCompare(b))
  );
}

/** Dirty relative to the baseline the operator is editing against. */
export function selectIsDirty(state: CanvasState): boolean {
  if (!state.local) return false;
  const baseline =
    state.persisted?.document ??
    (state.storage.kind === "persisted" ? null : state.liveDocument);
  if (!baseline) return false;
  return !sameDocument(state.local, baseline);
}

export type CustomButtonsOffer =
  | { kind: "hidden" }
  | { kind: "need-draft"; message: string }
  | { kind: "save-first"; message: string }
  | { kind: "unavailable"; message: string }
  | { kind: "blocked"; message: string }
  | { kind: "ready" }
  | { kind: "enabled"; message: string; detail: string };

/** Whether the draft notice may offer Enable custom buttons. Does not write. */
export function selectCustomButtonsOffer(state: CanvasState): CustomButtonsOffer {
  if (state.storage.kind === "not-initialized") {
    return { kind: "need-draft", message: CUSTOM_BUTTONS_NEED_DRAFT };
  }
  if (state.storage.kind === "unavailable") {
    return { kind: "unavailable", message: CUSTOM_BUTTONS_UNAVAILABLE };
  }
  if (
    state.storage.kind === "invalid-draft" ||
    state.storage.kind === "unsupported-version" ||
    state.storage.kind === "unreadable"
  ) {
    return { kind: "blocked", message: CUSTOM_BUTTONS_NEEDS_ATTENTION };
  }
  if (
    state.storage.kind !== "persisted" ||
    !state.local ||
    !state.persisted ||
    !Number.isInteger(state.persisted.draftRevision)
  ) {
    return { kind: "hidden" };
  }
  if (state.local.schemaVersion === 2) {
    return {
      kind: "enabled",
      message: CUSTOM_BUTTONS_ENABLED,
      detail: CUSTOM_BUTTONS_LATER,
    };
  }
  if (state.local.schemaVersion !== 1) return { kind: "hidden" };
  if (state.save.kind === "saving" || state.conflict) return { kind: "hidden" };
  if (!validateLocalDocument(state.local).valid) return { kind: "hidden" };
  if (selectIsDirty(state)) {
    return { kind: "save-first", message: CUSTOM_BUTTONS_SAVE_FIRST };
  }
  return { kind: "ready" };
}

export type DraftVsLive = "matches-live" | "differs-from-live" | "unknown";

export function selectDraftVsLive(state: CanvasState): DraftVsLive {
  if (!state.local || !state.liveDocument) return "unknown";
  return sameDocument(state.local, state.liveDocument)
    ? "matches-live"
    : "differs-from-live";
}

export type SaveAvailability =
  | { canSave: true }
  | {
      canSave: false;
      reason:
        | "blocked"
        | "unavailable"
        | "not-initialized"
        | "invalid"
        | "clean"
        | "saving"
        | "conflict"
        | "unauthorized";
      message: string;
    };

export function selectSaveAvailability(state: CanvasState): SaveAvailability {
  if (
    state.storage.kind === "invalid-draft" ||
    state.storage.kind === "unsupported-version" ||
    state.storage.kind === "unreadable"
  ) {
    return {
      canSave: false,
      reason: "blocked",
      message: state.storage.message,
    };
  }
  if (state.storage.kind === "unauthorized") {
    return {
      canSave: false,
      reason: "unauthorized",
      message: state.storage.message,
    };
  }
  if (state.storage.kind === "unavailable") {
    return {
      canSave: false,
      reason: "unavailable",
      message:
        "Private draft storage is unavailable. Your edits stay in this browser session only and are not saved.",
    };
  }
  if (state.storage.kind === "not-initialized") {
    return {
      canSave: false,
      reason: "not-initialized",
      message:
        "No private draft exists yet. Create the private draft first; your local edits will be kept.",
    };
  }
  if (state.save.kind === "saving") {
    return { canSave: false, reason: "saving", message: "Saving…" };
  }
  if (state.save.kind === "stale-fingerprint") {
    return {
      canSave: false,
      reason: "conflict",
      message: state.save.message,
    };
  }
  if (state.conflict) {
    return {
      canSave: false,
      reason: "conflict",
      message: "Resolve the draft conflict before saving.",
    };
  }
  if (!validateLocalDocument(state.local).valid) {
    return {
      canSave: false,
      reason: "invalid",
      message: "Fix validation errors before saving.",
    };
  }
  if (!selectIsDirty(state)) {
    return { canSave: false, reason: "clean", message: "No unsaved changes." };
  }
  return { canSave: true };
}

// ── Actions ──────────────────────────────────────────────────────────────

export type SaveOutcome =
  | {
      ok: true;
      data: {
        document: HomepageStudioCanvasDocument;
        draftRevision: number;
        draftFingerprint: string;
        publishedRevision: number;
        baselineCanonicalEpoch: number;
        baselineContentFingerprint: string;
      };
    }
  | {
      ok: false;
      code: string;
      message: string;
      actualDraftRevision?: number;
      issues?: string[];
    };

export type EnsureOutcome =
  | {
      ok: true;
      data: {
        document: HomepageStudioDocument;
        draftRevision: number;
        publishedRevision: number;
        baselineCanonicalEpoch: number;
        baselineContentFingerprint: string;
        draftUpdatedAt: string | null;
        draftUpdatedByEmail: string | null;
      };
    }
  | { ok: false; code: string; message: string };

export type CanvasAction =
  | {
      type: "select-section";
      sectionId: HomepageStudioSectionId | null;
      origin: SelectionOrigin;
    }
  | { type: "select-tool"; tool: CanvasTool }
  | { type: "set-preview-view"; view: HomepageStudioPreviewView }
  | { type: "set-tab"; tab: InspectorTabId }
  | { type: "set-viewport"; mode: HomepageStudioPreviewViewportMode }
  | { type: "edit"; path: string; value: unknown }
  | { type: "edit-placement"; edit: PlacementEdit }
  | { type: "edit-destination"; edit: DestinationEdit }
  | { type: "discard-local" }
  | { type: "save-start"; snapshotJson: string }
  | { type: "save-result"; outcome: SaveOutcome }
  | { type: "ensure-result"; outcome: EnsureOutcome }
  | {
      type: "conflict-remote-loaded";
      remote: {
        document: HomepageStudioCanvasDocument;
        draftRevision: number;
        draftFingerprint: string;
      };
    }
  | { type: "conflict-remote-failed"; message: string }
  | { type: "conflict-use-remote" }
  | { type: "conflict-keep-mine" }
  | {
      type: "custom-buttons-enabled";
      document: HomepageStudioCanvasDocument;
      draftRevision: number;
      draftFingerprint: string;
    };

function withLocal(
  state: CanvasState,
  local: HomepageStudioCanvasDocument,
): CanvasState {
  const parsed = parseHomepageStudioDocumentByVersion(local);
  return {
    ...state,
    local,
    lastValidLocal: parsed.ok ? local : state.lastValidLocal,
    // New edits invalidate a stale "saved" / "error" banner, never a conflict.
    save:
      state.save.kind === "saved" ||
      state.save.kind === "error" ||
      state.save.kind === "custom-buttons-enabled"
        ? { kind: "idle" }
        : state.save,
  };
}

export function canvasReducer(
  state: CanvasState,
  action: CanvasAction,
): CanvasState {
  switch (action.type) {
    case "select-section":
      return {
        ...state,
        selection: action.sectionId,
        selectionOrigin: action.origin,
        tool: "section",
        previewView: "homepage",
      };

    case "select-tool":
      return { ...state, tool: action.tool };

    case "set-preview-view":
      if (action.view === "article" && state.local?.schemaVersion !== 2) return state;
      return { ...state, previewView: action.view };

    case "set-tab":
      return { ...state, tab: action.tab };

    case "set-viewport":
      // Viewport never touches the document: one document, responsive render.
      return { ...state, viewport: action.mode };

    case "edit": {
      if (!state.local) return state;
      if (!isHomepageStudioEditablePath(action.path)) return state;
      if (state.local.schemaVersion === 2 && isLegacyProfileUrlPath(action.path)) {
        return state;
      }
      const next = setAtDocumentPath(state.local, action.path, action.value);
      if (!next.ok) return state;
      return withLocal(state, next.document);
    }

    case "edit-placement": {
      if (!state.local || state.local.schemaVersion !== 2) return state;
      const next = applyPlacementEdit(state.local, action.edit);
      if (!next) return state;
      return withLocal(state, next);
    }

    case "edit-destination": {
      if (!state.local || state.local.schemaVersion !== 2) return state;
      const next = applyDestinationEdit(state.local, action.edit);
      if (!next) return state;
      return withLocal(state, next);
    }

    case "discard-local": {
      const baseline =
        state.persisted?.document ??
        (state.storage.kind === "persisted" ? null : state.liveDocument);
      if (!baseline) return state;
      const local = clone(baseline);
      return {
        ...state,
        local,
        lastValidLocal: local,
        save: { kind: "idle" },
        conflict: null,
      };
    }

    case "save-start":
      return { ...state, save: { kind: "saving", snapshotJson: action.snapshotJson } };

    case "save-result": {
      const outcome = action.outcome;
      if (outcome.ok) {
        const previous = state.persisted;
        return {
          ...state,
          storage: { kind: "persisted" },
          persisted: {
          document: outcome.data.document,
          draftRevision: outcome.data.draftRevision,
          draftFingerprint: outcome.data.draftFingerprint,
          publishedRevision: outcome.data.publishedRevision,
          baselineCanonicalEpoch: outcome.data.baselineCanonicalEpoch,
          baselineContentFingerprint: outcome.data.baselineContentFingerprint,
          draftUpdatedAt: new Date().toISOString(),
          draftUpdatedByEmail: previous?.draftUpdatedByEmail ?? null,
        },
          // Local document is intentionally untouched: edits made while the
          // save was in flight remain unsaved and dirty-detected.
          save: { kind: "saved", draftRevision: outcome.data.draftRevision },
          conflict: null,
        };
      }

      switch (outcome.code) {
        case "CONFLICT":
          return {
            ...state,
            save: { kind: "conflict" },
            conflict: {
              actualRevision: outcome.actualDraftRevision ?? null,
              remote: null,
              remoteLoadError: null,
            },
          };
        case "STALE_FINGERPRINT":
          return {
            ...state,
            save: {
              kind: "stale-fingerprint",
              message:
                "The saved draft changed after you opened it. Your edits are still here and were not saved.",
            },
          };
        case "VERSION_MISMATCH":
          return {
            ...state,
            save: {
              kind: "error",
              message:
                "This draft’s format does not match the saved draft. Nothing was saved.",
            },
          };
        case "DRAFT_UPGRADED":
          return {
            ...state,
            save: {
              kind: "error",
              message:
                "This saved draft already uses flexible buttons. Your edits were not saved over it.",
            },
          };
        case "TABLES_MISSING":
        case "EPOCH_UNAVAILABLE":
        case "CMS_UNAVAILABLE":
          return {
            ...state,
            save: {
              kind: "unavailable",
              code: outcome.code,
              message: outcome.message,
            },
          };
        case "NOT_FOUND":
          return {
            ...state,
            storage: {
              kind: "not-initialized",
              message: outcome.message,
            },
            persisted: null,
            save: { kind: "error", message: outcome.message },
          };
        case "INVALID_DOCUMENT":
          return {
            ...state,
            save: {
              kind: "invalid",
              message: outcome.message,
              issues: outcome.issues ?? [],
            },
          };
        default:
          return {
            ...state,
            save: { kind: "error", message: outcome.message },
          };
      }
    }

    case "ensure-result": {
      const outcome = action.outcome;
      if (!outcome.ok) {
        if (
          outcome.code === "TABLES_MISSING" ||
          outcome.code === "EPOCH_UNAVAILABLE" ||
          outcome.code === "CMS_UNAVAILABLE" ||
          outcome.code === "UNSUPPORTED_CANONICAL_CONTENT"
        ) {
          return {
            ...state,
            storage: {
              kind: "unavailable",
              code: outcome.code,
              message: outcome.message,
            },
          };
        }
        return { ...state, save: { kind: "error", message: outcome.message } };
      }
      // Local edits are preserved; only the persisted baseline is attached.
      return {
        ...state,
        storage: { kind: "persisted" },
        persisted: {
          document: outcome.data.document,
          draftRevision: outcome.data.draftRevision,
          draftFingerprint: null,
          publishedRevision: outcome.data.publishedRevision,
          baselineCanonicalEpoch: outcome.data.baselineCanonicalEpoch,
          baselineContentFingerprint: outcome.data.baselineContentFingerprint,
          draftUpdatedAt: outcome.data.draftUpdatedAt,
          draftUpdatedByEmail: outcome.data.draftUpdatedByEmail,
        },
        save: { kind: "idle" },
      };
    }

    case "conflict-remote-loaded":
      if (!state.conflict) return state;
      return {
        ...state,
        conflict: {
          ...state.conflict,
          actualRevision: action.remote.draftRevision,
          remote: action.remote,
          remoteLoadError: null,
        },
      };

    case "conflict-remote-failed":
      if (!state.conflict) return state;
      return {
        ...state,
        conflict: { ...state.conflict, remoteLoadError: action.message },
      };

    case "conflict-use-remote": {
      const remote = state.conflict?.remote;
      if (!remote || !state.persisted) return state;
      const local = clone(remote.document);
      return {
        ...state,
        persisted: {
          ...state.persisted,
          document: remote.document,
          draftRevision: remote.draftRevision,
          draftFingerprint: remote.draftFingerprint,
        },
        local,
        lastValidLocal: local,
        conflict: null,
        save: { kind: "idle" },
      };
    }

    case "custom-buttons-enabled": {
      if (!state.persisted) return state;
      const parsed = parseHomepageStudioDocumentByVersion(action.document);
      if (!parsed.ok || parsed.document.schemaVersion !== 2) return state;
      const draftFingerprint = fingerprintVersionedHomepageStudioDocument(parsed.document);
      if (draftFingerprint !== action.draftFingerprint) return state;
      if (!Number.isInteger(action.draftRevision) || action.draftRevision < 0) return state;
      const local = clone(parsed.document);
      return {
        ...state,
        storage: { kind: "persisted" },
        persisted: {
          ...state.persisted,
          document: local,
          draftRevision: action.draftRevision,
          draftFingerprint,
        },
        local,
        lastValidLocal: local,
        save: { kind: "custom-buttons-enabled" },
        conflict: null,
      };
    }

    case "conflict-keep-mine": {
      const remote = state.conflict?.remote;
      if (!remote || !state.persisted) return state;
      // Local document is untouched. Only the revision token advances so the
      // NEXT explicit Save Draft can pass the revision check.
      return {
        ...state,
        persisted: {
          ...state.persisted,
          document: remote.document,
          draftRevision: remote.draftRevision,
          draftFingerprint: remote.draftFingerprint,
        },
        conflict: null,
        save: { kind: "idle" },
      };
    }

    default:
      return state;
  }
}
