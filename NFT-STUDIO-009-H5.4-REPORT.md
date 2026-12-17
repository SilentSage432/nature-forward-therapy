# NFT-STUDIO-009-H5.4 — Pre-Publication Compatibility and Audit Hardening

**Status:** Complete locally. **Uncommitted. Not pushed. Not deployed. H6 not started.**
**Scope:** source changes + disposable local PostgreSQL (`nft_h53_integration_test`, 127.0.0.1:5432) only. No remote database was created, contacted, or mutated; no production access; no production flag or migration.

Headline:
1. **F2 resolved** — canonical insurance / payment values that Studio cannot represent now produce a precise, fail-closed error that names the exact values. Nothing is dropped, rewritten, or added to the curated list.
2. **Audit atomicity closed** — the profile action, legacy profile API, and insurance/payments action (and the audit-rollback path, which the review found was also unprotected) now write content and audit in **one transaction**, in both epoch modes. The best-effort audit path no longer exists.
3. **F1 locking reviewed** — every canonical collection writer now goes through the shared contract (enforced by a static test); lock order is consistent; default-OFF behaviour is documented and tested. One additional discrepancy (audit rollback) was found and fixed.
4. Supabase pooler compatibility is **not** claimed. A staging test plan is in §8.

---

## 1. Baseline and discrepancies

Inspected (read, not assumed): H0 SQL, H2 `canonical-epoch.ts`, H3 `service.ts`, `live-content.ts`, `schema.ts` (V1 validation), `cms-options.ts`, the five mutation entry points, `lib/audit.ts`, canvas load/state/actions, seed and scripts, and the H5.3 report/tests.

| # | Discrepancy | Finding | Disposition |
|---|---|---|---|
| D1 | Audit rollback writes canonical tables outside the contract | `rollbackAuditLog` (reached via `POST /api/admin/audit/rollback`, Developer-only) restored `PractitionerProfile` and `PracticeDetail` **and the `Insurance` collection** with the global Prisma client: **no advisory lock, no row lock, no epoch bump, non-atomic `deleteMany` + `createMany`, best-effort audit**. This was a missed writer in H2/H5.3 and a real instance of the F1 race plus the audit gap. | **Fixed** (§4, §5) |
| D2 | Legacy best-effort audit still present in 3 entry points | Profile action, legacy profile API, insurance/payments action used `best-effort` when epoch writes were OFF | **Fixed** (§4) |
| D3 | H5.3 report called the insurance finding "F2" while the characterization test was labelled "F3" | Naming only. H5.4 uses **F2** for the insurance compatibility finding throughout. | Documented |
| D4 | `getHomepageStudioStatus` silently reported a null live fingerprint when projection failed | Reason was invisible | **Fixed** (status now carries `liveContentIncompatibility`) |
| D5 | Details form silently drops non-curated insurance on save | `lib/actions/details.ts` filters submitted values to the curated list (pre-existing). The form only renders curated options, so saving is an implicit, audited drop. | **Not changed** — documented as the reconciliation path and a risk (§7) |
| D6 | Out-of-contract operator writers | `prisma/seed.ts` (init-only `count()` guard, non-transactional) and `scripts/nft-perf-003-acceptance.mjs` (direct profile updates) | **Not changed** — operator scripts; documented (§5) |

Everything else matched the H5.3 report.

## 2. Files changed

**New**
- `lib/homepage-studio/canonical-compat.ts` — pure compatibility check + `CanonicalContentIncompatibleError`
- `lib/homepage-studio/h54.test.ts` — 18 unit/static tests
- `lib/homepage-studio/h54.postgres.integration.test.ts` — 28 tests (27 + availability)
- `lib/homepage-studio/h54-pool-child.ts` — child process for the small-connection-pool check (gated, test-only)
- `e2e/studio-canvas/canvas-compat.spec.ts` — 4 browser specs
- `NFT-STUDIO-009-H5.4-REPORT.md`

