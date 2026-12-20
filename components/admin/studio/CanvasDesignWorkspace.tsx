"use client";

import {
  memo,
  useEffect,
  useId,
  useMemo,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Info } from "lucide-react";
import { RefreshPublicButtonCache } from "@/components/admin/RefreshPublicButtonCache";
import { CanvasButtonsCommit } from "@/components/admin/studio/CanvasButtonsCommit";
import { CanvasButtonsTool } from "@/components/admin/studio/CanvasButtonsTool";
import { CanvasContextualInspector } from "@/components/admin/studio/CanvasContextualInspector";
import { CanvasCustomButtons } from "@/components/admin/studio/CanvasCustomButtons";
import { CanvasNoticeBar } from "@/components/admin/studio/CanvasNoticeBar";
import { CanvasSectionNavigator } from "@/components/admin/studio/CanvasSectionNavigator";
import { HomepageStudioPreviewPane } from "@/components/admin/studio/HomepageStudioPreviewPane";
import { useElementSize } from "@/components/admin/studio/useElementSize";
import {
  buttonsCommitAvailability,
  type ButtonsCommitOutcome,
  type ButtonsCommitRequest,
  type ButtonsCommitReview,
} from "@/lib/homepage-studio/buttons-commit";
import { gateButtonsTool } from "@/lib/homepage-studio/buttons-tool";
import {
  CANVAS_V2_RESET_UNAVAILABLE_MESSAGE,
  canvasReducer,
  canvasResetFromLiveAllowed,
  createInitialCanvasState,
  selectCustomButtonsOffer,
  selectDraftVsLive,
  selectIsDirty,
  selectSaveAvailability,
  validateLocalDocument,
  type CanvasInitialLoad,
} from "@/lib/homepage-studio/canvas-state";
import { customButtonsStatusLabel } from "@/lib/homepage-studio/custom-buttons";
import type {
  CustomButtonsReviewResult,
  EnableCustomButtonsInput,
  EnableCustomButtonsResult,
} from "@/lib/homepage-studio/custom-buttons";
import {
  CANVAS_INSPECTOR_WIDTH_CSS,
  CANVAS_NAV_COLLAPSED_PX,
  CANVAS_NAV_EXPANDED_PX,
  HOMEPAGE_STUDIO_OVERVIEW_PATH,
} from "@/lib/homepage-studio/canvas-layout";
import {
  runCanvasEnsure,
  runCanvasSave,
  type CanvasServerCallbacks,
} from "@/lib/homepage-studio/canvas-save-flow";
import {
  HOMEPAGE_STUDIO_PREVIEW_ZOOM_OPTIONS,
  computeHomepageStudioPreviewLayout,
  getHomepageStudioPreviewViewport,
  isHomepageStudioPreviewZoomId,
  type HomepageStudioPreviewZoomId,
} from "@/lib/homepage-studio/preview-viewport";

export type CanvasDesignWorkspaceProps = {
  initialLoad: CanvasInitialLoad;
  /** Authenticated, flag-gated preview-frame URL. */
  previewFrameSrc: string;
  saveDraftAction: CanvasServerCallbacks["saveDraft"];
  loadDraftAction: CanvasServerCallbacks["loadDraft"];
  ensureDraftAction: CanvasServerCallbacks["ensureDraft"];
  reviewCustomButtonsAction: () => Promise<CustomButtonsReviewResult>;
  enableCustomButtonsAction: (
    input: EnableCustomButtonsInput,
  ) => Promise<EnableCustomButtonsResult>;
  /**
   * Present only when the server has the buttons publication flag on.
   * The actions still reject a publication when the flag is off.
   */
  buttonsCommit?: {
    review: () => Promise<ButtonsCommitReview>;
    publish: (request: ButtonsCommitRequest) => Promise<ButtonsCommitOutcome>;
  } | null;
};

const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold";
const BUTTON_BASE = `inline-flex min-h-[36px] items-center rounded-lg border px-3 py-1 text-sm font-semibold transition-colors ${FOCUS_RING} disabled:cursor-not-allowed disabled:opacity-50`;
const BUTTON_QUIET = `${BUTTON_BASE} border-sage-dark/40 text-sage-light hover:border-gold/40 hover:text-gold`;
const BUTTON_PRIMARY = `${BUTTON_BASE} border-gold/60 bg-gold/15 text-gold hover:bg-gold/25`;
const BUTTON_COMPACT = `inline-flex min-h-[28px] items-center rounded-md border px-2 py-0.5 text-xs font-semibold transition-colors ${FOCUS_RING}`;
const COMPACT_QUIET = `${BUTTON_COMPACT} border-current/40 hover:bg-white/10`;
const COMPACT_PRIMARY = `${BUTTON_COMPACT} border-gold/60 bg-gold/15 text-gold hover:bg-gold/25`;

