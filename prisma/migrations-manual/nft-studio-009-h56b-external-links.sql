-- NFT-STUDIO-009-H5.6-B — Additive external link tables
--
-- SAFETY:
--   * ADDITIVE ONLY — creates two new tables and three enum types.
--   * Does NOT alter PractitionerProfile, PracticeDetail, Insurance,
--     HomepageStudioState, or any other existing table.
--   * Does NOT insert rows. Tables are empty after apply.
--   * Does NOT import headwayUrl or psychologyTodayUrl.
--   * Does NOT change public rendering.
--   * Must NOT be applied via unrestricted `prisma db push` against production.
--   * Must NOT be applied to a hosted database in this tranche.
--
-- APPLY (operator-authorized, disposable local PostgreSQL only):
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/migrations-manual/nft-studio-009-h56b-external-links.sql
--
-- VERIFY:
--   SELECT COUNT(*) FROM "ExternalLink";
--   SELECT COUNT(*) FROM "ExternalLinkPlacement";
--
-- ROLLBACK (only while both tables are empty):
--   DROP TABLE IF EXISTS "ExternalLinkPlacement";
--   DROP TABLE IF EXISTS "ExternalLink";
--   DROP TYPE IF EXISTS "ExternalLinkEmphasis";
--   DROP TYPE IF EXISTS "ExternalLinkSurface";
--   DROP TYPE IF EXISTS "ExternalLinkPurpose";

BEGIN;

DO $$ BEGIN
  CREATE TYPE "ExternalLinkPurpose" AS ENUM ('booking', 'portal', 'profile', 'resource');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "ExternalLinkSurface" AS ENUM ('hero', 'contact', 'article');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "ExternalLinkEmphasis" AS ENUM ('primary', 'secondary');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "ExternalLink" (
  "id" TEXT NOT NULL,
  "url" VARCHAR(2048) NOT NULL,
  "purpose" "ExternalLinkPurpose" NOT NULL DEFAULT 'resource',
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExternalLink_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ExternalLink_url_http" CHECK (
    char_length("url") BETWEEN 1 AND 2048
    AND btrim("url") = "url"
    AND "url" ~ '^https?://[^[:space:]]+$'
    AND "url" !~ '://[^/]*@'
  )
);

CREATE TABLE IF NOT EXISTS "ExternalLinkPlacement" (
  "id" TEXT NOT NULL,
  "linkId" TEXT NOT NULL,
  "surface" "ExternalLinkSurface" NOT NULL,
  "label" VARCHAR(80) NOT NULL,
  "sortOrder" INTEGER NOT NULL,
  "visible" BOOLEAN NOT NULL DEFAULT true,
  "emphasis" "ExternalLinkEmphasis" NOT NULL DEFAULT 'secondary',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExternalLinkPlacement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ExternalLinkPlacement_label_plain" CHECK (
    char_length(btrim("label")) BETWEEN 1 AND 80
    AND btrim("label") = "label"
    AND "label" !~ '<|>'
  ),
  CONSTRAINT "ExternalLinkPlacement_sortOrder_range" CHECK (
    "sortOrder" >= 0 AND "sortOrder" <= 10000
  ),
  CONSTRAINT "ExternalLinkPlacement_linkId_fkey"
    FOREIGN KEY ("linkId") REFERENCES "ExternalLink"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "ExternalLinkPlacement_linkId_surface_label_key"
  ON "ExternalLinkPlacement"("linkId", "surface", "label");

CREATE UNIQUE INDEX IF NOT EXISTS "ExternalLinkPlacement_surface_sortOrder_key"
  ON "ExternalLinkPlacement"("surface", "sortOrder");

CREATE INDEX IF NOT EXISTS "ExternalLinkPlacement_linkId_idx"
  ON "ExternalLinkPlacement"("linkId");

COMMIT;
