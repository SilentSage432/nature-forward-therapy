/**
 * Human-readable disclosure for the existing CMS JSON export.
 * Inclusion and exclusion statements follow buildSiteBackup() in lib/admin-ops.ts.
 * This module does not change export queries, schema, or download behavior.
 */

export const CMS_EXPORT_FEATURE_NAME = "CMS Content Export";

export const CMS_EXPORT_SUMMARY =
  "Download a partial JSON export of selected CMS content. This is not a full website backup, and this admin cannot restore from the file.";

export const CMS_EXPORT_INCLUDED = [
  "Practice profile, including booking URLs stored on the profile",
  "Specialties and focus tags",
  "Insurance list and practice details, including payment methods",
  "Site title and description",
  "Essays, including unpublished drafts",
  "Bookshelf items",
  "Announcement banners",
  "Support messages",
  "User account metadata such as email, name, and role",
] as const;

export const CMS_EXPORT_EXCLUDED = [
  "Homepage Studio state",
  "Theme state",
  "Published button placements",
  "External-link tables",
  "Media files",
  "Audit history",
  "Authentication credentials, including passwords",
  "Maintenance and other system settings",
  "Deployment configuration",
] as const;

export const CMS_EXPORT_RESTORE_LIMIT =
  "This export cannot by itself restore the complete website. There is no in-app restore operation.";

export const CMS_EXPORT_PRIVACY_NOTE =
  "The file contains practice and support content. Store it privately.";
