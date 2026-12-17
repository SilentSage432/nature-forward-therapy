# NFT-STUDIO-009-H0 — Additive Homepage Studio Migration Plan

**Status:** Source artifact only. **Not applied** to any database in this tranche.  
**Authorization required** before `psql` apply (disposable/local first, then production only with explicit operator approval).

## Intended SQL changes

File: `prisma/migrations-manual/nft-studio-009-h0-homepage-studio.sql`

Creates only:

1. `"HomepageStudioState"` — singleton unified draft document + revision counters + baseline epoch/fingerprint + optional last-published snapshot + attribution timestamps
2. `"HomepageStudioVersion"` — append-only unified publish snapshots (`revision` unique)
3. `"HomepageCanonicalEpoch"` — singleton monotonic epoch for homepage CMS concurrency

Indexes:

- unique `"HomepageStudioState"("key")`
- unique `"HomepageStudioVersion"("revision")`
- `"HomepageStudioVersion"("publishedAt" DESC)`
- unique `"HomepageCanonicalEpoch"("key")`

Seed:

- Inserts `"HomepageCanonicalEpoch"` (`key = 'default'`, `epoch = 0`) **only when absent**
- Does **not** insert `HomepageStudioState` or `HomepageStudioVersion` rows
- Does **not** alter SiteDesign JSON, CMS content, or revisions

## Expected database prerequisites

- PostgreSQL already hosting Nature Forward Therapy tables
- Prisma schema models `HomepageStudioState` / `HomepageStudioVersion` / `HomepageCanonicalEpoch` match this SQL
- Do **not** use unrestricted `prisma db push` against production

## Verification queries

```sql
SELECT to_regclass('public."HomepageStudioState"');
SELECT to_regclass('public."HomepageStudioVersion"');
SELECT to_regclass('public."HomepageCanonicalEpoch"');

SELECT "key", "epoch" FROM "HomepageCanonicalEpoch";

SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_name IN (
  'HomepageStudioState',
  'HomepageStudioVersion',
  'HomepageCanonicalEpoch'
)
ORDER BY table_name, ordinal_position;

SELECT indexname FROM pg_indexes
WHERE tablename IN (
  'HomepageStudioState',
  'HomepageStudioVersion',
  'HomepageCanonicalEpoch'
);
```

## Safe application procedure (future — not performed in H0)

1. Apply against an isolated disposable database first.
2. Run `prisma generate` + app typecheck/build against that DB.
3. Confirm public home still renders; SiteDesign and CMS unchanged.
4. Confirm epoch row exists at `0` and Studio state/version tables are empty.
5. Only after operator authorization: apply the same SQL to production via `psql` with `ON_ERROR_STOP`.
6. Deploy application code that *reads* the new tables only after (or with) authorized SQL apply — H1+ services are separate tranches.

## Rollback considerations

If Studio tables are unused / empty of business drafts and versions:

```sql
DROP TABLE IF EXISTS "HomepageStudioVersion";
DROP TABLE IF EXISTS "HomepageStudioState";
DROP TABLE IF EXISTS "HomepageCanonicalEpoch";
```

Do not drop if unified history or draft state must be retained. Prefer forward fix.

## Existing data preservation

- No `UPDATE` / `DELETE` / `ALTER` on existing CMS or SiteDesign tables
- No automatic Homepage Studio draft or publish
- Public site and SiteDesign authorities remain unchanged by this SQL alone
