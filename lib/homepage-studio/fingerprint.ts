import { createHash } from "node:crypto";
import type { SiteContent } from "@/lib/types";
import {
  homepageStudioContentSchema,
  type HomepageStudioContent,
} from "@/lib/homepage-studio/schema";

/**
 * Canonical content fingerprint contract (HOMEPAGE_CONTENT_FINGERPRINT_VERSION).
 *
 * PURPOSE
 * - Detect meaningful canonical homepage content changes for diagnostics/UI.
 * - Must NOT replace HomepageCanonicalEpoch for transactional concurrency.
 *
 * INCLUDED
 * - Supported HomepageStudioContent fields only (profile, specialties, focusTags, practice).
 *
 * EXCLUDED
 * - Database ids / cuid values
 * - createdAt / updatedAt
 * - SiteDesign / appearance
 * - Articles, bookshelf, announcements, SiteConfig, footerCredit
 *
 * NORMALIZATION
 * 1. Run content through homepageStudioContentSchema (Zod transforms for contacts).
 * 2. specialties: sort by sortOrder ASC, then title ASC (localeCompare).
 * 3. focusTags: sort by sortOrder ASC, then label ASC.
 * 4. expertise / therapyTypes / processSteps / paymentMethods / insurances:
 *    **preserve validated array order** (display sequence is meaningful on the public site).
 * 5. Strings are whatever Zod validation produced (contact optional nulls already normalized).
 *
 * NOTE: paymentMethods/insurances are string[] in the document (no separate sortOrder).
 * Their array order is the canonical CMS order. Do not alphabetical-sort them — that would
 * erase meaningful ordering differences.
 *
 * VERSIONING
 * - Bump HOMEPAGE_CONTENT_FINGERPRINT_VERSION when normalization rules change.
 * - Stored baseline fingerprints from prior versions must not be compared across bumps
 *   without recompute; epoch remains the concurrency authority.
 */

export const HOMEPAGE_CONTENT_FINGERPRINT_VERSION = 1 as const;

export type CanonicalHomepageProjectionInput = {
  profile: Omit<SiteContent["profile"], "id" | "footerCredit"> & {
    id?: string;
    footerCredit?: string;
  };
  specialties: Array<
    SiteContent["specialties"][number] | Omit<SiteContent["specialties"][number], "id">
  >;
  focusTags: Array<
    SiteContent["focusTags"][number] | Omit<SiteContent["focusTags"][number], "id">
  >;
  practice: {
    id?: string;
    expertise: string[];
    paymentMethods: string[];
    insurances: string[];
    therapyTypes: string[];
    processSteps: Array<{ title: string; description: string }>;
  };
};

function compareNumberThenString(
  aOrder: number,
  bOrder: number,
  aKey: string,
  bKey: string,
): number {
  if (aOrder !== bOrder) return aOrder - bOrder;
  return aKey.localeCompare(bKey);
}

/**
 * Project supported canonical CMS-shaped content into HomepageStudioContent,
 * stripping ids/timestamps and applying schema validation/normalization.
 */
export function projectHomepageStudioContent(
  input: CanonicalHomepageProjectionInput,
): HomepageStudioContent {
  const candidate = {
    profile: {
      name: input.profile.name,
      credentials: input.profile.credentials,
      location: input.profile.location,
      phone: input.profile.phone,
      fax: input.profile.fax,
      publicEmail: input.profile.publicEmail,
      tagline: input.profile.tagline,
      bio: input.profile.bio,
      bioHighlight: input.profile.bioHighlight,
      headshotPath: input.profile.headshotPath,
      headwayUrl: input.profile.headwayUrl,
      psychologyTodayUrl: input.profile.psychologyTodayUrl,
      heroBackgroundUrl: input.profile.heroBackgroundUrl,
      aboutImageUrl: input.profile.aboutImageUrl,
      specialtiesImageUrl: input.profile.specialtiesImageUrl,
      contactImageUrl: input.profile.contactImageUrl,
    },
    specialties: input.specialties.map((item) => ({
      title: item.title,
      icon: item.icon,
      description: item.description,
      sortOrder: item.sortOrder,
    })),
    focusTags: input.focusTags.map((item) => ({
      label: item.label,
      sortOrder: item.sortOrder,
    })),
    practice: {
      expertise: [...input.practice.expertise],
      therapyTypes: [...input.practice.therapyTypes],
      processSteps: input.practice.processSteps.map((step) => ({
        title: step.title,
        description: step.description,
      })),
      paymentMethods: [...input.practice.paymentMethods],
      insurances: [...input.practice.insurances],
    },
  };

  return homepageStudioContentSchema.parse(candidate);
}

/** Apply deterministic ordering rules for fingerprinting without dropping data. */
export function normalizeHomepageStudioContentForFingerprint(
  content: HomepageStudioContent,
): HomepageStudioContent {
  return {
    profile: { ...content.profile },
    specialties: [...content.specialties].sort((a, b) =>
      compareNumberThenString(a.sortOrder, b.sortOrder, a.title, b.title),
    ),
    focusTags: [...content.focusTags].sort((a, b) =>
      compareNumberThenString(a.sortOrder, b.sortOrder, a.label, b.label),
    ),
    practice: {
      expertise: [...content.practice.expertise],
      therapyTypes: [...content.practice.therapyTypes],
      processSteps: content.practice.processSteps.map((step) => ({ ...step })),
      paymentMethods: [...content.practice.paymentMethods],
      insurances: [...content.practice.insurances],
    },
  };
}

export function serializeHomepageContentFingerprintPayload(
  content: HomepageStudioContent,
): string {
  const normalized = normalizeHomepageStudioContentForFingerprint(content);
  return JSON.stringify({
    v: HOMEPAGE_CONTENT_FINGERPRINT_VERSION,
    content: normalized,
  });
}

/** Stable SHA-256 hex digest (64 chars) of normalized supported content. */
export function fingerprintHomepageStudioContent(
  content: HomepageStudioContent,
): string {
  const payload = serializeHomepageContentFingerprintPayload(content);
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

export function fingerprintCanonicalHomepageProjection(
  input: CanonicalHomepageProjectionInput,
): string {
  return fingerprintHomepageStudioContent(projectHomepageStudioContent(input));
}

export function projectFromSiteContent(
  content: SiteContent,
): HomepageStudioContent {
  return projectHomepageStudioContent({
    profile: content.profile,
    specialties: content.specialties,
    focusTags: content.focusTags,
    practice: content.practice,
  });
}
