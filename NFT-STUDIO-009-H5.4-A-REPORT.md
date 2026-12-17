# NFT-STUDIO-009-H5.4-A
## Existing implementation acceptance audit

**Date:** 2026-12-17

**Result:** The H5.4 implementation already in this tree meets its acceptance criteria on disposable local PostgreSQL and in an authenticated Editor browser. It was not reimplemented. It is acceptable as local work. It is not a production activation. H6 was not started. Nothing was committed or pushed.

---

## 1. Repository baseline

| Item | Value |
| --- | --- |
| Branch | `main` |
| HEAD | `b8ba30fbcfd226603929d80a749cfbabb3dfc5b8` |
| `origin/main` | Same commit. 0 ahead, 0 behind. |
| Index | Empty |
| Other worktree | `/Users/silentsage/Desktop/nft-cms-headway-003` at the same commit, clean |
| Checkpoint | `refs/checkpoints/nft-studio-009-h53-pre-reconcile` (`49e9c4cc`) |

H5.4 source blobs match that checkpoint: compatibility module, epoch utility, live projection, draft service, canvas load/state, H5.4 tests, audit, profile action, details action, and the profile and practice APIs. Reconciliation changed one shared file, `lib/profile-fields.ts`, so it re-exports `lib/headway-url.ts` instead of copying those functions. `lib/headway-url.test.ts` was updated to expect that composition. H5.4 behavior was not rewritten.

`NFT-STUDIO-009-H5.4-REPORT.md` exists and describes a finished local implementation. This audit did not treat that report as proof. The checks below were run against the current tree.

---

## 2. H5.4 implementation inventory

| Piece | Where |
| --- | --- |
| F2 comparison | `lib/homepage-studio/canonical-compat.ts` |
| Fail-closed projection | `lib/homepage-studio/live-content.ts` |
| Ensure / reset / status | `lib/homepage-studio/service.ts` |
| Editor notice | `lib/homepage-studio/canvas-load.ts`, `canvas-state.ts`, `components/admin/studio/CanvasDesignWorkspace.tsx` (`notice-live-error`) |
| Atomic audit | `lib/homepage-studio/canonical-epoch.ts` (`writeAuditLogTx` inside the transaction; no `auditMode`) |
| Entry points | `lib/actions/profile.ts`, `app/api/cms/profile/route.ts`, `lib/actions/details.ts`, `app/api/cms/practice/route.ts`, `app/api/cms/specialties/route.ts` |
| Rollback of profile and practice | `lib/audit.ts` through `runHomepageCmsMutation` |
| Tests | `h54.test.ts`, `h54.postgres.integration.test.ts`, `h54-pool-child.ts`, `e2e/studio-canvas/canvas-compat.spec.ts`, entry-point coverage in `canonical-entry-points.spec.ts` |

HomepageStudioDocument stays version 1. H5.4 did not change `prisma/schema.prisma`. The local schema still contains the uncommitted H0 models. They were not applied to production.

---

## 3. F2 — insurance compatibility

**PASS**

Unsupported insurance and payment strings are compared to the existing curated lists and named exactly. Near-misses such as a lowercased plan name are reported, not rewritten. `ensureHomepageStudioWorkspace` and `resetHomepageStudioDraftFromLive` return `UNSUPPORTED_CANONICAL_CONTENT` and write no draft, no audit row, and no epoch change. Canonical rows stay byte-identical.

The Editor sees that text. The canvas initial load sets `liveError`, and the workspace renders it in `notice-live-error` before any draft exists. Clicking “Create private draft” moves the same message into the unavailable notice and still creates nothing. That was confirmed in Chrome against `nft_h53_integration_test`, including the string “Nothing was changed or removed” and the inserted plan name.

An existing draft is not destroyed. Reset is refused and the stored draft JSON and revision stay put. Status keeps `draftValid: true` and explains the missing live fingerprint. Save does not re-read live insurance, so a valid draft can still be saved.

