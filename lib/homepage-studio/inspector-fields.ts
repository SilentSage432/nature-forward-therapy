import type { HomepageStudioSectionId } from "@/lib/homepage-studio/sections";

/**
 * Contextual inspector field map for the canvas Design workspace (H5).
 *
 * EVERY editable field maps to a canonical HomepageStudioDocument V1 path.
 * Nothing here may reference section order, visibility, layout, hero focal
 * point, or media slots: SiteDesign persists those reserved dimensions but the
 * shared renderer ignores them, so exposing them would promise behavior the
 * document cannot deliver.
 *
 * Tabs:
 * - content: text Nicole authors for the section
 * - appearance: section images (paths) + site-wide palette/typography
 * - settings: outbound links, curated option lists, and read-only facts
 */

export type InspectorTabId = "content" | "appearance" | "settings";

export const INSPECTOR_TAB_IDS = ["content", "appearance", "settings"] as const;

export const INSPECTOR_TAB_LABELS: Record<InspectorTabId, string> = {
  content: "Content",
  appearance: "Appearance",
  settings: "Settings",
};

export type InspectorItemField = {
  key: string;
  label: string;
  kind: "text" | "textarea" | "icon";
  maxLength?: number;
};

export type InspectorFieldKind =
  | "text"
  | "textarea"
  | "url"
  | "image-path"
  | "string-list"
  | "object-list"
  | "allowlist";

export type InspectorField = {
  id: string;
  sectionId: HomepageStudioSectionId;
  tab: InspectorTabId;
  kind: InspectorFieldKind;
  label: string;
  help?: string;
  /** Canonical HomepageStudioDocument path (list fields use the list root). */
  path: string;
  maxLength?: number;
  maxItems?: number;
  itemFields?: readonly InspectorItemField[];
  /** Curated option source for allowlist fields. */
  allowlist?: "payment" | "insurance";
  /** Blank value used when appending to an object-list. */
  newItem?: Record<string, string | number>;
};

const SPECIALTY_ITEM_FIELDS: readonly InspectorItemField[] = [
  { key: "title", label: "Title", kind: "text", maxLength: 160 },
  { key: "icon", label: "Icon", kind: "icon", maxLength: 64 },
  { key: "description", label: "Description", kind: "textarea", maxLength: 2000 },
];

const FOCUS_TAG_ITEM_FIELDS: readonly InspectorItemField[] = [
  { key: "label", label: "Label", kind: "text", maxLength: 120 },
];

const PROCESS_STEP_ITEM_FIELDS: readonly InspectorItemField[] = [
  { key: "title", label: "Step title", kind: "text", maxLength: 160 },
  { key: "description", label: "Step description", kind: "textarea", maxLength: 2000 },
];

export const INSPECTOR_FIELDS: readonly InspectorField[] = [
  // ── Hero ───────────────────────────────────────────────────────────────
  { id: "hero.name", sectionId: "hero", tab: "content", kind: "text", label: "Name", path: "content.profile.name", maxLength: 120 },
  { id: "hero.credentials", sectionId: "hero", tab: "content", kind: "text", label: "Credentials", path: "content.profile.credentials", maxLength: 80 },
  { id: "hero.tagline", sectionId: "hero", tab: "content", kind: "textarea", label: "Tagline", path: "content.profile.tagline", maxLength: 500 },
  { id: "hero.location", sectionId: "hero", tab: "content", kind: "text", label: "Location", path: "content.profile.location" },
  { id: "hero.background", sectionId: "hero", tab: "appearance", kind: "image-path", label: "Background image", help: "Path or URL. Replaces the hero background in this private preview only.", path: "content.profile.heroBackgroundUrl", maxLength: 2048 },
  { id: "hero.headshot", sectionId: "hero", tab: "appearance", kind: "image-path", label: "Headshot image", path: "content.profile.headshotPath", maxLength: 2048 },
  { id: "hero.headway", sectionId: "hero", tab: "settings", kind: "url", label: "Headway link", help: "Optional. Leave blank to hide the Headway button in this preview.", path: "content.profile.headwayUrl" },
  { id: "hero.psychologyToday", sectionId: "hero", tab: "settings", kind: "url", label: "Psychology Today link", path: "content.profile.psychologyTodayUrl" },

  // ── About ──────────────────────────────────────────────────────────────
  { id: "about.bio", sectionId: "about", tab: "content", kind: "textarea", label: "Biography", path: "content.profile.bio", maxLength: 5000 },
  { id: "about.bioHighlight", sectionId: "about", tab: "content", kind: "textarea", label: "Highlighted statement", path: "content.profile.bioHighlight", maxLength: 5000 },
  { id: "about.image", sectionId: "about", tab: "appearance", kind: "image-path", label: "About image", path: "content.profile.aboutImageUrl", maxLength: 2048 },

  // ── Specialties ────────────────────────────────────────────────────────
  { id: "specialties.items", sectionId: "specialties", tab: "content", kind: "object-list", label: "Specialties", path: "content.specialties", maxItems: 50, itemFields: SPECIALTY_ITEM_FIELDS, newItem: { title: "New specialty", icon: "🌿", description: "Describe this specialty.", sortOrder: 0 } },
  { id: "specialties.focusTags", sectionId: "specialties", tab: "content", kind: "object-list", label: "Key focus areas", path: "content.focusTags", maxItems: 50, itemFields: FOCUS_TAG_ITEM_FIELDS, newItem: { label: "New focus area", sortOrder: 0 } },
  { id: "specialties.expertise", sectionId: "specialties", tab: "content", kind: "string-list", label: "Areas of expertise", path: "content.practice.expertise", maxItems: 100, maxLength: 200 },
  { id: "specialties.therapyTypes", sectionId: "specialties", tab: "content", kind: "string-list", label: "Therapy types", path: "content.practice.therapyTypes", maxItems: 100, maxLength: 200 },
  { id: "specialties.image", sectionId: "specialties", tab: "appearance", kind: "image-path", label: "Section image", path: "content.profile.specialtiesImageUrl", maxLength: 2048 },
  { id: "specialties.paymentMethods", sectionId: "specialties", tab: "settings", kind: "allowlist", label: "Payment methods", help: "Curated options only.", path: "content.practice.paymentMethods", allowlist: "payment" },
  { id: "specialties.insurances", sectionId: "specialties", tab: "settings", kind: "allowlist", label: "Insurances accepted", help: "Curated options only.", path: "content.practice.insurances", allowlist: "insurance" },

  // ── Contact ────────────────────────────────────────────────────────────
  { id: "contact.processSteps", sectionId: "contact", tab: "content", kind: "object-list", label: "Getting-started steps", path: "content.practice.processSteps", maxItems: 20, itemFields: PROCESS_STEP_ITEM_FIELDS, newItem: { title: "New step", description: "Describe this step." } },
  { id: "contact.phone", sectionId: "contact", tab: "content", kind: "text", label: "Phone", path: "content.profile.phone" },
  { id: "contact.fax", sectionId: "contact", tab: "content", kind: "text", label: "Fax", path: "content.profile.fax" },
  { id: "contact.publicEmail", sectionId: "contact", tab: "content", kind: "text", label: "Public email", path: "content.profile.publicEmail" },
  { id: "contact.image", sectionId: "contact", tab: "appearance", kind: "image-path", label: "Contact image", path: "content.profile.contactImageUrl", maxLength: 2048 },
  { id: "contact.headway", sectionId: "contact", tab: "settings", kind: "url", label: "Headway link", help: "Optional. Leave blank to hide the Headway button in this preview.", path: "content.profile.headwayUrl" },
  { id: "contact.psychologyToday", sectionId: "contact", tab: "settings", kind: "url", label: "Psychology Today link", path: "content.profile.psychologyTodayUrl" },
] as const;

