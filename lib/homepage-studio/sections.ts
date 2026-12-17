/**
 * Stable homepage section identifiers for Studio canvas selection.
 * Match public anchor ids in HomePresentation / section components.
 */

export const HOMEPAGE_STUDIO_SECTION_IDS = [
  "hero",
  "about",
  "specialties",
  "contact",
] as const;

export type HomepageStudioSectionId =
  (typeof HOMEPAGE_STUDIO_SECTION_IDS)[number];

/** Chrome regions that are selectable for future inspector work but not V1 content sections. */
export const HOMEPAGE_STUDIO_CHROME_IDS = ["navbar", "footer"] as const;

export type HomepageStudioChromeId = (typeof HOMEPAGE_STUDIO_CHROME_IDS)[number];

export function isHomepageStudioSectionId(
  value: unknown,
): value is HomepageStudioSectionId {
  return (
    typeof value === "string" &&
    (HOMEPAGE_STUDIO_SECTION_IDS as readonly string[]).includes(value)
  );
}

type SectionWalkNode = {
  id?: string;
  getAttribute?: (name: string) => string | null;
  parentElement?: SectionWalkNode | null;
};

/**
 * Walk from an event target up to a section with id in HOMEPAGE_STUDIO_SECTION_IDS.
 * Returns null for chrome/outside clicks.
 *
 * Uses duck-typed DOM nodes so unit tests can exercise the walk without jsdom.
 */
export function resolveHomepageStudioSectionId(
  target: EventTarget | null,
): HomepageStudioSectionId | null {
  if (target == null || typeof target !== "object") return null;

  let current: SectionWalkNode | null = target as SectionWalkNode;
  while (current) {
    const id = typeof current.id === "string" ? current.id : "";
    if (isHomepageStudioSectionId(id)) {
      return id;
    }
    const dataSection =
      typeof current.getAttribute === "function"
        ? current.getAttribute("data-homepage-studio-section")
        : null;
    if (isHomepageStudioSectionId(dataSection)) {
      return dataSection;
    }
    current = current.parentElement ?? null;
  }
  return null;
}
