import type { HomepageStudioDocument } from "@/lib/homepage-studio/schema";
import { FALLBACK_CONTENT, type SiteContent } from "@/lib/types";

/**
 * Map a validated HomepageStudioDocument into the SiteContent shape expected by
 * HomePresentation. Synthetic ids are preview-only and must never be written
 * back to CMS tables.
 *
 * Preview differences vs live `/`:
 * - `site.siteTitle` / `site.siteDescription` are not in V1 → FALLBACK_CONTENT.site
 * - `profile.footerCredit` is not in V1 → FALLBACK_CONTENT.profile.footerCredit
 * - Announcement banner is not in the document → caller should pass `banner=null`
 *   unless a future tranche adds announcement draft support
 */
export function siteContentFromHomepageStudioDocument(
  document: HomepageStudioDocument,
): SiteContent {
  const { profile, specialties, focusTags, practice } = document.content;

  return {
    profile: {
      id: "homepage-studio-preview-profile",
      name: profile.name,
      credentials: profile.credentials,
      location: profile.location,
      phone: profile.phone,
      fax: profile.fax,
      publicEmail: profile.publicEmail,
      tagline: profile.tagline,
      bio: profile.bio,
      bioHighlight: profile.bioHighlight,
      headshotPath: profile.headshotPath,
      headwayUrl: profile.headwayUrl,
      psychologyTodayUrl: profile.psychologyTodayUrl,
      heroBackgroundUrl: profile.heroBackgroundUrl,
      aboutImageUrl: profile.aboutImageUrl,
      specialtiesImageUrl: profile.specialtiesImageUrl,
      contactImageUrl: profile.contactImageUrl,
      footerCredit: FALLBACK_CONTENT.profile.footerCredit,
    },
    specialties: specialties.map((item, index) => ({
      id: `homepage-studio-preview-specialty-${index}`,
      title: item.title,
      icon: item.icon,
      description: item.description,
      sortOrder: item.sortOrder,
    })),
    focusTags: focusTags.map((item, index) => ({
      id: `homepage-studio-preview-focus-${index}`,
      label: item.label,
      sortOrder: item.sortOrder,
    })),
    practice: {
      id: "homepage-studio-preview-practice",
      expertise: [...practice.expertise],
      paymentMethods: [...practice.paymentMethods],
      insurances: [...practice.insurances],
      therapyTypes: [...practice.therapyTypes],
      processSteps: practice.processSteps.map((step) => ({ ...step })),
    },
    site: {
      siteTitle: FALLBACK_CONTENT.site.siteTitle,
      siteDescription: FALLBACK_CONTENT.site.siteDescription,
    },
  };
}