**Modified**
- `lib/homepage-studio/canonical-epoch.ts` — `auditMode` removed; audit always `writeAuditLogTx` inside the transaction
- `lib/homepage-studio/live-content.ts` — detect unsupported values before projection; map schema failures to the actionable error
- `lib/homepage-studio/service.ts` — new `UNSUPPORTED_CANONICAL_CONTENT` result (ensure + reset); status explains missing fingerprint
- `lib/homepage-studio/types.ts` — new result type; optional `liveContentIncompatibility`
- `lib/homepage-studio/canvas-load.ts`, `canvas-state.ts` — surface the actionable message; treat as "storage unavailable" (local edits kept)
- `lib/audit.ts` — `rollbackAuditLog` routes `PractitionerProfile` / `PracticeDetail` through `runHomepageCmsMutation`
- `lib/actions/profile.ts`, `lib/actions/details.ts`, `app/api/cms/profile/route.ts`, `app/api/cms/practice/route.ts`, `app/api/cms/specialties/route.ts` — drop `auditMode` / unused flag import (RBAC, validation, success contracts untouched)
- Tests updated for the contract change: `canonical-epoch.integration.test.ts`, `h53.postgres.integration.test.ts` (F2 characterization now asserts the actionable error; `auditMode` removed), `e2e/studio-canvas/canonical-entry-points.spec.ts` (audit failure now rolls back in both modes)
- `package.json` — `test:homepage-studio:db` includes the H5.4 suite
- Docs: `DEVELOPMENT_JOURNAL.md`, `CHAT_HANDOFF.md`, `MASTER_ROADMAP.md`, `ARCHITECTURE.md`, `NFT-STUDIO-009-H5.3-REPORT.md` (pointer to this report)

Not modified: H0 SQL, `prisma/schema.prisma`, HomepageStudioDocument V1 schema, `lib/cms-options.ts`, `.env*`, public CMS rendering, RBAC.

## 3. F2 resolution — insurance compatibility

**Cause (confirmed):** `PUT /api/cms/practice` accepts any insurance / payment string. `HomepageStudioDocument` V1 allowlists both against `INSURANCE_OPTIONS` / `PAYMENT_OPTIONS` (`lib/cms-options.ts`, derived from `FALLBACK_CONTENT`). Live projection therefore failed with a Zod error that surfaced as a generic `ERROR`. The same condition applies to **payment methods**, so H5.4 covers both fields with one mechanism (the user-facing problem is identical).

**Ownership (Rule 4):** curated lists own what Studio supports; canonical rows own stored values; `canonical-compat.ts` only compares them. It lives beside the projection, composes the existing lists, and does not create a second list.

**Behaviour now**
- `ensureHomepageStudioWorkspace` and `resetHomepageStudioDraftFromLive` return `{ ok:false, code:"UNSUPPORTED_CANONICAL_CONTENT", message, unsupported:[{field, values, supportedOptions}], issues? }`.
- Message example: *Homepage Studio cannot start a draft because the live site stores insurance options "Cigna", "Humana" that Studio does not support. Nothing was changed or removed from your live content. An operator must reconcile these values first (see the "Canonical content reconciliation" procedure in NFT-STUDIO-009-H5.4-REPORT.md).*
- Values are listed exactly, in canonical order, de-duplicated; near-misses (`aetna`, `" Aetna"`) are **reported, not normalized**. The message truncates after 12 values ("and N more"); the structured result keeps all.
- Other projection failures (for example an invalid stored URL) are mapped to the same code with `issues` paths instead of a generic error.
- The canvas names the values up front (`notice-live-error`) and, if the operator tries to create a draft anyway, shows the message in the "saving unavailable" notice. Local edits are kept. Visiting the canvas still creates nothing.
- **Fail-closed:** the error is thrown before any Studio write, inside the transaction. Verified: no `HomepageStudioState` row, no audit row, no epoch movement, byte-identical canonical tables (including the unsupported rows).
- **Not done (needs approval):** widening the document schema or curated list, auto-rewriting canonical rows, changing the legacy write path's validation.

### Canonical content reconciliation (operator procedure)

Reconciliation is a **human decision**; the system never makes it. Use a staging or disposable copy first if possible.

1. **Identify.** Open the canvas as an Editor/Developer (the notice names the values), or read-only:
   ```sql
   SELECT "name", "sortOrder" FROM "Insurance" ORDER BY "sortOrder";
   SELECT "paymentMethods" FROM "PracticeDetail" ORDER BY "createdAt" LIMIT 1;
   ```
   Compare each value with the curated lists in `lib/cms-options.ts` (`FALLBACK_CONTENT.practice.insurances` / `paymentMethods`). Anything not matching **character for character** is unsupported.
