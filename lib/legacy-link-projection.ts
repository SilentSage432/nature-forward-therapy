/**
 * Read-only projection of today's public provider buttons into the H5.6
 * external-link shape (NFT-STUDIO-009-H5.6-C).
 *
 * Pure: no database, no network, no clocks, no random ids.
 * This module does not render. Public pages use it only for generation 0.
 * HomepageStudioDocument V1 is not modified.
 *
 * Identifiers use the `legacy-` namespace. They name the profile field and
 * the surface, not the URL, so editing a URL keeps the same ids.
 * Future editors must not mint ids with this prefix.
 *
 * Purpose is `resource` for every projected destination. Provider identity
 * is not inferred from the hostname.
 */

import { configuredHeadwayUrl } from "@/lib/headway-url";
import {
  ExternalLinkValidationError,
  normalizeExternalLinkUrl,
  validateExternalLinkConfiguration,
  type ExternalLinkDestinationInput,
  type ExternalLinkPlacementInput,
  type ValidatedExternalLinkDestination,
  type ValidatedExternalLinkPlacement,
} from "@/lib/external-links";

export const LEGACY_LINK_ID_PREFIX = "legacy-";

export const LEGACY_HEADWAY_DESTINATION_ID = "legacy-headway";
export const LEGACY_PSYCHOLOGY_TODAY_DESTINATION_ID = "legacy-psychology-today";

export const LEGACY_PLACEMENT_IDS = {
  headwayHero: "legacy-headway-hero",
  headwayContact: "legacy-headway-contact",
  headwayArticle: "legacy-headway-article",
  psychologyTodayHero: "legacy-psychology-today-hero",
  psychologyTodayContact: "legacy-psychology-today-contact",
} as const;

/** Visible copy taken from the public components. Not derived from hosts. */
export const LEGACY_PUBLIC_LINK_LABELS = {
  heroHeadway: "Book via Headway",
  heroPsychologyToday: "View Psychology Today Profile",
  contactPsychologyToday: "Psychology Today",
  contactHeadway: "Headway",
  articleHeadway: "Book a Consultation on Headway",
} as const;

export type LegacyPublicLinkInput = {
  headwayUrl?: string | null;
  psychologyTodayUrl?: string | null;
};

export type LegacyHeadwayProjectionState = "projected" | "absent" | "invalid";

export type LegacyLinkProjectionFailureCode =
  | "PSYCHOLOGY_TODAY_REQUIRED"
  | "PSYCHOLOGY_TODAY_INVALID"
  | "PROJECTION_REJECTED";

export type LegacyLinkProjectionResult =
  | {
      ok: true;
      destinations: ValidatedExternalLinkDestination[];
      placements: ValidatedExternalLinkPlacement[];
      headway: LegacyHeadwayProjectionState;
    }
  | {
      ok: false;
      code: LegacyLinkProjectionFailureCode;
      message: string;
    };

function headwayState(raw: string | null | undefined): {
  state: LegacyHeadwayProjectionState;
  url: string | null;
} {
  const trimmed = raw == null ? "" : String(raw).trim();
  if (!trimmed) return { state: "absent", url: null };
  const url = configuredHeadwayUrl(raw);
  if (!url) return { state: "invalid", url: null };
  return { state: "projected", url };
}

function psychologyTodayUrl(
  raw: string | null | undefined,
): { ok: true; url: string } | LegacyLinkProjectionResult {
  const trimmed = raw == null ? "" : String(raw).trim();
  if (!trimmed) {
    return {
      ok: false,
      code: "PSYCHOLOGY_TODAY_REQUIRED",
      message:
        "Psychology Today is required on the public profile. The projection will not omit that button or substitute a URL. Nothing was written.",
    };
  }
  try {
    return { ok: true, url: normalizeExternalLinkUrl(raw) };
  } catch (error) {
    const detail =
      error instanceof ExternalLinkValidationError
        ? error.message
        : "Psychology Today must be an absolute http or https URL.";
    return {
      ok: false,
      code: "PSYCHOLOGY_TODAY_INVALID",
      message: `${detail} The stored Psychology Today value was not replaced or omitted. Nothing was written.`,
    };
  }
}

/**
 * Project the two profile URL columns into destinations and placements that
 * match the buttons Hero, Contact, and ArticleHeadwayCta render today.
 */
export function projectLegacyPublicLinks(
  input: LegacyPublicLinkInput,
): LegacyLinkProjectionResult {
  const psychologyToday = psychologyTodayUrl(input.psychologyTodayUrl);
  if (!("url" in psychologyToday)) return psychologyToday;

  const headway = headwayState(input.headwayUrl);
  const destinations: ExternalLinkDestinationInput[] = [];
  const placements: ExternalLinkPlacementInput[] = [];

  if (headway.url) {
    destinations.push({
      id: LEGACY_HEADWAY_DESTINATION_ID,
      url: headway.url,
      purpose: "resource",
      enabled: true,
    });
    placements.push(
      {
        id: LEGACY_PLACEMENT_IDS.headwayHero,
        linkId: LEGACY_HEADWAY_DESTINATION_ID,
        surface: "hero",
        label: LEGACY_PUBLIC_LINK_LABELS.heroHeadway,
        sortOrder: 0,
        visible: true,
        emphasis: "primary",
      },
      {
        id: LEGACY_PLACEMENT_IDS.headwayContact,
        linkId: LEGACY_HEADWAY_DESTINATION_ID,
        surface: "contact",
        label: LEGACY_PUBLIC_LINK_LABELS.contactHeadway,
        sortOrder: 1,
        visible: true,
        emphasis: "primary",
      },
      {
        id: LEGACY_PLACEMENT_IDS.headwayArticle,
        linkId: LEGACY_HEADWAY_DESTINATION_ID,
        surface: "article",
        label: LEGACY_PUBLIC_LINK_LABELS.articleHeadway,
        sortOrder: 0,
        visible: true,
        emphasis: "primary",
      },
    );
  }

  destinations.push({
    id: LEGACY_PSYCHOLOGY_TODAY_DESTINATION_ID,
    url: psychologyToday.url,
    purpose: "resource",
    enabled: true,
  });
  placements.push(
    {
      id: LEGACY_PLACEMENT_IDS.psychologyTodayHero,
      linkId: LEGACY_PSYCHOLOGY_TODAY_DESTINATION_ID,
      surface: "hero",
      label: LEGACY_PUBLIC_LINK_LABELS.heroPsychologyToday,
      sortOrder: headway.url ? 1 : 0,
      visible: true,
      emphasis: "secondary",
    },
    {
      id: LEGACY_PLACEMENT_IDS.psychologyTodayContact,
      linkId: LEGACY_PSYCHOLOGY_TODAY_DESTINATION_ID,
      surface: "contact",
      label: LEGACY_PUBLIC_LINK_LABELS.contactPsychologyToday,
      sortOrder: 0,
      visible: true,
      emphasis: "secondary",
    },
  );

  const validated = validateExternalLinkConfiguration({ destinations, placements });
  if (!validated.ok) {
    return {
      ok: false,
      code: "PROJECTION_REJECTED",
      message: validated.issues.map((item) => item.message).join(" "),
    };
  }

  return {
    ok: true,
    destinations: validated.destinations,
    placements: validated.placements,
    headway: headway.state,
  };
}
