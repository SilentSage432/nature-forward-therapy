/**
 * Provider-independent external links (NFT-STUDIO-009-H5.6-B).
 *
 * This module decides whether a destination and its placements are valid.
 * It does not write the database, fetch URLs, or classify hosts.
 *
 * Ownership:
 * - `lib/headway-url.ts` still owns optional Headway on PractitionerProfile.
 * - Public Hero, Contact, and the essay CTA render buttons from the
 *   generation-aware read. `PublicBookingLinks` still drops an address
 *   `readExternalLinkUrl` rejects.
 * - HomepageStudioDocument V1 is unchanged. Do not add `links` to V1.
 * - A version 2 document may carry these rows. Its fingerprint lives in
 *   `lib/homepage-studio/document-version.ts` and does not change
 *   HOMEPAGE_CONTENT_FINGERPRINT_VERSION.
 *
 * Visibility (both approved rules):
 * - `enabled` on the destination hides every placement without deleting them.
 * - `visible` on the placement hides that button only.
 * - A placement counts toward a surface cap only when the destination is
 *   enabled AND the placement is visible. Hidden ones are kept and reported,
 *   never truncated.
 */

export const EXTERNAL_LINK_URL_MAX = 2048;
export const EXTERNAL_LINK_LABEL_MAX = 80;
export const EXTERNAL_LINK_ID_MAX = 64;
export const EXTERNAL_LINK_SORT_MAX = 10_000;

export const EXTERNAL_LINK_PURPOSES = [
  "booking",
  "portal",
  "profile",
  "resource",
] as const;

export const EXTERNAL_LINK_SURFACES = ["hero", "contact", "article"] as const;

export const EXTERNAL_LINK_EMPHASES = ["primary", "secondary"] as const;

export const EXTERNAL_LINK_VISIBLE_CAPS = {
  hero: 3,
  contact: 4,
  article: 2,
} as const;

export type ExternalLinkPurpose = (typeof EXTERNAL_LINK_PURPOSES)[number];
export type ExternalLinkSurface = (typeof EXTERNAL_LINK_SURFACES)[number];
export type ExternalLinkEmphasis = (typeof EXTERNAL_LINK_EMPHASES)[number];

export type ExternalLinkIssueCode =
  | "INVALID_ID"
  | "DUPLICATE_ID"
  | "INVALID_URL"
  | "INVALID_PURPOSE"
  | "INVALID_FLAG"
  | "INVALID_SURFACE"
  | "INVALID_LABEL"
  | "INVALID_EMPHASIS"
  | "INVALID_ORDER"
  | "DUPLICATE_ORDER"
  | "DUPLICATE_PLACEMENT"
  | "MISSING_DESTINATION"
  | "VISIBLE_CAP"
  | "DUPLICATE_PRIMARY";

export type ExternalLinkIssue = {
  code: ExternalLinkIssueCode;
  path: string;
  message: string;
};

export type ExternalLinkDestinationInput = {
  id: string;
  url: string;
  /** Omitted means `resource`. An unknown value is rejected, not coerced. */
  purpose?: string;
  enabled: boolean;
};

export type ExternalLinkPlacementInput = {
  id: string;
  linkId: string;
  surface: string;
  label: string;
  sortOrder: number;
  visible: boolean;
  emphasis: string;
};

export type ValidatedExternalLinkDestination = {
  id: string;
  url: string;
  purpose: ExternalLinkPurpose;
  enabled: boolean;
};

export type ValidatedExternalLinkPlacement = {
  id: string;
  linkId: string;
  surface: ExternalLinkSurface;
  label: string;
  sortOrder: number;
  visible: boolean;
  emphasis: ExternalLinkEmphasis;
};

export type ExternalLinkConfigurationResult =
  | {
      ok: true;
      destinations: ValidatedExternalLinkDestination[];
      placements: ValidatedExternalLinkPlacement[];
    }
  | { ok: false; issues: ExternalLinkIssue[] };

const ID_PATTERN = /^[A-Za-z0-9_-]+$/;