2. **Decide per value** (record the decision in the change record):
   - **Remove it from the live site** (it should not be shown). Use the Admin **Details** form (`/admin/details`) and save. The form offers only curated options, so saving drops the unsupported value. This is an audited `CHANGE_INSURANCE` action whose `previousState` preserves the old list, and it can be reverted with the Developer audit rollback.
   - **Correct a spelling or case variant** (`aetna` → `Aetna`). Same form: tick the curated option, save.
   - **The value is legitimately new** (a plan the practice accepts). This needs an **architectural change request**: add it to `FALLBACK_CONTENT.practice.insurances` / `paymentMethods`. That list also drives the public fallback content and the document allowlist, so it requires review and a release. Do not edit the database to "fit" Studio.
3. **Verify.** Reload the canvas. `notice-live-error` must disappear. Then "Create private draft" succeeds.
4. **Never** run ad-hoc `UPDATE`/`DELETE` against production for this; use the audited form. Studio itself never changes these rows.
5. **Prevention (decision for approval):** add curated-list validation to `PUT /api/cms/practice`. This changes a legacy API contract, so it was deliberately not done here.

## 4. Audit behaviour (atomicity)

**Change:** `runHomepageCmsMutation` no longer accepts `auditMode`. Order inside the single Prisma interactive transaction: advisory lock → (epoch row lock if enabled) → domain row locks → write → (epoch bump if enabled) → **`writeAuditLogTx` (always)**. A failing audit insert aborts the transaction: content, collection replacement, and epoch bump all roll back and the error propagates.

Entry-point matrix (real server, real PostgreSQL, forced audit-insert failure via an `AuditLog` trigger):

| Entry point | Epoch OFF (before → now) | Epoch ON |
|---|---|---|
| Profile server action | write persisted, audit lost → **rolled back, error shown** | rolled back |
| Legacy `PUT /api/cms/profile` | write persisted, audit lost → **rolled back, HTTP 500** | rolled back |
| Insurance/payments server action | write persisted, audit lost → **rolled back, error shown** | rolled back |
| `PUT /api/cms/specialties`, `PUT /api/cms/practice` | rolled back (unchanged) | rolled back |
| Audit rollback (Developer) | non-atomic, best-effort audit → **atomic, durable `ROLLBACK` audit** | atomic (+epoch bump) |

**Changed failure behaviour (document for operators):** if the audit table cannot be written, the edit now **fails** and nothing is saved. Previously the edit could save with no audit record. Server actions show their existing error text ("Could not save profile changes." / "Could not save insurance and payment changes."); APIs return their existing 500 body. Success responses, RBAC checks, and input validation are unchanged. Cost: an `AuditLog` outage now blocks homepage content edits (intended — unified publication cannot tolerate unaudited canonical changes).

Verified with real triggers: failed audit leaves the profile row, the full live-table snapshot, the epoch, and the audit table exactly as before, in both epoch modes; a failing `ROLLBACK` audit insert reverts the restore and the bump.

## 5. F1 locking review

**Writers to the affected tables (`Specialty`, `Insurance`, `FocusTag`, `PracticeDetail`, `PractitionerProfile`), found by repo-wide search and now pinned by a static test:**

| Writer | Locking | Status |
|---|---|---|
| `PUT /api/cms/specialties`, `PUT /api/cms/practice`, `PUT /api/cms/profile` | `runHomepageCmsMutation` | contract |
| `updateProfile`, `updateInsurancesAndPayments` actions | `runHomepageCmsMutation` | contract |
| `rollbackAuditLog` (profile, practice + insurances) | `runHomepageCmsMutation` (**new**) | contract |
| Studio service (ensure / save / reset) | advisory → epoch → domain rows; writes only Studio tables | consistent order |
| `prisma/seed.ts` | none; `count()`-guarded initial create; run by an operator | out of contract, documented |
| `scripts/nft-perf-003-acceptance.mjs` | none; single-statement profile updates; operator test script | out of contract, documented |
| Readers (`lib/content.ts`, canvas load) | none (read committed) | unchanged; a multi-query reader can straddle a commit (pre-existing; not a collection-integrity issue because each collection is replaced in one transaction) |

