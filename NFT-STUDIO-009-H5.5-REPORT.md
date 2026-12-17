# NFT-STUDIO-009-H5.5 — Legacy Insurance Preservation

Local development only. No commit, no push, no deploy, no production database, no production flag change, no HomepageStudioDocument version change, no H6.

Date: 2026-12-17.

## 1. Repository baseline

- Branch: `main`
- HEAD: `b8ba30fbcfd226603929d80a749cfbabb3dfc5b8` (`fix(cms): allow removing Headway booking links`)
- `origin/main` is the same commit. This checkout was not pushed.
- The working tree already held the uncommitted H0–H5.4 Studio work and the H5.3-R reconciliation. Those changes were kept.
- H5.4-A had accepted the existing H5.4 implementation locally (`NFT-STUDIO-009-H5.4-A-REPORT.md`).
- Recovery checkpoint from H5.3-R is still present:
  - git ref `refs/checkpoints/nft-studio-009-h53-pre-reconcile` = `49e9c4cc2edf769c7569e392939e06852663d62a`
  - file tree `/Users/silentsage/Desktop/nft-studio-009-h53-checkpoint` with `RECOVERY.md`
- That ref was not pushed.

## 2. Root cause

Unsupported insurance names were omitted from the Details form, then deleted by a full collection replace.

Path:

1. Canonical storage is the `Insurance` table (`name`, `sortOrder`). There is no database constraint that limits names to the curated list.
2. `app/admin/details/page.tsx` read those names.
3. `components/admin/DetailsForm.tsx` rendered checkboxes only for `INSURANCE_OPTIONS`. A stored name outside that list had no input.
4. The browser therefore omitted it from the submitted `FormData`.
5. `updateInsurancesAndPayments` kept only names that appear in `INSURANCE_OPTIONS`, then `deleteMany` + `createMany` replaced the table with that filtered list.
6. Saving payments, or saving the form without touching insurance, removed the unsupported rows. The audit row’s `previousState` still contained them. The public list did not.

That was omission from the form and from the submission, followed by replacement. It was not an operator unchecking a visible plan, and it was not a validation rejection of a value the form had shown.

`PUT /api/cms/practice` had the same replacement shape: `body.insurances` defaulted to `[]` when omitted, with no record of the list the client had loaded. A stale or partial client could not be distinguished from an intentional removal.

`PracticeEditor` loaded the full list and submitted it back. Deleting a line there was visible. A stale copy of the editor could still overwrite a newer list, because the API had no baseline.

## 3. Preservation contract

`lib/insurance-preservation.ts` owns the decision. It does not write the database.

- Names are compared exactly. Blank names are rejected. Stored spelling is not trimmed, case-folded, or replaced with a curated option.
- The locked stored list must equal the list the form or client loaded (`insuranceBaseline` / `expectedInsurances`). If it does not, the result is `STALE` and nothing is written.
- A missing or unparsable baseline is `MISSING_BASELINE`. Nothing is written.
- A stored name that is absent from the requested list must be named in an explicit removal. Otherwise the result is `UNCONFIRMED_REMOVAL` and nothing is written.
- Details: every curated plan is a checkbox. Every stored plan outside that list must be present in `reviewedUnsupportedInsurances` (the plans the form actually showed). Those plans stay while `keepUnsupportedInsurances` is checked. Unchecking one is the removal. A forged extra name is ignored. A form that never showed a stored outside plan cannot delete it.
- Practice API: `expectedInsurances` is required. Names dropped from `insurances` must be listed in `confirmRemovedInsurances`. Otherwise the response is HTTP 409 with the conflict message and `code`.

There is no automatic cleanup.

## 4. UI changes

Details (`/admin/details`):

- Curated plans stay ordinary checkboxes.
- Stored plans outside the curated list render in a separate section titled “Outside the curated list.” The copy says they are already on the live site, Studio does not treat them as ordinary options, a check keeps the plan, and an uncheck is the removal. The operator does not have to remove them to edit payments.
- The loaded name list is submitted as hidden fields `insuranceBaseline` and `reviewedUnsupportedInsurances`.
- After a successful save the page refreshes so the next submit carries the new baseline.

Practice editor (`/admin/practice`):

- The insurance textarea no longer trims non-blank lines.
- Plans outside the curated list are named under the field. Deleting a line is the removal. Other fields do not remove them.
- The save sends the list loaded from GET as `expectedInsurances`, and the lines the operator deleted as `confirmRemovedInsurances`. A 409 shows the server message.

## 5. Mutation safety

Both writers still call `runHomepageCmsMutation`. Lock order is unchanged: advisory lock, epoch row when epoch writes are on, `PracticeDetail` `FOR UPDATE`, then the preservation decision, then the writes, then the epoch bump, then the audit insert.

The decision runs after the row lock and before `practiceDetail.update` or `insurance.deleteMany`. A conflict throws `InsurancePreservationError` inside the transaction, so payments, expertise, insurance, the epoch, and the audit all roll back together.

