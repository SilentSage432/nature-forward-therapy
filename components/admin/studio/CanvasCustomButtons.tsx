"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  ENABLE_CUSTOM_BUTTONS_BODY,
  ENABLE_CUSTOM_BUTTONS_LABEL,
  ENABLE_CUSTOM_BUTTONS_TITLE,
  headwayReviewNote,
  type CustomButtonsReviewResult,
  type EnableCustomButtonsInput,
  type EnableCustomButtonsResult,
} from "@/lib/homepage-studio/custom-buttons";
import type { CustomButtonsOffer } from "@/lib/homepage-studio/canvas-state";
import type { HomepageStudioCanvasDocument } from "@/lib/homepage-studio/canvas-state";

const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold";
const BUTTON =
  `inline-flex min-h-[36px] items-center rounded-lg border px-3 py-1 text-sm font-semibold ${FOCUS_RING} disabled:cursor-not-allowed disabled:opacity-50`;

type CanvasCustomButtonsProps = {
  offer: CustomButtonsOffer;
  reviewCustomButtons: () => Promise<CustomButtonsReviewResult>;
  enableCustomButtons: (
    input: EnableCustomButtonsInput,
  ) => Promise<EnableCustomButtonsResult>;
  onEnabled: (result: {
    document: HomepageStudioCanvasDocument;
    draftRevision: number;
    draftFingerprint: string;
  }) => void;
};

type ReadyReview = Extract<CustomButtonsReviewResult, { ok: true; status: "ready" }>;

function exactValue(value: string): string {
  return value === "" ? "None" : value;
}

/**
 * Draft-level Enable custom buttons control.
 * Confirmation is a dialog, not a control inside Hero, Contact, or Status.
 */
