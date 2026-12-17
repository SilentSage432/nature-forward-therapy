# NFT-STUDIO-009-H0 REPORT

## Unified Homepage Studio — Additive Data Foundation

**Mode:** Source-only implementation  
**Date:** 2026-12-01 (local)  
**Baseline HEAD:** `8836bf317356b6dacad8c6cb7aaf57c5832f5fbb`  
**Reference:** NFT-STUDIO-009-ARCH02  
**NO MIGRATION APPLY · NO DB WRITE · NO COMMIT · NO PUSH · NO DEPLOY**

---

## A. Repository verification

| Check | Result |
|-------|--------|
| Repository | `/Users/silentsage/Desktop/Nature-Forward Therapy` |
| Branch | `main` |
| Pre-change HEAD | `8836bf3` — `feat(studio): introduce compact design workspace` |
| Unexpected tracked drift before edits | **None** |
| Historical untracked Studio reports | Preserved |

---

## B. Files added or modified

### Modified

| File | Change |
|------|--------|
| `prisma/schema.prisma` | Additive models: `HomepageStudioState`, `HomepageStudioVersion`, `HomepageCanonicalEpoch`. Existing CMS + SiteDesign models unchanged. |

### Added

| File | Change |
|------|--------|
| `prisma/migrations-manual/nft-studio-009-h0-homepage-studio.sql` | Additive SQL: three tables, indexes, epoch-0 singleton seed only |
| `prisma/migrations-manual/NFT-STUDIO-009-H0-MIGRATION.md` | Apply/verify/rollback plan (pending authorization) |
| `NFT-STUDIO-009-H0-REPORT.md` | This report |
| `DEVELOPMENT_JOURNAL.md` / `CHAT_HANDOFF.md` / `MASTER_ROADMAP.md` | H0 documentation entries |

### Intentionally unchanged

- All CMS models and mutation routes
- `SiteDesignState` / `SiteDesignVersion` definitions and services
- Public site / Studio runtime code
- Feature flags (none added or enabled)

---

## C. Exact model definitions (Prisma)

### `HomepageStudioState`

Singleton unified private draft workspace.

| Field | Type | Notes |
|-------|------|-------|
| `id` | `String` `@id` `@default(cuid())` | |
| `key` | `String` `@unique` `@default("default")` | Singleton identity |
| `draftJson` | `Json` | Full HomepageStudioDocument (content + design) |
| `draftRevision` | `Int` `@default(0)` | |
| `publishedRevision` | `Int` `@default(0)` | |
| `baselineCanonicalEpoch` | `Int` `@default(0)` | |
| `baselineContentFingerprint` | `String` `@db.VarChar(64)` | |
| `lastPublishedDocumentJson` | `Json?` | Null until first unified publish |
| `draftUpdatedAt` / `draftUpdatedById` / `draftUpdatedByEmail` | optional attribution | |
| `publishedAt` / `publishedById` / `publishedByEmail` | optional attribution | |
| `createdAt` / `updatedAt` | timestamps | |

### `HomepageStudioVersion`

Immutable unified publish snapshots.

| Field | Type | Notes |
|-------|------|-------|
| `id` | `String` `@id` | |
| `revision` | `Int` `@unique` | |
| `snapshotJson` | `Json` | Full document |
| `publishedAt` | `DateTime` | |
| `publishedById` / `publishedByEmail` | `String` | Actor |
| `note` | `String?` | |
| `sourceRevision` | `Int?` | Restore lineage |
| `canonicalEpoch` | `Int` | Epoch at publish |
| `siteDesignRevision` | `Int?` | Optional dual-write link |
| `createdAt` | `DateTime` | |
| index | `publishedAt DESC` | |

### `HomepageCanonicalEpoch`

Shared homepage mutation epoch.

| Field | Type | Notes |
|-------|------|-------|
| `id` | `String` `@id` | |
| `key` | `String` `@unique` `@default("default")` | |
| `epoch` | `Int` `@default(0)` | |
| `updatedAt` | `DateTime` | |

SQL seeds `key = 'default'`, `epoch = 0` when absent. Does **not** create Studio state/version rows.

---

## D. Migration artifact

| Item | Location |
|------|----------|
| SQL | `prisma/migrations-manual/nft-studio-009-h0-homepage-studio.sql` |
| Plan | `prisma/migrations-manual/NFT-STUDIO-009-H0-MIGRATION.md` |

SQL/Prisma alignment: PascalCase quoted tables; `JSONB` for Json; `VARCHAR(64)` for fingerprint; `TIMESTAMP(3)`; unique indexes on singleton `key` and version `revision`; descending `publishedAt` index — matches NFT-STUDIO-004 conventions.

---

## E. Validation performed

| Command / check | Result |
|-----------------|--------|
| `npx prisma validate --schema=prisma/schema.prisma` | **PASS** — schema valid |
| Manual preservation check | `SiteDesignState`, `SiteDesignVersion`, CMS models still present |
| Manual SQL ↔ Prisma field review | Aligned for H0 models |

### Validation limitations

- **`prisma generate` not run** — would write client artifacts under `node_modules`; not required for schema syntax validation and not authorized as a runtime activation step.
- **No database connection tests** — migration was **not** executed; no `db push` / `migrate deploy` / `migrate dev`.
- SQL idempotency (`IF NOT EXISTS` / epoch `WHERE NOT EXISTS`) was reviewed statically only.

---

## F. Compatibility assumptions

- Existing CMS tables remain the published **content** authority.
- `SiteDesignState.publishedJson` remains the published **design** authority.
- H0 introduces storage only; no draft service, publish, preview protocol, or feature flags.
- Applying SQL alone does not change public pages (empty Studio tables; epoch row unused until later writers).
- Unified publication is **not** implemented.

---

## G. Explicit future migration application steps

1. Operator authorizes disposable/local apply.
2. `psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/migrations-manual/nft-studio-009-h0-homepage-studio.sql`
3. Run verification queries from `NFT-STUDIO-009-H0-MIGRATION.md`.
4. `prisma generate` + typecheck/build against that database.
5. Confirm public site + SiteDesign unchanged; epoch = 0; Studio state/version empty.
6. Separate authorization for production SQL apply and for H1+ code.

**H0 did not perform steps 2–6.**

---

## H. Rollback considerations

If unused after a future apply:

```sql
DROP TABLE IF EXISTS "HomepageStudioVersion";
DROP TABLE IF EXISTS "HomepageStudioState";
DROP TABLE IF EXISTS "HomepageCanonicalEpoch";
```

Do not drop if drafts/history exist. Prefer forward fix. Rolling back Prisma source alone (without ever applying SQL) is a simple revert of schema + SQL artifacts.

---

## I. Acceptance checklist

| Requirement | Status |
|-------------|--------|
| Existing Prisma models preserved | **PASS** |
| New models additive | **PASS** |
| Migration SQL matches proposed schema | **PASS** |
| No existing data modified | **PASS** (no DB touch) |
| No runtime behavior changes | **PASS** |
| No feature flags enabled | **PASS** |
| No migration executed | **PASS** |
| No commit / push / deploy | **PASS** |

---

## J. Explicit statements

- **No database has been modified.**
- **No public behavior has changed.**
- **Existing CMS and SiteDesign remain authoritative.**
- **Unified publication is not implemented.**
- **The migration is pending separate approval.**

Await operator review before H1 or any migration application.
