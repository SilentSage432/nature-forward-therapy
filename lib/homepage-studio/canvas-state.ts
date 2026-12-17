import { setAtDocumentPath } from "@/lib/homepage-studio/document-paths";
import { isHomepageStudioEditablePath } from "@/lib/homepage-studio/inspector-fields";
import type { InspectorTabId } from "@/lib/homepage-studio/inspector-fields";
import type { HomepageStudioPreviewViewportMode } from "@/lib/homepage-studio/preview-viewport";
import {
  parseHomepageStudioDocument,
  type HomepageStudioDocument,
} from "@/lib/homepage-studio/schema";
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

export type PersistedCanvasDraft = {
  document: HomepageStudioDocument;
  draftRevision: number;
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
  /** H0 tables / epoch / CMS unavailable. Local editing only. */
  | { kind: "unavailable"; code: string; message: string }
  /** Stored draft failed validation. Editing locked; raw draft preserved. */
  | { kind: "invalid-draft"; message: string; issues: string[] }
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
  | { kind: "conflict" }
  | { kind: "unavailable"; code: string; message: string }
  | { kind: "invalid"; message: string; issues: string[] }
  | { kind: "error"; message: string };

export type CanvasConflict = {
  actualRevision: number | null;
  remote: { document: HomepageStudioDocument; draftRevision: number } | null;
  remoteLoadError: string | null;
};

export type SelectionOrigin = "navigator" | "preview" | "inspector";

export type CanvasState = {
  storage: CanvasStorage;
  persisted: PersistedCanvasDraft | null;
  liveDocument: HomepageStudioDocument | null;
  liveError: string | null;
  drift: CanvasDriftStatus | null;
  /** Local editable document. Null when editing is blocked. */
  local: HomepageStudioDocument | null;
  /** Latest local document that passed schema validation (preview source). */
  lastValidLocal: HomepageStudioDocument | null;
  /** The single authoritative section selection. */
  selection: HomepageStudioSectionId | null;
  selectionOrigin: SelectionOrigin | null;
  tab: InspectorTabId;
  viewport: HomepageStudioPreviewViewportMode;
  save: CanvasSaveState;
  conflict: CanvasConflict | null;
};

function clone<T>(value: T): T {
  return structuredClone(value);
}

export function createInitialCanvasState(load: CanvasInitialLoad): CanvasState {
  let local: HomepageStudioDocument | null = null;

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
  local: HomepageStudioDocument | null,
): CanvasValidation {
  if (!local) return { valid: false, issues: ["No editable document."] };
  const parsed = parseHomepageStudioDocument(local);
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
  const parsed = parseHomepageStudioDocument(document);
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
  if (state.storage.kind === "invalid-draft") {
    return {
      canSave: false,
      reason: "blocked",
      message: "The stored draft is invalid. Editing and saving are locked.",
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
        document: HomepageStudioDocument;
        draftRevision: number;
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
  | { type: "set-tab"; tab: InspectorTabId }
  | { type: "set-viewport"; mode: HomepageStudioPreviewViewportMode }
  | { type: "edit"; path: string; value: unknown }
  | { type: "discard-local" }
  | { type: "save-start"; snapshotJson: string }
  | { type: "save-result"; outcome: SaveOutcome }
  | { type: "ensure-result"; outcome: EnsureOutcome }
  | {
      type: "conflict-remote-loaded";
      remote: { document: HomepageStudioDocument; draftRevision: number };
    }
  | { type: "conflict-remote-failed"; message: string }
  | { type: "conflict-use-remote" }
  | { type: "conflict-keep-mine" };

function withLocal(
  state: CanvasState,
  local: HomepageStudioDocument,
): CanvasState {
  const parsed = parseHomepageStudioDocument(local);
  return {
    ...state,
    local,
    lastValidLocal: parsed.ok ? local : state.lastValidLocal,
    // New edits invalidate a stale "saved" / "error" banner, never a conflict.
    save:
      state.save.kind === "saved" || state.save.kind === "error"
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
      };

    case "set-tab":
      return { ...state, tab: action.tab };

    case "set-viewport":
      // Viewport never touches the document: one document, responsive render.
      return { ...state, viewport: action.mode };

    case "edit": {
      if (!state.local) return state;
      if (!isHomepageStudioEditablePath(action.path)) return state;
      const next = setAtDocumentPath(state.local, action.path, action.value);
      if (!next.ok) return state;
      return withLocal(state, next.document);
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
        },
        local,
        lastValidLocal: local,
        conflict: null,
        save: { kind: "idle" },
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
        },
        conflict: null,
        save: { kind: "idle" },
      };
    }

    default:
      return state;
  }
}
