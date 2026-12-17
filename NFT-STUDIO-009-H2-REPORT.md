# NFT-STUDIO-009-H2 REPORT

## Canonical CMS Mutation Safety

**Mode:** Source-only implementation  
**Date:** 2026-12-01 (local)  
**Baseline HEAD:** `8836bf317356b6dacad8c6cb7aaf57c5832f5fbb`  
**Depends on:** H0 (unapplied) + H1  
**NO DB APPLY · NO FLAGS ENABLED · NO COMMIT · NO PUSH · NO DEPLOY**

---

## 1. Baseline

| Check | Result |
|-------|--------|
| Repository | Nature Forward Therapy |
| Branch | `main` @ `8836bf3` |
| H0/H1 source | Present and preserved |
| H0 SQL applied | **No** |
| Unexpected pre-H2 drift | Only expected H0/H1 edits + docs |
| Historical reports | Preserved |

Inspected: `lib/actions/profile.ts`, `app/api/cms/profile/route.ts`, `app/api/cms/specialties/route.ts`, `app/api/cms/practice/route.ts`, `lib/actions/details.ts`, SiteDesign service (unchanged), `lib/audit.ts`, Prisma `$transaction` patterns.

---

## 2. Files changed

### Added

| File | Role |
|------|------|
| `lib/homepage-studio/flags.ts` | Activation flags + publish readiness gate |
| `lib/homepage-studio/flags.test.ts` | Flag/readiness unit tests |
| `lib/homepage-studio/canonical-epoch.ts` | Lock order, epoch bump, `runHomepageCmsMutation` |
| `lib/homepage-studio/canonical-epoch.integration.test.ts` | PG integration suite (skipped without disposable DB) |
| `lib/homepage-studio/test-db-guard.ts` | Disposable DB identity guard |
| `NFT-STUDIO-009-H2-REPORT.md` | This report |

### Modified

| File | Change |
|------|--------|
| `lib/actions/profile.ts` | TX + optional epoch + audit via helper |
| `lib/actions/details.ts` | Atomic insurance replace in one TX + optional epoch |
| `app/api/cms/profile/route.ts` | TX + optional epoch + audit |
| `app/api/cms/specialties/route.ts` | Helper TX + **durable** `UPDATE_SPECIALTIES` audit |
| `app/api/cms/practice/route.ts` | Helper TX (fixes createMany-outside-TX) + **durable** `UPDATE_PRACTICE` audit |
| `lib/homepage-studio/index.ts` | Re-exports |
| `package.json` | `test:homepage-studio:db` |
| Journal / handoff / roadmap | H2 notes |

### Unchanged

- SiteDesign publish/save services
- Public rendering
- H0 SQL (still unapplied)
- Feature flags remain **unset** in this environment

---

## 3. CMS mutation coverage matrix

| Path | Epoch when `HOMEPAGE_CANONICAL_EPOCH_WRITES=1` | Epoch when flag off | Audit |
|------|-----------------------------------------------|---------------------|-------|
| `updateProfile` | In-TX bump after profile update | No epoch touch | best-effort after commit (off); durable in-TX (on) |
| `PUT /api/cms/profile` | Same | No epoch touch | best-effort (off); durable (on); **new** vs prior no-audit |
| `PUT /api/cms/specialties` | Same | No epoch touch | **durable in-TX always** (`UPDATE_SPECIALTIES`) |
| `PUT /api/cms/practice` | Same | No epoch touch | **durable in-TX always** (`UPDATE_PRACTICE`) |
| `updateInsurancesAndPayments` | Same | No epoch touch | best-effort (off); durable (on); insurance create now **inside** same TX |

### Additional homepage-affecting paths (not rewritten)

| Path | Notes |
|------|-------|
| `prisma/seed.ts` | Setup only — out of H2 CMS editor scope |
| `lib/audit.ts` `rollbackAuditLog` | Can mutate profile/practice/insurance **without** epoch — residual risk until addressed |
| SiteDesign draft/publish | Design-only; correctly does **not** bump content epoch |

---

## 4. Transaction and lock-order contract

**Implemented** in `lib/homepage-studio/canonical-epoch.ts`:

When epoch writes are **active**:

1. `pg_advisory_xact_lock(909004001)`
2. `HomepageCanonicalEpoch` singleton `FOR UPDATE`
3. Domain `FOR UPDATE` (profile / practice) inside caller `run`
4. Collection replace / field updates
5. `epoch = epoch + 1`
6. Durable `writeAuditLogTx` when required

