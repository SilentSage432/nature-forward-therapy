"use client";

import {
  Component,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { HomepageStudioArticlePreview } from "@/components/admin/studio/HomepageStudioArticlePreview";
import { HomepageStudioPreviewRenderer } from "@/components/admin/studio/HomepageStudioPreviewRenderer";
import {
  createHomepageStudioPreviewReadyMessage,
  createHomepageStudioPreviewRenderErrorMessage,
  createHomepageStudioPreviewSectionSelectedMessage,
  parseHomepageStudioPreviewMessage,
  shouldApplyHomepageStudioPreviewSequence,
} from "@/lib/homepage-studio/preview-protocol";
import type { HomepageStudioDocumentVersioned } from "@/lib/homepage-studio/document-version";
import type { HomepageStudioPreviewView } from "@/lib/homepage-studio/preview-protocol";
import type { HomepageStudioPreviewViewportMode } from "@/lib/homepage-studio/preview-viewport";
import {
  resolveHomepageStudioSectionId,
  type HomepageStudioSectionId,
} from "@/lib/homepage-studio/sections";
import { createStudioPreviewDocumentId } from "@/lib/site-design/preview-handshake";

type FrameStatus =
  | { kind: "awaiting-document" }
  | { kind: "ready"; document: HomepageStudioDocumentVersioned }
  | { kind: "validation-error"; message: string; issues: string[] };

type RenderBoundaryProps = {
  children: ReactNode;
  resetKey: string;
  onError: (message: string) => void;
};

/** Reports renderer failures to the parent instead of white-screening. */
class RenderBoundary extends Component<
  RenderBoundaryProps,
  { failedKey: string | null }
> {
  state = { failedKey: null as string | null };

  static getDerivedStateFromError() {
    return { failedKey: "failed" };
  }

  componentDidCatch(error: Error) {
    this.props.onError(error.message || "Preview failed to render.");
  }

  componentDidUpdate(prev: RenderBoundaryProps) {
    if (prev.resetKey !== this.props.resetKey && this.state.failedKey) {
      this.setState({ failedKey: null });
    }
  }

  render() {
    if (this.state.failedKey) {
      return (
        <div
          role="alert"
          className="p-6 text-amber-100"
          data-homepage-studio-preview-render-error=""
        >
          This preview could not render the current document.
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * Iframe document client for Homepage Studio private preview.
 *
 * Mounted only by the flag-gated, authenticated
 * `/admin/studio/preview-frame/document` route (H5). Receives documents via
 * same-origin postMessage; never fetches or initializes H3 state itself.
 *
 * Selection authority lives in the PARENT workspace: this frame reports
 * clicks (`SECTION_SELECTED`) and renders whatever the parent sends
 * (`SET_SELECTION`). It never keeps its own competing selection.
 */
export function HomepageStudioPreviewFrameClient() {
  const [documentId] = useState(createStudioPreviewDocumentId);
  const [status, setStatus] = useState<FrameStatus>({ kind: "awaiting-document" });
  const [selectedSectionId, setSelectedSectionId] =
    useState<HomepageStudioSectionId | null>(null);
  const [selectionEnabled, setSelectionEnabled] = useState(false);
  const [viewportMode, setViewportMode] =
    useState<HomepageStudioPreviewViewportMode>("desktop");
  const [view, setView] = useState<HomepageStudioPreviewView>("homepage");

  const lastAppliedSequenceRef = useRef(0);
  const outboundSequenceRef = useRef(0);
  const documentVersionRef = useRef(0);
  const [documentVersion, setDocumentVersion] = useState(0);

  function reportRenderError(message: string) {
    outboundSequenceRef.current += 1;
    window.parent.postMessage(
      createHomepageStudioPreviewRenderErrorMessage({
        sequence: outboundSequenceRef.current,
        message,
      }),
      window.location.origin,
    );
  }

  useEffect(() => {
    const expectedOrigin = window.location.origin;

    function postReady() {
      window.parent.postMessage(
        createHomepageStudioPreviewReadyMessage(documentId),
        expectedOrigin,
      );
    }

    function onMessage(event: MessageEvent) {
      const parsed = parseHomepageStudioPreviewMessage(event.data, {
        expectedOrigin,
        actualOrigin: event.origin,
        eventSource: event.source,
        expectedSource: window.parent,
      });
      if (!parsed.ok) return;

      const msg = parsed.message;
      if (msg.type === "HOMEPAGE_STUDIO_PREVIEW_REQUEST_READY") {
        postReady();
        return;
      }

      if (
        "sequence" in msg &&
        !shouldApplyHomepageStudioPreviewSequence(
          lastAppliedSequenceRef.current,
          msg.sequence,
        )
      ) {
        return;
      }

      if (msg.type === "HOMEPAGE_STUDIO_PREVIEW_SET_DOCUMENT") {
        lastAppliedSequenceRef.current = msg.sequence;
        documentVersionRef.current += 1;
        setDocumentVersion(documentVersionRef.current);
        setStatus({ kind: "ready", document: msg.document });
        return;
      }

      if (msg.type === "HOMEPAGE_STUDIO_PREVIEW_SET_VIEW") {
        lastAppliedSequenceRef.current = msg.sequence;
        setView(msg.view);
        return;
      }

      if (msg.type === "HOMEPAGE_STUDIO_PREVIEW_SET_VIEWPORT") {
        lastAppliedSequenceRef.current = msg.sequence;
        setViewportMode(msg.mode);
        return;
      }

      if (msg.type === "HOMEPAGE_STUDIO_PREVIEW_ENABLE_SELECTION") {
        lastAppliedSequenceRef.current = msg.sequence;
        setSelectionEnabled(msg.enabled);
        return;
      }

      if (msg.type === "HOMEPAGE_STUDIO_PREVIEW_SET_SELECTION") {
        lastAppliedSequenceRef.current = msg.sequence;
        setSelectedSectionId(msg.sectionId);
        if (msg.sectionId && msg.reveal) {
          const target = document.getElementById(msg.sectionId);
          if (target) {
            const reduce = window.matchMedia(
              "(prefers-reduced-motion: reduce)",
            ).matches;
            target.scrollIntoView({
              block: "start",
              behavior: reduce ? "auto" : "smooth",
            });
          }
        }
        return;
      }

      if (msg.type === "HOMEPAGE_STUDIO_PREVIEW_VALIDATION_ERROR") {
        lastAppliedSequenceRef.current = msg.sequence;
        setStatus({
          kind: "validation-error",
          message: msg.message,
          issues: msg.issues,
        });
      }
    }

    window.addEventListener("message", onMessage);
    postReady();
    window.addEventListener("load", postReady);
    const retryTimers = [0, 25, 100].map((ms) =>
      window.setTimeout(postReady, ms),
    );

    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("load", postReady);
      for (const timer of retryTimers) window.clearTimeout(timer);
    };
  }, [documentId]);

  useEffect(() => {
    if (!selectionEnabled) return;

    function onClick(event: MouseEvent) {
      // The preview is a read-only canvas: never follow links or submit forms.
      event.preventDefault();
      const sectionId = resolveHomepageStudioSectionId(event.target);
      outboundSequenceRef.current += 1;
      window.parent.postMessage(
        createHomepageStudioPreviewSectionSelectedMessage({
          sequence: outboundSequenceRef.current,
          sectionId,
        }),
        window.location.origin,
      );
    }

    document.addEventListener("click", onClick, true);

    // H5.2: the preview is a read-only picture of the site. Its links are inert
    // (clicks above only select a section), so they must not be ~15 keyboard
    // tab stops in front of the inspector. Sections are chosen from the rail.
    const FOCUSABLE =
      'a[href], button, input, select, textarea, summary, iframe, [tabindex]:not([tabindex="-1"])';
    function removeTabStops() {
      for (const element of document.querySelectorAll<HTMLElement>(FOCUSABLE)) {
        if (element.tabIndex !== -1) element.tabIndex = -1;
      }
    }
    removeTabStops();
    const observer = new MutationObserver(removeTabStops);
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      document.removeEventListener("click", onClick, true);
      observer.disconnect();
    };
  }, [selectionEnabled]);

  if (status.kind === "awaiting-document") {
    return (
      <div
        className="flex min-h-screen items-center justify-center bg-forest p-6 text-sage-light"
        data-homepage-studio-preview-waiting=""
        data-viewport-mode={viewportMode}
      >
        Waiting for Homepage Studio preview document…
      </div>
    );
  }

  if (status.kind === "validation-error") {
    return (
      <div
        role="alert"
        className="min-h-screen bg-forest p-6 text-amber-100"
        data-homepage-studio-preview-validation-error=""
      >
        <h1 className="font-heading text-xl font-semibold">Preview blocked</h1>
        <p className="mt-2 text-sm">{status.message}</p>
        {status.issues.length > 0 ? (
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
            {status.issues.slice(0, 12).map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        ) : null}
      </div>
    );
  }

  return (
    <div
      className={
        selectionEnabled
          ? "min-h-screen bg-forest"
          : "pointer-events-none min-h-screen select-none bg-forest"
      }
      {...(selectionEnabled
        ? {}
        : { inert: true, "aria-hidden": true })}
      data-homepage-studio-preview-inert={selectionEnabled ? "false" : "true"}
      data-homepage-studio-preview-document={documentId}
      data-homepage-studio-preview-version={documentVersion}
      data-viewport-mode={viewportMode}
      data-preview-view={view}
    >
      <RenderBoundary
        resetKey={`${documentVersion}:${view}`}
        onError={reportRenderError}
      >
        {view === "article" ? (
          status.document.schemaVersion === 2 ? (
            <HomepageStudioArticlePreview document={status.document} />
          ) : (
            <div
              role="status"
              className="bg-forest p-6 text-sm text-sage-light"
              data-testid="article-preview-unavailable"
            >
              Article preview is available after custom buttons are enabled.
              The homepage preview is unchanged.
            </div>
          )
        ) : (
          <HomepageStudioPreviewRenderer
            document={status.document}
            selectedSectionId={selectedSectionId}
            selectionEnabled={selectionEnabled}
          />
        )}
      </RenderBoundary>
    </div>
  );
}
