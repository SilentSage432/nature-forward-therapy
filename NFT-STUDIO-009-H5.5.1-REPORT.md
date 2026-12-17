# NFT-STUDIO-009-H5.5.1 — Payment Method Preservation

Local development only. No commit, no push, no deploy, no production database, no production flag change, no HomepageStudioDocument version change, no H6.

Date: 2026-12-17.

## 1. Repository baseline

- Branch: `main`
- HEAD: `b8ba30fbcfd226603929d80a749cfbabb3dfc5b8` (`fix(cms): allow removing Headway booking links`)
- The uncommitted H0–H5.5 tree was kept.
- Recovery checkpoint `refs/checkpoints/nft-studio-009-h53-pre-reconcile` is still `49e9c4cc2edf769c7569e392939e06852663d62a`.
- The checkpoint directory `/Users/silentsage/Desktop/nft-studio-009-h53-checkpoint` is still present.
- That ref was not pushed.

## 2. Payment data-flow findings

Payment methods are a JSON array on `PracticeDetail.paymentMethods`. There is no database constraint tying them to `PAYMENT_OPTIONS`. The practice API can store any string, including one outside the curated list. Homepage Studio already refuses to draft that value (`UNSUPPORTED_CANONICAL_CONTENT` on `practice.paymentMethods`).

The loss path matched insurance before H5.5:

1. The Details page read the stored JSON array.
2. The form rendered checkboxes only for `PAYMENT_OPTIONS`. A stored method outside that list had no input.
3. The browser omitted it from the submitted payload.
4. `updateInsurancesAndPayments` kept only names present in `PAYMENT_OPTIONS` and wrote that filtered array back.
5. Saving insurance, or saving the form without touching payments, removed the unsupported methods.

`PUT /api/cms/practice` replaced `paymentMethods` with `body.paymentMethods ?? []`. A missing array, a stale editor, or a partial client could not be distinguished from an intentional removal. Nothing compared the submission with the list the client had loaded.

## 3. Root cause

The defect is real. Unsupported methods were omitted from the Details form, then deleted by a filtered overwrite. The practice API had the same full-replace shape with no baseline. This was not an operator unchecking a visible method, and it was not a database constraint.

## 4. Preservation implementation

Insurance and payments now share one decision in `lib/insurance-preservation.ts`. The module still does not write the database.

`assertPaymentReplacement` and `detailsPaymentRequest` use the same rules as the insurance functions, with payment wording:

- Exact string match. No trim, case-fold, or substitution with a curated method.
- The locked stored list must equal `paymentBaseline` / `expectedPayments`. Otherwise the save is `STALE` and nothing is written.
- A missing baseline is `MISSING_BASELINE`.
- A stored method missing from the request must be listed as an explicit removal. Otherwise the save is `UNCONFIRMED_REMOVAL`.
- On Details, a method outside the curated list must have been shown by the form. Unchecking it is the removal. A form that never showed it cannot delete it.
- On the practice API, `expectedPayments` is required. Dropped names must be in `confirmRemovedPayments`. Otherwise the response is HTTP 409.

The Details action and the practice API run both the insurance decision and the payment decision after the `PracticeDetail` row lock and before any write. A conflict on either list rolls the whole mutation back.

## 5. Editor experience

Details shows methods outside the curated list in the same kind of section used for insurance: “Outside the curated list,” with copy that the method is already on the live site, Studio does not treat it as an ordinary option, a check keeps it, and an uncheck removes it. The operator does not have to remove it to save insurance or any other field on the page.

The practice editor keeps non-blank payment lines exactly, names methods outside the curated list, and sends the loaded list plus the lines the operator deleted.

## 6. Mutation safety

Both writers still use `runHomepageCmsMutation`. Lock order, audit insert, epoch bump, RBAC, and revalidation are unchanged. The payment decision sits inside the transaction, after the practice-row lock and before `practiceDetail.update`. A conflict throws before that update, so insurance, payments, expertise, the epoch, and the audit all stay as they were.

Epoch writes on bump the epoch once for a successful payment preservation. Epoch writes off leave the epoch unchanged. An audit-insert failure rolls the payment write back in both modes.

## 7. Studio compatibility

HomepageStudioDocument stays version 1. `PAYMENT_OPTIONS` was not widened. Unsupported stored methods are not imported into a draft. `ensureHomepageStudioWorkspace` still returns `UNSUPPORTED_CANONICAL_CONTENT`, names the method, and leaves the canonical row in place. After the operator unchecks the method and saves, draft initialization succeeds.

