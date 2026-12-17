# NFT-STUDIO-009-H5.3 — Isolated PostgreSQL Integration Verification

**Status:** Complete locally. **Uncommitted. Not pushed. Not deployed. H6 not started.**
**Update (H5.4):** findings F2 (insurance compatibility) and F4 (audit completeness with epoch OFF) are resolved in `NFT-STUDIO-009-H5.4-REPORT.md`; the best-effort audit behaviour described below no longer exists.
**Scope:** disposable local PostgreSQL database only (`nft_h53_integration_test`). No production database was contacted, migrated, or written.

Headline: the H0–H3 database contracts hold on real PostgreSQL, the five canonical CMS mutation entry points participate in the epoch correctly through the real Next.js server, and the persisted-draft browser tests that H5.2 could not run now pass. Real-database testing found **one genuine data-integrity defect** (concurrent collection replacement interleaving when epoch writes are OFF). It was reproduced red, fixed narrowly in H2's utility, and verified green in-process and over HTTP. One further finding (F2) is reported, not fixed.

---

## 1. Repository baseline

| Item | Value |
|---|---|
| Branch / HEAD | `main` / `8836bf3` |
| Working tree at start | H0–H5.2 work, all uncommitted; preserved. Nothing committed, stashed, reset, or discarded |
| Working tree at end | 66 status entries (H0–H5.2 + the H5.3 files below; `tmp/` is git-ignored scratch) |
| H0 SQL | `prisma/migrations-manual/nft-studio-009-h0-homepage-studio.sql` — read in full, **unmodified**. Additive `BEGIN…COMMIT`; 3 × `CREATE TABLE IF NOT EXISTS`, 4 indexes, singleton seed only if absent; destructive statements appear only in rollback *comments* |
| H1 | `HomepageStudioDocument` V1 + fingerprint helpers: unchanged |
| H2 | `lib/homepage-studio/canonical-epoch.ts`: **one narrow correction (F1, §7)** |
| H3 | `lib/homepage-studio/service.ts`: unchanged |
| H5.2 | Canvas actions and browser specs preserved; the two H0-gated specs now execute |
| Pre-existing PG suites | `canonical-epoch.integration.test.ts` (8), `service.integration.test.ts` (6): unchanged, re-run against the disposable DB, pass |

## 2. Database safety verification

Rule: *no DB-mutating command without proving, for that exact process, that the effective `DATABASE_URL` and `DIRECT_URL` are the dedicated local database.*

**Gate implementation** (reusable, tested, never prints credentials):
- `assertH53ProcessDatabaseEnvironment()` in `lib/homepage-studio/test-db-guard.ts` (narrow extension: accepts exactly `nft_h53_integration_test`, in addition to the existing `nft_studio_009_*`/`nft_studio_004a_*`). It requires **both** variables to be explicitly present (no defaulting to `.env`), loopback host (`127.0.0.1`/`localhost`/`::1`), an **explicit port**, the exact database name, hosted-provider/production-ref rejection, and that both URLs resolve to the **same** target. Error messages never echo the URL.
- `scripts/nft-studio-009-h53-db-gate.ts [--live]` — CLI form. `--live` additionally asks the server what it is (`current_database()`, `inet_server_addr()`, `inet_server_port()`). Exit 0 only when proven.
- `lib/homepage-studio/h53-db-gate.test.ts` — 10 tests: accepts the dedicated DB / `localhost`; rejects missing or empty overrides, Supabase and other remote hosts (incl. private IPs and Neon), production-looking names, the production project ref on loopback, missing port, mismatched `DATABASE_URL`/`DIRECT_URL`, malformed URLs; proves no credential echo.

**Negative proofs executed:** the CLI gate **refused** (exit 1) with no overrides, and with a Supabase-shaped URL.

**Positive proof, every DB-touching command in this tranche** was preceded by the gate; representative output:
```
[h53-gate] env OK: host=127.0.0.1 port=5432 database=nft_h53_integration_test
[h53-gate] live OK: server reports db=nft_h53_integration_test addr=127.0.0.1 port=5432
```
Every migration, seed, test, build, and server command received explicit inline overrides (`DATABASE_URL`/`DIRECT_URL` = the local URL). `.env.local` precedence was never relied on. Test files additionally run the gate **before** any Prisma client exists, and the Playwright SQL probe (`e2e/studio-canvas/h53-db.ts`) runs it at import time.

