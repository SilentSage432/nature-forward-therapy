/**
 * Client-safe buttons publication contract (NFT-STUDIO-009-H6-G).
 *
 * This module does not read the database, authenticate, or write.
 * The server action and the review loader own those steps.
 * A saved draft, a committed button snapshot, and a checked public page
 * are three different states. This module never describes the third
 * as complete.
 */

export const BUTTONS_COMMIT_SUCCESS_MESSAGE = "Button configuration committed.";

export const BUTTONS_COMMIT_UNKNOWN_MESSAGE =
  "The publication result could not be confirmed. Refresh the publication generation and canonical epoch, review the latest buttons publication audit, and do not retry until that review is done.";

export const BUTTONS_COMMIT_CONFLICT_MESSAGE =
  "The publication state changed before confirmation. Review the current saved draft again. Nothing was written.";

export const BUTTONS_COMMIT_EMPTY_LABEL =
  "I understand this publishes an empty button configuration. The previously committed button snapshot is replaced, and legacy booking buttons are not restored.";

export const BUTTONS_COMMIT_DISTINCTION =
  "This commits the saved button configuration. It does not save the draft. It replaces the previously committed button snapshot. This review has not checked what visitors see.";

export const BUTTONS_COMMIT_PUBLIC_STATUS =
  "Public pages read the committed snapshot after they refresh. This review has not checked what visitors see.";

export const BUTTONS_COMMIT_REFRESH_REQUESTED =
  "Public pages were asked to refresh. This screen has not checked what visitors see.";

export const BUTTONS_COMMIT_REFRESH_UNCERTAIN =
  "The button configuration is committed. The public refresh could not be confirmed. Do not publish again to retry the refresh.";

const REQUEST_FIELDS = [
  "expectedDraftRevision",
  "expectedCanonicalEpoch",
  "expectedGeneration",
] as const;

export type ButtonsCommitRequest = {
  expectedDraftRevision: number;
  expectedCanonicalEpoch: number;
  expectedGeneration: number;
};

export type ButtonsCommitButtonRow = {
  surface: "hero" | "contact" | "article";
  label: string;
  destination: string;
  visible: boolean;
  emphasis: "primary" | "secondary";
  enabled: boolean;
};

export type ButtonsCommitReview =
  | {
      ok: true;
      code: "READY";
      expectedDraftRevision: number;
      expectedCanonicalEpoch: number;
      expectedGeneration: number;
      visibleButtonCount: number;
      buttons: ButtonsCommitButtonRow[];
      findings: string[];
      publicIntegration: "after-refresh";
    }
  | { ok: false; code: "DISABLED" | "UNAUTHENTICATED" | "FORBIDDEN"; message: string }
  | { ok: false; code: "UNAVAILABLE"; message: string }
  | { ok: false; code: "NOT_READY"; message: string; findings: string[] };

export type ButtonsCommitSuccess = {
  ok: true;
  code: "SUCCESS";
  draftRevision: number;
  previousGeneration: number;
  generation: number;
  previousCanonicalEpoch: number;
  canonicalEpoch: number;
  destinationCount: number;
  placementCount: number;
  publicRefresh?: "requested" | "uncertain";
};

export type ButtonsCommitOutcome =
  | ButtonsCommitSuccess
  | { ok: false; code: "DISABLED" | "UNAUTHENTICATED" | "FORBIDDEN" | "INVALID_REQUEST" | "UNKNOWN_OUTCOME"; message: string }
  | { ok: false; code: "CONFLICT"; reason: string; message: string }
  | { ok: false; code: "UNAVAILABLE"; reason?: string; message: string };

export function disabledButtonsPublication(): ButtonsCommitOutcome {
  return {
    ok: false,
    code: "DISABLED",
    message: "Buttons publication is not enabled. Nothing was written.",
  };
}

export function disabledButtonsCommitReview(): ButtonsCommitReview {
  return {
    ok: false,
    code: "DISABLED",
    message: "Buttons publication is not enabled. Nothing was written.",
  };
}

function wholeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/**
 * Accept only the three expected counters.
 * Actor, role, draft, and any other field are rejected before a writer runs.
 */
export type ButtonsCommitRejection = {
  ok: false;
  code: "INVALID_REQUEST";
  message: string;
};

export function rejectButtonsPublicationRequest(
  request: unknown,
): ButtonsCommitRejection | null {
  if (!request || typeof request !== "object" || Array.isArray(request)) {
    return {
      ok: false,
      code: "INVALID_REQUEST",
      message: "The publication request must be an object. Nothing was written.",
    };
  }
  const record = request as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.some((key) => !REQUEST_FIELDS.includes(key as (typeof REQUEST_FIELDS)[number]))) {
    return {
      ok: false,
      code: "INVALID_REQUEST",
      message: "The publication request contains a field this action does not accept. Nothing was written.",
    };
  }
  for (const field of REQUEST_FIELDS) {
    if (!wholeNumber(record[field])) {
      return {
        ok: false,
        code: "INVALID_REQUEST",
        message:
          "Draft revision, canonical epoch, and publication generation must be whole numbers. Nothing was written.",
      };
    }
  }
  return null;
}

export function buttonsCommitRequest(request: unknown): ButtonsCommitRequest | null {
  if (rejectButtonsPublicationRequest(request)) return null;
  const record = request as ButtonsCommitRequest;
  return {
    expectedDraftRevision: record.expectedDraftRevision,
    expectedCanonicalEpoch: record.expectedCanonicalEpoch,
    expectedGeneration: record.expectedGeneration,
  };
}