type PendingConfirm =
  | "discard-local"
  | "use-remote"
  | "keep-mine"
  | "leave"
  | "leave-history"
  | null;

/** History-entry marker for the unsaved-edits Back/Forward guard (H5.2). */
const HISTORY_GUARD_KEY = "nftCanvasLeaveGuard";

/**
 * Help is portaled into this node from outside the workspace.
 * It must not re-render with the canvas, or React clears the portaled button.
 */
const CanvasHelpSlot = memo(function CanvasHelpSlot() {
  return <div id="canvas-help-slot" data-testid="canvas-help-slot" className="flex items-center" />;
});

function isHistoryGuardState(state: unknown): boolean {
  return (
    typeof state === "object" &&
    state !== null &&
    (state as Record<string, unknown>)[HISTORY_GUARD_KEY] === true
  );
}

/**
 * Canvas-first Design workspace (H5, layout corrected in H5.1) — a PARALLEL
 * surface rendered in a dedicated editing shell.
 *
 * It does not replace `/admin/studio/design`, does not publish, and never
 * writes the public CMS or SiteDesign. It edits one private homepage
 * document, version 1 or version 2, and persists only through the injected
 * draft callbacks. Version 2 keeps its buttons on that same document.
 *
 * H5.1 layout: compact toolbar on top; below it a section rail (left), the
 * website canvas (center, takes the remaining width) and the contextual
 * inspector (right, scrolls on its own). State, protocol and save semantics
 * are exactly those of H5.
 */