## 3. Local database preparation (exact procedure)

All commands run from the repo root with the gate immediately before them.

```bash
export DATABASE_URL="postgresql://<local-user>@127.0.0.1:5432/nft_h53_integration_test"
export DIRECT_URL="$DATABASE_URL"
node --import tsx scripts/nft-studio-009-h53-db-gate.ts          # env proof (must exit 0)

createdb -h 127.0.0.1 -p 5432 -U <local-user> -E UTF8 nft_h53_integration_test
node --import tsx scripts/nft-studio-009-h53-db-gate.ts --live    # live proof

# Baseline = schema at HEAD (no H0 models), generated offline — never `db push`.
git show HEAD:prisma/schema.prisma > tmp/h53/schema-head.prisma
npx prisma migrate diff --from-empty --to-schema-datamodel tmp/h53/schema-head.prisma --script > tmp/h53/baseline.sql
#   inspected: 16 CREATE TABLE / TYPE / INDEX only; no DROP/DELETE/TRUNCATE/INSERT
psql "$DIRECT_URL" -X -v ON_ERROR_STOP=1 -q -f tmp/h53/baseline.sql

# H0 additive migration (inspected first; applied twice to prove idempotency)
psql "$DIRECT_URL" -X -v ON_ERROR_STOP=1 -q -f prisma/migrations-manual/nft-studio-009-h0-homepage-studio.sql

# Authentic seed + two throwaway accounts (local only), then clear the force-password flag in this DB
SEED_DEVELOPER_EMAIL=h53-developer@example.test SEED_DEVELOPER_PASSWORD=… \
SEED_EDITOR_EMAIL=h53-editor@example.test       SEED_EDITOR_PASSWORD=… node --import tsx prisma/seed.ts
psql "$DIRECT_URL" -c "UPDATE \"User\" SET \"mustChangePassword\"=false WHERE email LIKE 'h53-%@example.test'"
```
Test server: `next start -p 3006` on the already-built app with explicit overrides, `HOMEPAGE_STUDIO_PRIVATE_PREVIEW=1` on that process only, `HOMEPAGE_CANONICAL_EPOCH_WRITES=1` (or unset for the OFF run), `HOMEPAGE_STUDIO_PUBLISH` unset, Discord/Gemini blanked. Port 3006 is used because `.env.local` (unmodified) sets `NEXTAUTH_URL=http://localhost:3006` and the proxy redirects use it.

## 4. H0 migration verification

| Check | Result |
|---|---|
| Three tables exist (`HomepageCanonicalEpoch`, `HomepageStudioState`, `HomepageStudioVersion`) | PASS |
| Indexes `…_key_key` ×2, `HomepageStudioVersion_revision_key`, `…_publishedAt_idx` | PASS |
| Epoch singleton `('hp_epoch_default_h0','default',0)` initialized; exactly one row | PASS |
| No `HomepageStudioState` / `HomepageStudioVersion` rows created by H0 | PASS |
| Singleton uniqueness enforced by the database (duplicate `key` rejected) | PASS |
| Re-applying the real H0 file is idempotent and **preserves the epoch value** (set to 7, re-applied, still 7) | PASS |
| The baseline's 16 pre-existing tables (CMS/SiteDesign/ops) remain queryable | PASS |
| `prisma migrate diff` (live DB → `schema.prisma`) | Only difference: `updatedAt` has a DB-side `DEFAULT CURRENT_TIMESTAMP` that Prisma's `@updatedAt` does not declare on `HomepageCanonicalEpoch`/`HomepageStudioState`. Benign (Prisma always supplies the value; the raw seed insert relies on the default). **Not a defect; documented as F3.** |

## 5. Draft lifecycle test matrix (real PostgreSQL)

All in `lib/homepage-studio/h53.postgres.integration.test.ts` unless noted; each calls the real H3 service.

