"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  acceptPreviewReady,
  createPreviewHandshakeState,
  invalidatePreviewHandshake,
  isPreviewHandshakeReady,
  type PreviewHandshakeState,
} from "@/lib/site-design/preview-handshake";
import {
  createHomepageStudioPreviewEnableSelectionMessage,
  createHomepageStudioPreviewRequestReadyMessage,
  createHomepageStudioPreviewSetDocumentMessage,
  createHomepageStudioPreviewSetSelectionMessage,
  createHomepageStudioPreviewSetViewMessage,
  createHomepageStudioPreviewSetViewportMessage,
  type HomepageStudioPreviewView,
  createHomepageStudioPreviewValidationErrorMessage,
  parseHomepageStudioPreviewMessage,
} from "@/lib/homepage-studio/preview-protocol";
import { resolveHomepageStudioPreviewDocument } from "@/lib/homepage-studio/preview-precedence";
import {
  computeHomepageStudioViewportScale,
  getHomepageStudioPreviewViewport,
  type HomepageStudioPreviewLayout,
  type HomepageStudioPreviewViewportMode,
} from "@/lib/homepage-studio/preview-viewport";
import type { HomepageStudioSectionId } from "@/lib/homepage-studio/sections";

export type HomepageStudioPreviewPaneProps = {
  /**
   * Unsaved client document, persisted draft, and/or canonical live document.
   * Precedence is resolved by resolveHomepageStudioPreviewDocument.
   */
  unsavedClientDocument?: unknown | null;
  persistedDraftDocument?: unknown | null;
  canonicalLiveDocument?: unknown | null;
  /** Authenticated, flag-gated preview-frame URL supplied by the caller. */
  previewFrameSrc: string;
  mode: HomepageStudioPreviewViewportMode;
  /** Homepage picture, or the private article-detail picture. */
  view?: HomepageStudioPreviewView;
  /** Required only for the standalone variant (renders its own switch). */
  onModeChange?: (mode: HomepageStudioPreviewViewportMode) => void;
  selectionEnabled?: boolean;
  /** Parent-owned selection (single authority); echoed to the frame. */
  selectedSectionId?: HomepageStudioSectionId | null;
  /** True when the frame should scroll the selected section into view. */
  selectionReveal?: boolean;
  onSectionSelected?: (sectionId: HomepageStudioSectionId | null) => void;
  onFrameReadyChange?: (ready: boolean) => void;
  /**
   * `standalone` (H4): own header + viewport switch.
   * `canvas` (H5): stage only — the workspace owns chrome and the switch.
   */
  variant?: "standalone" | "canvas";
  /**
   * H5.1 (canvas variant): the workspace measures the canvas area and passes
   * the resulting layout (scale, scaled width, visual height). The pane then
   * does no measuring of its own, so the toolbar readout and the frame always
   * agree. When absent the pane falls back to measuring itself (standalone).
   */
  canvasLayout?: HomepageStudioPreviewLayout;
};

/**
 * Parent-side Homepage Studio private preview pane.
 *
 * Does not call H3 ensure/load — callers supply document candidates.
 * Every parent→frame message carries a strictly increasing sequence; the
 * frame ignores anything not newer than what it already applied.
 */
