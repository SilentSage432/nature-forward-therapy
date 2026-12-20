"use client";

import { useEffect, useId, useReducer, useRef, type KeyboardEvent, type RefObject } from "react";
import {
  BUTTONS_COMMIT_DISTINCTION,
  BUTTONS_COMMIT_EMPTY_LABEL,
  BUTTONS_COMMIT_PUBLIC_STATUS,
  BUTTONS_COMMIT_REFRESH_REQUESTED,
  BUTTONS_COMMIT_REFRESH_UNCERTAIN,
  BUTTONS_COMMIT_SUCCESS_MESSAGE,
  BUTTONS_COMMIT_UNKNOWN_MESSAGE,
  reduceButtonsCommit,
  type ButtonsCommitOutcome,
  type ButtonsCommitPhase,
  type ButtonsCommitRequest,
  type ButtonsCommitReview,
  type ReadyButtonsCommitReview,
} from "@/lib/homepage-studio/buttons-commit";

const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold";
const BUTTON_BASE = `inline-flex min-h-[36px] items-center rounded-lg border px-3 py-1 text-sm font-semibold transition-colors ${FOCUS_RING} disabled:cursor-not-allowed disabled:opacity-50`;
const BUTTON_QUIET = `${BUTTON_BASE} border-sage-dark/40 text-sage-light hover:border-gold/40 hover:text-gold`;
const BUTTON_PRIMARY = `${BUTTON_BASE} border-gold/60 bg-gold/15 text-gold hover:bg-gold/25`;

export type CanvasButtonsCommitProps = {
  review: () => Promise<ButtonsCommitReview>;
  publish: (request: ButtonsCommitRequest) => Promise<ButtonsCommitOutcome>;
  availability: { canReview: boolean; reason: string | null };
};

function countersOf(review: ReadyButtonsCommitReview): ButtonsCommitRequest {
  return {
    expectedDraftRevision: review.expectedDraftRevision,
    expectedCanonicalEpoch: review.expectedCanonicalEpoch,
    expectedGeneration: review.expectedGeneration,
  };
}

function unreadReview(): ButtonsCommitReview {
  return {
    ok: false,
    code: "UNAVAILABLE",
    message: "The saved button publication state could not be read. Button publication stays off.",
  };
}