Audit failure still rolls the content write back. Epoch writes on bump the epoch by one for a successful preservation. Epoch writes off leave the epoch unchanged and still take the advisory lock.

RBAC is unchanged: editor session required.

## 6. Studio compatibility

- HomepageStudioDocument stays version 1. No schema file in `lib/homepage-studio` was edited for a new version.
- `INSURANCE_OPTIONS` and `PAYMENT_OPTIONS` were not changed.
- Unsupported stored plans are not copied into a Studio draft.
- `ensureHomepageStudioWorkspace` still returns `UNSUPPORTED_CANONICAL_CONTENT`, names the plan, and says nothing was changed or removed.
- Visiting the canvas still does not create a draft while that error is present.
- After the operator unchecks the outside plan on Details and saves, draft initialization succeeds.

## 7. Database test evidence

Gate, before the database suites and again before the build:

- `DATABASE_URL` and `DIRECT_URL` both set in the process
- host `127.0.0.1`, port `5432`, database `nft_h53_integration_test`
- live `psql` reported the same database, address, and port

`nft_studio_004a_iso_16338` on the same local server was used only for the SiteDesign database suite.

Logged `P0001` errors in the PostgreSQL runs are the forced audit-insert failures the tests assert. They are not unexpected product failures.

| Command | Result |
| --- | --- |
| `lib/insurance-preservation.test.ts` | 10 passed, 0 failed, 0 skipped |
| `npm run test:homepage-studio` with the disposable URL unset | 195 passed, 0 failed, 0 skipped. Three PostgreSQL suites printed as skipped because the disposable URL was unset. |
| `npm run test:homepage-studio:db` | 91 passed, 0 failed, 0 skipped |
| `node --import tsx --test lib/headway-url.test.ts` | 4 passed, 0 failed, 0 skipped |
| `npm run test:site-design` | 211 passed, 0 failed, 0 skipped |
| SiteDesign PostgreSQL file | 20 passed, 0 failed, 0 skipped |

The preservation database file covers supported values, an unsupported plan, a mixed list, an unrelated practice-field write, explicit removal, unconfirmed removal, a stale baseline, two conflicting replacements, audit-insert rollback with epoch writes off and on, a successful write with epoch writes off and on, and Studio initialization that stays fail-closed until the outside plan is explicitly removed.

An earlier unit-command attempt inherited a disposable database URL and cancelled 12 integration tests against a database that did not have `PractitionerProfile`. Those suites were re-run unset (skipped) and then for real in `test:homepage-studio:db` (passed).

## 8. Browser test evidence

Production build (`npm run build`) completed against the disposable database. The prerendered homepage HTML did not contain the production fax number. Server processes used the same gated URL, `NEXTAUTH_URL` / `AUTH_URL` `http://127.0.0.1:3006`, and `HOMEPAGE_STUDIO_PRIVATE_PREVIEW=1` only on that process. `HOMEPAGE_STUDIO_PUBLISH` was unset.

Chrome via Playwright, disposable editor on `nft_h53_integration_test` only. The password file was removed after the runs. The password is not recorded here.

| Run | Result |
| --- | --- |
| Epoch writes off: canonical entry points + canvas compatibility | 14 passed, 0 failed |
| Epoch writes on: the same two specs | 14 passed, 0 failed |

The browser proof includes:

- a supported insurance replacement through the practice API
- the Details form save
- audit failure rolling back every canonical entry point
- concurrent profile, specialty, practice, and Details saves with the insurance names unchanged
- missing baseline, unconfirmed removal, and a stale list (409, no insurance change), then an explicit removal and a restore
- Studio naming `H54 Unsupported Plan` and creating no draft
- Details save with that plan left checked, the plan still stored, Studio still blocked
- unchecking that plan, the audit `previousState` still containing it, then Studio draft creation succeeding

The first epoch-off attempt failed one new test that assumed more than one stored plan, and the following compatibility setup then saw an empty table. That was the test, not a dropped plan. The test now restores the list. The clean rerun above is the result to use. Both local servers were stopped afterward (exit 143).

Other canvas specs (`canvas-workspace`, `canvas-layout`, `canvas-interaction`) were not re-run. They do not submit the Details insurance form.

## 9. Regression results

| Check | Result |
| --- | --- |
| `tsc --noEmit` | pass |
| ESLint on the H5.5 source, tests, and the two specs | 0 problems |
| Homepage Studio unit | 195 passed, 0 failed, 0 skipped |
| Homepage Studio PostgreSQL | 91 passed, 0 failed, 0 skipped |
| Headway unit | 4 passed, 0 failed, 0 skipped |
| SiteDesign unit | 211 passed, 0 failed, 0 skipped |
| SiteDesign PostgreSQL | 20 passed, 0 failed, 0 skipped |
| Production build | pass |
| Authenticated Chrome, epoch off | 14 passed, 0 failed |
| Authenticated Chrome, epoch on | 14 passed, 0 failed |

