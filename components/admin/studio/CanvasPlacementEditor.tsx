"use client";

import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { EXTERNAL_LINK_LABEL_MAX, EXTERNAL_LINK_VISIBLE_CAPS } from "@/lib/external-links";
import type { HomepageStudioDocumentV2 } from "@/lib/homepage-studio/document-version";
import {
  ADD_BUTTON_NEEDS_ADDRESS,
  ARTICLE_BUTTON_NEEDS_ADDRESS,
  ARTICLE_BUTTONS_HEADING,
  ARTICLE_BUTTONS_NOTE,
  NEW_PLACEMENT_EMPHASIS,
  orderedSurfacePlacements,
  placementFieldIssues,
  preparePlacementEdit,
  removePlacementMessage,
  shownPlacementAllowed,
  surfacePlacementIssues,
  visiblePlacementCount,
  type PlacementEdit,
  type PlacementSurface,
} from "@/lib/homepage-studio/placement-edits";

const INPUT_CLASS =
  "w-full rounded-lg border border-sage-dark/40 bg-forest px-3 py-2 text-sm text-body-text outline-none focus:border-gold focus-visible:ring-2 focus-visible:ring-gold/70 disabled:opacity-60";

const BUTTON_CLASS =
  "inline-flex min-h-[44px] items-center rounded-lg border border-sage-dark/40 px-3 py-2 text-sm font-semibold text-sage-light transition hover:border-gold/40 hover:text-gold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold disabled:opacity-50";

type CanvasPlacementEditorProps = {
  document: HomepageStudioDocumentV2;
  surface: PlacementSurface;
  issues: readonly string[];
  disabled: boolean;
  onEdit: (edit: PlacementEdit) => void;
  onOpenButtons: () => void;
};

const SURFACE_NAME: Record<PlacementSurface, string> = {
  hero: "Hero",
  contact: "Contact",
  article: "Article pages",
};

/**
 * Buttons on one surface of a version 2 draft.
 * Hero and Contact choose an address from Buttons. Article pages are edited in Buttons.
 * Web addresses are not created or changed here.
 */