function isPurpose(value: string): value is ExternalLinkPurpose {
  return (EXTERNAL_LINK_PURPOSES as readonly string[]).includes(value);
}

function isSurface(value: string): value is ExternalLinkSurface {
  return (EXTERNAL_LINK_SURFACES as readonly string[]).includes(value);
}

function isEmphasis(value: string): value is ExternalLinkEmphasis {
  return (EXTERNAL_LINK_EMPHASES as readonly string[]).includes(value);
}

function issue(
  code: ExternalLinkIssueCode,
  path: string,
  message: string,
): ExternalLinkIssue {
  return { code, path, message };
}

/**
 * Trim only. The stored URL is the trimmed input, not `URL.href`, so query
 * strings, fragments, host case, and trailing slashes are not rewritten.
 * Rejects empty values, non-http(s) schemes, missing hosts, userinfo, and
 * anything longer than 2048 characters. Does not fetch.
 */
export function normalizeExternalLinkUrl(raw: unknown): string {
  if (typeof raw !== "string") {
    throw new ExternalLinkValidationError(
      "INVALID_URL",
      "Destination must be an absolute http or https URL.",
    );
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new ExternalLinkValidationError(
      "INVALID_URL",
      "Destination is empty. Enter an absolute http or https URL.",
    );
  }
  if (trimmed.length > EXTERNAL_LINK_URL_MAX) {
    throw new ExternalLinkValidationError(
      "INVALID_URL",
      `Destination is ${trimmed.length} characters. The maximum is ${EXTERNAL_LINK_URL_MAX}.`,
    );
  }
  if (/\s/.test(trimmed)) {
    throw new ExternalLinkValidationError(
      "INVALID_URL",
      "Destination cannot contain spaces.",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ExternalLinkValidationError(
      "INVALID_URL",
      "Destination must be an absolute http or https URL.",
    );
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ExternalLinkValidationError(
      "INVALID_URL",
      "Destination must use http or https.",
    );
  }
  if (!parsed.hostname) {
    throw new ExternalLinkValidationError(
      "INVALID_URL",
      "Destination is missing a host.",
    );
  }
  if (parsed.username || parsed.password) {
    throw new ExternalLinkValidationError(
      "INVALID_URL",
      "Destination cannot include a username or password.",
    );
  }
  return trimmed;
}

export class ExternalLinkValidationError extends Error {
  readonly code: ExternalLinkIssueCode;

  constructor(code: ExternalLinkIssueCode, message: string) {
    super(message);
    this.name = "ExternalLinkValidationError";
    this.code = code;
  }
}

/**
 * Public read of a stored address. Returns the string
 * `normalizeExternalLinkUrl` accepts, or null. Does not throw, write,
 * fetch, or log a rejected value.
 */
export function readExternalLinkUrl(raw: unknown): string | null {
  try {
    return normalizeExternalLinkUrl(raw);
  } catch (error) {
    if (error instanceof ExternalLinkValidationError) return null;
    return null;
  }
}

function stableId(raw: string, path: string, issues: ExternalLinkIssue[]) {
  if (
    typeof raw !== "string" ||
    !raw ||
    raw.length > EXTERNAL_LINK_ID_MAX ||
    !ID_PATTERN.test(raw)
  ) {
    issues.push(
      issue(
        "INVALID_ID",
        path,
        "Identifier must be 1–64 characters and use only letters, numbers, hyphens, and underscores.",
      ),
    );
    return false;
  }
  return true;
}

function normalizeLabel(raw: string, path: string, issues: ExternalLinkIssue[]) {
  if (typeof raw !== "string") {
    issues.push(issue("INVALID_LABEL", path, "Button label must be plain text."));
    return null;
  }
  const label = raw.trim();
  if (!label) {
    issues.push(
      issue("INVALID_LABEL", path, "Button label is empty. Type the words the button should show."),
    );
    return null;
  }
  if (label.length > EXTERNAL_LINK_LABEL_MAX) {
    issues.push(
      issue(
        "INVALID_LABEL",
        path,
        `Button label is ${label.length} characters. The maximum is ${EXTERNAL_LINK_LABEL_MAX}.`,
      ),
    );
    return null;
  }
  if (/[<>]/.test(label) || /[\u0000-\u001F\u007F]/.test(label)) {
    issues.push(
      issue(
        "INVALID_LABEL",
        path,
        "Button labels are plain text. HTML and control characters are not allowed.",
      ),
    );
    return null;
  }
  return label;
}

/**
 * Validate a whole set. On failure every problem is listed and nothing is
 * dropped. On success, destinations keep input order and placements are
 * ordered by surface, then sortOrder, then id.
 */
export function validateExternalLinkConfiguration(input: {
  destinations: readonly ExternalLinkDestinationInput[];
  placements: readonly ExternalLinkPlacementInput[];
}): ExternalLinkConfigurationResult {
  const issues: ExternalLinkIssue[] = [];
  const destinations: ValidatedExternalLinkDestination[] = [];
  const seenDestinationIds = new Set<string>();

  input.destinations.forEach((destination, index) => {
    const path = `destinations.${index}`;
    const idOk = stableId(destination.id, `${path}.id`, issues);
    if (idOk && seenDestinationIds.has(destination.id)) {
      issues.push(
        issue(
          "DUPLICATE_ID",
          `${path}.id`,
          `Destination id "${destination.id}" is already used. Each destination needs its own id.`,
        ),
      );
    }
    if (idOk) seenDestinationIds.add(destination.id);

    let url = "";
    try {
      url = normalizeExternalLinkUrl(destination.url);
    } catch (error) {
      const message =
        error instanceof ExternalLinkValidationError
          ? error.message
          : "Destination must be an absolute http or https URL.";
      issues.push(issue("INVALID_URL", `${path}.url`, message));
    }

    const purpose = destination.purpose ?? "resource";
    if (!isPurpose(purpose)) {
      issues.push(
        issue(
          "INVALID_PURPOSE",
          `${path}.purpose`,
          `Purpose "${purpose}" is not supported. Use booking, portal, profile, or resource.`,
        ),
      );
    }

    if (typeof destination.enabled !== "boolean") {
      issues.push(
        issue("INVALID_FLAG", `${path}.enabled`, "Enabled must be true or false."),
      );
    }

    if (idOk && url && isPurpose(purpose) && typeof destination.enabled === "boolean") {
      destinations.push({
        id: destination.id,
        url,
        purpose,
        enabled: destination.enabled,
      });
    }
  });

  const destinationById = new Map(destinations.map((destination) => [destination.id, destination]));
  const placements: ValidatedExternalLinkPlacement[] = [];
  const seenPlacementIds = new Set<string>();
  const seenOrders = new Set<string>();
  const seenPlacementKeys = new Set<string>();
  const primaryCount = new Map<ExternalLinkSurface, number>();
  const visibleCount = new Map<ExternalLinkSurface, number>();

  input.placements.forEach((placement, index) => {
    const path = `placements.${index}`;
    const idOk = stableId(placement.id, `${path}.id`, issues);
    if (idOk && seenPlacementIds.has(placement.id)) {
      issues.push(
        issue(
          "DUPLICATE_ID",
          `${path}.id`,
          `Placement id "${placement.id}" is already used. Each placement needs its own id.`,
        ),
      );
    }
    if (idOk) seenPlacementIds.add(placement.id);

    if (!seenDestinationIds.has(placement.linkId)) {
      issues.push(
        issue(
          "MISSING_DESTINATION",
          `${path}.linkId`,
          `Placement points at destination "${placement.linkId}", which is not in this set. It was not discarded.`,
        ),
      );
    }

    if (!isSurface(placement.surface)) {
      issues.push(
        issue(
          "INVALID_SURFACE",
          `${path}.surface`,
          `Surface "${placement.surface}" is not supported. Supported surfaces are hero, contact, and article. The placement was not discarded.`,
        ),
      );
    }

    const label = normalizeLabel(placement.label, `${path}.label`, issues);

    if (
      typeof placement.sortOrder !== "number" ||
      !Number.isInteger(placement.sortOrder) ||
      placement.sortOrder < 0 ||
      placement.sortOrder > EXTERNAL_LINK_SORT_MAX
    ) {
      issues.push(
        issue(
          "INVALID_ORDER",
          `${path}.sortOrder`,
          `Display order must be a whole number from 0 to ${EXTERNAL_LINK_SORT_MAX}.`,
        ),
      );
    } else if (isSurface(placement.surface)) {
      const orderKey = `${placement.surface}:${placement.sortOrder}`;
      if (seenOrders.has(orderKey)) {
        issues.push(
          issue(
            "DUPLICATE_ORDER",
            `${path}.sortOrder`,
            `Two placements on ${placement.surface} use display order ${placement.sortOrder}. Each placement on a surface needs its own order.`,
          ),
        );
      }
      seenOrders.add(orderKey);
    }

    if (typeof placement.visible !== "boolean") {
      issues.push(
        issue("INVALID_FLAG", `${path}.visible`, "Visibility must be true or false."),
      );
    }

    if (!isEmphasis(placement.emphasis)) {
      issues.push(
        issue(
          "INVALID_EMPHASIS",
          `${path}.emphasis`,
          `Emphasis "${placement.emphasis}" is not supported. Use primary or secondary.`,
        ),
      );
    }

    if (
      idOk &&
      isSurface(placement.surface) &&
      label &&
      Number.isInteger(placement.sortOrder) &&
      isEmphasis(placement.emphasis) &&
      typeof placement.visible === "boolean" &&
      destinationById.has(placement.linkId)
    ) {
      const key = `${placement.linkId}:${placement.surface}:${label}`;
      if (seenPlacementKeys.has(key)) {
        issues.push(
          issue(
            "DUPLICATE_PLACEMENT",
            path,
            `Destination "${placement.linkId}" already has the label "${label}" on ${placement.surface}.`,
          ),
        );
      }
      seenPlacementKeys.add(key);

      if (placement.emphasis === "primary") {
        primaryCount.set(placement.surface, (primaryCount.get(placement.surface) ?? 0) + 1);
      }

      const destination = destinationById.get(placement.linkId);
      if (placement.visible && destination?.enabled) {
        visibleCount.set(placement.surface, (visibleCount.get(placement.surface) ?? 0) + 1);
      }

      placements.push({
        id: placement.id,
        linkId: placement.linkId,
        surface: placement.surface,
        label,
        sortOrder: placement.sortOrder,
        visible: placement.visible,
        emphasis: placement.emphasis,
      });
    }
  });

  for (const surface of EXTERNAL_LINK_SURFACES) {
    const visible = visibleCount.get(surface) ?? 0;
    const cap = EXTERNAL_LINK_VISIBLE_CAPS[surface];
    if (visible > cap) {
      issues.push(
        issue(
          "VISIBLE_CAP",
          `placements.${surface}`,
          `${surface} has ${visible} visible buttons. The maximum is ${cap}. Nothing was removed or shortened.`,
        ),
      );
    }
    const primaries = primaryCount.get(surface) ?? 0;
    if (primaries > 1) {
      issues.push(
        issue(
          "DUPLICATE_PRIMARY",
          `placements.${surface}`,
          `${surface} has ${primaries} primary buttons. At most one primary is allowed on a surface, including hidden placements.`,
        ),
      );
    }
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  const surfaceOrder = new Map(EXTERNAL_LINK_SURFACES.map((surface, index) => [surface, index]));
  placements.sort((a, b) => {
    const surfaceDelta = (surfaceOrder.get(a.surface) ?? 0) - (surfaceOrder.get(b.surface) ?? 0);
    if (surfaceDelta !== 0) return surfaceDelta;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.id.localeCompare(b.id);
  });

  return { ok: true, destinations, placements };
}