| Requirement | Evidence | Result |
|---|---|---|
| First initialization creates exactly one private, unpublished draft; touches no live state; does not bump the epoch; 1 audit row | test | PASS |
| Repeated initialization is a no-op (`updatedAt` and revision unchanged; still 1 audit) | test | PASS |
| **Concurrent** first initialization (12 parallel, epoch writes off **and** on): 1 row, 1 audit, identical fingerprints | 2 tests | PASS |
| Load returns the stored draft | test | PASS |
| Save valid draft → fresh load returns identical document; revision +1; live CMS and SiteDesign byte-identical | test | PASS |
| Revision increments by exactly one across 5 sequential saves | test | PASS |
| Stale revision rejected (`CONFLICT`, actual revision reported), stored draft unchanged | test | PASS |
| Invalid documents rejected (null, string, number, `{}`, wrong schemaVersion, missing content) — storage and audit untouched | test | PASS |
| 8 concurrent saves at one revision → exactly 1 winner, 7 `CONFLICT` (never `ERROR`/deadlock) | test | PASS |
| Reset requires explicit intent and current revision; refreshes baseline; live state untouched | test | PASS |
| Existing SiteDesign draft/published/revisions/`updatedAt` preserved through init + save + reset | test | PASS |
| Initialization never overwrites a valid **or invalid** stored draft (invalid → `INVALID_DRAFT`, raw JSON intact; reset is the only repair) | test | PASS |
| No accidental publication: `publishedRevision` 0, `publishedAt` null, no `lastPublishedDocumentJson`, 0 `HomepageStudioVersion` rows, no `*PUBLISH*` audit action | test | PASS |
| Same behaviours through a real browser | `canvas-persistence.spec.ts` (§9) | PASS |

## 6. Canonical mutation test matrix

Real entry points exercised **through the running Next.js server against PostgreSQL** (`e2e/studio-canvas/canonical-entry-points.spec.ts`; no mocks, no re-implemented logic). Epoch writes ON and OFF each run.

| # | Entry point (real) | Driver | Success: epoch | Failure: epoch | Audit failure (trigger raises on `AuditLog` insert) |
|---|---|---|---|---|---|
| 1 | `updateProfile` server action | `/admin/profile` form submit | +1 ON / 0 OFF | n/a | ON: rolled back, error shown. OFF: **legacy best-effort** — write persists, audit lost |
| 2 | `PUT /api/cms/profile` | authenticated HTTP | +1 / 0 | invalid `location` → 400, epoch unchanged | ON: rolled back (500). OFF: legacy best-effort |
| 3 | `PUT /api/cms/specialties` | authenticated HTTP | +1 / 0 (one bump for the whole replacement) | — | **Always rolled back** (durable audit), both modes |
| 4 | `PUT /api/cms/practice` | authenticated HTTP | +1 / 0 | `PracticeDetail` absent → 404 after lock acquisition, epoch + live digest unchanged | **Always rolled back**, both modes |
| 5 | `updateInsurancesAndPayments` server action | `/admin/details` form submit | +1 / 0 | n/a | ON: rolled back. OFF: legacy best-effort |

Across all five in both modes: a failed audit never leaves an audit row, never bumps the epoch, and (when durable) the whole-database digest of live CMS + SiteDesign tables is byte-identical to before.

Concurrency through real entry points (both modes): 6 × profile API + 6 × specialties API + 6 × practice API + 1 profile **server-action** submit + 1 details **server-action** submit fired together while a reader polled collection sizes.
- All 18 API responses `200`; no 5xx; no lock waiters remain afterwards.
- ON: epoch advanced by exactly 20; OFF: by 0. Audit rows exactly N per route.
- Reader never observed an empty/partial `Specialty` or `Insurance` collection.
- Canonical drift detection by existing drafts (browser): a live `PUT /api/cms/profile` after a draft exists makes the canvas show `notice-drift`; the draft is **not** rewritten or merged (§9).
- In-process: epoch drift (`canonicalEpochDrift`) is true after any mutation even when content is unchanged; fingerprint drift (`hasCanonicalContentDrift`) is true after profile **and** collection changes.

**Paths that cannot be exercised outside the server:** none were left unexercised, but note the distinction — the in-process PG suite calls the real H2 utility `runHomepageCmsMutation` with representative `run` bodies (the server actions/routes need an Auth.js session and the Next request store); the *actual* production routes/actions are covered only by the HTTP/browser spec.

## 7. PostgreSQL concurrency findings