## 8. Test results

Gate before the database suites and again before the build: `DATABASE_URL` and `DIRECT_URL` both `127.0.0.1:5432` / `nft_h53_integration_test`, confirmed live with `psql`. SiteDesign PostgreSQL used local `nft_studio_004a_iso_16338` only.

Logged `P0001` errors are the forced audit-insert failures the tests assert.

| Check | Result |
| --- | --- |
| `tsc --noEmit` | pass |
| ESLint on the changed source, tests, and specs | 0 problems |
| Preservation unit tests | 13 passed, 0 failed, 0 skipped |
| `npm run test:homepage-studio` (disposable URL unset) | 198 passed, 0 failed, 0 skipped |
| `npm run test:homepage-studio:db` | 100 passed, 0 failed, 0 skipped |
| `lib/headway-url.test.ts` | 4 passed, 0 failed, 0 skipped |
| `npm run test:site-design` | 192 passed, 0 failed, 0 skipped |
| SiteDesign PostgreSQL | 20 passed, 0 failed, 0 skipped |
| `npm run build` | pass |
| Chrome, epoch writes off | 16 passed, 0 failed |
| Chrome, epoch writes on | 16 passed, 0 failed |

The PostgreSQL file covers curated and mixed payment lists, an unrelated save, explicit removal, unconfirmed removal, a stale baseline, concurrent conflicting replacements, audit rollback with epoch writes off and on, a successful write in both epoch modes, and Studio initialization that stays fail-closed until the method is explicitly removed. Insurance cases in that file still pass.

The browser run covers the Details page keeping `H55 Outside Method` on an ordinary save, Studio naming it and creating no draft, an explicit uncheck, then successful draft creation. It also covers the practice API’s missing baseline, unconfirmed removal, and stale payment list, plus the existing insurance preservation path. Both local servers were stopped afterward (exit 143).

## 9. Files changed

- `lib/insurance-preservation.ts` (shared decision; insurance messages unchanged)
- `lib/insurance-preservation.test.ts`
- `lib/insurance-preservation.postgres.integration.test.ts`
- `lib/actions/details.ts`
- `app/api/cms/practice/route.ts`
- `app/admin/details/page.tsx`
- `components/admin/DetailsForm.tsx`
- `components/admin/PracticeEditor.tsx`
- `e2e/studio-canvas/canonical-entry-points.spec.ts`
- `e2e/studio-canvas/canvas-compat.spec.ts`
- `ARCHITECTURE.md`, `DEVELOPMENT_JOURNAL.md`, `CHAT_HANDOFF.md`, `MASTER_ROADMAP.md`
- `NFT-STUDIO-009-H5.5.1-REPORT.md` (this file)

Nothing was staged or committed.

## 10. Checkpoint readiness

A future checkpoint should include the uncommitted H0–H5.5.1 source, tests, manual H0 SQL (`prisma/migrations-manual/NFT-STUDIO-009-H0-MIGRATION.md` and `nft-studio-009-h0-homepage-studio.sql`), `scripts/nft-studio-009-h53-db-gate.ts`, Playwright canvas config and specs, and the program reports through this file.

Leave out:

- `.env` and `.env.local`
- `prisma/dev.db`
- `node_modules`, `.next`, `.vercel`
- `tmp/`, including `tmp/studio-canvas/auth-state.json`
- credentials, including the deleted `/tmp/nft-h551-editor.env`

Do not push `refs/checkpoints/nft-studio-009-h53-pre-reconcile`. That ref is the pre-reconcile tree, and it is still available.

## 11. Remaining risks

- The practice API still replaces expertise, therapy types, and process steps with the submitted arrays, and an omitted array becomes empty. Those fields do not yet have a loaded-list baseline. Payment methods and insurance do.
- Duplicate stored names are matched as a set. A duplicate row could collapse on rewrite. That was not observed here.
- Supabase transaction-pooler behavior is still unverified. That still blocks `HOMEPAGE_CANONICAL_EPOCH_WRITES` in production.
- H0 SQL is still not applied to production. Studio flags were not changed in production.
- Disposable editors `h55-editor@example.test` and `h551-editor@example.test` remain on `nft_h53_integration_test` only. Password files were deleted.

## 12. H5.6 readiness recommendation

Do not start H6.

H5.5.1 is complete locally and uncommitted. Insurance and payment methods now share one fail-closed preservation contract, and Studio still refuses unsupported canonical values. The next useful step is a development checkpoint of the inventory in §10. Production epoch writes remain blocked on the H5.4 pooler staging plan.
