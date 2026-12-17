-- NFT-STUDIO-009-H0 — Additive Homepage Studio persistence
--
-- SAFETY:
--   * ADDITIVE ONLY — creates three new tables.
--   * Does NOT drop, truncate, or alter existing CMS / SiteDesign / ops tables.
--   * Does NOT insert HomepageStudioState or HomepageStudioVersion rows
--     (no automatic draft, no automatic publish, no design JSON rewrite).
--   * Inserts only the HomepageCanonicalEpoch singleton at epoch 0 when absent.
--   * Must NOT be applied via unrestricted `prisma db push` against production.
--
-- PREREQUISITES:
--   * PostgreSQL database already hosting Nature Forward Therapy CMS tables.
--   * Operator has confirmed this SQL against a disposable/local clone first.
--   * Separate operator authorization is required before applying anywhere.
--
-- APPLY (operator-authorized, non-production first):
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/migrations-manual/nft-studio-009-h0-homepage-studio.sql
--
-- VERIFY:
--   SELECT to_regclass('public."HomepageStudioState"');
--   SELECT to_regclass('public."HomepageStudioVersion"');
--   SELECT to_regclass('public."HomepageCanonicalEpoch"');
--   SELECT "key", "epoch" FROM "HomepageCanonicalEpoch";
--   \d "HomepageStudioState"
--   \d "HomepageStudioVersion"
--   \d "HomepageCanonicalEpoch"
--
-- ROLLBACK (only if Studio tables are unused / empty of business data):
--   DROP TABLE IF EXISTS "HomepageStudioVersion";
--   DROP TABLE IF EXISTS "HomepageStudioState";
--   DROP TABLE IF EXISTS "HomepageCanonicalEpoch";
--
-- NOTE: Prisma model names map to quoted PascalCase table names matching
-- existing schema conventions in this repository (e.g. "SiteDesignState").

BEGIN;

CREATE TABLE IF NOT EXISTS "HomepageStudioState" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL DEFAULT 'default',
  "draftJson" JSONB NOT NULL,
  "draftRevision" INTEGER NOT NULL DEFAULT 0,
  "publishedRevision" INTEGER NOT NULL DEFAULT 0,
  "baselineCanonicalEpoch" INTEGER NOT NULL DEFAULT 0,
  "baselineContentFingerprint" VARCHAR(64) NOT NULL,
  "lastPublishedDocumentJson" JSONB,
  "draftUpdatedAt" TIMESTAMP(3),
  "draftUpdatedById" TEXT,
  "draftUpdatedByEmail" TEXT,
  "publishedAt" TIMESTAMP(3),
  "publishedById" TEXT,
  "publishedByEmail" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HomepageStudioState_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "HomepageStudioState_key_key"
  ON "HomepageStudioState"("key");

CREATE TABLE IF NOT EXISTS "HomepageStudioVersion" (
  "id" TEXT NOT NULL,
  "revision" INTEGER NOT NULL,
  "snapshotJson" JSONB NOT NULL,
  "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "publishedById" TEXT NOT NULL,
  "publishedByEmail" TEXT NOT NULL,
  "note" TEXT,
  "sourceRevision" INTEGER,
  "canonicalEpoch" INTEGER NOT NULL,
  "siteDesignRevision" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HomepageStudioVersion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "HomepageStudioVersion_revision_key"
  ON "HomepageStudioVersion"("revision");

CREATE INDEX IF NOT EXISTS "HomepageStudioVersion_publishedAt_idx"
  ON "HomepageStudioVersion"("publishedAt" DESC);

CREATE TABLE IF NOT EXISTS "HomepageCanonicalEpoch" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL DEFAULT 'default',
  "epoch" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HomepageCanonicalEpoch_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "HomepageCanonicalEpoch_key_key"
  ON "HomepageCanonicalEpoch"("key");

-- Safe singleton initialization only. Does not publish or alter CMS/SiteDesign.
INSERT INTO "HomepageCanonicalEpoch" ("id", "key", "epoch", "updatedAt")
SELECT
  'hp_epoch_default_h0',
  'default',
  0,
  CURRENT_TIMESTAMP
WHERE NOT EXISTS (
  SELECT 1 FROM "HomepageCanonicalEpoch" WHERE "key" = 'default'
);

COMMIT;
