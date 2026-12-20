import { createHash } from "node:crypto";
import { z } from "zod";
import {
  validateExternalLinkConfiguration,
  type ValidatedExternalLinkDestination,
  type ValidatedExternalLinkPlacement,
} from "@/lib/external-links";
import {
  fingerprintHomepageStudioContent,
  normalizeHomepageStudioContentForFingerprint,
  serializeHomepageContentFingerprintPayload,
} from "@/lib/homepage-studio/fingerprint";
import {
  homepageStudioContentSchema,
  parseHomepageStudioDocument,
  type HomepageStudioContent,
  type HomepageStudioDocument,
  type HomepageStudioParseFailure,
} from "@/lib/homepage-studio/schema";
import {
  parseSiteDesign,
  siteDesignSchema,
  type SiteDesign,
} from "@/lib/site-design/schema";

/**
 * HomepageStudioDocument version 2 contract (NFT-STUDIO-009-H5.6-E).
 *
 * Pure parsing and fingerprinting only. This module does not load, save,
 * reset, or preview a draft, and it does not write link rows.
 *
 * Version 1 draft entry points still call `parseHomepageStudioDocument`.
 * The canvas, the version-aware loader, version 2 save, and the private
 * preview call the parsers below. The public site does not.
 *
 * Link rules are owned by `validateExternalLinkConfiguration`. This file
 * checks the document envelope and rejects unknown fields, then stores the
 * validator's normalized destinations and placements.
 */

export const HOMEPAGE_STUDIO_SCHEMA_VERSION_V2 = 2 as const;

export const HOMEPAGE_STUDIO_SUPPORTED_SCHEMA_VERSIONS = [1, 2] as const;

export type HomepageStudioSchemaVersion =
  (typeof HOMEPAGE_STUDIO_SUPPORTED_SCHEMA_VERSIONS)[number];

const destinationSchema = z
  .object({
    id: z.string(),
    url: z.string(),
    purpose: z.string().optional(),
    enabled: z.boolean(),
  })
  .strict();

const placementSchema = z
  .object({
    id: z.string(),
    linkId: z.string(),
    surface: z.string(),
    label: z.string(),
    sortOrder: z.number(),
    visible: z.boolean(),
    emphasis: z.string(),
  })
  .strict();

const linksSchema = z
  .object({
    destinations: z.array(destinationSchema),
    placements: z.array(placementSchema),
  })
  .strict();

const homepageStudioDocumentV2Schema = z
  .object({
    schemaVersion: z.literal(HOMEPAGE_STUDIO_SCHEMA_VERSION_V2),
    content: homepageStudioContentSchema,
    design: siteDesignSchema,
    links: linksSchema,
  })
  .strict();

export type HomepageStudioLinks = {
  destinations: ValidatedExternalLinkDestination[];
  placements: ValidatedExternalLinkPlacement[];
};

export type HomepageStudioDocumentV2 = {
  schemaVersion: typeof HOMEPAGE_STUDIO_SCHEMA_VERSION_V2;
  content: HomepageStudioContent;
  design: SiteDesign;
  links: HomepageStudioLinks;
};

export type HomepageStudioDocumentVersioned =
  | HomepageStudioDocument
  | HomepageStudioDocumentV2;

export type HomepageStudioVersionedParseResult =
  | { ok: true; document: HomepageStudioDocumentVersioned }
  | HomepageStudioParseFailure;

export type HomepageStudioSchemaVersionRead =
  | { ok: true; schemaVersion: HomepageStudioSchemaVersion }
  | { ok: false; reason: string };

function formatIssues(issues: z.ZodIssue[]): string[] {
  return issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join(".") : "(root)";
    return `${path}: ${issue.message}`;
  });
}

function describeVersion(value: unknown): string {
  if (typeof value === "string") {
    const shown = value.length > 40 ? `${value.slice(0, 40)}…` : value;
    return JSON.stringify(shown);
  }
  if (typeof value === "number" || typeof value === "boolean" || value == null) {
    return String(value);
  }
  return typeof value;
}

/** Read schemaVersion without parsing the rest of the document and without assuming a version. */
export function readHomepageStudioSchemaVersion(
  value: unknown,
): HomepageStudioSchemaVersionRead {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, reason: "HomepageStudioDocument must be an object." };
  }
  if (!Object.prototype.hasOwnProperty.call(value, "schemaVersion")) {
    return {
      ok: false,
      reason:
        "HomepageStudioDocument is missing schemaVersion. No version was assumed.",
    };
  }
  const schemaVersion = (value as { schemaVersion?: unknown }).schemaVersion;
  if (schemaVersion === 1 || schemaVersion === 2) {
    return { ok: true, schemaVersion };
  }
  return {
    ok: false,
    reason: `HomepageStudioDocument schemaVersion ${describeVersion(schemaVersion)} is not supported. Supported versions are 1 and 2. It was not converted.`,
  };
}

function duplicateIdsAcrossLinks(links: HomepageStudioLinks): string[] {
  const placementIds = new Set(links.placements.map((placement) => placement.id));
  const issues: string[] = [];
  for (const destination of links.destinations) {
    if (placementIds.has(destination.id)) {
      issues.push(
        `links: Identifier "${destination.id}" is used by both a destination and a placement. Each id in the document must be unique.`,
      );
    }
  }
  return issues;
}

/**
 * Validate a version 2 document. Does not accept version 1 and does not add links.
 * Successful output stores the link validator's trimmed URLs, trimmed labels,
 * defaulted purpose, and surface/sortOrder/id placement order.
 */