**Lock order (H2: advisory → epoch row → domain rows → writes → epoch bump → durable audit) proven on PostgreSQL, not mocks:**
- *Step 1→2:* an external transaction holds only the epoch row lock; the mutation blocks on it, and `pg_try_advisory_xact_lock` from another session returns **false** → the waiter already holds the advisory lock.
- *Step 2→3:* an external transaction holds the profile row; the mutation blocks on it, `FOR UPDATE NOWAIT` on the epoch row fails (55P03) and the advisory lock is held, and the epoch is still unbumped → advisory + epoch are taken before domain rows, and the bump follows domain work.
- *Step 5→6:* an `AuditLog` insert trigger records what the audit transaction sees: epoch already `+1` and the domain write already visible at audit-insert time.
- *Contention:* holding the advisory lock blocks both a CMS mutation and a Studio draft save (`wait_event='advisory'`); both finish after release. Studio writes use the same first lock.
- *Serialization:* 24 concurrent mutations performing a read-modify-write: critical sections never overlap, no lost update, epochs consecutive (`e0+1 … e0+24`), 24 audits.
- *Deadlocks:* mixed run of 10 profile + 10 specialties + 6 insurance mutations with 6 Studio saves + 1 reset in parallel: 0 deadlocks, 0 unexpected errors; epoch advanced by exactly the 26 CMS mutations (Studio operations never bump it). Plus the 20-request HTTP storm above. This is evidence under **tested** concurrency, not a proof of deadlock-freedom in general.
- *Collection replacement atomicity:* a poller reading `count(*)` during repeated replacements only ever saw complete states; a failed replacement leaves the previous collection and epoch intact.
- *Fail-closed:* missing epoch singleton → `EPOCH_ROW_MISSING`, mutation rolled back, Studio init `EPOCH_UNAVAILABLE` and creates no draft. Missing H0 tables (temporarily renamed) → `EPOCH_TABLE_MISSING` for mutations; `TABLES_MISSING` for Studio ensure/load/status/save. With epoch writes OFF, CMS mutations still succeed with H0 absent (pre-activation safety preserved).

### F1 — DEFECT FOUND AND FIXED (data integrity, pre-existing)
With `HOMEPAGE_CANONICAL_EPOCH_WRITES` **OFF**, `runHomepageCmsMutation` ran in a transaction but took **no advisory lock**, so concurrent collection replacements (`deleteMany` + `createMany`) interleaved under READ COMMITTED. Reproduced in-process (concurrent replacements produced a collection that was not exactly one submitted set) and observed over HTTP (inconsistent `Specialty` collection sizes). The same race exists in the original route code at HEAD (a bare `$transaction` with the same two statements), so this is pre-existing, not introduced by H2 — but H2's own header claimed the advisory lock "serializes collection replacements".

**Fix (narrow, H2 only):** `canonical-epoch.ts` now always takes step 1 (the table-free advisory lock) via a new `acquireHomepageStudioAdvisoryLock()`; the epoch row lock and bump remain gated by the flag. It needs no table, so it is valid before H0 is applied (verified with the three H0 tables hidden). Verified red→green: the in-process test failed before the fix and passes after (suite stable ×3); HTTP concurrency spec passes in OFF mode, 4 additional repeats (36/36). **Behaviour change to be aware of in the default-OFF state:** CMS mutations now briefly serialize with each other and with Studio draft writes.

## 8. Audit rollback findings

- **Real insert failure** (a PostgreSQL `BEFORE INSERT` trigger on `AuditLog` that raises) replaces the earlier *simulated* failure: the domain write **and** the epoch bump roll back; no audit row remains.
- Studio draft `SAVE_HOMEPAGE_STUDIO_DRAFT` with a real audit failure leaves `draftRevision` and `draftJson` untouched.
- Durable mode (epoch ON, or specialties/practice always): audit failure ⇒ entire mutation fails. Best-effort mode (profile action, legacy profile API, details action with epoch OFF): the **committed write persists and the audit row is lost**. This is the documented legacy behaviour, now measured: it is an audit-completeness gap that disappears once epoch writes (which force durable audit) are enabled.

## 9. Browser persistence test results

Real Chrome, isolated Editor account (`h53-editor@example.test`, RBAC not bypassed; `mustChangePassword` cleared in the disposable DB only), real server, real PostgreSQL.

