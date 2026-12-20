"use client";

import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { CanvasPlacementEditor } from "@/components/admin/studio/CanvasPlacementEditor";
import type { PlacementEdit } from "@/lib/homepage-studio/placement-edits";
import type { HomepageStudioDocumentVersioned } from "@/lib/homepage-studio/document-version";
import type { HomepageStudioDocumentV2 } from "@/lib/homepage-studio/document-version";
import type { HomepageStudioPreviewView } from "@/lib/homepage-studio/preview-protocol";
import {
  BUTTONS_EMPTY,
  BUTTONS_TOOL_INTRO,
  BUTTONS_TOOL_TITLE,
  describeDestinations,
  type ButtonsToolGate,
  type DescribedDestination,
} from "@/lib/homepage-studio/buttons-tool";
import {
  ADD_WEB_ADDRESS_NOTE,
  enabledImpactMessage,
  prepareDestinationEdit,
  removalBlockedMessage,
  REMOVE_UNUSED_CONFIRM,
  urlImpactMessage,
  type DestinationEdit,
} from "@/lib/homepage-studio/destination-edits";

const INPUT_CLASS =
  "w-full break-all rounded-lg border border-sage-dark/40 bg-forest px-3 py-2 text-sm text-body-text outline-none focus:border-gold focus-visible:ring-2 focus-visible:ring-gold/70 disabled:opacity-60";

const BUTTON_CLASS =
  "inline-flex min-h-[44px] items-center rounded-lg border border-sage-dark/40 px-3 py-2 text-sm font-semibold text-sage-light transition hover:border-gold/40 hover:text-gold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold disabled:opacity-50";

type Review =
  | { kind: "url"; destinationId: string; url: string }
  | { kind: "remove"; destinationId: string };

type CanvasButtonsToolProps = {
  document: HomepageStudioDocumentVersioned | null;
  gate: ButtonsToolGate;
  issues?: readonly string[];
  disabled?: boolean;
  onEdit: (edit: DestinationEdit) => void;
  onPlacementEdit?: (edit: PlacementEdit) => void;
  previewView?: HomepageStudioPreviewView;
  onPreviewViewChange?: (view: HomepageStudioPreviewView) => void;
};

/**
 * Web addresses and article-page buttons on the open private draft.
 * Hero and Contact button text stays on those sections.
 */
