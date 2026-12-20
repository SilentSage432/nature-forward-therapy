import { isHomepageStudioPrivatePreviewEnabled } from "@/lib/homepage-studio/flags";

/**
 * Fail-closed gate for mounting Homepage Studio private preview surfaces.
 * H4 ships unmounted components; future routes must call this before render.
 *
 * Does not call H3 ensure/load. Preview visit must never initialize workspace.
 */
export type HomepageStudioPrivatePreviewMountReadiness =
  | { ok: true }
  | {
      ok: false;
      code: "PRIVATE_PREVIEW_FLAG_DISABLED";
      message: string;
    };

export function assertHomepageStudioPrivatePreviewMountReady(): HomepageStudioPrivatePreviewMountReadiness {
  if (!isHomepageStudioPrivatePreviewEnabled()) {
    return {
      ok: false,
      code: "PRIVATE_PREVIEW_FLAG_DISABLED",
      message:
        "HOMEPAGE_STUDIO_PRIVATE_PREVIEW is not enabled. Private Homepage Studio preview remains inactive.",
    };
  }
  return { ok: true };
}

/**
 * Modules that must never import Homepage Studio private preview helpers.
 * Used by isolation tests — not a runtime router.
 */
export const HOMEPAGE_STUDIO_PREVIEW_PUBLIC_ISOLATION_GLOBS = [
  "app/page.tsx",
  "app/articles/**/*",
  "app/bookshelf/**/*",
  "app/login/**/*",
  "components/Hero.tsx",
  "components/About.tsx",
  "components/Specialties.tsx",
  "components/Contact.tsx",
  "components/Footer.tsx",
  "components/Navbar.tsx",
] as const;

/** Symbols that must not appear in public rendering authority modules. */
export const HOMEPAGE_STUDIO_PREVIEW_FORBIDDEN_PUBLIC_IMPORTS = [
  "HomepageStudioPreviewRenderer",
  "HomepageStudioPreviewV2Document",
  "HomepageStudioPreviewFrameClient",
  "HomepageStudioPreviewPane",
  "resolveHomepageStudioPreviewDocument",
  "createHomepageStudioPreviewSetDocumentMessage",
  "ensureHomepageStudioWorkspace",
  "loadHomepageStudioWorkspace",
  "saveHomepageStudioDraft",
] as const;

/** H4 preview libs must not call CMS / SiteDesign writers. */
export const HOMEPAGE_STUDIO_PREVIEW_FORBIDDEN_MUTATION_IMPORTS = [
  "runHomepageCmsMutation",
  "publishSiteDesign",
  "saveSiteDesignDraft",
  "updateProfile",
  "ensureHomepageStudioWorkspace",
  "saveHomepageStudioDraft",
  "resetHomepageStudioDraftFromLive",
] as const;
