import { LEGACY_LINK_ID_PREFIX } from "@/lib/legacy-link-projection";
import {
  EXTERNAL_LINK_ID_MAX,
  EXTERNAL_LINK_SORT_MAX,
  EXTERNAL_LINK_VISIBLE_CAPS,
  type ValidatedExternalLinkPlacement,
} from "@/lib/external-links";
import {
  parseHomepageStudioDocumentV2,
  type HomepageStudioDocumentV2,
} from "@/lib/homepage-studio/document-version";

/**
 * Buttons on a version 2 draft (H5.6-L, H5.6-P, H5.6-Q).
 *
 * Hero and Contact are edited in those sections. Article buttons are one
 * shared set for every article page, edited in Buttons. Destinations are not
 * created or changed here. Nothing is written to the database here.
 */

export type PlacementSurface = "hero" | "contact" | "article";

export const NEW_PLACEMENT_EMPHASIS = "secondary" as const;

export const ADD_BUTTON_NEEDS_ADDRESS =
  "Add a web address in Buttons before adding a button here.";

export const PLACEMENT_OFF_ADDRESS =
  "This web address is Off. Turn it On in Buttons before showing a button, or add the button as Hidden. The address was not changed.";

export type PlacementEdit =
  | { kind: "label"; placementId: string; label: string }
  | { kind: "visible"; placementId: string; visible: boolean }
  | { kind: "emphasis"; placementId: string; emphasis: "primary" | "secondary" }
  | { kind: "move"; placementId: string; direction: "up" | "down" }
  | {
      kind: "add";
      surface: PlacementSurface;
      linkId: string;
      label: string;
      visible: boolean;
      id?: string;
    }
  | { kind: "remove"; placementId: string };

export type PreparedPlacementEdit =
  | { ok: true; document: HomepageStudioDocumentV2 }
  | { ok: false; message: string };

const ID_PATTERN = /^[A-Za-z0-9_-]+$/;

function isPlacementSurface(surface: string): surface is PlacementSurface {
  return surface === "hero" || surface === "contact" || surface === "article";
}

const SURFACE_NAME: Record<PlacementSurface, string> = {
  hero: "Hero",
  contact: "Contact",
  article: "Article pages",
};

export const ARTICLE_BUTTONS_HEADING = "Buttons shown on article pages";

export const ARTICLE_BUTTONS_NOTE =
  "These buttons are stored once for every article page. They are not chosen for one article. Article preview shows them. The homepage preview does not show them. The live website does not change until a later publishing step.";

export const ARTICLE_BUTTON_NEEDS_ADDRESS =
  "Add a web address above before adding a button here.";

export function removePlacementMessage(surface: PlacementSurface): string {
  if (surface === "article") {
    return "Remove this button from article pages? Only this article button is removed from the private draft. The web address stays. Hero, Contact, and other article buttons stay. The live website does not change. Nothing is saved until you choose Save Draft.";
  }
  const name = SURFACE_NAME[surface];
  return `Remove this button from ${name}? The web address stays. Other buttons that use it stay. The live website does not change. Nothing is saved until you choose Save Draft.`;
}

export function visibleLimitMessage(surface: PlacementSurface): string {
  const cap = EXTERNAL_LINK_VISIBLE_CAPS[surface];
  if (surface === "article") {
    return `Article pages already have ${cap} shown buttons. Nothing was hidden or removed. You can add this button as Hidden.`;
  }
  return `${SURFACE_NAME[surface]} already has ${cap} shown buttons. Nothing was hidden or removed. You can add this button as Hidden.`;
}

export function visiblePlacementCount(
  document: HomepageStudioDocumentV2,
  surface: PlacementSurface,
): number {
  return document.links.placements.filter((placement) => {
    if (placement.surface !== surface || !placement.visible) return false;
    const destination = document.links.destinations.find((item) => item.id === placement.linkId);
    return Boolean(destination?.enabled);
  }).length;
}

export function shownPlacementAllowed(
  document: HomepageStudioDocumentV2,
  surface: PlacementSurface,
  linkId: string,
): { ok: true } | { ok: false; message: string } {
  const destination = document.links.destinations.find((item) => item.id === linkId);
  if (!destination) {
    return { ok: false, message: "Choose a web address that is already on this draft." };
  }
  if (!destination.enabled) return { ok: false, message: PLACEMENT_OFF_ADDRESS };
  if (visiblePlacementCount(document, surface) >= EXTERNAL_LINK_VISIBLE_CAPS[surface]) {
    return { ok: false, message: visibleLimitMessage(surface) };
  }
  return { ok: true };
}