`h54.test.ts` fails if any non-test runtime file outside the five entry points and `lib/audit.ts` writes these tables, or if a writer in those files uses the global client instead of `tx`, or if rollback stops using the shared utility.

**Lock order (consistent everywhere):** `pg_advisory_xact_lock(909_004_001)` → `HomepageCanonicalEpoch` row `FOR UPDATE` → `PractitionerProfile` / `PracticeDetail` rows `FOR UPDATE` → writes → epoch bump → audit insert. With epoch writes OFF the epoch steps are skipped and the order is a strict subsequence. Studio service takes advisory → epoch → domain rows as well (asserted statically and proven in H5.3).

**Default-OFF behaviour (documented in `canonical-epoch.ts`, `ARCHITECTURE.md`):** with `HOMEPAGE_CANONICAL_EPOCH_WRITES` unset, mutations still take the advisory lock (needs no table, valid before H0), do not touch the epoch table, and write their audit in the same transaction. Observable effects: concurrent CMS edits and Studio draft writes queue one at a time.

**Tested workloads on direct local PostgreSQL 14 (no unexpected serialization or deadlock paths found):**

| Workload | Result |
|---|---|
| 12 concurrent insurance collection replacements, epoch OFF | all succeed; final collection is exactly one submitted set; epoch unchanged; 12 audit rows; 168 ms |
| 6 replacements + 2 concurrent audit rollbacks, epoch ON | all succeed; final collection is exactly one valid set; epoch +8; audit +8 |
| Mixed: 5 profile + 5 practice + rollback + 2 racing Studio saves + status read | all settle; epoch +11 (Studio never bumps); exactly one save wins; no lingering lock waiters |
| Studio draft save racing two CMS mutations, epoch OFF | all succeed |
| Rollback lock order | rollback blocked on the epoch row already holds the advisory lock (observed via `pg_try_advisory_xact_lock` and `pg_stat_activity`) |
| **Pool of 2 connections, 10 concurrent mutations** (separate process, `connection_limit=2`), epoch OFF and ON | all 10 complete (≈0.4–0.5 s); no pool-exhaustion deadlock |

Observation: every queued waiter holds one pooled connection while it waits for the advisory lock. With the pool tested (2) the lock holder always owns its connection, so it progresses. Long queues are bounded by the Prisma interactive-transaction limits (default `maxWait` 2 s to obtain a connection, `timeout` 5 s). Each mutation takes milliseconds, but a prolonged hold (for example a stuck external transaction) would make queued edits fail with a transaction timeout rather than hang forever.

**Not claimed:** deadlock-freedom beyond these workloads; anything about the Supabase pooler (see §8).

## 6. Test results

| Check | Result |
|---|---|
| TypeScript `tsc --noEmit` | **pass**, 0 errors |
| ESLint on 20 changed/new files (source, tests, specs) | **0 errors, 0 warnings**. (The 2 pre-existing errors in `AdminShell.tsx` / `SupportChatDrawer.tsx` are in files untouched by H5.4.) |
| Homepage Studio unit/static tests (`npm run test:homepage-studio`, DB env unset) | **174 / 174** (155 before; +18 H5.4 tests, +1 availability) |
| SiteDesign regression (`npm run test:site-design`) | **192 / 192** |
| PostgreSQL integration (`npm run test:homepage-studio:db`, disposable DB) | **82 / 82** (epoch 8 + service 6 + H5.3 40 + H5.4 28), identical on 3 consecutive runs |
| Playwright — Editor, epoch writes ON, full suite | **75 passed, 2 skipped, 0 failed** (the 2 skips are the "H0 not applied" specs, not re-run here) |
| Playwright — Developer, epoch ON, full suite | **68 passed, 9 skipped, 0 failed** (Editor-only / H0-absent specs skip) |
| Playwright — Editor, epoch writes **OFF** (entry points, persistence, compat) | **20 / 20 passed** |
| Production build (`npm run build`, explicit local env, all flags off) | **pass** |