export function CanvasButtonsTool({
  document,
  gate,
  issues = [],
  disabled = false,
  onEdit,
  onPlacementEdit,
  previewView = "homepage",
  onPreviewViewChange,
}: CanvasButtonsToolProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const addressRef = useRef<HTMLTextAreaElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const ready = gate.kind === "ready" && document?.schemaVersion === 2;
  const destinations = ready ? describeDestinations(document) : [];
  const [review, setReview] = useState<Review | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!review) return;
    cancelRef.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      const focus = returnFocusRef.current;
      setReview(null);
      setReviewError(null);
      window.requestAnimationFrame(() => focus?.focus());
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [review]);

  function ask(next: Review, trigger: HTMLElement | null) {
    returnFocusRef.current = trigger;
    setReviewError(null);
    setReview(next);
  }

  function cancelReview() {
    const focus = returnFocusRef.current;
    setReview(null);
    setReviewError(null);
    window.requestAnimationFrame(() => focus?.focus());
  }

  function confirmReview() {
    if (!review || document?.schemaVersion !== 2) return;
    const edit: DestinationEdit =
      review.kind === "url"
        ? { kind: "set-url", destinationId: review.destinationId, url: review.url }
        : { kind: "remove", destinationId: review.destinationId };
    const prepared = prepareDestinationEdit(document, edit);
    if (!prepared.ok) {
      setReviewError(prepared.message);
      return;
    }
    onEdit(edit);
    const focusId = review.kind === "url" ? `web-address-${review.destinationId}` : null;
    setReview(null);
    setReviewError(null);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (focusId) {
          window.document.getElementById(focusId)?.focus();
          return;
        }
        addButtonRef.current?.focus();
      });
    });
  }

  const reviewed = ready
    ? destinations.find((destination) => destination.id === review?.destinationId)
    : undefined;

  return (
    <section
      aria-label="Buttons and web addresses"
      data-testid="buttons-tool"
      className="flex h-full min-h-0 flex-col bg-forest-soft/40"
    >
      <div className="shrink-0 border-b border-sage-dark/30 px-4 py-2.5">
        <p className="text-xs font-semibold tracking-wide text-gold uppercase">Tool</p>
        <h2
          ref={headingRef}
          tabIndex={-1}
          data-testid="buttons-tool-title"
          className="font-heading text-lg font-semibold text-white outline-none"
        >
          {BUTTONS_TOOL_TITLE}
        </h2>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 pb-6">
        {gate.kind === "explain" || !ready || document?.schemaVersion !== 2 ? (
          <p data-testid="buttons-tool-explanation" className="text-sm text-sage-light">
            {gate.kind === "explain" ? gate.message : BUTTONS_EMPTY}
          </p>
        ) : (
          <>
            <p className="text-sm text-sage-light">{BUTTONS_TOOL_INTRO}</p>
            <AddWebAddress
              document={document}
              disabled={disabled}
              addButtonRef={addButtonRef}
              addressRef={addressRef}
              onEdit={onEdit}
            />
            {destinations.length === 0 ? (
              <p data-testid="buttons-tool-empty" className="text-sm text-sage-light">
                {BUTTONS_EMPTY}
              </p>
            ) : (
              <ul className="space-y-3">
                {destinations.map((destination) => (
                  <DestinationCard
                    key={`${destination.id}:${destination.url}`}
                    document={document}
                    destination={destination}
                    disabled={disabled}
                    onEdit={onEdit}
                    onReviewUrl={(url, trigger) =>
                      ask({ kind: "url", destinationId: destination.id, url }, trigger)
                    }
                    onReviewRemove={(trigger) =>
                      ask({ kind: "remove", destinationId: destination.id }, trigger)
                    }
                  />
                ))}
              </ul>
            )}
            {onPlacementEdit && onPreviewViewChange ? (
              <div
                role="group"
                aria-label="Preview"
                className="flex flex-wrap gap-2"
                data-testid="article-preview-switch"
              >
                <button
                  type="button"
                  data-testid="show-article-preview"
                  aria-pressed={previewView === "article"}
                  onClick={() => onPreviewViewChange("article")}
                  className={BUTTON_CLASS}
                >
                  Article preview
                </button>
                <button
                  type="button"
                  data-testid="show-homepage-preview"
                  aria-pressed={previewView === "homepage"}
                  onClick={() => onPreviewViewChange("homepage")}
                  className={BUTTON_CLASS}
                >
                  Homepage preview
                </button>
              </div>
            ) : null}
            {onPlacementEdit ? (
              <CanvasPlacementEditor
                document={document}
                surface="article"
                issues={issues}
                disabled={disabled}
                onEdit={onPlacementEdit}
                onOpenButtons={() => addressRef.current?.focus()}
              />
            ) : null}
          </>
        )}
      </div>
      {review && ready ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-forest/80 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            data-testid={review.kind === "url" ? "destination-url-review" : "destination-remove-review"}
            className="w-full max-w-md space-y-3 rounded-xl border border-sage-dark/50 bg-forest-soft p-4 shadow-2xl"
          >
            <h2 id={titleId} className="font-heading text-lg font-semibold text-white">
              {review.kind === "url" ? "Update web address" : "Remove web address"}
            </h2>
            <p className="text-sm text-white">
              {review.kind === "url"
                ? urlImpactMessage(reviewed?.referenceCount ?? 0)
                : REMOVE_UNUSED_CONFIRM}
            </p>
            {review.kind === "url" ? (
              <p className="text-sm break-all text-sage-light">{review.url}</p>
            ) : null}
            {reviewError ? (
              <p role="alert" className="text-sm text-gold">
                {reviewError}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <button
                ref={cancelRef}
                type="button"
                className={BUTTON_CLASS}
                data-testid={
                  review.kind === "url" ? "cancel-destination-url" : "cancel-destination-remove"
                }
                onClick={cancelReview}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`${BUTTON_CLASS} border-gold/60 text-gold`}
                data-testid={
                  review.kind === "url" ? "confirm-destination-url" : "confirm-destination-remove"
                }
                onClick={confirmReview}
              >
                {review.kind === "url" ? "Update web address" : "Remove web address"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function AddWebAddress({
  document,
  disabled,
  addButtonRef,
  addressRef,
  onEdit,
}: {
  document: HomepageStudioDocumentV2;
  disabled: boolean;
  addButtonRef: RefObject<HTMLButtonElement | null>;
  addressRef: RefObject<HTMLTextAreaElement | null>;
  onEdit: (edit: DestinationEdit) => void;
}) {
  const baseId = useId();
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(false);
  const fieldRef = addressRef;

  function submit() {
    const prepared = prepareDestinationEdit(document, { kind: "add", url });
    if (!prepared.ok) {
      setAdded(false);
      setError(prepared.message);
      fieldRef.current?.focus();
      return;
    }
    onEdit({ kind: "add", url });
    setUrl("");
    setError(null);
    setAdded(true);
  }

  return (
    <form
      className="space-y-2 rounded-xl border border-sage-dark/30 bg-forest/60 p-3"
      data-testid="add-web-address-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled) submit();
      }}
    >
      <h3 className="text-sm font-semibold text-white">Add web address</h3>
      <p id={`${baseId}-note`} className="text-sm text-sage-light">
        {ADD_WEB_ADDRESS_NOTE} A new address starts On.
      </p>
      <label htmlFor={`${baseId}-url`} className="block text-sm font-semibold text-white">
        Web address
      </label>
      <textarea
        ref={fieldRef}
        id={`${baseId}-url`}
        data-testid="add-web-address-url"
        rows={2}
        value={url}
        disabled={disabled}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${baseId}-error` : `${baseId}-note`}
        onChange={(event) => {
          setUrl(event.target.value);
          setAdded(false);
        }}
        className={INPUT_CLASS}
      />
      {error ? (
        <p id={`${baseId}-error`} role="alert" className="text-sm text-gold">
          {error}
        </p>
      ) : null}
      {added ? (
        <p role="status" className="text-sm text-sage-light">
          Web address added. It is not used by any buttons yet.
        </p>
      ) : null}
      <button
        ref={addButtonRef}
        type="submit"
        className={`${BUTTON_CLASS} scroll-mb-28`}
        data-testid="add-web-address"
        disabled={disabled}
      >
        Add web address
      </button>
    </form>
  );
}

function DestinationCard({
  document,
  destination,
  disabled,
  onEdit,
  onReviewUrl,
  onReviewRemove,
}: {
  document: HomepageStudioDocumentV2;
  destination: DescribedDestination;
  disabled: boolean;
  onEdit: (edit: DestinationEdit) => void;
  onReviewUrl: (url: string, trigger: HTMLElement | null) => void;
  onReviewRemove: (trigger: HTMLElement | null) => void;
}) {
  const baseId = useId();
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const [url, setUrl] = useState(destination.url);
  const [error, setError] = useState<string | null>(null);

  function requestUpdate(trigger: HTMLElement | null) {
    const prepared = prepareDestinationEdit(document, {
      kind: "set-url",
      destinationId: destination.id,
      url,
    });
    if (!prepared.ok) {
      setError(prepared.message);
      fieldRef.current?.focus();
      return;
    }
    const nextUrl = prepared.document.links.destinations.find(
      (item) => item.id === destination.id,
    )?.url;
    if (!nextUrl || nextUrl === destination.url) {
      setUrl(destination.url);
      setError(null);
      return;
    }
    setError(null);
    if (destination.referenceCount > 0) {
      onReviewUrl(nextUrl, trigger);
      return;
    }
    onEdit({ kind: "set-url", destinationId: destination.id, url: nextUrl });
  }

  function requestEnabled(enabled: boolean) {
    const prepared = prepareDestinationEdit(document, {
      kind: "set-enabled",
      destinationId: destination.id,
      enabled,
    });
    if (!prepared.ok) {
      setError(prepared.message);
      return;
    }
    setError(null);
    onEdit({ kind: "set-enabled", destinationId: destination.id, enabled });
  }

  return (
    <li
      data-testid="destination-card"
      className="space-y-2 rounded-xl border border-sage-dark/30 bg-forest/60 p-3"
    >
      <h3 className="text-sm font-semibold text-white" data-testid="destination-usage">
        {destination.usage}
      </h3>
      <p className="text-sm text-white" data-testid="destination-state">
        {destination.referenceCount === 1
          ? "1 button uses this address."
          : `${destination.referenceCount} buttons use this address.`}
      </p>
      <p id={`${baseId}-enabled-note`} className="text-sm text-sage-light">
        {enabledImpactMessage(destination.referenceCount, destination.enabled)}
      </p>
      <label className="flex min-h-[44px] scroll-mb-28 items-center gap-2 text-sm text-white" htmlFor={`${baseId}-enabled`}>
        <input
          id={`${baseId}-enabled`}
          type="checkbox"
          data-testid={`destination-enabled-${destination.id}`}
          checked={destination.enabled}
          disabled={disabled}
          aria-describedby={`${baseId}-enabled-note`}
          onChange={(event) => requestEnabled(event.target.checked)}
        />
        {destination.enabled ? "Address is On" : "Address is Off"}
      </label>
      <label htmlFor={`web-address-${destination.id}`} className="block text-sm font-semibold text-white">
        Web address
      </label>
      <textarea
        ref={fieldRef}
        id={`web-address-${destination.id}`}
        data-testid={`destination-url-input-${destination.id}`}
        rows={2}
        value={url}
        disabled={disabled}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${baseId}-error` : undefined}
        onChange={(event) => setUrl(event.target.value)}
        className={INPUT_CLASS}
      />
      <p data-testid="destination-url" className="text-sm break-all text-sage-light">
        {destination.url}
      </p>
      {error ? (
        <p id={`${baseId}-error`} role="alert" className="text-sm text-gold">
          {error}
        </p>
      ) : null}
      {destination.placements.length > 0 ? (
        <ul className="space-y-1">
          {destination.placements.map((placement, placementIndex) => (
            <li
              key={`${placement.surface}-${placement.label}-${placementIndex}`}
              data-testid="destination-placement"
              className="text-sm text-white"
            >
              {placement.surfaceName}: {placement.label}{" "}
              <span className="text-sage-light">({placement.visible ? "Shown" : "Hidden"})</span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={`${BUTTON_CLASS} scroll-mb-28`}
          data-testid={`destination-update-${destination.id}`}
          disabled={disabled || url === destination.url}
          onClick={(event) => requestUpdate(event.currentTarget)}
        >
          Update web address
        </button>
        {destination.referenceCount === 0 ? (
          <button
            type="button"
            className={`${BUTTON_CLASS} scroll-mb-28`}
            data-testid={`destination-remove-${destination.id}`}
            disabled={disabled}
            onClick={(event) => onReviewRemove(event.currentTarget)}
          >
            Remove web address
          </button>
        ) : (
          <p data-testid={`destination-remove-blocked-${destination.id}`} className="text-sm text-sage-light">
            {removalBlockedMessage(destination.referenceCount, destination.usage)}
          </p>
        )}
      </div>
    </li>
  );
}