export function parseHomepageStudioDocumentV2(
  value: unknown,
): HomepageStudioVersionedParseResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {
      ok: false,
      reason: "HomepageStudioDocumentV2 must be an object.",
      issues: ["(root): Expected object"],
    };
  }

  const root = value as Record<string, unknown>;
  if (root.schemaVersion !== HOMEPAGE_STUDIO_SCHEMA_VERSION_V2) {
    return {
      ok: false,
      reason:
        "HomepageStudioDocumentV2 requires schemaVersion 2. It was not converted from another version.",
      issues: [`schemaVersion: ${describeVersion(root.schemaVersion)}`],
    };
  }

  const designParsed = parseSiteDesign(root.design);
  if (!designParsed.ok) {
    return {
      ok: false,
      reason: "HomepageStudioDocument design failed SiteDesign validation.",
      issues: designParsed.issues ?? [designParsed.reason],
    };
  }

  const parsed = homepageStudioDocumentV2Schema.safeParse({
    ...root,
    design: designParsed.design,
  });
  if (!parsed.success) {
    return {
      ok: false,
      reason: "HomepageStudioDocumentV2 failed schema validation.",
      issues: formatIssues(parsed.error.issues),
    };
  }

  const links = validateExternalLinkConfiguration(parsed.data.links);
  if (!links.ok) {
    return {
      ok: false,
      reason: "HomepageStudioDocumentV2 links failed validation.",
      issues: links.issues.map((issue) => `links.${issue.path}: ${issue.message}`),
    };
  }

  const normalizedLinks: HomepageStudioLinks = {
    destinations: links.destinations,
    placements: links.placements,
  };
  const duplicateIds = duplicateIdsAcrossLinks(normalizedLinks);
  if (duplicateIds.length > 0) {
    return {
      ok: false,
      reason: "HomepageStudioDocumentV2 links failed validation.",
      issues: duplicateIds,
    };
  }

  const document: HomepageStudioDocumentV2 = {
    schemaVersion: HOMEPAGE_STUDIO_SCHEMA_VERSION_V2,
    content: parsed.data.content,
    design: parsed.data.design,
    links: normalizedLinks,
  };
  return { ok: true, document };
}

/**
 * Parse by the document's own schemaVersion.
 * Version 1 stays on the existing parser. Version 2 stays on the version 2 parser.
 * Nothing is rewritten into the other version.
 */
export function parseHomepageStudioDocumentByVersion(
  value: unknown,
): HomepageStudioVersionedParseResult {
  const version = readHomepageStudioSchemaVersion(value);
  if (!version.ok) {
    return { ok: false, reason: version.reason };
  }
  if (version.schemaVersion === 1) {
    return parseHomepageStudioDocument(value);
  }
  return parseHomepageStudioDocumentV2(value);
}

export type HomepageStudioCompatibilityInspection = {
  schemaVersion: HomepageStudioSchemaVersion | null;
  valid: boolean;
  /** True only when the current version 1 draft parser accepts the value. */
  acceptedByCurrentV1DraftService: boolean;
  reason?: string;
  issues?: string[];
};

/** Report whether a value is valid version 1, valid version 2, or neither. Does not write. */
export function inspectHomepageStudioDocumentCompatibility(
  value: unknown,
): HomepageStudioCompatibilityInspection {
  const version = readHomepageStudioSchemaVersion(value);
  const parsed = parseHomepageStudioDocumentByVersion(value);
  const acceptedByCurrentV1DraftService = parseHomepageStudioDocument(value).ok;
  if (!parsed.ok) {
    return {
      schemaVersion: version.ok ? version.schemaVersion : null,
      valid: false,
      acceptedByCurrentV1DraftService,
      reason: parsed.reason,
      issues: parsed.issues,
    };
  }
  return {
    schemaVersion: parsed.document.schemaVersion,
    valid: true,
    acceptedByCurrentV1DraftService,
  };
}

function canonicalLinks(links: HomepageStudioLinks) {
  return {
    destinations: links.destinations.map((destination) => ({
      id: destination.id,
      url: destination.url,
      purpose: destination.purpose,
      enabled: destination.enabled,
    })),
    placements: links.placements.map((placement) => ({
      id: placement.id,
      linkId: placement.linkId,
      surface: placement.surface,
      label: placement.label,
      sortOrder: placement.sortOrder,
      visible: placement.visible,
      emphasis: placement.emphasis,
    })),
  };
}

/**
 * Version 1 returns the existing content fingerprint string, unchanged.
 * Version 2 hashes that same content canonicalization plus the link configuration.
 * Design is excluded, matching the version 1 fingerprint. This does not read or
 * write stored baseline fingerprints.
 */
export function serializeVersionedHomepageStudioFingerprintPayload(
  document: HomepageStudioDocumentVersioned,
): string {
  if (document.schemaVersion === 1) {
    return serializeHomepageContentFingerprintPayload(document.content);
  }
  return JSON.stringify({
    v: 2,
    content: normalizeHomepageStudioContentForFingerprint(document.content),
    links: canonicalLinks(document.links),
  });
}

export function fingerprintVersionedHomepageStudioDocument(
  document: HomepageStudioDocumentVersioned,
): string {
  if (document.schemaVersion === 1) {
    return fingerprintHomepageStudioContent(document.content);
  }
  return createHash("sha256")
    .update(serializeVersionedHomepageStudioFingerprintPayload(document), "utf8")
    .digest("hex");
}