/**
 * Site-wide design fields (edited through the shared DesignControlPanel under
 * Appearance). They apply to the whole homepage, not one section.
 */
export const SITE_WIDE_DESIGN_PATHS = [
  "design.theme.presetId",
  "design.typography.fontFamilyId",
  "design.typography.headingScaleId",
  "design.typography.bodyScaleId",
] as const;

export type SiteWideDesignPath = (typeof SITE_WIDE_DESIGN_PATHS)[number];

/** Every canonical path the canvas workspace may write. */
export const HOMEPAGE_STUDIO_EDITABLE_PATHS: readonly string[] = [
  ...new Set([
    ...INSPECTOR_FIELDS.map((field) => field.path),
    ...SITE_WIDE_DESIGN_PATHS,
  ]),
];

export function isHomepageStudioEditablePath(path: string): boolean {
  return HOMEPAGE_STUDIO_EDITABLE_PATHS.includes(path);
}

const LEGACY_PROFILE_URL_PATHS = new Set([
  "content.profile.headwayUrl",
  "content.profile.psychologyTodayUrl",
]);

/** Profile URL columns. Version 2 preview does not read these fields. */
export function isLegacyProfileUrlPath(path: string): boolean {
  return LEGACY_PROFILE_URL_PATHS.has(path);
}

export function inspectorFieldsFor(
  sectionId: HomepageStudioSectionId,
  tab: InspectorTabId,
  schemaVersion?: 1 | 2,
): InspectorField[] {
  return INSPECTOR_FIELDS.filter((field) => {
    if (field.sectionId !== sectionId || field.tab !== tab) return false;
    if (schemaVersion === 2 && isLegacyProfileUrlPath(field.path)) return false;
    return true;
  });
}

/** Validation issues (`path: message`) belonging to a field path. */
export function issuesForPath(
  issues: readonly string[],
  path: string,
): string[] {
  return issues.filter(
    (issue) => issue.startsWith(`${path}:`) || issue.startsWith(`${path}.`),
  );
}

export type SectionNavigatorEntry = {
  id: HomepageStudioSectionId;
  label: string;
  description: string;
};

export const SECTION_NAVIGATOR_ENTRIES: readonly SectionNavigatorEntry[] = [
  { id: "hero", label: "Hero", description: "Name, tagline, background" },
  { id: "about", label: "About", description: "Biography and image" },
  { id: "specialties", label: "Specialties", description: "Approaches, focus areas, payment" },
  { id: "contact", label: "Contact", description: "Steps, contact details, image" },
];

/** Fixed facts shown read-only under Settings. */
export const SECTION_FIXED_FACTS: Record<HomepageStudioSectionId, string> = {
  hero: "Section order, visibility, and layout stay as they are and are not edited here.",
  about: "Section order, visibility, and layout stay as they are and are not edited here.",
  specialties: "Section order, visibility, and layout stay as they are and are not edited here. Section headings are built into the site and are not part of the document.",
  contact: "Section order, visibility, and layout stay as they are and are not edited here.",
};