export function orderedSurfacePlacements(
  document: HomepageStudioDocumentV2,
  surface: PlacementSurface,
): ValidatedExternalLinkPlacement[] {
  return document.links.placements
    .filter((placement) => placement.surface === surface)
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
}

function replacePlacement(
  document: HomepageStudioDocumentV2,
  placementId: string,
  update: (placement: ValidatedExternalLinkPlacement) => ValidatedExternalLinkPlacement,
): HomepageStudioDocumentV2 | null {
  const current = document.links.placements.find((placement) => placement.id === placementId);
  if (!current || !isPlacementSurface(current.surface)) return null;
  return {
    ...document,
    links: {
      destinations: document.links.destinations,
      placements: document.links.placements.map((placement) =>
        placement.id === placementId ? update(placement) : placement,
      ),
    },
  };
}

function movePlacement(
  document: HomepageStudioDocumentV2,
  placementId: string,
  direction: "up" | "down",
): HomepageStudioDocumentV2 | null {
  const current = document.links.placements.find((placement) => placement.id === placementId);
  if (!current || !isPlacementSurface(current.surface)) return null;
  const ordered = orderedSurfacePlacements(document, current.surface);
  const index = ordered.findIndex((placement) => placement.id === placementId);
  const neighborIndex = direction === "up" ? index - 1 : index + 1;
  const neighbor = ordered[neighborIndex];
  if (!neighbor) return null;

  const currentIndex = document.links.placements.findIndex((placement) => placement.id === current.id);
  const neighborArrayIndex = document.links.placements.findIndex(
    (placement) => placement.id === neighbor.id,
  );
  const next = document.links.placements.slice();
  next[currentIndex] = { ...neighbor, sortOrder: current.sortOrder };
  next[neighborArrayIndex] = { ...current, sortOrder: neighbor.sortOrder };
  return {
    ...document,
    links: {
      destinations: document.links.destinations,
      placements: next,
    },
  };
}

function takenIds(document: HomepageStudioDocumentV2): Set<string> {
  return new Set([
    ...document.links.destinations.map((destination) => destination.id),
    ...document.links.placements.map((placement) => placement.id),
  ]);
}

