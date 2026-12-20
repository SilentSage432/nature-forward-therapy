/**
 * Pure buttons-only publication planner (NFT-STUDIO-009-H6-B).
 *
 * Turns one Studio version 2 draft into the link snapshot a later writer
 * could store. This module does not authorize, lock, write, audit, read
 * the clock, or advance a publication generation.
 *
 * Link and envelope validation stay in `parseHomepageStudioDocumentV2`.
 * The planner does not add a second set of URL, label, cap, or surface rules.
 *
 * The published snapshot is only destinations that a placement references,
 * plus every placement, including hidden placements and disabled destinations.
 * An empty snapshot is a successful plan. It does not mean the public site
 * should fall back to profile booking columns. That choice belongs to the
 * future generation counter, which this plan does not carry.
 *
 * Replacement order matches `ExternalLinkPlacement.linkId` ON DELETE RESTRICT:
 * remove placements before destinations, and insert destinations before
 * placements. The planner does not delete anything.
 */

import { EXTERNAL_LINK_SURFACES } from "@/lib/external-links";
import type {
  ExternalLinkSurface,
  ValidatedExternalLinkDestination,
  ValidatedExternalLinkPlacement,
} from "@/lib/external-links";
import {
  HOMEPAGE_STUDIO_SCHEMA_VERSION_V2,
  parseHomepageStudioDocumentV2,
} from "@/lib/homepage-studio/document-version";

/** Placements go first so a destination is never removed while a row still points at it. */
export const BUTTONS_PUBLICATION_DELETE_ORDER = Object.freeze([
  "placements",
  "destinations",
] as const);

/** Destinations go first so a placement is never inserted without its destination. */
export const BUTTONS_PUBLICATION_INSERT_ORDER = Object.freeze([
  "destinations",
  "placements",
] as const);

export type ButtonsPublicationDestination = ValidatedExternalLinkDestination;
export type ButtonsPublicationPlacement = ValidatedExternalLinkPlacement;

export type ButtonsPublicationSurfacePlan = {
  surface: ExternalLinkSurface;
  placements: ButtonsPublicationPlacement[];
  /** Visible placements whose destination is enabled. Hidden and disabled rows stay in `placements`. */
  visiblePlacementCount: number;
  /**
   * True when this surface would show no button. The surface can still contain
   * hidden placements or placements of a disabled destination.
   */
  intentionallyEmpty: boolean;
};

export type ButtonsPublicationPlan = {
  schemaVersion: typeof HOMEPAGE_STUDIO_SCHEMA_VERSION_V2;
  /** Referenced destinations, sorted by id. Unreferenced destinations are listed separately and are not inserted. */
  destinations: ButtonsPublicationDestination[];
  /** Validator order: surface, then sortOrder, then id. */
  placements: ButtonsPublicationPlacement[];
  surfaces: [
    ButtonsPublicationSurfacePlan,
    ButtonsPublicationSurfacePlan,
    ButtonsPublicationSurfacePlan,
  ];
  /** Destination ids that have no placement, sorted by id. */
  omittedUnreferencedDestinationIds: string[];
  replacement: {
    deleteOrder: typeof BUTTONS_PUBLICATION_DELETE_ORDER;
    insertOrder: typeof BUTTONS_PUBLICATION_INSERT_ORDER;
  };
};

export type ButtonsPublicationPlanResult =
  | { ok: true; plan: ButtonsPublicationPlan }
  | { ok: false; reason: string; issues: string[] };

function detachDraft(draft: unknown): { ok: true; value: unknown } | { ok: false; reason: string } {
  if (typeof draft !== "object" || draft === null) return { ok: true, value: draft };
  try {
    return { ok: true, value: structuredClone(draft) };
  } catch {
    return {
      ok: false,
      reason: "HomepageStudioDocumentV2 must be a plain data object. Nothing was planned.",
    };
  }
}

function copyDestination(
  destination: ValidatedExternalLinkDestination,
): ButtonsPublicationDestination {
  return {
    id: destination.id,
    url: destination.url,
    purpose: destination.purpose,
    enabled: destination.enabled,
  };
}

function copyPlacement(
  placement: ValidatedExternalLinkPlacement,
): ButtonsPublicationPlacement {
  return {
    id: placement.id,
    linkId: placement.linkId,
    surface: placement.surface,
    label: placement.label,
    sortOrder: placement.sortOrder,
    visible: placement.visible,
    emphasis: placement.emphasis,
  };
}

/**
 * Plan a buttons-only publication from a version 2 draft.
 * The same plain input always produces the same plan. The input is not modified.
 */
export function planButtonsPublication(draft: unknown): ButtonsPublicationPlanResult {
  const detached = detachDraft(draft);
  if (!detached.ok) {
    return { ok: false, reason: detached.reason, issues: [detached.reason] };
  }

  const parsed = parseHomepageStudioDocumentV2(detached.value);
  if (!parsed.ok || parsed.document.schemaVersion !== HOMEPAGE_STUDIO_SCHEMA_VERSION_V2) {
    const reason = parsed.ok
      ? "Buttons publication accepts only a version 2 document. Nothing was planned."
      : parsed.reason;
    return {
      ok: false,
      reason,
      issues: parsed.ok ? [reason] : (parsed.issues ?? [parsed.reason]),
    };
  }

  const placements = parsed.document.links.placements.map(copyPlacement);
  const referenced = new Set(placements.map((placement) => placement.linkId));
  const omittedUnreferencedDestinationIds = parsed.document.links.destinations
    .filter((destination) => !referenced.has(destination.id))
    .map((destination) => destination.id)
    .sort((left, right) => left.localeCompare(right));
  const destinations = parsed.document.links.destinations
    .filter((destination) => referenced.has(destination.id))
    .map(copyDestination)
    .sort((left, right) => left.id.localeCompare(right.id));
  const enabledById = new Map(
    destinations.map((destination) => [destination.id, destination.enabled]),
  );

  function surfacePlan(surface: ExternalLinkSurface): ButtonsPublicationSurfacePlan {
    const surfacePlacements = placements.filter((placement) => placement.surface === surface);
    const visiblePlacementCount = surfacePlacements.filter(
      (placement) => placement.visible && enabledById.get(placement.linkId) === true,
    ).length;
    return {
      surface,
      placements: surfacePlacements,
      visiblePlacementCount,
      intentionallyEmpty: visiblePlacementCount === 0,
    };
  }

  const surfacePlans = EXTERNAL_LINK_SURFACES.map(surfacePlan);
  const [hero, contact, article] = surfacePlans;
  if (!hero || !contact || !article || surfacePlans.length !== EXTERNAL_LINK_SURFACES.length) {
    return {
      ok: false,
      reason: "Studio button surfaces changed. Nothing was planned.",
      issues: ["links.placements.surface: The publication plan no longer matches the supported surfaces."],
    };
  }

  return {
    ok: true,
    plan: {
      schemaVersion: HOMEPAGE_STUDIO_SCHEMA_VERSION_V2,
      destinations,
      placements,
      surfaces: [hero, contact, article],
      omittedUnreferencedDestinationIds,
      replacement: {
        deleteOrder: BUTTONS_PUBLICATION_DELETE_ORDER,
        insertOrder: BUTTONS_PUBLICATION_INSERT_ORDER,
      },
    },
  };
}