export function CanvasButtonsCommit({ review, publish, availability }: CanvasButtonsCommitProps) {
  const openerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);
  const titleId = useId();
  const descriptionId = useId();
  const reasonId = useId();
  const [phase, dispatch] = useReducer(reduceButtonsCommit, { kind: "idle" });

  useEffect(() => {
    if (availability.canReview) return;
    dispatch({ type: "invalidate" });
  }, [availability.canReview]);

  const dialogOpen = phase.kind !== "idle";
  const publishing = phase.kind === "review" && phase.publishing;

  useEffect(() => {
    if (wasOpenRef.current && !dialogOpen) openerRef.current?.focus();
    wasOpenRef.current = dialogOpen;
    if (!dialogOpen) return;
    if (publishing || phase.kind === "reviewing" || phase.kind === "refreshing") {
      dialogRef.current?.focus();
      return;
    }
    if (phase.kind === "success") closeRef.current?.focus();
    else cancelRef.current?.focus();
  }, [dialogOpen, phase.kind, publishing]);

  useEffect(() => {
    if (!dialogOpen) return;
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      dispatch({ type: "dismiss" });
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialogOpen]);

  async function onReview() {
    if (!availability.canReview) return;
    dispatch({ type: "review-started" });
    let result: ButtonsCommitReview;
    try {
      result = await review();
    } catch {
      result = unreadReview();
    }
    dispatch({ type: "review-received", review: result });
  }

  async function onConfirm() {
    if (phase.kind !== "review") return;
    const request = countersOf(phase.review);
    const next = reduceButtonsCommit(phase, { type: "publish-started", request });
    if (next.kind !== "review" || !next.publishing) return;
    dispatch({ type: "publish-started", request });
    let result: ButtonsCommitOutcome;
    try {
      result = await publish(request);
    } catch {
      result = { ok: false, code: "UNKNOWN_OUTCOME", message: BUTTONS_COMMIT_UNKNOWN_MESSAGE };
    }
    dispatch({ type: "publish-result", result });
    if (!result.ok) return;
    let refreshed: ButtonsCommitReview;
    try {
      refreshed = await review();
    } catch {
      refreshed = unreadReview();
    }
    dispatch({ type: "authoritative-refresh", review: refreshed });
  }

  function onDialogKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab" || !dialogRef.current) return;
    const items = [
      ...dialogRef.current.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)"),
    ];
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const busy = phase.kind === "reviewing" || publishing || phase.kind === "refreshing";

  return (
    <>
      <button
        type="button"
        ref={openerRef}
        data-testid="buttons-commit-review"
        className={BUTTON_QUIET}
        disabled={!availability.canReview || busy}
        aria-describedby={availability.reason ? reasonId : undefined}
        title="Reviews the saved button configuration. This does not save the draft and does not update the public website."
        onClick={() => void onReview()}
      >
        {phase.kind === "reviewing" ? "Reviewing…" : "Review buttons"}
      </button>
      {availability.reason ? (
        <span id={reasonId} className="sr-only">
          {availability.reason}
        </span>
      ) : null}
      {dialogOpen ? (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4" role="presentation">
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={descriptionId}
            aria-busy={busy}
            tabIndex={-1}
            data-testid="buttons-commit-dialog"
            onKeyDown={onDialogKeyDown}
            className={`max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-sage-dark/40 bg-forest p-5 shadow-xl outline-none ${FOCUS_RING}`}
          >
            <h2 id={titleId} className="font-heading text-xl font-semibold text-white">
              Commit button configuration?
            </h2>
            <p id={descriptionId} className="mt-2 text-sm text-sage-light">
              {BUTTONS_COMMIT_DISTINCTION}
            </p>
            <ButtonsCommitDialogBody
              phase={phase}
              canReview={availability.canReview}
              cancelRef={cancelRef}
              closeRef={closeRef}
              onReview={() => void onReview()}
              onConfirm={() => void onConfirm()}
              onDismiss={() => dispatch({ type: "dismiss" })}
              onAcknowledge={(acknowledged) => dispatch({ type: "acknowledge-empty", acknowledged })}
            />
          </div>
        </div>
      ) : null}
    </>
  );
}

