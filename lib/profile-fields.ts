import { z } from "zod";
import {
  configuredHeadwayUrl,
  normalizeOptionalHeadwayUrl,
  optionalHeadwayUrlSchema,
} from "@/lib/headway-url";
import {
  locationSchema,
  optionalFaxSchema,
  optionalPhoneSchema,
  optionalPublicEmailSchema,
} from "@/lib/profile-contact";

/**
 * Shared practitioner field validators.
 *
 * Ownership: canonical validation for Practice Profile mutations and
 * Homepage Studio document content. Callers must reuse these schemas —
 * do not fork divergent max lengths or contact rules.
 *
 * Optional Headway rules live in `lib/headway-url.ts` (the deployed
 * production module). This file composes that schema into the profile
 * and HomepageStudioDocument V1 contracts. Absence stays "".
 */
export {
  configuredHeadwayUrl,
  normalizeOptionalHeadwayUrl,
  optionalHeadwayUrlSchema,
};

/** Fields persisted by `updateProfile` today (parity contract). */
export const practitionerProfileUpdateSchema = z.object({
  name: z.string().min(1).max(120),
  credentials: z.string().min(1).max(80),
  tagline: z.string().min(1).max(500),
  bio: z.string().min(1).max(5000),
  location: locationSchema,
  phone: optionalPhoneSchema,
  fax: optionalFaxSchema,
  publicEmail: optionalPublicEmailSchema,
  headwayUrl: optionalHeadwayUrlSchema,
  psychologyTodayUrl: z.string().url(),
});

export type PractitionerProfileUpdate = z.infer<
  typeof practitionerProfileUpdateSchema
>;

/**
 * Additional homepage content fields stored on PractitionerProfile but not
 * currently editable via `updateProfile`. Bounds align with text fields above;
 * image values may be relative paths or absolute URLs (not z.string().url()).
 */
export const practitionerHomepageExtraSchema = z.object({
  bioHighlight: z.string().min(1).max(5000),
  headshotPath: z.string().min(1).max(2048),
  heroBackgroundUrl: z.string().min(1).max(2048),
  aboutImageUrl: z.string().min(1).max(2048),
  specialtiesImageUrl: z.string().min(1).max(2048),
  contactImageUrl: z.string().min(1).max(2048),
});

/** Full supported profile slice for HomepageStudioDocument.content.profile. */
export const homepageStudioProfileSchema = practitionerProfileUpdateSchema
  .merge(practitionerHomepageExtraSchema)
  .strict();

export type HomepageStudioProfile = z.infer<typeof homepageStudioProfileSchema>;