No document schema change was introduced.

**Residual, not a Studio failure**

`PUT /api/cms/practice` still accepts any insurance string. The Details form still keeps only curated checkbox values, so saving it drops an unsupported plan. The browser spec showed that drop, and the previous list remains in the `CHANGE_INSURANCE` audit row. Studio itself does not perform that drop. Changing the legacy API was explicitly left for a later approval.

---

## 4. Audit atomicity

**PASS** for the profile action, the legacy profile API, and the insurance/payments action.

`runHomepageCmsMutation` always inserts the audit row in the same transaction, after the domain write and after any epoch bump. There is no `auditMode` and no best-effort fallback on these paths. A forced audit-insert failure rolls the content and the epoch bump back. A failed content write does not leave a success audit. The epoch moves only when the transaction commits and epoch writes are on. Editor checks and validation are unchanged.

Two layers were run, and they are not the same thing:

| Layer | What it calls | Result |
| --- | --- | --- |
| Node PostgreSQL | Representative profile and practice bodies through `runHomepageCmsMutation`, plus the real `rollbackAuditLog` | Passed with epoch writes off and on |
| Chrome, real server | `updateProfile`, `PUT /api/cms/profile`, `PUT /api/cms/specialties`, `PUT /api/cms/practice`, and the Details form | 9 passed with epoch writes off, 9 passed with epoch writes on, including forced audit failure and concurrent requests |

`writeAuditLog` remains best-effort for announcements, articles, bookshelf, and rollback of those non-homepage entities. That is outside the three paths this criterion names.

---

## 5. F1 — advisory locking

**PASS** on direct local PostgreSQL. **UNVERIFIED** on the Supabase transaction pooler.

Lock order in `canonical-epoch.ts` is advisory lock, then the epoch row when writes are on, then the caller’s domain row locks, then writes, then the epoch bump, then the audit insert. With epoch writes off, the advisory lock is still taken and the epoch steps are skipped. Concurrent insurance replacements settled to exactly one submitted set and did not interleave. Studio draft save queued behind a CMS mutation. A pool of two connections completed ten queued mutations without deadlock. Rollback waits on the epoch row only after it already holds the advisory lock.

These results do not prove production pooler compatibility. Transaction-scoped advisory locks are expected to work only if Prisma keeps the interactive transaction on one connection. That was not tested against Supabase.

`prisma/seed.ts` and `scripts/nft-perf-003-acceptance.mjs` still write outside the lock. They are operator scripts, not request paths.

---

## 6. Headway compatibility

**PASS**

| Check | Result |
| --- | --- |
| Blank Headway | Accepted as `""` |
| Whitespace | Normalized to `""` |
| Invalid nonempty URL | Rejected |
| Psychology Today | Still required |
| Profile save audit | Real `updateProfile` rolls back with the audit insert, epoch off and on |
| Epoch | Unchanged when writes are off; +1 when on |
| Studio document V1 | Accepts a blank Headway string |
| Shared contract | `lib/profile-fields.ts` re-exports `lib/headway-url.ts`. One implementation. |
| Public hide | Hero, Contact, and the article CTA omit Headway when it is absent |
| Private preview | Uses the same homepage presentation as the public page. The hide rule is the Hero rule. A separate browser pass that blanked Headway inside the preview iframe was not run. |

---

## 7. Browser verification

Authenticated as a disposable Editor created only on `nft_h53_integration_test` (`h54a-editor@example.test`). Installed Chrome. Preview flag on for that process only. Publish flag unset. Production login was not used.

| Run | Count |
| --- | --- |
| Epoch writes off: entry points, F2 canvas, draft persistence | 20 passed, 0 failed |
| Epoch writes on: real entry points | 9 passed, 0 failed |

Observed: canvas opens, unsupported insurance is named, draft creation stays closed until the operator saves Details, save and reload work, a revision conflict stays visible, and draft save does not publish.

