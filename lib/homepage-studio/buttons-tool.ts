import type { HomepageStudioDocumentV2 } from "@/lib/homepage-studio/document-version";
import type { ExternalLinkSurface } from "@/lib/external-links";

/**
 * Read-only description of the web addresses on a version 2 draft (H5.6-N).
 *
 * The canvas working document is the only source. This module does not write,
 * does not read profile columns, and does not invent a provider from a URL.
 */

export const BUTTONS_TOOL_TITLE = "Buttons & web addresses";

export const BUTTONS_TOOL_INTRO =
  "These web addresses belong to this private draft. Hero and Contact button text stays on those sections. Article page buttons are edited here. Article preview shows those buttons. The homepage preview does not show article buttons. Nothing here changes the live website.";

export const BUTTONS_NEED_DRAFT =
  "Create a private draft before viewing web addresses.";

export const BUTTONS_ENABLE_FIRST =
  "Enable custom buttons before viewing web addresses. That copies your current booking links into this private draft.";

export const BUTTONS_NEEDS_ATTENTION =
  "Fix the fields that need attention before web addresses can be listed. Nothing was changed.";

export const BUTTONS_UNAVAILABLE =
  "Web addresses cannot be listed until private draft storage is available.";

export const BUTTONS_BLOCKED =
  "Web addresses cannot be listed for this draft.";

export const BUTTONS_EMPTY = "This private draft has no web addresses yet.";

export type ButtonsToolGate =
  | { kind: "ready" }
  | { kind: "explain"; message: string };

const SURFACE_ORDER = ["hero", "contact", "article"] as const;

const SURFACE_NAME: Record<(typeof SURFACE_ORDER)[number], string> = {
  hero: "Hero",
  contact: "Contact",
  article: "Articles",
};

export type DescribedPlacement = {
  surface: ExternalLinkSurface;
  surfaceName: string;
  label: string;
  visible: boolean;
};

export type DescribedDestination = {
  id: string;
  url: string;
  enabled: boolean;
  stateLabel: "On" | "Off";
  usage: string;
  referenceCount: number;
  placements: DescribedPlacement[];
};

export function gateButtonsTool(input: {
  storageKind:
    | "persisted"
    | "not-initialized"
    | "unavailable"
    | "invalid-draft"
    | "unsupported-version"
    | "unreadable"
    | "unauthorized";
  schemaVersion: 1 | 2 | null;
  valid: boolean;
}): ButtonsToolGate {
  switch (input.storageKind) {
    case "not-initialized":
      return { kind: "explain", message: BUTTONS_NEED_DRAFT };
    case "unavailable":
      return { kind: "explain", message: BUTTONS_UNAVAILABLE };
    case "invalid-draft":
    case "unsupported-version":
    case "unreadable":
    case "unauthorized":
      return { kind: "explain", message: BUTTONS_BLOCKED };
    case "persisted":
      break;
    default:
      return { kind: "explain", message: BUTTONS_BLOCKED };
  }
  if (input.schemaVersion === 1) {
    return { kind: "explain", message: BUTTONS_ENABLE_FIRST };
  }
  if (input.schemaVersion !== 2 || !input.valid) {
    return { kind: "explain", message: BUTTONS_NEEDS_ATTENTION };
  }
  return { kind: "ready" };
}

export function usagePhrase(surfaces: readonly ExternalLinkSurface[]): string {
  const names = SURFACE_ORDER.filter((surface) => surfaces.includes(surface)).map(
    (surface) => SURFACE_NAME[surface],
  );
  if (names.length === 0) return "Not used by any buttons";
  if (names.length === 1) return `Used in ${names[0]}`;
  if (names.length === 2) return `Used in ${names[0]} and ${names[1]}`;
  return `Used in ${names[0]}, ${names[1]}, and ${names[2]}`;
}

/** Every stored placement counts, including hidden ones and a destination that is off. */
export function describeDestinations(
  document: HomepageStudioDocumentV2,
): DescribedDestination[] {
  return document.links.destinations.map((destination) => {
    const placements = document.links.placements
      .filter((placement) => placement.linkId === destination.id)
      .map((placement) => ({
        surface: placement.surface,
        surfaceName: SURFACE_NAME[placement.surface],
        label: placement.label,
        visible: placement.visible,
      }));
    return {
      id: destination.id,
      url: destination.url,
      enabled: destination.enabled,
      stateLabel: destination.enabled ? "On" : "Off",
      usage: usagePhrase(placements.map((placement) => placement.surface)),
      referenceCount: placements.length,
      placements,
    };
  });
}
