import {
  selectSaveAvailability,
  type CanvasAction,
  type CanvasState,
  type EnsureOutcome,
  type SaveOutcome,
} from "@/lib/homepage-studio/canvas-state";
import type { HomepageStudioCanvasDocument } from "@/lib/homepage-studio/canvas-state";

/**
 * Save / ensure / conflict orchestration for the canvas workspace.
 *
 * Server access is injected so this flow is testable without a database and
 * so the workspace component never imports the server-only H3 service.
 * Nothing here ever swallows a failure into a success state.
 */

export type LoadDraftOutcome =
  | {
      ok: true;
      data: {
        document: HomepageStudioCanvasDocument;
        draftRevision: number;
        draftFingerprint: string;
      };
    }
  | { ok: false; code: string; message: string };

export type CanvasServerCallbacks = {
  saveDraft: (input: {
    expectedDraftRevision: number;
    expectedDraftFingerprint: string | null;
    document: HomepageStudioCanvasDocument;
  }) => Promise<SaveOutcome>;
  loadDraft: () => Promise<LoadDraftOutcome>;
  ensureDraft: () => Promise<EnsureOutcome>;
};

type Dispatch = (action: CanvasAction) => void;

/**
 * Persist the local document ONLY when allowed, with the persisted revision as
 * the optimistic-concurrency token. On conflict, local edits are preserved and
 * the latest saved draft is fetched for an explicit operator decision.
 */
export async function runCanvasSave(
  state: CanvasState,
  callbacks: CanvasServerCallbacks,
  dispatch: Dispatch,
): Promise<void> {
  const availability = selectSaveAvailability(state);
  if (!availability.canSave || !state.local || !state.persisted) return;

  const document = state.local;
  dispatch({ type: "save-start", snapshotJson: JSON.stringify(document) });

  let outcome: SaveOutcome;
  try {
    outcome = await callbacks.saveDraft({
      expectedDraftRevision: state.persisted.draftRevision,
      expectedDraftFingerprint: state.persisted.draftFingerprint,
      document,
    });
  } catch {
    outcome = {
      ok: false,
      code: "ERROR",
      message:
        "Could not reach the server. Your edits are still here and were not saved.",
    };
  }

  dispatch({ type: "save-result", outcome });

  if (!outcome.ok && outcome.code === "CONFLICT") {
    try {
      const remote = await callbacks.loadDraft();
      if (remote.ok) {
        dispatch({ type: "conflict-remote-loaded", remote: remote.data });
      } else {
        dispatch({ type: "conflict-remote-failed", message: remote.message });
      }
    } catch {
      dispatch({
        type: "conflict-remote-failed",
        message: "Could not load the latest saved draft.",
      });
    }
  }
}

/** Explicit, operator-initiated creation of the private draft row. */
export async function runCanvasEnsure(
  callbacks: CanvasServerCallbacks,
  dispatch: Dispatch,
): Promise<void> {
  let outcome: EnsureOutcome;
  try {
    outcome = await callbacks.ensureDraft();
  } catch {
    outcome = {
      ok: false,
      code: "ERROR",
      message: "Could not reach the server. No private draft was created.",
    };
  }
  dispatch({ type: "ensure-result", outcome });
}