export function CanvasCustomButtons({
  offer,
  reviewCustomButtons,
  enableCustomButtons,
  onEnabled,
}: CanvasCustomButtonsProps) {
  const titleId = useId();
  const bodyId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const enabledRef = useRef<HTMLParagraphElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const adopted = useRef(false);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [review, setReview] = useState<ReadyReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shownUrls, setShownUrls] = useState<{
    headwayUrl: string;
    psychologyTodayUrl: string;
  } | null>(null);

  useEffect(() => {
    if (offer.kind === "enabled" && adopted.current) {
      enabledRef.current?.focus();
      adopted.current = false;
    }
  }, [offer.kind]);

  function closeDialog() {
    setOpen(false);
    setPending(false);
    setReview(null);
    setError(null);
    setShownUrls(null);
    triggerRef.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    if (!error) cancelRef.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      setPending(false);
      setReview(null);
      setError(null);
      setShownUrls(null);
      triggerRef.current?.focus();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, error]);

  useEffect(() => {
    if (open && error) errorRef.current?.focus();
  }, [open, error]);

  function adopt(result: {
    document: HomepageStudioCanvasDocument;
    draftRevision: number;
    draftFingerprint: string;
  }) {
    adopted.current = true;
    setOpen(false);
    setPending(false);
    setReview(null);
    setError(null);
    onEnabled(result);
  }

  async function loadReview() {
    setPending(true);
    setError(null);
    const result = await reviewCustomButtons();
    setPending(false);
    if (result.ok && result.status === "enabled") {
      adopt(result);
      return;
    }
    if (result.ok && result.status === "ready") {
      setReview(result);
      setShownUrls({
        headwayUrl: result.headwayUrl,
        psychologyTodayUrl: result.psychologyTodayUrl,
      });
      setOpen(true);
      return;
    }
    setReview(null);
    setShownUrls(
      result.headwayUrl !== undefined && result.psychologyTodayUrl !== undefined
        ? {
            headwayUrl: result.headwayUrl,
            psychologyTodayUrl: result.psychologyTodayUrl,
          }
        : null,
    );
    setError(result.ok ? null : result.message);
    setOpen(true);
  }

  async function confirm() {
    if (!review || pending) return;
    setPending(true);
    setError(null);
    const result = await enableCustomButtons({
      expectedDraftRevision: review.draftRevision,
      expectedDraftFingerprint: review.draftFingerprint,
      expectedHeadwayUrl: review.headwayUrl,
      expectedPsychologyTodayUrl: review.psychologyTodayUrl,
    });
    setPending(false);
    if (result.ok) {
      adopt(result);
      return;
    }
    setError(result.message);
  }

  if (offer.kind === "hidden") return null;

  return (
    <div data-testid="custom-buttons-offer" className="px-3 py-2">
      {offer.kind === "enabled" ? (
        <p
          ref={enabledRef}
          tabIndex={-1}
          role="status"
          data-testid="notice-custom-buttons-enabled"
          className="text-sm leading-5 text-emerald-100 outline-none"
        >
          <strong>{offer.message}</strong>
        </p>
      ) : null}

      {offer.kind === "need-draft" ||
      offer.kind === "save-first" ||
      offer.kind === "unavailable" ||
      offer.kind === "blocked" ? (
        <p
          role="status"
          data-testid={`notice-custom-buttons-${offer.kind}`}
          className="text-sm text-sage-light"
        >
          {offer.message}
        </p>
      ) : null}

      {offer.kind === "ready" ? (
        <button
          ref={triggerRef}
          type="button"
          data-testid="enable-custom-buttons"
          className={`${BUTTON} border-gold/60 bg-gold/15 text-gold hover:bg-gold/25`}
          onClick={() => void loadReview()}
        >
          {ENABLE_CUSTOM_BUTTONS_LABEL}
        </button>
      ) : null}

      {open ? (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-forest/70 p-4 sm:items-center">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={bodyId}
            data-testid="enable-custom-buttons-dialog"
            className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-sage-dark/50 bg-forest-soft p-5 text-sage-light shadow-2xl"
          >
            <h2 id={titleId} className="font-heading text-xl font-semibold text-white">
              {ENABLE_CUSTOM_BUTTONS_TITLE}
            </h2>
            <div id={bodyId} className="mt-3 space-y-3 text-sm leading-relaxed">
              {ENABLE_CUSTOM_BUTTONS_BODY.split("\n\n").map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </div>

            {shownUrls ? (
              <dl className="mt-4 space-y-3 text-sm" data-testid="custom-buttons-review">
                <div>
                  <dt className="font-semibold text-white">Headway, optional</dt>
                  <dd
                    data-testid="review-headway-url"
                    className="mt-1 whitespace-pre-wrap break-all rounded-lg border border-sage-dark/40 bg-forest px-3 py-2"
                  >
                    {exactValue(shownUrls.headwayUrl)}
                  </dd>
                  {review ? (
                    <dd className="mt-1 text-xs" data-testid="review-headway-note">
                      {headwayReviewNote(review.headway)}
                    </dd>
                  ) : null}
                </div>
                <div>
                  <dt className="font-semibold text-white">Psychology Today, required</dt>
                  <dd
                    data-testid="review-psychology-today-url"
                    className="mt-1 whitespace-pre-wrap break-all rounded-lg border border-sage-dark/40 bg-forest px-3 py-2"
                  >
                    {exactValue(shownUrls.psychologyTodayUrl)}
                  </dd>
                </div>
              </dl>
            ) : null}

            {error ? (
              <p
                ref={errorRef}
                tabIndex={-1}
                role="alert"
                data-testid="custom-buttons-error"
                className="mt-4 text-sm text-amber-100 outline-none"
              >
                {error}
              </p>
            ) : null}

            <div className="mt-5 flex flex-wrap gap-2">
              <button
                ref={cancelRef}
                type="button"
                data-testid="custom-buttons-cancel"
                className={`${BUTTON} border-sage-dark/40 text-sage-light`}
                onClick={closeDialog}
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="custom-buttons-review-again"
                className={`${BUTTON} border-sage-dark/40 text-sage-light`}
                disabled={pending}
                onClick={() => void loadReview()}
              >
                Review updated links
              </button>
              <button
                type="button"
                data-testid="custom-buttons-confirm"
                className={`${BUTTON} border-gold/60 bg-gold/15 text-gold`}
                disabled={!review || pending || Boolean(error)}
                onClick={() => void confirm()}
              >
                {pending ? "Working…" : ENABLE_CUSTOM_BUTTONS_LABEL}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
