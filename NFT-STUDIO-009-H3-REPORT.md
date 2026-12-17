# NFT-STUDIO-009-H3 REPORT

## Unified Private Draft Lifecycle

**Mode:** Source-only implementation  
**Date:** 2026-12-01 (local)  
**Baseline HEAD:** `8836bf317356b6dacad8c6cb7aaf57c5832f5fbb`  
**Depends on:** H0 (unapplied) + H1 + H2  
**NO ROUTES · NO FLAGS · NO DB APPLY · NO COMMIT · NO PUSH · NO DEPLOY**

---

## 1. Baseline

| Check | Result |
|-------|--------|
| Repository | Nature Forward Therapy |
| Branch | `main` @ `8836bf3` |
| H0–H2 source | Preserved |
| H0 SQL applied | **No** |
| Unexpected unrelated tracked drift | None beyond H0–H2 work |
| Historical reports | Preserved |

Inspected: `HomepageStudioState` schema, fingerprint helpers, H2 lock/epoch helpers, SiteDesign draft service, CMS readers. Prisma client regenerated locally for H0 model types (`prisma generate` only — no DB apply).

---

## 2. Files changed

### Added

| File | Role |
|------|------|
| `lib/homepage-studio/types.ts` | Workspace / status / operation result types |
| `lib/homepage-studio/live-content.ts` | Live CMS projection + design baseline source rule |
| `lib/homepage-studio/client-contract.ts` | Discard-local unsaved (client-only) |
| `lib/homepage-studio/service.ts` | ensure / load / save / reset / status |
| `lib/homepage-studio/service.unit.test.ts` | Auth, validation, client discard tests |
| `lib/homepage-studio/service.integration.test.ts` | PG lifecycle suite (skipped without disposable DB) |
| `NFT-STUDIO-009-H3-REPORT.md` | This report |

### Modified

| File | Change |
|------|--------|
| `lib/homepage-studio/index.ts` | Export draft service API |
| `package.json` | `test:homepage-studio:db` includes service integration |
| Journal / handoff / roadmap | H3 documentation |

### Not changed

- Admin/public routes (service **not mounted**)
- CMS mutation paths (H2)
- SiteDesign save/publish services
- Feature flags (remain unset)

---

## 3. Draft service API

| Function | Purpose |
|----------|---------|
| `ensureHomepageStudioWorkspace(actor)` | Create singleton private draft once; never overwrite existing |
| `loadHomepageStudioWorkspace(actor)` | Read persisted draft; `NOT_FOUND` if absent |
| `saveHomepageStudioDraft({ actor, document, expectedDraftRevision })` | Validate + optimistic revision save |
| `resetHomepageStudioDraftFromLive({ actor, expectedDraftRevision, confirmExplicitIntent })` | Explicit rebuild from live |
| `getHomepageStudioStatus(actor)` | Drift metadata (fingerprint / epoch) |
| `createDiscardLocalUnsavedContract` / `discardLocalUnsavedEdits` | Client-only discard |

All mutating APIs require Editor/Developer `StudioActor` (`id` + `email`). Missing actor → `UNAUTHORIZED`.

---

## 4. Initialization transaction

Lock order (aligned with H2):

1. `pg_advisory_xact_lock(909004001)`
2. Re-check singleton row (concurrent ensure → single create)
3. Epoch row `FOR UPDATE` via `acquireHomepageCanonicalEpochLock`
4. Profile / Practice `FOR UPDATE`
5. Load live CMS content + fingerprint
6. Resolve design via documented source rule
7. Insert `HomepageStudioState` (`draftRevision = 0`)
8. Durable `ENSURE_HOMEPAGE_STUDIO_DRAFT` audit

**Never** overwrites existing rows. Invalid stored `draftJson` → `INVALID_DRAFT` with raw preserved.

**Design source rule (init / reset):**

1. Valid `SiteDesignState.draftJson` → `site-design-draft`
2. Else valid `publishedJson` → `site-design-published`
3. Else canonical default → `canonical-default`