export function CanvasDesignWorkspace({
  initialLoad,
  previewFrameSrc,
  saveDraftAction,
  loadDraftAction,
  ensureDraftAction,
  reviewCustomButtonsAction,
  enableCustomButtonsAction,
  buttonsCommit = null,
}: CanvasDesignWorkspaceProps) {
  const router = useRouter();
  const [state, dispatch] = useReducer(
    canvasReducer,
    initialLoad,
    createInitialCanvasState,
  );
  const [confirm, setConfirm] = useState<PendingConfirm>(null);
  const [frameReady, setFrameReady] = useState(false);
  const [navExpanded, setNavExpanded] = useState(false);
  const [zoomId, setZoomId] = useState<HomepageStudioPreviewZoomId>("fit");
  const [detailsOpen, setDetailsOpen] = useState(false);
  // Set only when the user deliberately chooses "Leave without saving" so the
  // browser-level guard does not ask a second time.
  const leavingRef = useRef(false);
  const statusToggleRef = useRef<HTMLButtonElement>(null);
  const statusPanelRef = useRef<HTMLDivElement>(null);
  const statusCloseRef = useRef<HTMLButtonElement>(null);
  const detailsId = useId();
  const saveReasonId = useId();
  const [canvasRef, canvasSize] = useElementSize<HTMLDivElement>();

  const callbacks: CanvasServerCallbacks = useMemo(
    () => ({
      saveDraft: (input) => saveDraftAction(input),
      loadDraft: () => loadDraftAction(),
      ensureDraft: () => ensureDraftAction(),
    }),
    [saveDraftAction, loadDraftAction, ensureDraftAction],
  );

  const validation = useMemo(
    () => validateLocalDocument(state.local),
    [state.local],
  );
  const dirty = useMemo(() => selectIsDirty(state), [state]);
  const customButtonsOffer = useMemo(() => selectCustomButtonsOffer(state), [state]);
  const draftVsLive = useMemo(() => selectDraftVsLive(state), [state]);
  const availability = selectSaveAvailability(state);

  const viewportSpec = getHomepageStudioPreviewViewport(state.viewport);
  const previewLayout = useMemo(
    () =>
      computeHomepageStudioPreviewLayout({
        availableWidthPx: canvasSize.width,
        availableHeightPx: canvasSize.height,
        logicalWidthPx: viewportSpec.logicalWidthPx,
        zoomId,
      }),
    [canvasSize.width, canvasSize.height, viewportSpec.logicalWidthPx, zoomId],
  );

  useEffect(() => {
    if (!dirty) return;
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (leavingRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  // H5.2: browser Back/Forward guard while edits are unsaved. `beforeunload`
  // only covers document unloads; a client-side history step (Next router)
  // would silently drop the edits. While dirty we keep one marker entry on top
  // of the canvas entry: Back first lands on the canvas entry itself (a no-op
  // for the router), where we ask before going further. Scoped to this
  // workspace and removed as soon as the edits are clean or the page unmounts.
  useEffect(() => {
    if (!dirty) return;
    const pushGuardEntry = () =>
      window.history.pushState(
        { ...(window.history.state ?? {}), [HISTORY_GUARD_KEY]: true },
        "",
        window.location.href,
      );
    if (!isHistoryGuardState(window.history.state)) pushGuardEntry();
    function onPopState() {
      if (leavingRef.current) return;
      if (isHistoryGuardState(window.history.state)) return; // moved onto the marker
      pushGuardEntry();
      setConfirm("leave-history");
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [dirty]);

  // Escape and a click outside close Status. The click still reaches the control under it.
  useEffect(() => {
    if (!detailsOpen) return;
    statusCloseRef.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setDetailsOpen(false);
      statusToggleRef.current?.focus();
    }
    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (statusPanelRef.current?.contains(target)) return;
      if (statusToggleRef.current?.contains(target)) return;
      setDetailsOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [detailsOpen]);

  const storage = state.storage;
  const blocked =
    storage.kind === "invalid-draft" ||
    storage.kind === "unsupported-version" ||
    storage.kind === "unreadable" ||
    storage.kind === "unauthorized" ||
    !state.local;
  const saving = state.save.kind === "saving";

  function draftStatusLabel(): string {
    switch (storage.kind) {
      case "persisted":
        return `Draft (private) · revision ${state.persisted?.draftRevision ?? 0}`;
      case "not-initialized":
        return "Draft (private) · not created yet";
      case "unavailable":
        return "Draft (private) · storage unavailable";
      case "invalid-draft":
        return "Draft (private) · stored draft invalid";
      case "unsupported-version":
        return "Draft (private) · format not supported";
      case "unreadable":
        return "Draft (private) · could not be opened";
      default:
        return "Not signed in";
    }
  }

  function changeStatusLabel(): string {
    if (saving) return "Saving…";
    if (state.save.kind === "saved" && !dirty) {
      return `Saved as revision ${state.save.draftRevision}`;
    }
    return dirty ? "Unsaved changes" : "No unsaved changes";
  }

  const liveLabel =
    draftVsLive === "matches-live"
      ? "Matches the live website"
      : draftVsLive === "differs-from-live"
        ? "Differs from the live website"
        : "Live comparison unavailable";

  const previewSourceLabel = !validation.valid
    ? "Last valid edit (current edit has validation errors)"
    : dirty
      ? "Your unsaved edits"
      : storage.kind === "persisted"
        ? "Saved private draft"
        : "Live content baseline (local only)";

  function onSave() {
    void runCanvasSave(state, callbacks, dispatch);
  }

  function onEnsure() {
    void runCanvasEnsure(callbacks, dispatch);
  }

  const conflict = state.conflict;
  const saveReason =
    !availability.canSave && availability.reason !== "clean"
      ? availability.message
      : null;

  const zoomLabel =
    previewLayout.zoomId === "fit"
      ? "fit to canvas"
      : `${Math.round(previewLayout.scale * 100)}% zoom`;

  function chipTone(active: boolean): string {
    return active
      ? "border-amber-400/40 bg-amber-400/10 text-amber-100"
      : "border-sage-dark/40 text-sage-light";
  }

  return (
    <div
      data-testid="canvas-workspace"
      className="flex min-w-0 flex-col overflow-x-hidden bg-forest lg:h-dvh lg:overflow-hidden"
    >
      {/* ── Compact editing toolbar ───────────────────────────────────── */}
      <header
        data-testid="canvas-toolbar"
        className="relative z-20 flex min-h-[52px] shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-sage-dark/40 bg-forest-soft/95 px-3 py-1.5"
      >
        <Link
          href={HOMEPAGE_STUDIO_OVERVIEW_PATH}
          data-testid="back-to-studio"
          onClick={(event) => {
            if (dirty) {
              event.preventDefault();
              setConfirm("leave");
            }
          }}
          className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-sage-dark/40 px-2.5 text-sm font-semibold text-sage-light transition-colors hover:border-gold/40 hover:text-gold ${FOCUS_RING}`}
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          Studio Overview
        </Link>

        <h1 className="font-heading text-sm font-bold text-white max-2xl:sr-only">
          <span className="text-gold">Website Studio</span>
          <span aria-hidden="true" className="px-1.5 text-sage-dark">
            /
          </span>
          Design canvas
        </h1>

        <div
          data-testid="draft-status"
          role="status"
          aria-live="polite"
          className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs"
        >
          <span
            data-testid="draft-status-storage"
            className="rounded-full border border-gold/40 bg-gold/10 px-2.5 py-1 font-semibold text-gold"
          >
            {draftStatusLabel()}
          </span>
          <span
            data-testid="draft-status-changes"
            className={`rounded-full border px-2.5 py-1 font-semibold ${chipTone(dirty)}`}
          >
            {changeStatusLabel()}
          </span>
          <span
            data-testid="draft-status-live"
            title={liveLabel}
            className="rounded-full border border-sage-dark/40 px-2.5 py-1 text-sage-light"
          >
            Live site: unchanged
          </span>
          <button
            type="button"
            ref={statusToggleRef}
            data-testid="status-details-toggle"
            aria-label="Status details: draft and published"
            aria-expanded={detailsOpen}
            aria-controls={detailsId}
            onClick={() => setDetailsOpen((open) => !open)}
            className={`inline-flex min-h-[28px] items-center gap-1 rounded-full border border-sage-dark/40 px-2.5 py-1 font-semibold text-sage-light transition-colors hover:border-gold/40 hover:text-gold ${FOCUS_RING}`}
          >
            <Info aria-hidden="true" className="h-3.5 w-3.5" />
            Status
          </button>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Preview size" className="flex gap-1">
            {(["desktop", "mobile"] as const).map((mode) => {
              const active = state.viewport === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  data-testid={`viewport-${mode}`}
                  aria-pressed={active}
                  aria-label={`${mode} preview`}
                  onClick={() => dispatch({ type: "set-viewport", mode })}
                  className={`${BUTTON_BASE} ${
                    active
                      ? "border-gold/50 bg-gold/10 text-gold"
                      : "border-sage-dark/40 text-sage-light hover:border-gold/30 hover:text-gold"
                  }`}
                >
                  {mode === "desktop" ? "Desktop" : "Mobile"}
                </button>
              );
            })}
          </div>

          <CanvasHelpSlot />

          {dirty && !confirm ? (
            <button
              type="button"
              data-testid="discard-local"
              onClick={() => setConfirm("discard-local")}
              className={BUTTON_QUIET}
            >
              Discard my edits
            </button>
          ) : null}

          {buttonsCommit ? (
            <CanvasButtonsCommit
              review={buttonsCommit.review}
              publish={buttonsCommit.publish}
              availability={buttonsCommitAvailability({
                dirty,
                storageKind: storage.kind,
                schemaVersion: state.persisted?.document.schemaVersion ?? null,
              })}
            />
          ) : null}
          <RefreshPublicButtonCache />
          <button
            type="button"
            data-testid="save-draft"
            disabled={!availability.canSave}
            aria-describedby={saveReason ? saveReasonId : undefined}
            title="Saves your private draft. This does not publish anything."
            onClick={onSave}
            className={BUTTON_PRIMARY}
          >
            {saving ? "Saving…" : "Save Draft"}
          </button>
          {saveReason ? (
            <span id={saveReasonId} className="sr-only">
              {saveReason}
            </span>
          ) : null}
        </div>

        {detailsOpen ? (
          <div
            ref={statusPanelRef}
            id={detailsId}
            data-testid="status-details"
            role="region"
            aria-label="Draft and published status details"
            style={
              {
                "--canvas-status-left": `calc(${navExpanded ? CANVAS_NAV_EXPANDED_PX : CANVAS_NAV_COLLAPSED_PX}px + 0.75rem)`,
              } as CSSProperties
            }
            className="fixed inset-x-3 bottom-3 z-30 max-h-[min(24rem,50dvh)] overflow-y-auto rounded-xl border border-sage-dark/50 bg-forest-soft p-3 text-xs text-sage-light shadow-2xl lg:absolute lg:top-full lg:right-auto lg:bottom-auto lg:left-[var(--canvas-status-left)] lg:mt-1 lg:w-[min(28rem,calc(100vw-var(--canvas-status-left)-22rem))]"
          >
            <dl className="space-y-2">
              <div>
                <dt className="font-semibold text-white">This workspace</dt>
                <dd>
                  You are editing a <strong className="text-white">private draft</strong>.
                  Saving keeps your changes private; it never publishes.
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-white">Draft storage</dt>
                <dd data-testid="status-details-storage">{draftStatusLabel()}</dd>
              </div>
              <div>
                <dt className="font-semibold text-white">Live (published) website</dt>
                <dd data-testid="status-details-live">
                  Unchanged by anything here · {liveLabel}
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-white">The preview shows</dt>
                <dd data-testid="preview-source">{previewSourceLabel}</dd>
              </div>
              {saveReason ? (
                <div>
                  <dt className="font-semibold text-white">Save Draft</dt>
                  <dd data-testid="save-reason">{saveReason}</dd>
                </div>
              ) : null}
              <div>
                <dt className="font-semibold text-white">Custom buttons</dt>
                <dd data-testid="custom-buttons-status">
                  {customButtonsStatusLabel(customButtonsOffer.kind)}
                  {customButtonsOffer.kind === "enabled" ? ` ${customButtonsOffer.detail}` : ""}
                </dd>
              </div>
              {state.local && !canvasResetFromLiveAllowed(state.local) ? (
                <div>
                  <dt className="font-semibold text-white">Reset</dt>
                  <dd data-testid="status-v2-reset">{CANVAS_V2_RESET_UNAVAILABLE_MESSAGE}</dd>
                </div>
              ) : null}
            </dl>
            <button
              ref={statusCloseRef}
              type="button"
              onClick={() => {
                setDetailsOpen(false);
                statusToggleRef.current?.focus();
              }}
              className={`mt-3 ${COMPACT_QUIET}`}
            >
              Close
            </button>
          </div>
        ) : null}
      </header>

      {/* ── Compact notices (one line each; details on demand) ────────── */}
      <div
        data-testid="canvas-notices"
        className="max-h-[22dvh] shrink-0 overflow-y-auto lg:max-h-[16dvh]"
      >
        <CanvasCustomButtons
          offer={customButtonsOffer}
          reviewCustomButtons={reviewCustomButtonsAction}
          enableCustomButtons={enableCustomButtonsAction}
          onEnabled={(result) =>
            dispatch({
              type: "custom-buttons-enabled",
              document: result.document,
              draftRevision: result.draftRevision,
              draftFingerprint: result.draftFingerprint,
            })
          }
        />
        {storage.kind === "invalid-draft" ? (
          <CanvasNoticeBar
            tone="warn"
            role="alert"
            testId="notice-invalid-draft"
            defaultOpen
            summary={
              <>
                <strong>Draft needs attention.</strong> Editing is locked until
                the stored draft validates again.
              </>
            }
            details={
              <>
                <p>{storage.message}</p>
                {storage.issues.length > 0 ? (
                  <ul className="list-disc pl-5">
                    {storage.issues.slice(0, 8).map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                ) : null}
                <p>
                  The stored draft was preserved untouched. The live website was
                  not substituted.
                </p>
              </>
            }
          />
        ) : null}

        {storage.kind === "unsupported-version" || storage.kind === "unreadable" ? (
          <CanvasNoticeBar
            tone="warn"
            role="alert"
            defaultOpen
            testId={
              storage.kind === "unsupported-version"
                ? "notice-unsupported-version"
                : "notice-unreadable"
            }
            summary={storage.message}
          />
        ) : null}

        {storage.kind === "unauthorized" ? (
          <CanvasNoticeBar
            tone="danger"
            role="alert"
            testId="notice-unauthorized"
            summary={storage.message}
          />
        ) : null}

        {storage.kind === "unavailable" ? (
          <CanvasNoticeBar
            tone="info"
            role="status"
            testId="notice-unavailable"
            summary={
              <>
                <strong>Saving is unavailable.</strong> You can still edit and
                preview, but edits stay in this browser tab only and are{" "}
                <strong>not saved anywhere</strong>.
              </>
            }
            details={
              <>
                <p>{storage.message}</p>
                <p>
                  Your edits will be lost if you leave this page. Nothing was
                  written to the live website.
                </p>
              </>
            }
          />
        ) : null}

        {storage.kind === "not-initialized" ? (
          <CanvasNoticeBar
            tone="info"
            role="status"
            testId="notice-not-initialized"
            summary={
              <>
                <strong>No private draft yet.</strong> You are editing a local
                copy of the live content.
              </>
            }
            details={
              <p>
                Creating the private draft copies the current live content into
                private storage; your local edits stay here until you save.
                Nothing is published.
              </p>
            }
            actions={
              <button
                type="button"
                data-testid="ensure-draft"
                onClick={onEnsure}
                className={COMPACT_QUIET}
              >
                Create private draft
              </button>
            }
          />
        ) : null}

        {initialLoad.liveError ? (
          <CanvasNoticeBar
            tone="info"
            role="status"
            testId="notice-live-error"
            summary={initialLoad.liveError}
          />
        ) : null}

        {state.drift?.contentFingerprintDrift ? (
          <CanvasNoticeBar
            tone="info"
            role="status"
            testId="notice-drift"
            summary="Live content changed after this private draft was started. The draft does not include those live edits. Nothing was merged automatically."
          />
        ) : null}

        {state.save.kind === "saved" && !dirty ? (
          <CanvasNoticeBar
            tone="success"
            role="status"
            testId="notice-saved"
            summary={
              <>
                Private draft saved as revision {state.save.draftRevision}. The
                live website is unchanged.
              </>
            }
          />
        ) : null}

        {state.save.kind === "stale-fingerprint" ? (
          <CanvasNoticeBar
            tone="warn"
            role="alert"
            testId="notice-stale-fingerprint"
            summary={state.save.message}
          />
        ) : null}

        {state.save.kind === "unavailable" ? (
          <CanvasNoticeBar
            tone="info"
            role="alert"
            testId="notice-save-unavailable"
            summary={
              <>
                Not saved. {state.save.message} Your edits are preserved in this
                tab.
              </>
            }
          />
        ) : null}

        {state.save.kind === "error" || state.save.kind === "invalid" ? (
          <CanvasNoticeBar
            tone="danger"
            role="alert"
            testId="notice-save-error"
            defaultOpen
            summary={<>Not saved. {state.save.message} Your edits are preserved.</>}
            details={
              state.save.kind === "invalid" && state.save.issues.length > 0 ? (
                <ul className="list-disc pl-5">
                  {state.save.issues.slice(0, 6).map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
              ) : undefined
            }
          />
        ) : null}

        {conflict ? (
          <CanvasNoticeBar
            tone="warn"
            role="alert"
            testId="notice-conflict"
            summary={
              <>
                <strong>
                  This draft was saved somewhere else since you opened it.
                </strong>{" "}
                Your edits are kept; nothing was overwritten.
                {conflict.remote
                  ? ` The latest saved draft is revision ${conflict.remote.draftRevision}.`
                  : conflict.remoteLoadError
                    ? ` ${conflict.remoteLoadError}`
                    : " Loading the latest saved draft…"}
              </>
            }
            actions={
              conflict.remote ? (
                confirm === "use-remote" ? (
                  <>
                    <button
                      type="button"
                      data-testid="conflict-use-remote-confirm"
                      className={COMPACT_PRIMARY}
                      onClick={() => {
                        dispatch({ type: "conflict-use-remote" });
                        setConfirm(null);
                      }}
                    >
                      Confirm: discard my edits
                    </button>
                    <button
                      type="button"
                      className={COMPACT_QUIET}
                      onClick={() => setConfirm(null)}
                    >
                      Cancel
                    </button>
                  </>
                ) : confirm === "keep-mine" ? (
                  <>
                    <button
                      type="button"
                      data-testid="conflict-keep-mine-confirm"
                      className={COMPACT_PRIMARY}
                      onClick={() => {
                        dispatch({ type: "conflict-keep-mine" });
                        setConfirm(null);
                      }}
                    >
                      Confirm: keep mine (I will save over revision{" "}
                      {conflict.remote.draftRevision})
                    </button>
                    <button
                      type="button"
                      className={COMPACT_QUIET}
                      onClick={() => setConfirm(null)}
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      data-testid="conflict-use-remote"
                      className={COMPACT_QUIET}
                      onClick={() => setConfirm("use-remote")}
                    >
                      Use the saved draft (discard my edits)
                    </button>
                    <button
                      type="button"
                      data-testid="conflict-keep-mine"
                      className={COMPACT_QUIET}
                      onClick={() => setConfirm("keep-mine")}
                    >
                      Keep my edits
                    </button>
                  </>
                )
              ) : undefined
            }
          />
        ) : null}

        {confirm === "discard-local" ? (
          <CanvasNoticeBar
            tone="warn"
            role="alertdialog"
            ariaLabel="Discard unsaved edits"
            testId="confirm-discard-local"
            summary="Discard your unsaved edits and return to the last saved state?"
            actions={
              <>
                <button
                  type="button"
                  data-testid="discard-local-confirm"
                  className={COMPACT_PRIMARY}
                  onClick={() => {
                    dispatch({ type: "discard-local" });
                    setConfirm(null);
                  }}
                >
                  Discard edits
                </button>
                <button
                  type="button"
                  className={COMPACT_QUIET}
                  onClick={() => setConfirm(null)}
                >
                  Keep editing
                </button>
              </>
            }
          />
        ) : null}

        {confirm === "leave" || confirm === "leave-history" ? (
          <CanvasNoticeBar
            tone="warn"
            role="alertdialog"
            ariaLabel="Leave with unsaved edits"
            testId="confirm-leave"
            summary={
              <>
                <strong>You have unsaved edits.</strong> Leaving now loses them.
                They are not saved anywhere.
              </>
            }
            actions={
              <>
                <button
                  type="button"
                  data-testid="leave-confirm"
                  className={COMPACT_PRIMARY}
                  onClick={() => {
                    const viaHistory = confirm === "leave-history";
                    setConfirm(null);
                    if (viaHistory) {
                      // Step over the marker entry and the canvas entry.
                      leavingRef.current = true;
                      window.history.go(-2);
                    } else {
                      router.push(HOMEPAGE_STUDIO_OVERVIEW_PATH);
                    }
                  }}
                >
                  Leave without saving
                </button>
                <button
                  type="button"
                  data-testid="leave-stay"
                  className={COMPACT_QUIET}
                  onClick={() => setConfirm(null)}
                >
                  Stay and keep editing
                </button>
              </>
            }
          />
        ) : null}

        {!validation.valid && !blocked ? (
          <CanvasNoticeBar
            tone="warn"
            role="alert"
            testId="notice-validation"
            defaultOpen
            summary="Some fields need attention. The preview keeps showing your last valid edit, and Save Draft stays off until this is fixed."
            details={
              <ul className="list-disc pl-5">
                {validation.issues.slice(0, 5).map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            }
          />
        ) : null}
      </div>

      {/* ── Workspace: section rail · canvas · inspector ──────────────── */}
      {blocked ? (
        <div className="flex min-h-[40dvh] flex-1 items-center justify-center p-6">
          <p data-testid="canvas-blocked" className="text-sm text-sage-light">
            The canvas is not shown while editing is locked.
          </p>
        </div>
      ) : (
        <div
          data-testid="canvas-layout"
          className="flex min-h-0 flex-1 flex-col lg:flex-row"
          style={
            {
              "--canvas-nav-w": `${navExpanded ? CANVAS_NAV_EXPANDED_PX : CANVAS_NAV_COLLAPSED_PX}px`,
              "--canvas-inspector-w": CANVAS_INSPECTOR_WIDTH_CSS,
            } as CSSProperties
          }
        >
          <div
            data-testid="canvas-rail"
            className="shrink-0 border-b border-sage-dark/40 bg-forest-soft/50 p-1.5 lg:overflow-y-auto lg:border-r lg:border-b-0 lg:[width:var(--canvas-nav-w)]"
          >
            <CanvasSectionNavigator
              selection={state.selection}
              expanded={navExpanded}
              buttonsOpen={state.tool === "buttons"}
              onOpenButtons={() => dispatch({ type: "select-tool", tool: "buttons" })}
              onToggleExpanded={() => setNavExpanded((value) => !value)}
              onSelect={(sectionId) =>
                dispatch({
                  type: "select-section",
                  sectionId,
                  origin: "navigator",
                })
              }
            />
          </div>

          <div
            className="flex min-h-0 min-w-0 flex-1 flex-col"
            data-testid="canvas-stage"
            data-frame-ready={frameReady ? "true" : "false"}
          >
            <div className="relative h-[46dvh] min-h-0 bg-black/25 lg:h-auto lg:flex-1">
              <div
                ref={canvasRef}
                data-testid="canvas-viewport"
                className="absolute inset-3 overflow-x-auto overflow-y-hidden"
              >
                <HomepageStudioPreviewPane
                  variant="canvas"
                  previewFrameSrc={previewFrameSrc}
                  mode={state.viewport}
                  view={state.previewView}
                  canvasLayout={previewLayout}
                  unsavedClientDocument={state.lastValidLocal}
                  persistedDraftDocument={state.persisted?.document ?? null}
                  canonicalLiveDocument={state.liveDocument}
                  selectionEnabled
                  selectedSectionId={state.selection}
                  selectionReveal={state.selectionOrigin === "navigator"}
                  onSectionSelected={(sectionId) => {
                    // Clicks on chrome (navbar/footer) keep the current selection.
                    if (sectionId) {
                      dispatch({
                        type: "select-section",
                        sectionId,
                        origin: "preview",
                      });
                    }
                  }}
                  onFrameReadyChange={setFrameReady}
                />
              </div>
            </div>

            <div
              data-testid="canvas-readout"
              data-preview-width={viewportSpec.logicalWidthPx}
              data-visual-scale={previewLayout.scale.toFixed(3)}
              data-canvas-width={Math.round(previewLayout.availableWidthPx)}
              data-zoom={previewLayout.zoomId}
              className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-sage-dark/40 bg-forest-soft/80 px-3 py-1 text-xs text-sage-light"
            >
              <span data-testid="canvas-preview-mode">
                {state.previewView === "article" ? "Article preview" : "Homepage preview"}
              </span>
              <span>
                Page width{" "}
                <strong className="text-white">
                  {viewportSpec.logicalWidthPx}px
                </strong>
              </span>
              <span>
                Shown at{" "}
                <strong className="text-white">
                  {Math.round(previewLayout.scale * 100)}%
                </strong>{" "}
                ({zoomLabel})
              </span>
              <span>
                Canvas{" "}
                <strong className="text-white">
                  {Math.round(previewLayout.availableWidthPx)}px
                </strong>{" "}
                wide
              </span>
              {previewLayout.needsHorizontalScroll ? (
                <span data-testid="canvas-scroll-hint" className="text-amber-100">
                  Wider than the canvas — scroll sideways, or choose Fit.
                </span>
              ) : null}
              <label className="ml-auto flex items-center gap-2">
                <span>Zoom</span>
                <select
                  data-testid="preview-zoom"
                  value={zoomId}
                  onChange={(event) => {
                    const next = event.target.value;
                    if (isHomepageStudioPreviewZoomId(next)) setZoomId(next);
                  }}
                  className={`min-h-[28px] rounded-md border border-sage-dark/50 bg-forest px-2 py-0.5 text-xs text-white ${FOCUS_RING}`}
                >
                  {HOMEPAGE_STUDIO_PREVIEW_ZOOM_OPTIONS.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <aside
            data-testid="canvas-inspector"
            aria-label="Inspector"
            className="relative min-h-0 shrink-0 overflow-hidden border-t border-sage-dark/40 max-lg:h-[54dvh] lg:border-t-0 lg:border-l lg:[width:var(--canvas-inspector-w)]"
          >
            {state.tool === "buttons" ? (
              <CanvasButtonsTool
                document={state.local}
                disabled={blocked}
                gate={gateButtonsTool({
                  storageKind: state.storage.kind,
                  schemaVersion: state.local?.schemaVersion ?? null,
                  valid: validation.valid,
                })}
                issues={validation.issues}
                onEdit={(edit) => dispatch({ type: "edit-destination", edit })}
                onPlacementEdit={(edit) => dispatch({ type: "edit-placement", edit })}
                previewView={state.previewView}
                onPreviewViewChange={(view) => dispatch({ type: "set-preview-view", view })}
              />
            ) : (
              <CanvasContextualInspector
                sectionId={state.selection}
                tab={state.tab}
                document={state.local}
                issues={validation.issues}
                disabled={blocked}
                onTabChange={(tab) => dispatch({ type: "set-tab", tab })}
                onChange={(path, value) => dispatch({ type: "edit", path, value })}
                onPlacementEdit={(edit) => dispatch({ type: "edit-placement", edit })}
                onOpenButtons={() => dispatch({ type: "select-tool", tool: "buttons" })}
              />
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