export function ButtonsCommitDialogBody({
  phase,
  canReview,
  cancelRef,
  closeRef,
  onReview,
  onConfirm,
  onDismiss,
  onAcknowledge,
}: {
  phase: ButtonsCommitPhase;
  canReview: boolean;
  cancelRef: RefObject<HTMLButtonElement | null>;
  closeRef: RefObject<HTMLButtonElement | null>;
  onReview: () => void;
  onConfirm: () => void;
  onDismiss: () => void;
  onAcknowledge: (acknowledged: boolean) => void;
}) {
  if (phase.kind === "reviewing" || phase.kind === "refreshing") {
    return (
      <p className="mt-4 text-sm text-sage-light" role="status">
        {phase.kind === "reviewing"
          ? "Reviewing the saved draft. This does not commit anything."
          : "Checking the committed publication generation. This does not commit again."}
      </p>
    );
  }

  if (phase.kind === "success") {
    return (
      <div data-testid="buttons-commit-success" role="status" aria-live="polite">
        <p className="mt-4 text-sm font-semibold text-white">{BUTTONS_COMMIT_SUCCESS_MESSAGE}</p>
        <dl className="mt-3 space-y-1 text-sm text-sage-light">
          <div>Publication generation {phase.generation}.</div>
          <div>Canonical epoch {phase.canonicalEpoch}.</div>
          <div>Saved draft revision {phase.draftRevision}.</div>
          <div>Visible buttons {phase.visibleButtonCount}.</div>
          <div>
            {phase.publicRefresh === "uncertain"
              ? BUTTONS_COMMIT_REFRESH_UNCERTAIN
              : BUTTONS_COMMIT_REFRESH_REQUESTED}
          </div>
        </dl>
        <button ref={closeRef} type="button" className={`mt-4 ${BUTTON_QUIET}`} onClick={onDismiss}>
          Close
        </button>
      </div>
    );
  }

  if (phase.kind === "conflict" || phase.kind === "unknown" || phase.kind === "error") {
    const testId =
      phase.kind === "conflict"
        ? "buttons-commit-conflict"
        : phase.kind === "unknown"
          ? "buttons-commit-unknown"
          : "buttons-commit-error";
    return (
      <div>
        <p className="mt-4 text-sm text-gold" role="alert" data-testid={testId}>
          {phase.message}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="buttons-commit-refresh"
            className={BUTTON_PRIMARY}
            disabled={!canReview}
            onClick={onReview}
          >
            Review the current saved draft
          </button>
          <button ref={cancelRef} type="button" className={BUTTON_QUIET} onClick={onDismiss}>
            Close
          </button>
        </div>
      </div>
    );
  }

  if (phase.kind !== "review") return null;
  const empty = phase.review.visibleButtonCount === 0;
  const confirmDisabled = phase.publishing || (empty && !phase.acknowledgedEmpty);
  return (
    <div>
      <ReviewTable review={phase.review} />
      {empty ? (
        <label className="mt-4 flex items-start gap-2 text-sm text-sage-light" htmlFor="buttons-commit-empty">
          <input
            id="buttons-commit-empty"
            data-testid="buttons-commit-empty-ack"
            type="checkbox"
            className={`mt-1 ${FOCUS_RING}`}
            checked={phase.acknowledgedEmpty}
            disabled={phase.publishing}
            onChange={(event) => onAcknowledge(event.target.checked)}
          />
          <span>{BUTTONS_COMMIT_EMPTY_LABEL}</span>
        </label>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          ref={cancelRef}
          type="button"
          data-testid="buttons-commit-cancel"
          className={BUTTON_QUIET}
          disabled={phase.publishing}
          onClick={onDismiss}
        >
          Cancel
        </button>
        <button
          type="button"
          data-testid="buttons-commit-confirm"
          className={BUTTON_PRIMARY}
          disabled={confirmDisabled}
          aria-disabled={confirmDisabled}
          onClick={onConfirm}
        >
          {phase.publishing ? "Committing…" : "Commit button configuration"}
        </button>
      </div>
    </div>
  );
}

function ReviewTable({ review }: { review: ReadyButtonsCommitReview }) {
  return (
    <div className="mt-4">
      <p className="text-xs text-sage-light" data-testid="buttons-commit-counters">
        Saved draft revision {review.expectedDraftRevision}. Publication generation {review.expectedGeneration}.
        Canonical epoch {review.expectedCanonicalEpoch}. {BUTTONS_COMMIT_PUBLIC_STATUS}
      </p>
      {review.buttons.length === 0 ? (
        <p className="mt-3 text-sm text-white" data-testid="buttons-commit-empty">
          This saved draft has no button placements. Committing it publishes an empty button configuration.
        </p>
      ) : (
        <table className="mt-3 w-full text-left text-sm text-sage-light">
          <caption className="sr-only">Saved buttons that would be committed</caption>
          <thead>
            <tr className="text-xs uppercase tracking-wide text-gold">
              <th scope="col" className="py-1 pr-2">Surface</th>
              <th scope="col" className="py-1 pr-2">Label</th>
              <th scope="col" className="py-1 pr-2">Destination</th>
              <th scope="col" className="py-1 pr-2">Visibility</th>
              <th scope="col" className="py-1 pr-2">Emphasis</th>
              <th scope="col" className="py-1">State</th>
            </tr>
          </thead>
          <tbody>
            {review.buttons.map((button) => (
              <tr
                key={`${button.surface}:${button.label}:${button.destination}`}
                className="border-t border-sage-dark/30"
                data-testid="buttons-commit-row"
              >
                <td className="py-1 pr-2">{button.surface}</td>
                <td className="py-1 pr-2">{button.label}</td>
                <td className="max-w-[12rem] break-all py-1 pr-2">{button.destination}</td>
                <td className="py-1 pr-2">{button.visible ? "Visible" : "Hidden"}</td>
                <td className="py-1 pr-2">{button.emphasis}</td>
                <td className="py-1">{button.enabled ? "Enabled" : "Disabled"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <ul className="mt-3 list-disc pl-5 text-sm text-sage-light" data-testid="buttons-commit-findings">
        {review.findings.map((finding) => (
          <li key={finding}>{finding}</li>
        ))}
      </ul>
    </div>
  );
}
