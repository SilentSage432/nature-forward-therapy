/**
 * Canvas editing shell geometry (NFT-STUDIO-009-H5.1).
 *
 * Pure constants + helpers shared by the workspace (CSS) and its tests, so the
 * spatial budget is defined in exactly one place. No React, no DOM.
 *
 * Spatial hierarchy: [section rail] [website canvas] [contextual inspector].
 * The canvas takes every pixel the rail and the inspector do not.
 */

/** Route-specific editing shell: this path renders without the admin chrome. */
export const HOMEPAGE_STUDIO_CANVAS_PATH = "/admin/studio/canvas";
export const HOMEPAGE_STUDIO_OVERVIEW_PATH = "/admin/studio";

/** True for the canvas route (and any sub-path), never for look-alikes. */
export function isHomepageStudioCanvasPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return (
    pathname === HOMEPAGE_STUDIO_CANVAS_PATH ||
    pathname.startsWith(`${HOMEPAGE_STUDIO_CANVAS_PATH}/`)
  );
}

/** Preview iframe document route (authenticated, rendered inside the canvas). */
export const HOMEPAGE_STUDIO_PREVIEW_FRAME_PATH = "/admin/studio/preview-frame";

/**
 * Where the editor Tech Desk button belongs on a given admin path (H5.2).
 *
 * Presentation only: authorization (who sees Tech Desk) stays in
 * `AdminSupportChatHost`. This decides placement for users who DO see it.
 *  - "hidden": the preview-frame document. It is a private render of the
 *    website, so admin chrome must never appear inside it.
 *  - "canvas-rail": the canvas editor. The floating pill would sit on the
 *    inspector, so it becomes a compact button in the (otherwise empty) lower
 *    part of the section rail on large screens.
 *  - "default": every other admin page keeps the existing bottom-right pill.
 */
export type SupportDeskPlacement = "default" | "canvas-rail" | "hidden";

export function supportDeskPlacementForPath(
  pathname: string | null | undefined,
): SupportDeskPlacement {
  if (!pathname) return "default";
  if (
    pathname === HOMEPAGE_STUDIO_PREVIEW_FRAME_PATH ||
    pathname.startsWith(`${HOMEPAGE_STUDIO_PREVIEW_FRAME_PATH}/`)
  ) {
    return "hidden";
  }
  if (isHomepageStudioCanvasPath(pathname)) return "canvas-rail";
  return "default";
}

/** Compact section rail: icon + short label. */
export const CANVAS_NAV_COLLAPSED_PX = 64;
/** Expanded section rail: icon + label + description. */
export const CANVAS_NAV_EXPANDED_PX = 208;

/** Inspector width = clamp(min, vw%, max). Scrolls independently. */
export const CANVAS_INSPECTOR_MIN_PX = 320;
export const CANVAS_INSPECTOR_MAX_PX = 416;
export const CANVAS_INSPECTOR_VW = 24;

/** Padding around the preview inside the canvas area (each side). */
export const CANVAS_VIEWPORT_PADDING_PX = 12;

/** CSS width for the inspector column (same numbers as the helper below). */
export const CANVAS_INSPECTOR_WIDTH_CSS = `clamp(${CANVAS_INSPECTOR_MIN_PX}px, ${CANVAS_INSPECTOR_VW}vw, ${CANVAS_INSPECTOR_MAX_PX}px)`;

export function canvasInspectorWidthPx(viewportWidthPx: number): number {
  const wanted = (viewportWidthPx * CANVAS_INSPECTOR_VW) / 100;
  return Math.min(
    CANVAS_INSPECTOR_MAX_PX,
    Math.max(CANVAS_INSPECTOR_MIN_PX, wanted),
  );
}

export type CanvasColumnBudget = {
  viewportWidthPx: number;
  navPx: number;
  inspectorPx: number;
  /** Width of the canvas column (before its own padding). */
  canvasColumnPx: number;
  /** Width available to the preview itself (after padding). */
  previewAvailablePx: number;
};

export function canvasColumnBudget(
  viewportWidthPx: number,
  navExpanded: boolean,
): CanvasColumnBudget {
  const navPx = navExpanded ? CANVAS_NAV_EXPANDED_PX : CANVAS_NAV_COLLAPSED_PX;
  const inspectorPx = canvasInspectorWidthPx(viewportWidthPx);
  const canvasColumnPx = Math.max(0, viewportWidthPx - navPx - inspectorPx);
  return {
    viewportWidthPx,
    navPx,
    inspectorPx,
    canvasColumnPx,
    previewAvailablePx: Math.max(0, canvasColumnPx - CANVAS_VIEWPORT_PADDING_PX * 2),
  };
}