export function HomepageStudioPreviewPane({
  unsavedClientDocument = null,
  persistedDraftDocument = null,
  canonicalLiveDocument = null,
  previewFrameSrc,
  mode,
  view = "homepage",
  onModeChange,
  selectionEnabled = false,
  selectedSectionId = null,
  selectionReveal = false,
  onSectionSelected,
  onFrameReadyChange,
  variant = "standalone",
  canvasLayout,
}: HomepageStudioPreviewPaneProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const handshakeRef = useRef<PreviewHandshakeState>(createPreviewHandshakeState());
  const sequenceRef = useRef(0);
  const onSectionSelectedRef = useRef(onSectionSelected);
  const onFrameReadyChangeRef = useRef(onFrameReadyChange);
  const [frameReady, setFrameReady] = useState(false);
  const [containerWidth, setContainerWidth] = useState(0);
  const [iframeRenderError, setIframeRenderError] = useState<{
    documentSyncKey: string;
    message: string;
  } | null>(null);

  const resolved = resolveHomepageStudioPreviewDocument({
    unsavedClientDocument,
    persistedDraftDocument,
    canonicalLiveDocument,
  });

  const documentSyncKey = [
    JSON.stringify(unsavedClientDocument ?? null),
    JSON.stringify(persistedDraftDocument ?? null),
    JSON.stringify(canonicalLiveDocument ?? null),
  ].join("\u0000");

  const viewport = getHomepageStudioPreviewViewport(mode);
  const isCanvas = variant === "canvas";
  const externalLayout = isCanvas ? canvasLayout : undefined;
  const scale = externalLayout
    ? externalLayout.scale
    : computeHomepageStudioViewportScale(containerWidth, viewport.logicalWidthPx);
  const stageWidthPx = viewport.logicalWidthPx * scale;
  // Canvas: fill the measured area exactly (no viewport-height guesses).
  const stageHeightCss = externalLayout
    ? `${externalLayout.visualHeightPx}px`
    : `${viewport.iframeHeightPx}px`;
  const stageHidden = externalLayout ? !externalLayout.measured : false;

  const parentError = !resolved.ok
    ? resolved.message
    : iframeRenderError?.documentSyncKey === documentSyncKey
      ? iframeRenderError.message
      : null;

  useEffect(() => {
    onSectionSelectedRef.current = onSectionSelected;
    onFrameReadyChangeRef.current = onFrameReadyChange;
  }, [onSectionSelected, onFrameReadyChange]);

  useEffect(() => {
    onFrameReadyChangeRef.current?.(frameReady);
  }, [frameReady]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (typeof width === "number") setContainerWidth(width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      const frameWindow = iframeRef.current?.contentWindow ?? null;
      const parsed = parseHomepageStudioPreviewMessage(event.data, {
        expectedOrigin: window.location.origin,
        actualOrigin: event.origin,
        eventSource: event.source,
        expectedSource: frameWindow,
      });
      if (!parsed.ok) return;

      if (parsed.message.type === "HOMEPAGE_STUDIO_PREVIEW_READY") {
        const accepted = acceptPreviewReady(
          handshakeRef.current,
          parsed.message.documentId,
        );
        if (!accepted.ok) return;
        handshakeRef.current = accepted.state;
        setFrameReady(isPreviewHandshakeReady(accepted.state));
        return;
      }

      if (parsed.message.type === "HOMEPAGE_STUDIO_PREVIEW_SECTION_SELECTED") {
        onSectionSelectedRef.current?.(parsed.message.sectionId);
        return;
      }

      if (parsed.message.type === "HOMEPAGE_STUDIO_PREVIEW_RENDER_ERROR") {
        setIframeRenderError({
          documentSyncKey,
          message: parsed.message.message,
        });
      }
    }

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [documentSyncKey]);

  function post(build: (sequence: number) => unknown) {
    const frameWindow = iframeRef.current?.contentWindow;
    if (!frameWindow) return;
    sequenceRef.current += 1;
    frameWindow.postMessage(build(sequenceRef.current), window.location.origin);
  }

  // Each concern syncs independently so a keystroke only re-sends the document.
  useEffect(() => {
    if (!frameReady) return;
    post((sequence) =>
      createHomepageStudioPreviewSetViewportMessage({ sequence, mode }),
    );
  }, [frameReady, mode]);

  useEffect(() => {
    if (!frameReady) return;
    post((sequence) =>
      createHomepageStudioPreviewSetViewMessage({ sequence, view }),
    );
  }, [frameReady, view]);

  useEffect(() => {
    if (!frameReady) return;
    post((sequence) =>
      createHomepageStudioPreviewEnableSelectionMessage({
        sequence,
        enabled: selectionEnabled,
      }),
    );
  }, [frameReady, selectionEnabled]);

  useEffect(() => {
    if (!frameReady) return;
    post((sequence) =>
      createHomepageStudioPreviewSetSelectionMessage({
        sequence,
        sectionId: selectedSectionId,
        reveal: selectionReveal,
      }),
    );
  }, [frameReady, selectedSectionId, selectionReveal]);

  useEffect(() => {
    if (!frameReady) return;
    const next = resolveHomepageStudioPreviewDocument({
      unsavedClientDocument,
      persistedDraftDocument,
      canonicalLiveDocument,
    });
    if (!next.ok) {
      const issues =
        "parse" in next && next.parse && !next.parse.ok
          ? (next.parse.issues ?? [])
          : [];
      post((sequence) =>
        createHomepageStudioPreviewValidationErrorMessage({
          sequence,
          message: next.message,
          issues,
        }),
      );
      return;
    }
    post((sequence) =>
      createHomepageStudioPreviewSetDocumentMessage({
        sequence,
        document: next.document,
      }),
    );
    // documentSyncKey changes whenever any candidate document changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frameReady, documentSyncKey]);

  const stageStyle = {
    "--stage-h": stageHeightCss,
    "--scale": String(scale),
    ...(stageHidden ? { visibility: "hidden" } : {}),
  } as CSSProperties;

  const stage = (
    <div
      ref={stageRef}
      className="w-full"
      style={stageStyle}
      data-homepage-studio-preview-stage=""
      data-viewport-mode={mode}
      data-viewport-logical-width={viewport.logicalWidthPx}
      data-viewport-scale={scale.toFixed(3)}
      data-viewport-scaled-width={Math.round(stageWidthPx)}
      data-viewport-available-width={
        externalLayout ? Math.round(externalLayout.availableWidthPx) : undefined
      }
      data-frame-ready={frameReady ? "true" : "false"}
    >
      <div
        className="mx-auto overflow-hidden rounded-xl bg-forest shadow-inner ring-1 ring-sage-dark/40"
        style={{
          width: stageWidthPx,
          height: "var(--stage-h)",
        }}
      >
        <iframe
          ref={iframeRef}
          title="Homepage Studio private preview"
          src={previewFrameSrc}
          // H5.2: a read-only picture of the site, not a control. Its inert links
          // are made non-tabbable inside the frame (see the frame client), and the
          // frame itself is skipped so no tab stop has an invisible focus state.
          // Sections are chosen and scrolled to from the rail; the wheel scrolls it.
          tabIndex={isCanvas ? -1 : undefined}
          className="block border-0 bg-forest"
          style={{
            width: viewport.logicalWidthPx,
            height: "calc(var(--stage-h) / var(--scale))",
            transform: `scale(${scale})`,
            transformOrigin: "top left",
          }}
          loading="eager"
          onLoad={() => {
            handshakeRef.current = invalidatePreviewHandshake(
              handshakeRef.current,
            );
            setFrameReady(false);
            const frameWindow = iframeRef.current?.contentWindow;
            if (frameWindow) {
              frameWindow.postMessage(
                createHomepageStudioPreviewRequestReadyMessage(),
                window.location.origin,
              );
            }
          }}
        />
      </div>
    </div>
  );

  const errorBanner = parentError ? (
    <div
      role="alert"
      className={`border-b border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-100 ${
        isCanvas ? "absolute inset-x-0 top-0 z-10" : ""
      }`}
    >
      {parentError}
    </div>
  ) : null;

  if (isCanvas) {
    return (
      <section
        aria-label="Homepage Studio canvas"
        className="relative min-w-0"
        data-homepage-studio-preview-pane="canvas"
      >
        {errorBanner}
        {stage}
      </section>
    );
  }

  return (
    <section
      aria-label="Homepage Studio private preview"
      className="overflow-hidden rounded-2xl border border-sage-dark/30 bg-forest-soft/40"
      data-homepage-studio-preview-pane="standalone"
    >
      <div className="flex flex-col gap-3 border-b border-sage-dark/30 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-heading text-lg font-semibold text-white">
            Homepage Studio preview
          </h2>
          <p className="text-sm text-sage-light">
            Private document preview. Not the live website.
          </p>
          {resolved.ok ? (
            <p className="mt-1 text-xs text-sage-dark">
              Source: {resolved.source}
            </p>
          ) : null}
        </div>
        {onModeChange ? (
          <div
            role="group"
            aria-label="Preview size"
            className="flex flex-wrap gap-2"
          >
            {(["desktop", "mobile"] as const).map((id) => {
              const active = mode === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  aria-label={`${id} preview`}
                  onClick={() => onModeChange(id)}
                  className={`inline-flex min-h-[44px] items-center rounded-lg border px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ${
                    active
                      ? "border-gold/50 bg-gold/10 text-gold"
                      : "border-sage-dark/40 text-sage-light hover:border-gold/30 hover:text-gold"
                  }`}
                >
                  {id === "desktop" ? "Desktop" : "Mobile"}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
      {errorBanner}
      <div className="bg-black/20 p-3 sm:p-4">
        {stage}
        <p className="mt-3 text-xs text-sage-dark">{viewport.description}</p>
      </div>
    </section>
  );
}
