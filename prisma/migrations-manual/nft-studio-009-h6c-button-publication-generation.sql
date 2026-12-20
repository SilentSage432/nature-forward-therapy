-- NFT-STUDIO-009-H6-C — Buttons publication generation counter
--
-- SAFETY:
--   * ADDITIVE ONLY — one integer column on public."HomepageStudioState".
--   * Does NOT write ExternalLink, ExternalLinkPlacement, or HomepageCanonicalEpoch.
--   * Does NOT change publishedRevision or lastPublishedDocumentJson.
--   * Does NOT change draftJson or draftRevision.
--   * Does NOT publish, and does NOT increment the counter.
--   * Existing rows receive 0 only when the column is first added.
--   * A compatible reapplication does not update the column.
--   * An incompatible existing column or check is a hard error.
--   * Must NOT be applied via prisma db push.
--   * Must NOT be applied to production in this tranche.
--
-- APPLY (disposable local PostgreSQL only, after the H5.3 identity gate):
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/migrations-manual/nft-studio-009-h6c-button-publication-generation.sql
--
-- VERIFY:
--   SELECT "key", "buttonPublicationGeneration"
--   FROM public."HomepageStudioState";
--   SELECT pg_get_constraintdef(oid)
--   FROM pg_constraint
--   WHERE conname = 'HomepageStudioState_buttonPublicationGeneration_nonnegative';

BEGIN;

SET LOCAL search_path TO public, pg_catalog;

DO $$
DECLARE
  rel_kind "char";
  col_type text;
  col_notnull boolean;
  col_default text;
  check_def text;
BEGIN
  SELECT c.relkind
  INTO rel_kind
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname = 'HomepageStudioState';

  IF NOT FOUND OR rel_kind IS DISTINCT FROM 'r' THEN
    RAISE EXCEPTION
      'HomepageStudioState is missing from public or is not a table. Nothing was altered.';
  END IF;

  SELECT
    pg_catalog.format_type(a.atttypid, a.atttypmod),
    a.attnotnull,
    pg_catalog.pg_get_expr(ad.adbin, ad.adrelid)
  INTO col_type, col_notnull, col_default
  FROM pg_attribute a
  JOIN pg_class c ON c.oid = a.attrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
  WHERE n.nspname = 'public'
    AND c.relname = 'HomepageStudioState'
    AND a.attname = 'buttonPublicationGeneration'
    AND a.attnum > 0
    AND NOT a.attisdropped;

  IF NOT FOUND THEN
    ALTER TABLE public."HomepageStudioState"
      ADD COLUMN "buttonPublicationGeneration" integer NOT NULL DEFAULT 0;
    ALTER TABLE public."HomepageStudioState"
      ADD CONSTRAINT "HomepageStudioState_buttonPublicationGeneration_nonnegative"
      CHECK ("buttonPublicationGeneration" >= 0);
    RETURN;
  END IF;

  IF col_type IS DISTINCT FROM 'integer'
     OR col_notnull IS DISTINCT FROM true
     OR col_default IS DISTINCT FROM '0' THEN
    RAISE EXCEPTION
      'buttonPublicationGeneration column is incompatible (type %, not null %, default %). Nothing was altered.',
      col_type, col_notnull, col_default;
  END IF;

  SELECT pg_catalog.pg_get_constraintdef(oid)
  INTO check_def
  FROM pg_constraint
  WHERE conrelid = 'public."HomepageStudioState"'::regclass
    AND contype = 'c'
    AND conname = 'HomepageStudioState_buttonPublicationGeneration_nonnegative';

  IF check_def IS NULL
     OR replace(check_def, ' ', '')
        IS DISTINCT FROM 'CHECK(("buttonPublicationGeneration">=0))' THEN
    RAISE EXCEPTION
      'buttonPublicationGeneration check is missing or incompatible. Nothing was altered.';
  END IF;
END $$;

COMMIT;