When epoch writes are **inactive**:

- Still uses one interactive Prisma transaction for domain atomicity
- **Does not** query/update `HomepageCanonicalEpoch` (safe before H0 apply)
- Specialties/practice still use durable in-TX audit

---

## 5. Epoch activation mechanism

| Env | Default | Meaning |
|-----|---------|---------|
| `HOMEPAGE_CANONICAL_EPOCH_WRITES` | unset/off | CMS saves work without epoch table |
| `HOMEPAGE_STUDIO_PUBLISH` | unset/off | Unified publish remains inactive |

**Fail-closed rules (implemented helpers, flags not enabled):**

- If `HOMEPAGE_CANONICAL_EPOCH_WRITES=1` and table/row missing → mutation throws `HomepageCanonicalEpochError` (no silent skip)
- `assertUnifiedHomepageStudioPublishReady()` requires publish flag + writes flag + successful epoch probe

**Migration-before-activation sequence:**

1. Apply H0 SQL (disposable → then production with auth)
2. Deploy H2 writer code
3. Set `HOMEPAGE_CANONICAL_EPOCH_WRITES=1` only after epoch singleton verified
4. Later H3+ draft service; only then consider `HOMEPAGE_STUDIO_PUBLISH=1` after readiness assert passes

**H2 did not enable any flags.**

---

## 6. Audit changes

| Change | Detail |
|--------|--------|
| Specialties | New durable `UPDATE_SPECIALTIES` via `writeAuditLogTx` |
| Practice | New durable `UPDATE_PRACTICE` via `writeAuditLogTx` |
| Legacy profile API | Now audits (`UPDATE_PROFILE_CMS`) — best-effort when inactive |
| Profile / details | Preserve best-effort when inactive; durable when epoch writes on |
| Unrelated domains | Unchanged |
| Audit failure | Rolls back TX when durable mode active |

---

## 7. Test results

| Suite | Result |
|-------|--------|
| `npm run test:homepage-studio` | **28 pass** (includes skipped PG suite as inactive without DB URL) |
| `npm run typecheck` | **PASS** |
| ESLint (touched files) | **PASS** |
| `npx prisma validate` | Not re-run this tranche; schema unchanged from H0 |

---

## 8. PostgreSQL integration-test status

| Item | Status |
|------|--------|
| Disposable DB URL in environment | **Absent** (`HOMEPAGE_STUDIO_TEST_DATABASE_URL` / `SITE_DESIGN_TEST_DATABASE_URL` unset) |
| Integration suite | **BLOCKED / skipped** — not substituted with mocks for concurrency claims |
| Script | `npm run test:homepage-studio:db` (requires disposable loopback `nft_studio_009_*` or `nft_studio_004a_*`) |

**Unverified on real PostgreSQL in this tranche:** concurrent writers, specialty/epoch atomicity under load, missing-table behavior against live PG when flag on.

Unit tests **do** cover flag fail-closed readiness paths with probes.

---

## 9. Migration / deployment dependencies

1. H0 SQL must be applied before enabling `HOMEPAGE_CANONICAL_EPOCH_WRITES`
2. H2 source must be deployed before enabling that flag
3. Unified publish remains unauthorized and flag-gated
4. No production activation performed

---

## 10. Remaining risks and blockers

| Risk / blocker | Severity |
|----------------|----------|
| PG integration suite not executed (no disposable DB) | **Blocker for concurrency proof** |
| `rollbackAuditLog` can mutate homepage CMS without epoch | Medium — document / follow-up |
| Seed writes without epoch | Low (setup only) |
| Enabling writes flag before H0 apply will fail CMS saves closed | Expected fail-closed — ops hazard if mis-ordered |
| Durable specialties/practice audit changes prior “always save even if audit missing” reality | Intentional |

### Implemented vs inactive

| Behavior | Status |
|----------|--------|
| Shared TX helper + lock order | **Implemented** |
| CMS paths wired | **Implemented** |
| Epoch bumping | **Implemented, inactive** (flag off) |
| Unified publish | **Not implemented**; readiness helper only |
| Production epoch dependency | **Inactive** |

---

## Confirmations

- No H0 migration applied
- No production DB mutations from this agent
- No flags enabled
- No unified Studio publication
- No public rendering changes
- No commit / push / deploy

Await operator review before H3 or any migration/flag activation.