export function CanvasPlacementEditor({
  document,
  surface,
  issues,
  disabled,
  onEdit,
  onOpenButtons,
}: CanvasPlacementEditorProps) {
  const baseId = useId();
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const placements = orderedSurfacePlacements(document, surface);
  const surfaceIssues = surfacePlacementIssues(issues, surface);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const removing = placements.find((placement) => placement.id === removingId) ?? null;

  useEffect(() => {
    if (!removing) return;
    cancelRef.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      const focus = returnFocusRef.current;
      setRemovingId(null);
      window.requestAnimationFrame(() => focus?.focus());
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [removing]);

  function askRemove(placementId: string, trigger: HTMLElement | null) {
    returnFocusRef.current = trigger;
    setRemovingId(placementId);
  }

  function cancelRemove() {
    const focus = returnFocusRef.current;
    setRemovingId(null);
    window.requestAnimationFrame(() => focus?.focus());
  }

  function confirmRemove() {
    if (!removing) return;
    onEdit({ kind: "remove", placementId: removing.id });
    setRemovingId(null);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => addButtonRef.current?.focus());
    });
  }

  function focusMove(placementId: string, direction: "up" | "down") {
    window.requestAnimationFrame(() => {
      window.document.getElementById(`${baseId}-${placementId}-move-${direction}`)?.focus();
    });
  }

  return (
    <section
      aria-labelledby={`${baseId}-heading`}
      data-testid="placement-editor"
      data-placement-surface={surface}
      className="space-y-3 border-t border-sage-dark/30 pt-4"
    >
      <div>
        <h3 id={`${baseId}-heading`} className="text-sm font-semibold text-white">
          {surface === "article" ? ARTICLE_BUTTONS_HEADING : "Buttons"}
        </h3>
        <p className="mt-1 text-xs text-sage-light">
          {surface === "article"
            ? ARTICLE_BUTTONS_NOTE
            : `These buttons belong to ${SURFACE_NAME[surface]} in this private draft. Button text, visibility, style, and order stay on ${SURFACE_NAME[surface]}. The web address is chosen from Buttons, and the live website is not changed until a later publishing step.`}
        </p>
      </div>

      <AddPlacement
        document={document}
        surface={surface}
        disabled={disabled}
        addButtonRef={addButtonRef}
        onEdit={onEdit}
        onOpenButtons={onOpenButtons}
      />

      {surfaceIssues.length > 0 ? (
        <ul className="list-disc space-y-1 pl-5 text-xs text-gold" role="alert">
          {surfaceIssues.map((issue) => (
            <li key={issue}>{issue.replace(/^links\.placements\.[^:]+:\s*/, "")}</li>
          ))}
        </ul>
      ) : null}

      {placements.length === 0 ? (
        <p className="text-sm text-sage-light" data-testid="placement-editor-empty">
          {surface === "article"
            ? "Article pages have no buttons in this private draft."
            : "This section has no buttons in the private draft."}
        </p>
      ) : null}

      {placements.map((placement, surfaceIndex) => {
        const fullIndex = document.links.placements.findIndex((item) => item.id === placement.id);
        const fieldIssues = placementFieldIssues(issues, fullIndex).map((issue) =>
          issue.replace(/^links\.placements\.[^:]+:\s*/, ""),
        );
        const destination = document.links.destinations.find(
          (item) => item.id === placement.linkId,
        );
        const labelInputId = `${baseId}-${placement.id}-label`;
        const errorId = `${baseId}-${placement.id}-error`;
        const spokenName = placement.label.trim() || "this button";
        return (
          <div
            key={placement.id}
            data-testid={`placement-${placement.id}`}
            className="space-y-3 rounded-xl border border-sage-dark/30 bg-forest/60 p-3"
          >
            <div className="space-y-1">
              <div className="flex items-baseline justify-between gap-2">
                <label htmlFor={labelInputId} className="text-sm font-semibold text-white">
                  Button text
                </label>
                <span className="text-xs text-sage-light">
                  {placement.label.length} / {EXTERNAL_LINK_LABEL_MAX}
                </span>
              </div>
              <input
                id={labelInputId}
                type="text"
                value={placement.label}
                disabled={disabled}
                aria-invalid={fieldIssues.length > 0 || undefined}
                aria-describedby={fieldIssues.length > 0 ? errorId : undefined}
                data-testid={`placement-label-${placement.id}`}
                onChange={(event) =>
                  onEdit({ kind: "label", placementId: placement.id, label: event.target.value })
                }
                className={INPUT_CLASS}
              />
            </div>

            <label className="flex min-h-[44px] items-center gap-2 text-sm text-white">
              <input
                type="checkbox"
                checked={placement.visible}
                disabled={disabled}
                data-testid={`placement-visible-${placement.id}`}
                onChange={(event) =>
                  onEdit({
                    kind: "visible",
                    placementId: placement.id,
                    visible: event.target.checked,
                  })
                }
                className="h-4 w-4 accent-gold"
              />
              Show this button
            </label>

            <fieldset className="space-y-1" disabled={disabled}>
              <legend className="text-sm font-semibold text-white">Button style</legend>
              <div className="flex flex-wrap gap-3">
                {(["primary", "secondary"] as const).map((emphasis) => (
                  <label
                    key={emphasis}
                    className="inline-flex min-h-[44px] items-center gap-2 text-sm text-white"
                  >
                    <input
                      type="radio"
                      name={`${baseId}-${placement.id}-emphasis`}
                      value={emphasis}
                      checked={placement.emphasis === emphasis}
                      data-testid={`placement-emphasis-${placement.id}-${emphasis}`}
                      onChange={() =>
                        onEdit({ kind: "emphasis", placementId: placement.id, emphasis })
                      }
                      className="h-4 w-4 accent-gold"
                    />
                    {emphasis === "primary" ? "Primary" : "Secondary"}
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={`${BUTTON_CLASS} scroll-mb-28`}
                disabled={disabled}
                data-testid={`placement-remove-${placement.id}`}
                onClick={(event) => askRemove(placement.id, event.currentTarget)}
              >
                Remove button
              </button>
              <button
                id={`${baseId}-${placement.id}-move-up`}
                type="button"
                className={BUTTON_CLASS}
                disabled={disabled || surfaceIndex === 0}
                aria-label={`Move ${spokenName} up`}
                data-testid={`placement-move-up-${placement.id}`}
                onClick={() => {
                  onEdit({ kind: "move", placementId: placement.id, direction: "up" });
                  focusMove(placement.id, "up");
                }}
              >
                Move up
              </button>
              <button
                id={`${baseId}-${placement.id}-move-down`}
                type="button"
                className={BUTTON_CLASS}
                disabled={disabled || surfaceIndex === placements.length - 1}
                aria-label={`Move ${spokenName} down`}
                data-testid={`placement-move-down-${placement.id}`}
                onClick={() => {
                  onEdit({ kind: "move", placementId: placement.id, direction: "down" });
                  focusMove(placement.id, "down");
                }}
              >
                Move down
              </button>
            </div>

            <p className="text-xs text-sage-light" data-testid={`placement-url-${placement.id}`}>
              Web address: {destination?.url ?? "This button’s web address is missing."}
            </p>

            {fieldIssues.length > 0 ? (
              <p id={errorId} role="alert" className="text-xs text-gold">
                {fieldIssues.join(" ")}
              </p>
            ) : null}
          </div>
        );
      })}
      {removing ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-forest/80 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${baseId}-remove-title`}
            data-testid="placement-remove-review"
            className="w-full max-w-md space-y-3 rounded-xl border border-sage-dark/50 bg-forest-soft p-4 shadow-2xl"
          >
            <h2 id={`${baseId}-remove-title`} className="font-heading text-lg font-semibold text-white">
              Remove button
            </h2>
            <p className="text-sm text-white">{removePlacementMessage(surface)}</p>
            <p className="text-sm text-sage-light">{removing.label}</p>
            <div className="flex flex-wrap gap-2">
              <button
                ref={cancelRef}
                type="button"
                className={BUTTON_CLASS}
                data-testid="cancel-placement-remove"
                onClick={cancelRemove}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`${BUTTON_CLASS} border-gold/60 text-gold`}
                data-testid="confirm-placement-remove"
                onClick={confirmRemove}
              >
                Remove button
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function AddPlacement({
  document,
  surface,
  disabled,
  addButtonRef,
  onEdit,
  onOpenButtons,
}: {
  document: HomepageStudioDocumentV2;
  surface: PlacementSurface;
  disabled: boolean;
  addButtonRef: RefObject<HTMLButtonElement | null>;
  onEdit: (edit: PlacementEdit) => void;
  onOpenButtons: () => void;
}) {
  const baseId = useId();
  const labelRef = useRef<HTMLInputElement>(null);
  const destinations = document.links.destinations;
  const [chosenId, setChosenId] = useState(destinations[0]?.id ?? "");
  const [label, setLabel] = useState("");
  const [wantVisible, setWantVisible] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const selectedId = destinations.some((destination) => destination.id === chosenId)
    ? chosenId
    : (destinations[0]?.id ?? "");
  const selected = destinations.find((destination) => destination.id === selectedId);
  const shown = selected ? shownPlacementAllowed(document, surface, selected.id) : null;
  const visible = Boolean(shown?.ok && wantVisible);
  const cap = EXTERNAL_LINK_VISIBLE_CAPS[surface];

  if (destinations.length === 0) {
    return (
      <div className="space-y-2 rounded-xl border border-sage-dark/30 bg-forest/60 p-3" data-testid="placement-add-empty">
        <p className="text-sm text-sage-light">
          {surface === "article" ? ARTICLE_BUTTON_NEEDS_ADDRESS : ADD_BUTTON_NEEDS_ADDRESS}
        </p>
        <button
          ref={addButtonRef}
          type="button"
          className={`${BUTTON_CLASS} scroll-mb-28`}
          disabled={disabled}
          data-testid={surface === "article" ? "placement-focus-address" : "placement-open-buttons"}
          onClick={onOpenButtons}
        >
          {surface === "article" ? "Add a web address" : "Open Buttons"}
        </button>
      </div>
    );
  }

  function submit() {
    if (!selected) return;
    const prepared = preparePlacementEdit(document, {
      kind: "add",
      surface,
      linkId: selected.id,
      label,
      visible,
    });
    if (!prepared.ok) {
      setError(prepared.message);
      labelRef.current?.focus();
      return;
    }
    onEdit({ kind: "add", surface, linkId: selected.id, label, visible });
    setLabel("");
    setError(null);
  }

  return (
    <form
      className="space-y-2 rounded-xl border border-sage-dark/30 bg-forest/60 p-3"
      data-testid="placement-add"
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled) submit();
      }}
    >
      <h4 className="text-sm font-semibold text-white">Add button</h4>
      <p className="text-xs text-sage-light">
        {SURFACE_NAME[surface]} can show {cap} buttons. {visiblePlacementCount(document, surface)} are
        shown now. A new button starts as {NEW_PLACEMENT_EMPHASIS === "secondary" ? "Secondary" : "Primary"}.
      </p>
      <label htmlFor={`${baseId}-address`} className="block text-sm font-semibold text-white">
        Web address
      </label>
      <select
        id={`${baseId}-address`}
        data-testid="placement-add-destination"
        value={selectedId}
        disabled={disabled}
        onChange={(event) => setChosenId(event.target.value)}
        className={INPUT_CLASS}
      >
        {destinations.map((destination) => (
          <option key={destination.id} value={destination.id}>
            {destination.enabled ? "On" : "Off"} — {destination.url}
          </option>
        ))}
      </select>
      {selected ? (
        <p className="text-xs break-all text-sage-light" data-testid="placement-add-address">
          {selected.enabled ? "On" : "Off"}. {selected.url}.{" "}
          {document.links.placements.filter((placement) => placement.linkId === selected.id).length}{" "}
          buttons use this address.
        </p>
      ) : null}
      <label htmlFor={`${baseId}-label`} className="block text-sm font-semibold text-white">
        Button text
      </label>
      <input
        ref={labelRef}
        id={`${baseId}-label`}
        type="text"
        value={label}
        disabled={disabled}
        maxLength={EXTERNAL_LINK_LABEL_MAX}
        data-testid="placement-add-label"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${baseId}-error` : undefined}
        onChange={(event) => setLabel(event.target.value)}
        className={INPUT_CLASS}
      />
      <label className="flex min-h-[44px] items-center gap-2 text-sm text-white">
        <input
          type="checkbox"
          checked={visible}
          disabled={disabled || !shown?.ok}
          data-testid="placement-add-visible"
          onChange={(event) => setWantVisible(event.target.checked)}
        />
        Show this button
      </label>
      {shown && !shown.ok ? <p className="text-xs text-sage-light">{shown.message}</p> : null}
      {error ? (
        <p id={`${baseId}-error`} role="alert" className="text-sm text-gold">
          {error}
        </p>
      ) : null}
      <button
        ref={addButtonRef}
        type="submit"
        className={`${BUTTON_CLASS} scroll-mb-28`}
        disabled={disabled}
        data-testid="placement-add-submit"
      >
        Add button
      </button>
    </form>
  );
}