| Spec | Result |
|---|---|
| Visiting the canvas never creates a draft; explicit "Create private draft" keeps the local edit; stored draft is the live baseline, not the local edit | PASS |
| Save persists (DB revision 1, stored tagline matches); status chip changes "Unsaved changes" → "Saved as revision 1" → "Unsaved changes" on re-edit | PASS |
| Leaving with unsaved edits and returning shows only the saved draft ("No unsaved changes", revision 1) | PASS |
| Live public routes (`/`, `/articles`, `/bookshelf`) never contain draft text; whole-DB live digest unchanged; epoch unchanged by draft ops | PASS |
| Live drift after a real CMS edit: `notice-drift` shown; draft not rewritten or merged | PASS |
| Revision conflict: local edit survives; Save disabled; *Use remote* (explicit confirm) adopts the other session's draft; *Keep mine* (explicit confirm) then Save writes mine | PASS |
| Nothing publishes: `publishedRevision` 0, no versions, no `*PUBLISH*` audit, SiteDesign unchanged, no Publish action in the canvas (the "Status details: draft and published" button is informational), anonymous preview-frame request redirected | PASS |
| Pre-existing H5.2 "persisted draft" + "draft conflict" specs (previously skipped) | PASS |
| Pre-existing "H0 not applied" specs (2) — run separately with the three tables temporarily renamed, then restored | PASS (2/2) |

## 10. Production isolation evidence

- Gate output (§2) before every DB command; server-reported identity `127.0.0.1:5432 / nft_h53_integration_test`.
- Running test server: every database connection of the `next start` process was to `127.0.0.1:5432`; `pg_stat_activity` clients for the database were all `127.0.0.1`.
- Zero mentions of `supabase`, `pooler`, or the production project ref in any H5.3 log or artifact.
- `.env` and `.env.local` unmodified (mtimes pre-date this tranche); no production environment file touched. `DATABASE_URL`/`DIRECT_URL` were never read from them.
- `HOMEPAGE_STUDIO_PUBLISH` unset on every process (`env -u`); `HOMEPAGE_STUDIO_PRIVATE_PREVIEW` and `HOMEPAGE_CANONICAL_EPOCH_WRITES` set on test processes only. (`ps eww` could not display the process environment on this macOS, so unset-ness is evidenced by the launch command plus the static boundary test below, not by process introspection.)
- **Publication boundary (static, `publication-boundary.test.ts`, 4 tests):** nothing under `app/`, `lib/actions/`, `components/` references `HOMEPAGE_STUDIO_PUBLISH`, `isHomepageStudioPublishEnabled` or `assertUnifiedHomepageStudioPublishReady`; no Homepage Studio publish route/action/function exists; the canvas actions reference no public CMS, SiteDesign, or cache-revalidation code; the draft service never writes `published*` fields, versions, or CMS/design tables.
- Production database: not contacted. H0 migration: not applied to production; production migration history unchanged.

## 11. Files changed

**New (H5.3):**
- `lib/homepage-studio/h53.postgres.integration.test.ts` (40 tests; self-skips unless pointed at `nft_h53_integration_test`)
- `lib/homepage-studio/h53-db-gate.test.ts` (10)
- `lib/homepage-studio/publication-boundary.test.ts` (4)
- `scripts/nft-studio-009-h53-db-gate.ts`
- `e2e/studio-canvas/h53-db.ts`, `canonical-entry-points.spec.ts` (9), `canvas-persistence.spec.ts` (7)
- `NFT-STUDIO-009-H5.3-REPORT.md`

**Modified (narrow):**
- `lib/homepage-studio/test-db-guard.ts` — accepts the dedicated H5.3 DB; adds the process gate.
- `lib/homepage-studio/canonical-epoch.ts` — F1 fix (always take the advisory lock).
- `package.json` — `test:homepage-studio:db` now `node --import tsx --test --test-concurrency=1 …` (serial: the three suites share one database; the `tsx` binary is blocked in the sandbox) and includes the H5.3 suite; new `h53:db-gate` script.
- Docs: `DEVELOPMENT_JOURNAL.md`, `CHAT_HANDOFF.md`, `MASTER_ROADMAP.md`, `ARCHITECTURE.md`.

Not modified: H0 SQL, `prisma/schema.prisma`, `.env*`, H3 service, canvas components/actions, public CMS code.

**Retained local artifacts:** database `nft_h53_integration_test` (with two throwaway accounts and test data), `tmp/h53/` scratch (logs, baseline SQL, credentials file `tmp/h53/creds.env` for the throwaway accounts), `tmp/studio-canvas/` Playwright output. All git-ignored; the older `nft_h5_visual_review` DB was **not** used. No test servers are left running.