Coverage requested in the brief:

| Requirement | Evidence |
|---|---|
| Unsupported insurance names | unit (exact/dedupe/near-miss/truncation), PG (ensure ×2 epoch modes, concurrent ×8, reset, status, canvas load), browser |
| Actionable error details | message names values; structured `unsupported[].values` and `supportedOptions`; canvas notice |
| No canonical data loss | full live-table snapshot equality after every failed attempt; unsupported row still present; read-only fake-tx test records zero writes |
| Audit failure rollback | PG: profile + collection + rollback paths, epoch ON/OFF; browser: all five real entry points in **both** modes |
| Default-OFF epoch behaviour | PG (epoch unchanged, audit atomic, serialization), browser epoch-OFF suite |
| Concurrent collection replacement | PG ×12 OFF, ×6 + rollbacks ON, pool-of-2 child process; browser 20-request storm (H5.3 spec, passes) |

## 7. Remaining risks

1. **Supabase pooler unverified.** Per `CHAT_HANDOFF.md` production `DATABASE_URL` is the Supabase pooler and `DIRECT_URL` is the direct connection (`lib/system-health.ts` reports "transaction" mode for `pgbouncer=true` / port 6543). The exact production URL was not read or inspected in this tranche. The design uses only **transaction-scoped** advisory locks (`pg_advisory_xact_lock`) and `SELECT … FOR UPDATE`, which are valid in transaction pooling only if the whole Prisma interactive transaction stays on one server connection. That is expected but **not proven**. Do not enable `HOMEPAGE_CANONICAL_EPOCH_WRITES` in production until §8 passes.
2. **Audit availability now gates edits.** An `AuditLog` write failure blocks profile/practice/specialty edits (and rollbacks). Intended, but operationally visible.
3. **Queueing under contention.** All canonical mutations and Studio writes serialize; waiters hold pooled connections and are bounded by Prisma transaction timeouts (§5). Fine for a single-practice CMS; not a general high-concurrency design.
4. **Legacy write path still accepts non-curated values (F2 prevention not implemented).** Studio now explains and fails closed, but new non-curated values can still be entered through `PUT /api/cms/practice`. Needs an approval decision (§3.5).
5. **Details form drops non-curated insurance silently on save (D5).** Audited and reversible, but not surfaced in the success message. Candidate small follow-up.
6. **Out-of-contract operator scripts** (`seed.ts`, perf script) bypass locks and audit by design.
7. **Import cycle** `lib/audit.ts` ⇄ `canonical-epoch.ts`: safe (call-time use only; build and tests pass) but worth removing when `lib/audit.ts` is next split.
8. **Deadlock-freedom** is demonstrated only for the workloads above.
9. **Pre-existing:** 2 ESLint errors in `AdminShell.tsx` / `SupportChatDrawer.tsx`; the multi-query public reader can straddle a commit.

## 8. Staging test requirements (future; nothing was created or accessed)

**Goal:** prove — against a Supabase staging database that mirrors production's connection topology — that advisory locks, row locks, atomic collection replacement, and durable audit behave as on direct PostgreSQL.

**Preconditions (all required before any connection):**
- A **dedicated, isolated Supabase staging project** (never the production project, never a branch sharing production data). Operator provides its project ref; the production ref must be explicitly denied.
- Staging data is synthetic or a sanitized copy; no production secrets, accounts, or PII.
- Written approval for the staging run.

**Connection mode** (mirror production):
- `DATABASE_URL` → the staging **transaction pooler** (port 6543, `?pgbouncer=true&connection_limit=<n>`), used by the app under test.
- `DIRECT_URL` → the staging **direct / session** connection (port 5432), used only for migration application and for the **observation probe**.
- Also repeat once through the **session-mode pooler** if the production plan could use it.

**Prisma configuration:** `schema.prisma` already declares `url = env("DATABASE_URL")` and `directUrl = env("DIRECT_URL")`; keep it unchanged. Set `connection_limit` to production's value and a second run with a small value (2–3). Record Prisma interactive-transaction defaults (`maxWait` 2 s, `timeout` 5 s) and the pooler's pool size and `statement_timeout` / `idle_in_transaction_session_timeout`.

