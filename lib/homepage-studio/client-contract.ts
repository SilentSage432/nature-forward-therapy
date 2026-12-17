import type { DiscardLocalUnsavedContract } from "@/lib/homepage-studio/types";
import type { HomepageStudioDocument } from "@/lib/homepage-studio/schema";

/**
 * Client-side contract helpers for unsaved local draft edits.
 * These never mutate the server. Persisted draft changes require Save Draft
 * or explicit Reset; discarding local edits means reloading the persisted draft.
 */

export function createDiscardLocalUnsavedContract(): DiscardLocalUnsavedContract {
  return {
    action: "discard-local-unsaved",
    serverMutation: false,
    instruction:
      "Discard local unsaved edits by reloading the persisted Homepage Studio draft from the server. Do not call Save Draft. Do not reset the persisted draft unless the operator explicitly chooses Reset to live.",
  };
}

export type LocalDraftSession = {
  persistedRevision: number;
  localDocument: HomepageStudioDocument;
  dirty: boolean;
};

/** Pure helper: session is dirty when local document differs from baseline snapshot. */
export function isLocalDraftDirty(
  persistedDocument: HomepageStudioDocument,
  localDocument: HomepageStudioDocument,
): boolean {
  return JSON.stringify(persistedDocument) !== JSON.stringify(localDocument);
}

/**
 * Apply discard-local by returning the persisted document and clearing dirty.
 * No server call.
 */
export function discardLocalUnsavedEdits(input: {
  persistedDocument: HomepageStudioDocument;
  persistedRevision: number;
}): LocalDraftSession {
  return {
    persistedRevision: input.persistedRevision,
    localDocument: structuredClone(input.persistedDocument),
    dirty: false,
  };
}