## 12. Validation (exact counts)

| Check | Result |
|---|---|
| TypeScript `tsc --noEmit` | **PASS** (0 errors) |
| ESLint on the 26 changed/new TS files | H5.3-authored files clean. **2 errors, both pre-existing and in unmodified lines**: `components/admin/AdminShell.tsx:46` and `components/admin/SupportChatDrawer.tsx:107` (`react-hooks/set-state-in-effect`; same effects exist at HEAD) |
| Homepage Studio unit tests (`npm run test:homepage-studio`, DB env unset) | **155 / 155 pass**, 0 fail, 0 skip (includes the new 10 gate and 4 boundary tests) |
| SiteDesign regression (`npm run test:site-design`) | **192 / 192 pass** |
| PostgreSQL integration (`npm run test:homepage-studio:db`, disposable DB) | **54 / 54 pass**, 0 fail, 0 skip — repeated 3× identically (H5.3 suite alone 40/40 ×3; pre-existing epoch 8 + service 6) |
| Playwright, Editor, epoch ON | **71 passed, 2 skipped, 0 failed** (73 specs; the 2 skips are the "H0 not applied" specs, which pass separately, see §9) |
| Playwright, Developer, epoch ON | **64 passed, 9 skipped, 0 failed** (skips are Editor-role-only and H0-absent specs; Developer now also passes the canonical-entry and persistence specs) |
| Playwright, Editor, epoch OFF (entry points + persistence) | **16 / 16 pass**; entry-point spec repeated 4× → 36 / 36 |
| Playwright H0-absent specs (tables temporarily renamed) | **2 / 2 pass** |
| Production build (`npm run build`, explicit local DB env, all flags off) | **PASS** (exit 0) |

Comparison with H5.2: the two persisted-draft specs that H5.2 had to skip now execute and pass, and the 9 canonical-entry and 7 persistence specs are new.

## 13. Remaining defects, unresolved items, and H6 readiness

**Open findings (not fixed — outside the H0–H3/H5 draft contract or needing a decision):**
- **F2 — Studio init is blocked by non-curated live insurance data, with a generic error.** `/api/cms/practice` (the legacy API) accepts arbitrary insurance names, but Studio's content projection validates against the curated list and throws, so `ensureHomepageStudioWorkspace` returns a generic `ERROR` ("Unable to ensure…") and creates no draft. Pinned by a characterization test. H6 should either validate insurances at the write path or map this to an explicit, explainable code. Failing closed is correct; the message is not.
- **F3 — H0 SQL vs Prisma schema:** only the `updatedAt` DB default differs (benign, see §4).
- **F4 — Audit completeness with epoch OFF:** profile action / legacy profile API / details action can commit with no audit row if the audit insert fails (§8). Closed by enabling epoch writes.
- **F5 — Pre-existing lint errors** in `AdminShell.tsx` and `SupportChatDrawer.tsx` (unrelated to this work, unchanged).

**Explicitly unresolved (could not be verified here):**
- **Supabase transaction-pooler behaviour.** Everything was proven on direct local PostgreSQL 14.18. Whether `pg_advisory_xact_lock` and Prisma interactive transactions behave identically through the production pooler (and the effect of Prisma's 5 s interactive-transaction timeout under production lock contention) cannot be established without production access. Verify on a **staging** database that mirrors the pooler before enabling `HOMEPAGE_CANONICAL_EPOCH_WRITES` in production.
- **Deadlock-freedom** is shown under the tested workloads only.
- The lock-order proofs observe PostgreSQL behaviour for representative `run` bodies; they do not statically prove every future caller follows the order.

**Boundaries kept:** no commit/push/deploy; no production DB access/writes; no production H0 migration; no production flag activation; no unified publication, public CMS change, or H6 work; Design route untouched.

**H6 readiness recommendation: CONDITIONALLY READY.** The H0–H3 contracts and the persisted-draft canvas are verified on real PostgreSQL; the fix for F1 is in. Before H6 begins I recommend: (1) decide F2 (validation vs explicit error) since publish will hit the same projection; (2) verify the pooler/advisory-lock question on staging; (3) review and commit the accumulated uncommitted H0–H5.3 work, applying the F1 behaviour change knowingly; (4) keep `HOMEPAGE_STUDIO_PUBLISH` off until H6 explicitly authorizes publication.
