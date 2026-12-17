import {
  HOMEPAGE_STUDIO_SCHEMA_VERSION,
  parseHomepageStudioDocument,
  type HomepageStudioDocument,
} from "@/lib/homepage-studio/schema";
import { cloneCanonicalSiteDesign } from "@/lib/site-design/defaults";
import { FALLBACK_CONTENT } from "@/lib/types";

/** Test-only fixtures (no database, no network). */
export function sampleHomepageStudioDocument(): HomepageStudioDocument {
  const raw = {
    schemaVersion: HOMEPAGE_STUDIO_SCHEMA_VERSION,
    content: {
      profile: {
        name: FALLBACK_CONTENT.profile.name,
        credentials: FALLBACK_CONTENT.profile.credentials,
        location: FALLBACK_CONTENT.profile.location,
        phone: FALLBACK_CONTENT.profile.phone,
        fax: FALLBACK_CONTENT.profile.fax,
        publicEmail: FALLBACK_CONTENT.profile.publicEmail,
        tagline: FALLBACK_CONTENT.profile.tagline,
        bio: FALLBACK_CONTENT.profile.bio,
        bioHighlight: FALLBACK_CONTENT.profile.bioHighlight,
        headshotPath: FALLBACK_CONTENT.profile.headshotPath,
        headwayUrl: FALLBACK_CONTENT.profile.headwayUrl,
        psychologyTodayUrl: FALLBACK_CONTENT.profile.psychologyTodayUrl,
        heroBackgroundUrl: FALLBACK_CONTENT.profile.heroBackgroundUrl,
        aboutImageUrl: FALLBACK_CONTENT.profile.aboutImageUrl,
        specialtiesImageUrl: FALLBACK_CONTENT.profile.specialtiesImageUrl,
        contactImageUrl: FALLBACK_CONTENT.profile.contactImageUrl,
      },
      specialties: FALLBACK_CONTENT.specialties.map(
        ({ title, icon, description, sortOrder }) => ({
          title,
          icon,
          description,
          sortOrder,
        }),
      ),
      focusTags: FALLBACK_CONTENT.focusTags.map(({ label, sortOrder }) => ({
        label,
        sortOrder,
      })),
      practice: {
        expertise: [...FALLBACK_CONTENT.practice.expertise],
        therapyTypes: [...FALLBACK_CONTENT.practice.therapyTypes],
        processSteps: FALLBACK_CONTENT.practice.processSteps.map((step) => ({
          ...step,
        })),
        paymentMethods: [...FALLBACK_CONTENT.practice.paymentMethods],
        insurances: [...FALLBACK_CONTENT.practice.insurances],
      },
    },
    design: cloneCanonicalSiteDesign(),
  };
  const parsed = parseHomepageStudioDocument(raw);
  if (!parsed.ok) {
    throw new Error(`Invalid test fixture: ${parsed.issues?.join("; ")}`);
  }
  return parsed.document;
}