export function buttonsCommitAvailability(input: {
  dirty: boolean;
  storageKind: string;
  schemaVersion: number | null;
}): { canReview: boolean; reason: string | null } {
  if (input.dirty) {
    return {
      canReview: false,
      reason: "Save the draft before reviewing button publication.",
    };
  }
  if (input.storageKind === "invalid-draft") {
    return {
      canReview: false,
      reason: "The saved draft is not valid. Button publication is unavailable.",
    };
  }
  if (input.storageKind !== "persisted" || input.schemaVersion === null) {
    return {
      canReview: false,
      reason: "The saved draft is not available. Button publication is unavailable.",
    };
  }
  if (input.schemaVersion !== 2) {
    return {
      canReview: false,
      reason: "Custom buttons are not enabled on the saved draft. Button publication is unavailable.",
    };
  }
  return { canReview: true, reason: null };
}

export type ReadyButtonsCommitReview = Extract<ButtonsCommitReview, { ok: true }>;

export type ButtonsCommitPhase =
  | { kind: "idle" }
  | { kind: "reviewing" }
  | {
      kind: "review";
      review: ReadyButtonsCommitReview;
      acknowledgedEmpty: boolean;
      publishing: boolean;
    }
  | { kind: "refreshing"; committed: ButtonsCommitSuccess }
  | { kind: "conflict"; message: string }
  | { kind: "unknown"; message: string }
  | { kind: "error"; message: string }
  | {
      kind: "success";
      draftRevision: number;
      generation: number;
      canonicalEpoch: number;
      visibleButtonCount: number;
      publicRefresh: "requested" | "uncertain";
    };

export type ButtonsCommitEvent =
  | { type: "review-started" }
  | { type: "review-received"; review: ButtonsCommitReview }
  | { type: "acknowledge-empty"; acknowledged: boolean }
  | { type: "publish-started"; request: ButtonsCommitRequest }
  | { type: "publish-result"; result: ButtonsCommitOutcome }
  | { type: "authoritative-refresh"; review: ButtonsCommitReview }
  | { type: "invalidate" }
  | { type: "dismiss" };

function sameRequest(review: ReadyButtonsCommitReview, request: ButtonsCommitRequest): boolean {
  return (
    review.expectedDraftRevision === request.expectedDraftRevision &&
    review.expectedCanonicalEpoch === request.expectedCanonicalEpoch &&
    review.expectedGeneration === request.expectedGeneration
  );
}

function outcomeMessage(result: Extract<ButtonsCommitOutcome, { ok: false }>): string {
  return result.message;
}

/**
 * Publication confirmation state. A stale review cannot start a commit.
 * Success is withheld until a later authoritative review matches the
 * counters the writer reported.
 */
export function reduceButtonsCommit(
  phase: ButtonsCommitPhase,
  event: ButtonsCommitEvent,
): ButtonsCommitPhase {
  switch (event.type) {
    case "review-started":
      if (phase.kind === "review" && phase.publishing) return phase;
      if (phase.kind === "refreshing") return phase;
      return { kind: "reviewing" };
    case "review-received":
      if (phase.kind !== "reviewing") return phase;
      if (!event.review.ok) {
        return { kind: "error", message: event.review.message };
      }
      return {
        kind: "review",
        review: event.review,
        acknowledgedEmpty: false,
        publishing: false,
      };
    case "acknowledge-empty":
      if (phase.kind !== "review" || phase.publishing) return phase;
      return { ...phase, acknowledgedEmpty: event.acknowledged };
    case "publish-started": {
      if (phase.kind !== "review" || phase.publishing) return phase;
      if (!sameRequest(phase.review, event.request)) return phase;
      if (phase.review.visibleButtonCount === 0 && !phase.acknowledgedEmpty) return phase;
      return { ...phase, publishing: true };
    }
    case "publish-result":
      if (phase.kind !== "review" || !phase.publishing) return phase;
      if (event.result.ok) return { kind: "refreshing", committed: event.result };
      if (event.result.code === "CONFLICT") {
        return { kind: "conflict", message: event.result.message || BUTTONS_COMMIT_CONFLICT_MESSAGE };
      }
      if (event.result.code === "UNKNOWN_OUTCOME") {
        return { kind: "unknown", message: event.result.message || BUTTONS_COMMIT_UNKNOWN_MESSAGE };
      }
      return { kind: "error", message: outcomeMessage(event.result) };
    case "authoritative-refresh": {
      if (phase.kind !== "refreshing") return phase;
      const review = event.review;
      if (
        review.ok &&
        review.expectedDraftRevision === phase.committed.draftRevision &&
        review.expectedGeneration === phase.committed.generation &&
        review.expectedCanonicalEpoch === phase.committed.canonicalEpoch
      ) {
        return {
          kind: "success",
          draftRevision: review.expectedDraftRevision,
          generation: review.expectedGeneration,
          canonicalEpoch: review.expectedCanonicalEpoch,
          visibleButtonCount: review.visibleButtonCount,
          publicRefresh: phase.committed.publicRefresh ?? "uncertain",
        };
      }
      return { kind: "unknown", message: BUTTONS_COMMIT_UNKNOWN_MESSAGE };
    }
    case "invalidate":
      if (phase.kind === "review" && phase.publishing) return phase;
      if (phase.kind === "refreshing") return phase;
      if (phase.kind === "idle") return phase;
      return {
        kind: "error",
        message: "Save the draft before publishing buttons. This review was discarded.",
      };
    case "dismiss":
      if (phase.kind === "review" && phase.publishing) return phase;
      if (phase.kind === "refreshing") return phase;
      return { kind: "idle" };
    default:
      return phase;
  }
}