Headway behavior was not changed. The Headway tests passed. Public Headway rendering still depends on `lib/headway-url.ts`.

## 10. Files changed

H5.5 behavior:

- `lib/insurance-preservation.ts` (new)
- `lib/insurance-preservation.test.ts` (new)
- `lib/insurance-preservation.postgres.integration.test.ts` (new)
- `lib/actions/details.ts`
- `app/api/cms/practice/route.ts`
- `app/admin/details/page.tsx`
- `components/admin/DetailsForm.tsx`
- `components/admin/PracticeEditor.tsx`
- `lib/homepage-studio/h54.postgres.integration.test.ts` (representative practice write now confirms removals against the locked list)
- `e2e/studio-canvas/canonical-entry-points.spec.ts`
- `e2e/studio-canvas/canvas-compat.spec.ts`
- `package.json` (the new unit and database tests are included in the existing Homepage Studio scripts)

Documentation:

- `NFT-STUDIO-009-H5.5-REPORT.md` (this file)
- `DEVELOPMENT_JOURNAL.md`
- `CHAT_HANDOFF.md`
- `MASTER_ROADMAP.md`
- `ARCHITECTURE.md`

Nothing was staged. Nothing was committed.

## 11. Development checkpoint inventory

A future checkpoint should include the intentional uncommitted H0–H5.5 tree: modified tracked source and docs, untracked Studio/canvas/preview source, `lib/homepage-studio/`, `lib/profile-fields.ts`, `lib/insurance-preservation.ts` and its tests, `e2e/studio-canvas/`, `playwright.studio-canvas.config.ts`, `scripts/nft-studio-009-h53-db-gate.ts`, the manual H0 SQL under `prisma/migrations-manual/`, and the program reports (`NFT-CMS-HEADWAY-*`, `NFT-STUDIO-007*` through `NFT-STUDIO-009-H5.5`).

Modified tracked files at the end of this program:

- `ARCHITECTURE.md`, `CHAT_HANDOFF.md`, `DEVELOPMENT_JOURNAL.md`, `MASTER_ROADMAP.md`
- `app/admin/details/page.tsx`, `app/admin/studio/layout.tsx`
- `app/api/cms/practice/route.ts`, `app/api/cms/profile/route.ts`, `app/api/cms/specialties/route.ts`
- `components/admin/AdminShell.tsx`, `AdminSupportChatHost.tsx`, `DetailsForm.tsx`, `PracticeEditor.tsx`, `SupportChatDrawer.tsx`
- `components/admin/studio/DesignControlPanel.tsx`
- `lib/actions/details.ts`, `lib/actions/profile.ts`, `lib/audit.ts`, `lib/headway-url.test.ts`
- `next.config.ts`, `package.json`, `prisma/schema.prisma`

Keep these out of the checkpoint:

- `.env`, `.env.local` (gitignored; `.env` is the production Supabase pooler; `.env.local` points at a local database whose server is down)
- `prisma/dev.db`
- `node_modules`, `.next`, `.vercel`
- `tmp/` including `tmp/studio-canvas/auth-state.json` (a disposable editor session)
- credentials and the deleted `/tmp/nft-h55-editor.env`
- do not push `refs/checkpoints/nft-studio-009-h53-pre-reconcile`

The H5.3-R recovery ref and the checkpoint directory are still available. Recovery remains `git worktree add --detach <path> refs/checkpoints/nft-studio-009-h53-pre-reconcile` or `git show refs/checkpoints/nft-studio-009-h53-pre-reconcile:PATH`. That ref is the pre-reconcile tree, not this H5.5 tree.

## 12. Remaining risks

- Payment methods on the Details form are still filtered to `PAYMENT_OPTIONS`. A stored payment outside that list can still disappear on save. The practice API still replaces the payment array with the submitted JSON and has no payment baseline. Insurance is no longer dropped by that payment save.
- Any practice client outside this repo that PUT a full insurance list without `expectedInsurances` now receives 409. In-repo callers were updated.
- Duplicate stored names are matched as a set. A duplicate row could collapse on rewrite. That was not observed in these fixtures.
- Supabase transaction-pooler behavior is still unverified. That still blocks turning on `HOMEPAGE_CANONICAL_EPOCH_WRITES` in production.
- H0 SQL is still not applied to production. Studio flags were not changed in production.
- A disposable editor `h55-editor@example.test` remains on `nft_h53_integration_test` only. It is not a production account. The password file was deleted.

## 13. H5.6 readiness recommendation

Do not start H6.

H5.5 is complete locally and uncommitted. The next useful step is a development checkpoint of the inventory in §11, with the exclusions in that section. Production epoch writes are still blocked on the H5.4 pooler staging plan. Payment-method preservation is a separate small correction if the same contract is wanted for payments. It should not widen the curated lists or change HomepageStudioDocument.