function mintPlacementId(taken: ReadonlySet<string>): string | null {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj?.getRandomValues) return null;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const bytes = new Uint8Array(12);
    cryptoObj.getRandomValues(bytes);
    const id = `place_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
    if (id.startsWith(LEGACY_LINK_ID_PREFIX) || taken.has(id)) continue;
    if (!ID_PATTERN.test(id) || id.length > EXTERNAL_LINK_ID_MAX) continue;
    return id;
  }
  return null;
}

function acceptPlacementId(id: string, taken: ReadonlySet<string>): string | null {
  if (
    id.startsWith(LEGACY_LINK_ID_PREFIX) ||
    !ID_PATTERN.test(id) ||
    id.length > EXTERNAL_LINK_ID_MAX ||
    taken.has(id)
  ) {
    return null;
  }
  return id;
}

function operatorIssue(issue: string): string {
  const message = issue.replace(/^links\.[^:]+:\s*/, "");
  return message
    .replace(/^hero\b/, "Hero")
    .replace(/^contact\b/, "Contact")
    .replace(/^article\b/, "Articles");
}

function validatedPlacement(
  next: HomepageStudioDocumentV2,
  placementId: string,
): PreparedPlacementEdit {
  const parsed = parseHomepageStudioDocumentV2(next);
  if (!parsed.ok || parsed.document.schemaVersion !== 2) {
    const issue = parsed.ok ? "schemaVersion: Expected 2" : (parsed.issues?.[0] ?? parsed.reason);
    return { ok: false, message: operatorIssue(issue) };
  }
  const normalized = parsed.document.links.placements.find((placement) => placement.id === placementId);
  if (!normalized) return { ok: false, message: "That button could not be saved on this draft." };
  return {
    ok: true,
    document: {
      ...next,
      links: {
        destinations: next.links.destinations,
        placements: next.links.placements.map((placement) =>
          placement.id === placementId ? { ...placement, label: normalized.label } : placement,
        ),
      },
    },
  };
}

function addPlacement(
  document: HomepageStudioDocumentV2,
  edit: Extract<PlacementEdit, { kind: "add" }>,
): PreparedPlacementEdit {
  if (!isPlacementSurface(edit.surface)) {
    return { ok: false, message: "Choose Hero, Contact, or article pages for this button." };
  }
  if (typeof edit.visible !== "boolean") {
    return { ok: false, message: "Choose whether this button is shown." };
  }
  const destination = document.links.destinations.find((item) => item.id === edit.linkId);
  if (!destination) {
    return { ok: false, message: "Choose a web address that is already on this draft." };
  }
  if (edit.visible) {
    const allowed = shownPlacementAllowed(document, edit.surface, edit.linkId);
    if (!allowed.ok) return allowed;
  }
  const id =
    edit.id === undefined
      ? mintPlacementId(takenIds(document))
      : acceptPlacementId(edit.id, takenIds(document));
  if (!id) return { ok: false, message: "That button could not be added." };
  const onSurface = orderedSurfacePlacements(document, edit.surface);
  const sortOrder = onSurface.reduce((max, placement) => Math.max(max, placement.sortOrder), -1) + 1;
  if (sortOrder > EXTERNAL_LINK_SORT_MAX) {
    return { ok: false, message: "This section cannot take another button." };
  }
  const next: HomepageStudioDocumentV2 = {
    ...document,
    links: {
      destinations: document.links.destinations,
      placements: [
        ...document.links.placements,
        {
          id,
          linkId: destination.id,
          surface: edit.surface,
          label: edit.label,
          visible: edit.visible,
          sortOrder,
          emphasis: NEW_PLACEMENT_EMPHASIS,
        },
      ],
    },
  };
  return validatedPlacement(next, id);
}

function removePlacement(
  document: HomepageStudioDocumentV2,
  placementId: string,
): PreparedPlacementEdit {
  const current = document.links.placements.find((placement) => placement.id === placementId);
  if (!current || !isPlacementSurface(current.surface)) {
    return { ok: false, message: "That button is not on Hero, Contact, or article pages." };
  }
  const remaining = document.links.placements.filter((placement) => placement.id !== current.id);
  const ordered = remaining
    .filter((placement) => placement.surface === current.surface)
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  const orderById = new Map(ordered.map((placement, index) => [placement.id, index]));
  const next: HomepageStudioDocumentV2 = {
    ...document,
    links: {
      destinations: document.links.destinations,
      placements: remaining.map((placement) =>
        placement.surface === current.surface
          ? { ...placement, sortOrder: orderById.get(placement.id) ?? placement.sortOrder }
          : placement,
      ),
    },
  };
  const parsed = parseHomepageStudioDocumentV2(next);
  if (!parsed.ok) {
    const issue = parsed.issues?.[0] ?? parsed.reason;
    return { ok: false, message: operatorIssue(issue) };
  }
  return { ok: true, document: next };
}

export function preparePlacementEdit(
  document: HomepageStudioDocumentV2,
  edit: PlacementEdit,
): PreparedPlacementEdit {
  if (edit.kind === "add") return addPlacement(document, edit);
  if (edit.kind === "remove") return removePlacement(document, edit.placementId);
  const next = applyExistingPlacementEdit(document, edit);
  if (!next) return { ok: false, message: "That button change could not be applied." };
  return { ok: true, document: next };
}

/** Returns null when the edit does not apply. The caller keeps the current document. */
export function applyPlacementEdit(
  document: HomepageStudioDocumentV2,
  edit: PlacementEdit,
): HomepageStudioDocumentV2 | null {
  if (edit.kind === "add" || edit.kind === "remove") {
    const prepared = preparePlacementEdit(document, edit);
    return prepared.ok ? prepared.document : null;
  }
  return applyExistingPlacementEdit(document, edit);
}

function applyExistingPlacementEdit(
  document: HomepageStudioDocumentV2,
  edit: Exclude<PlacementEdit, { kind: "add" } | { kind: "remove" }>,
): HomepageStudioDocumentV2 | null {
  switch (edit.kind) {
    case "label":
      if (typeof edit.label !== "string") return null;
      return replacePlacement(document, edit.placementId, (placement) => ({
        ...placement,
        label: edit.label,
      }));
    case "visible":
      if (typeof edit.visible !== "boolean") return null;
      return replacePlacement(document, edit.placementId, (placement) => ({
        ...placement,
        visible: edit.visible,
      }));
    case "emphasis":
      if (edit.emphasis !== "primary" && edit.emphasis !== "secondary") return null;
      return replacePlacement(document, edit.placementId, (placement) => ({
        ...placement,
        emphasis: edit.emphasis,
      }));
    case "move":
      return movePlacement(document, edit.placementId, edit.direction);
    default:
      return null;
  }
}

export function placementFieldIssues(issues: readonly string[], index: number): string[] {
  const prefix = `links.placements.${index}`;
  return issues.filter(
    (issue) => issue.startsWith(`${prefix}:`) || issue.startsWith(`${prefix}.`),
  );
}

export function surfacePlacementIssues(
  issues: readonly string[],
  surface: PlacementSurface,
): string[] {
  const prefix = `links.placements.${surface}`;
  return issues.filter((issue) => issue.startsWith(`${prefix}:`) || issue.startsWith(`${prefix}.`));
}
