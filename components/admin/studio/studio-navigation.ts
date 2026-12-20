/**
 * Website Studio section list (NFT-STUDIO-009-H7-F).
 *
 * Presentation only. Homepage and Theme stay separate documents:
 * HomepageStudioState and SiteDesignState. This module does not read
 * environment variables. The server decides whether Homepage is included
 * and passes that decision in.
 */

import { HOMEPAGE_STUDIO_CANVAS_PATH } from "@/lib/homepage-studio/canvas-layout";

export const STUDIO_OVERVIEW_PATH = "/admin/studio";
export const STUDIO_THEME_PATH = "/admin/studio/design";
export const STUDIO_MEDIA_PATH = "/admin/studio/media";
export const STUDIO_HISTORY_PATH = "/admin/studio/history";

export const STUDIO_NAV_ITEM_IDS = [
  "overview",
  "homepage",
  "theme",
  "media",
  "history",
] as const;

export type StudioNavItemId = (typeof STUDIO_NAV_ITEM_IDS)[number];

export type StudioNavItem = {
  id: StudioNavItemId;
  href: string;
  label: string;
};

export type StudioHomepageEntryCopy = {
  title: "Homepage";
  summary: string;
  detail: string;
  href: typeof HOMEPAGE_STUDIO_CANVAS_PATH;
};

const HOMEPAGE_ENTRY: StudioHomepageEntryCopy = {
  title: "Homepage",
  summary: "Visual homepage editing.",
  detail: "Private draft. Saving does not change the live site.",
  href: HOMEPAGE_STUDIO_CANVAS_PATH,
};

export function studioNavigationItems(
  homepageNavEnabled: boolean,
): StudioNavItem[] {
  const items: StudioNavItem[] = [
    { id: "overview", href: STUDIO_OVERVIEW_PATH, label: "Overview" },
  ];
  if (homepageNavEnabled) {
    items.push({
      id: "homepage",
      href: HOMEPAGE_STUDIO_CANVAS_PATH,
      label: "Homepage",
    });
  }
  items.push(
    { id: "theme", href: STUDIO_THEME_PATH, label: "Theme" },
    { id: "media", href: STUDIO_MEDIA_PATH, label: "Media" },
    { id: "history", href: STUDIO_HISTORY_PATH, label: "History" },
  );
  return items;
}

export function studioHomepageEntry(
  homepageNavEnabled: boolean,
): StudioHomepageEntryCopy | null {
  return homepageNavEnabled ? HOMEPAGE_ENTRY : null;
}
