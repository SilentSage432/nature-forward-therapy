/**
 * Environment for `npm run test:homepage-studio` (NFT-STUDIO-009-H6-L).
 *
 * Prisma loads `.env` when a database URL is unset. An empty string is
 * already set, so that load cannot replace it with a hosted database.
 * The destructive suite is not started from here and keeps its own gate.
 */

const CLEARED = [
  "DATABASE_URL",
  "DIRECT_URL",
  "HOMEPAGE_STUDIO_TEST_DATABASE_URL",
  "SITE_DESIGN_TEST_DATABASE_URL",
  "PGHOST",
  "PGPORT",
  "PGDATABASE",
  "PGUSER",
  "PGPASSWORD",
] as const;

export const HOMEPAGE_STUDIO_UNIT_FILES = [
  "lib/homepage-studio/**/*.test.ts",
  "lib/audit.tx.test.ts",
  "lib/insurance-preservation.test.ts",
  "lib/external-links.test.ts",
  "lib/legacy-link-projection.test.ts",
  "lib/public-booking-links.test.ts",
  "lib/public-published-buttons.test.ts",
  "lib/published-button-recovery.test.ts",
] as const;

export function homepageStudioUnitEnv(
  parent: Record<string, string | undefined>,
): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...parent };
  for (const key of CLEARED) delete env[key];
  env.DATABASE_URL = "";
  env.DIRECT_URL = "";
  return env;
}