**Limitation:** While `HOMEPAGE_CANONICAL_EPOCH_WRITES` is off, legacy CMS writers do not take the epoch lock. Init/reset still lock epoch + domain rows, but concurrent non-participating CMS writes can race. Full concurrent consistency is **not claimed** without PG integration verification + epoch writes enabled.

Missing H0 tables → explicit `TABLES_MISSING` / `EPOCH_UNAVAILABLE` (no alternate store).

---

## 5. Save / revision contract

- Full `parseHomepageStudioDocument` validation before TX
- `expectedDraftRevision` + `updateMany` predicate
- Conflict keeps caller local unsaved edits (message instructs compare/reload)
- Durable `SAVE_HOMEPAGE_STUDIO_DRAFT` audit in TX (audit failure rolls back)
- **Does not** refresh `baselineCanonicalEpoch` / fingerprint
- **Does not** mutate CMS or SiteDesign published/draft JSON

---

## 6. Reset / conflict contract

| Operation | Behavior |
|-----------|----------|
| Discard local unsaved | Client-only reload of persisted draft |
| Save conflict | `CONFLICT`; no overwrite |
| Reset persisted draft | Requires `confirmExplicitIntent=true` + revision match; rebuilds content+design; refreshes baseline; bumps revision; audits `RESET_HOMEPAGE_STUDIO_DRAFT` |
| Canonical drift | Detected via status fingerprint (± epoch); **no auto-merge** |
| Historical restore | **Deferred to H6** — reset message states restore is separate |

---

## 7. SiteDesign compatibility

| Concern | H3 decision |
|---------|-------------|
| `SiteDesignState.publishedJson` | Untouched |
| `SiteDesignState.draftJson` | Read for baseline design only |
| `SiteDesignVersion` | Untouched |
| Existing Design save/publish | Unchanged while unified publish inactive |
| Mirror unified draft → SiteDesign draft | **Deferred** — avoids dual writable draft authorities |

**Later cutover contract (not implemented):** at unified publish cutover, Design editor Save/Publish retires or becomes a facade over Homepage Studio; until then SiteDesign draft remains the Design workspace authority and Studio private draft remains separate.

---

## 8. Test results

| Check | Result |
|-------|--------|
| `npm run test:homepage-studio` | **35 pass** |
| `npm run typecheck` | **PASS** |
| ESLint `lib/homepage-studio` | **PASS** |
| `npx prisma validate` | **PASS** |

Covered in unit tests: unauthorized access, invalid document rejection, reset intent gate, discard-local contract, no ambient DB ensure.

---

## 9. PostgreSQL integration status

| Item | Status |
|------|--------|
| Disposable DB URL | **Absent** |
| `service.integration.test.ts` | **BLOCKED / skipped** |
| Claims not verified on PG | Concurrent ensure, save/reset/drift/CMS preservation under real locking |

Run later with:

`HOMEPAGE_STUDIO_TEST_DATABASE_URL=… npm run test:homepage-studio:db`

---

## 10. Known risks and H4 dependencies

| Risk | Notes |
|------|-------|
| PG concurrency unverified | Blocker for hard concurrency claims |
| Epoch writes still off | Drift relies primarily on fingerprint until H2 flag enabled post-H0 |
| Service not mounted | Intentional — H4 canvas/preview must opt in carefully |
| Dual draft authorities until cutover | Documented; no mirror in H3 |

**H4 dependencies:** authenticated preview composition (`SET_DOCUMENT`), canvas mounting behind explicit authorization, disposable DB verification of H3, H0 SQL applied before any ensure in a real environment.

---

## Confirmations

- No H0 migration applied  
- No flags enabled  
- No admin/public routes mounted  
- No production drafts created by this tranche’s unit tests  
- No public CMS / published SiteDesign mutations from the draft service  
- No commit / push / deploy  

Await operator review before H4 or any activation.