Not re-run: `canvas-workspace.spec.ts`, `canvas-layout.spec.ts`, `canvas-interaction.spec.ts`. Those belong to earlier canvas tranches.

---

## 8. Database safety

| Target | Evidence |
| --- | --- |
| Homepage Studio | Gate plus live server: `127.0.0.1:5432` / `nft_h53_integration_test` |
| SiteDesign | `127.0.0.1:5432` / `nft_studio_004a_iso_16338` |
| Process overrides | `DATABASE_URL` and `DIRECT_URL` set explicitly for every database command |
| Production | Not contacted. No migration. No flag file change. |

`.env` still points at the hosted pooler and was not the process target.

---

## 9. Regression results

| Check | Result | Note |
| --- | --- | --- |
| `tsc --noEmit` | Pass | |
| ESLint on the H5.4, profile, and Headway files listed in the audit | 0 problems | `DiagnosticsPanel.tsx` was not in this set; its pre-existing effect error remains |
| `npm run test:homepage-studio` | 185 pass, 0 fail | PostgreSQL files in that command skipped |
| `lib/headway-url.test.ts` | 4 pass, 0 fail | |
| `npm run test:site-design` | 192 pass, 0 fail | PostgreSQL file skipped until the dedicated URL was set |
| `npm run test:homepage-studio:db` | 82 pass, 0 fail | Includes H5.4. Logged Prisma errors are forced audit failures |
| SiteDesign PostgreSQL file | 20 pass, 0 fail | |
| Playwright, specs above | 29 pass, 0 fail | 20 epoch-off + 9 epoch-on |
| `npm run build` | Pass | Process URL was the disposable H5.3 database |
| Other canvas Playwright files | Not executed | Not required to judge H5.4, and not claimed as passed |

---

## 10. Remaining defects

| Item | Severity | Blocks H6? |
| --- | --- | --- |
| Supabase pooler / advisory-lock behaviour unverified | High for production epoch-write activation. Not a local H5.4 defect. | Blocks production activation. Does not by itself require rewriting H5.4. |
| Legacy practice API still stores non-curated insurance | Medium. New bad values can still appear. | No, unless H6 assumes the legacy API is closed. |
| Details form drops non-curated values without saying so | Medium. Audited and reversible. | No. |
| Best-effort audit remains outside homepage CMS | Low for this scope. | No. |
| Seed and perf script bypass the lock | Low. Operator-only. | No. |
| Blank-Headway preview was not clicked in the iframe | Low. Same Hero component is unit-tested. | No. |

---

## 11. H5.4 acceptance recommendation

Accept the existing implementation. Do not reimplement it.

Local F2, audit atomicity, locking, Headway composition, and the Editor canvas workflow meet the criteria that can be proven without a remote database. The residuals above are known boundaries, not failed implementation.

Do not commit or push until that is separately authorized. Do not apply H0 to production. Do not turn on `HOMEPAGE_CANONICAL_EPOCH_WRITES` or `HOMEPAGE_STUDIO_PUBLISH` in production.

---

## 12. H6 readiness

Do not start H6.

H5.4 is locally acceptable, and the reconciled tree is still uncommitted. H6 should wait for an operator decision to keep this tree, and for the staging pooler test before any production epoch-write flag. Starting publication work before that test would put an unproven lock on the production connection path.

---

## 13. Proposed next tranche

A bounded staging verification of the existing lock and audit contract against a Supabase staging database that uses the same transaction pooler and direct connection split as production. No production database, no production flags, no H6, no schema widening. The procedure is already written in `NFT-STUDIO-009-H5.4-REPORT.md` §8. It was not run in this audit.

**NFT-STUDIO-009-H5.4-A COMPLETE**

**H5.4 ACCEPTED LOCALLY. NOT COMMITTED. H6 NOT STARTED.**
