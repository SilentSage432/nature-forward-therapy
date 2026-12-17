/**
 * Desktop / mobile preview viewport contract for Homepage Studio canvas.
 * Responsive rendering uses one HomepageStudioDocument — viewport only
 * changes the preview frame geometry, not document content.
 *
 * H5: the preview iframe is rendered at a fixed LOGICAL width and scaled to
 * fit the available canvas. This keeps real desktop media queries active
 * (a 1280px logical frame stays on the desktop layout even when the canvas
 * column is narrower) instead of collapsing to the tablet/mobile layout.
 */

export const HOMEPAGE_STUDIO_PREVIEW_VIEWPORT_MODES = [
  "desktop",
  "mobile",
] as const;

export type HomepageStudioPreviewViewportMode =
  (typeof HOMEPAGE_STUDIO_PREVIEW_VIEWPORT_MODES)[number];

export type HomepageStudioPreviewViewportSpec = {
  mode: HomepageStudioPreviewViewportMode;
  /** CSS max-width for the standalone (non-canvas) preview shell. */
  maxWidthClass: string;
  /** Logical iframe height in px for the standalone preview. */
  iframeHeightPx: number;
  /**
   * Logical CSS viewport width the page is laid out at inside the iframe.
   * Desktop is wide enough to satisfy the site's `lg`/`xl` breakpoints.
   */
  logicalWidthPx: number;
  /** Human-readable purpose. */
  description: string;
};

export const HOMEPAGE_STUDIO_PREVIEW_VIEWPORTS: Record<
  HomepageStudioPreviewViewportMode,
  HomepageStudioPreviewViewportSpec
> = {
  desktop: {
    mode: "desktop",
    maxWidthClass: "max-w-6xl",
    iframeHeightPx: 760,
    logicalWidthPx: 1280,
    description:
      "Desktop preview lays the page out at a 1280px logical width and scales it to fit the canvas, so desktop breakpoints apply even in a narrower editing column.",
  },
  mobile: {
    mode: "mobile",
    maxWidthClass: "max-w-[390px]",
    iframeHeightPx: 640,
    logicalWidthPx: 390,
    description:
      "Mobile preview lays the page out at a 390px logical width so the responsive layout reflows.",
  },
};

export function isHomepageStudioPreviewViewportMode(
  value: unknown,
): value is HomepageStudioPreviewViewportMode {
  return (
    typeof value === "string" &&
    (HOMEPAGE_STUDIO_PREVIEW_VIEWPORT_MODES as readonly string[]).includes(value)
  );
}

export function getHomepageStudioPreviewViewport(
  mode: HomepageStudioPreviewViewportMode,
): HomepageStudioPreviewViewportSpec {
  return HOMEPAGE_STUDIO_PREVIEW_VIEWPORTS[mode];
}

/**
 * Scale factor that fits a logical frame width into the measured container.
 * Never upscales (<= 1).
 *
 * H5.1: the former 0.25 floor was removed. A floor larger than the real
 * ratio made the scaled frame wider than its container, so it overflowed into
 * the neighbouring inspector. Fit now always honours the measured width.
 * Unusable measurements (0, NaN) fall back to 1.
 */
export function computeHomepageStudioViewportScale(
  containerWidthPx: number,
  logicalWidthPx: number,
): number {
  if (
    !Number.isFinite(containerWidthPx) ||
    !Number.isFinite(logicalWidthPx) ||
    containerWidthPx <= 0 ||
    logicalWidthPx <= 0
  ) {
    return 1;
  }
  return Math.min(1, containerWidthPx / logicalWidthPx);
}

/** Zoom choices for the canvas. `fit` follows the measured canvas width. */
export const HOMEPAGE_STUDIO_PREVIEW_ZOOM_OPTIONS = [
  { id: "fit", label: "Fit to canvas", value: null },
  { id: "50", label: "50%", value: 0.5 },
  { id: "75", label: "75%", value: 0.75 },
  { id: "100", label: "100%", value: 1 },
] as const;

export type HomepageStudioPreviewZoomId =
  (typeof HOMEPAGE_STUDIO_PREVIEW_ZOOM_OPTIONS)[number]["id"];

export function isHomepageStudioPreviewZoomId(
  value: unknown,
): value is HomepageStudioPreviewZoomId {
  return HOMEPAGE_STUDIO_PREVIEW_ZOOM_OPTIONS.some((option) => option.id === value);
}

/**
 * Three distinct quantities (H5.1 — never conflate them):
 * - `logicalWidthPx`   the page's own layout width (preview viewport width)
 * - `scale`            the visual scale factor applied to that page
 * - `availableWidthPx` the measured width of the canvas area
 */
export type HomepageStudioPreviewLayout = {
  zoomId: HomepageStudioPreviewZoomId;
  /** False until the canvas has been measured; callers must not paint yet. */
  measured: boolean;
  logicalWidthPx: number;
  availableWidthPx: number;
  availableHeightPx: number;
  /** Scale that would exactly fit the width (never above 1). */
  fitScale: number;
  /** Scale actually applied (fit scale, or the chosen zoom). */
  scale: number;
  /** On-screen width of the scaled page. */
  scaledWidthPx: number;
  /** On-screen height of the preview area. */
  visualHeightPx: number;
  /** Layout height the page is given inside the frame (visual / scale). */
  logicalHeightPx: number;
  /** True only for an explicit zoom larger than the canvas; fit never scrolls. */
  needsHorizontalScroll: boolean;
};

export function computeHomepageStudioPreviewLayout(input: {
  availableWidthPx: number;
  availableHeightPx: number;
  logicalWidthPx: number;
  zoomId: HomepageStudioPreviewZoomId;
}): HomepageStudioPreviewLayout {
  const availableWidthPx = Number.isFinite(input.availableWidthPx)
    ? Math.max(0, input.availableWidthPx)
    : 0;
  const availableHeightPx = Number.isFinite(input.availableHeightPx)
    ? Math.max(0, input.availableHeightPx)
    : 0;
  const measured = availableWidthPx > 0 && availableHeightPx > 0;
  const fitScale = computeHomepageStudioViewportScale(
    availableWidthPx,
    input.logicalWidthPx,
  );
  const option = HOMEPAGE_STUDIO_PREVIEW_ZOOM_OPTIONS.find(
    (item) => item.id === input.zoomId,
  );
  const scale = option && option.value !== null ? option.value : fitScale;
  const scaledWidthPx = input.logicalWidthPx * scale;
  return {
    zoomId: input.zoomId,
    measured,
    logicalWidthPx: input.logicalWidthPx,
    availableWidthPx,
    availableHeightPx,
    fitScale,
    scale,
    scaledWidthPx,
    visualHeightPx: availableHeightPx,
    logicalHeightPx: scale > 0 ? availableHeightPx / scale : availableHeightPx,
    needsHorizontalScroll: measured && scaledWidthPx > availableWidthPx + 0.5,
  };
}