**Transaction pooling considerations to verify (hypotheses, not facts):**
1. `pg_advisory_xact_lock` taken inside a Prisma interactive transaction blocks a second transaction's lock **through the pooler** (the same server connection is pinned from `BEGIN` to `COMMIT`).
2. `SELECT … FOR UPDATE` on the epoch / profile / practice rows holds across statements of one interactive transaction.
3. Statements inside one interactive transaction are never split across server connections (no "lock acquired on a different backend").
4. No session-level advisory locks are used (confirmed by code search: only `pg_advisory_xact_lock`).
5. Prepared-statement handling with `pgbouncer=true` does not break `$queryRaw` / `$executeRaw`.
6. Waiters queued on the advisory lock consume pool slots; confirm no starvation of unrelated queries at production pool size.

**Locking verification procedure (run the existing suites with staging overrides after a staging-specific gate is added):**
1. Apply `nft-studio-009-h0-homepage-studio.sql` to staging via `DIRECT_URL` only (idempotent, additive); verify three tables + epoch singleton.
2. Run the H5.3/H5.4 PG suites with the **app client on the pooler URL** and the **probe client on the direct URL**: lock-order proofs (hold epoch/advisory locks from the direct connection, observe the app's waiter in `pg_stat_activity`), serialization, atomic replacement under a concurrent reader, audit-failure rollback (trigger on staging `AuditLog`), small-pool child process, mixed workload.
3. Run `canonical-entry-points.spec.ts` against a staging-pointed **local** Next server (not a deployed site) with epoch writes ON and OFF.
4. Pass criteria: all suites green; no lingering waiters in `pg_stat_activity`; no transaction-timeout (`P2028`) in the normal workloads; audit-failure cases leave staging data unchanged. Any failure ⇒ keep epoch writes OFF in production.

**Safety gates:**
- Add a staging gate analogous to `assertH53ProcessDatabaseEnvironment`: both URLs must be explicitly supplied for the process; host must match the operator-supplied staging project host list; project ref must equal the staging ref and must **not** equal the production ref; database name must be the staging name; no defaulting to `.env*`; error messages never echo URLs.
- Run all commands with explicit inline environment overrides; never rely on `.env.local` precedence.
- `HOMEPAGE_STUDIO_PUBLISH` unset; app runs locally, not deployed.
- Abort immediately on any connection that is not the staging host.

**Rollback procedure:**
- Test data is created only in staging; recreate/restore the staging project from its backup or drop the three H0 tables:
  `DROP TABLE "HomepageStudioVersion"; DROP TABLE "HomepageStudioState"; DROP TABLE "HomepageCanonicalEpoch";` (staging only; the production H0 file's commented rollback is the reference).
- Remove any triggers installed on staging `AuditLog` (`h54_audit_fail`, `h53_*`) and test rows (`AuditLog.action LIKE 'H5%'`).
- Production is never involved; no production rollback applies.

## 9. H6 readiness recommendation

**READY FOR H6 PLANNING, NOT READY FOR PRODUCTION ACTIVATION.**

- The two blockers from H5.3 are closed: Studio fails closed with an actionable error when canonical data is unsupported (F2), and canonical content and audit are atomic in every mode (F4 + D1).
- The staging / pooler test (§8) is a **gate for enabling `HOMEPAGE_CANONICAL_EPOCH_WRITES` in production**, and therefore for any publication that depends on the epoch. It is not required to *design* H6.
- Before H6 implementation I recommend: (1) decide whether to validate insurance/payment values at the legacy write path (§7.4); (2) review and commit the accumulated uncommitted H0–H5.4 work, knowingly accepting the F1 serialization and the audit-blocks-edits behaviour; (3) keep `HOMEPAGE_STUDIO_PUBLISH` off until H6 is explicitly authorized.

**Boundaries kept:** no production database access, no remote database writes, no production migration, no production flag change, no unified publication, no H6, no unrelated redesign, no commit, no push, no deploy. All database commands ran behind the H5.3 gate (server-reported `127.0.0.1:5432 / nft_h53_integration_test`) with explicit inline overrides. `.env*` were not modified. Test servers were stopped; the disposable database and `tmp/` artifacts are retained locally (git-ignored).
