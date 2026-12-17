# Chat Handoff — Nature-Forward Therapy

## Current state

**NFT-STUDIO-009-H5.5.1 (local, 2026-12-17):** Payment methods now use the same preservation contract as insurance. An outside method stays on Details unless the operator unchecks it, and the practice API rejects a stale or unconfirmed replacement. Studio still fails closed (`UNSUPPORTED_CANONICAL_CONTENT`). HomepageStudioDocument stays V1. Do not start H6. Do not commit or push. Report: `NFT-STUDIO-009-H5.5.1-REPORT.md`.

**NFT-STUDIO-009-H5.5 (local, 2026-12-17):** Details and the legacy practice API no longer drop stored insurance names that sit outside the curated list. Removal is an explicit uncheck or a confirmed API removal against the loaded baseline. A stale submission conflicts and writes nothing. Studio still refuses to initialize a draft from those names (`UNSUPPORTED_CANONICAL_CONTENT`). HomepageStudioDocument stays V1. Report: `NFT-STUDIO-009-H5.5-REPORT.md`.

**NFT-STUDIO-009-H5.4-A (audit, 2026-12-17):** Existing H5.4 is acceptable locally. Do not reimplement it. Do not start H6. Supabase pooler / advisory-lock behaviour is still unverified and still blocks production epoch-write activation. Report: `NFT-STUDIO-009-H5.4-A-REPORT.md`.

**NFT-STUDIO-009-H5.3-R (local `main`, uncommitted Studio on production Headway):** `HEAD` is production `b8ba30f`. H0–H5.4 source is still uncommitted on that baseline. Optional Headway is owned by `lib/headway-url.ts` and composed by `lib/profile-fields.ts`. Do not push this checkout. Do not apply H0 to production. Do not enable Studio flags. Nicole’s Headway clear is already in production and was not repeated here. Recovery of the pre-reconcile tree: `refs/checkpoints/nft-studio-009-h53-pre-reconcile` (`49e9c4cc`). Report: `NFT-STUDIO-009-H5.3-R-REPORT.md`.

**NFT-CMS-HEADWAY-004 (production):** Headway removal code is deployed as `b8ba30f` / `dpl_5hNJeNdKq4Md9WXLFG8Z9nB6eJnm`. Nicole has since cleared the saved URL. Do not redeploy the Studio working tree.

**NFT-CMS-HEADWAY-002 (local, uncommitted, on the dirty Studio tree):** Headway booking URL is optional. Practice Profile can save `""`. Public Hero, Contact, and article CTA hide Headway when the URL is blank or not http(s). Psychology Today is unchanged. Diagnostics report Headway as not configured and do not probe `https://headway.co`. HomepageStudioDocument V1 is unchanged (`schemaVersion` 1; blank string is valid). No migration, no Studio flag, no production content change. Nicole’s live site still shows Headway until deploy plus a profile save. Report: `NFT-CMS-HEADWAY-002-REPORT.md`.

Next.js App Router site with Prisma/Postgres CMS and Auth.js RBAC. Public marketing pages are **ISR-cached** (`revalidate = 60`) and **live on production** after NFT-PERF-003 (`a6a5af6`). NFT-PERF-004, NFT-DESIGN-001, and **NFT-STUDIO-003** are deployed (baseline `faff6cf`). Maintenance is enforced in `proxy.ts` (rewrite to `/maintenance`) rather than a dynamic root layout gate. Developer Operational Suite remains. Contact columns (`phone`/`fax`/`publicEmail`) were applied in production via targeted additive SQL (do not re-run `db push` for that change).

**NFT-STUDIO-004 / 004A / 004D (production):** SiteDesign V1 persistence + publish service + public published reader. Additive SQL applied (empty tables at release; no design publish).

**NFT-STUDIO-005 / 005A / 005B (production):** Website Studio shell at `/admin/studio` released to `origin/main` + Vercel (`c567918`). Preview isolation uses `inert` + `aria-hidden` + `pointer-events-none`. No design publish. Canonical singleton may initialize on first authenticated Studio visit only.

**NFT-STUDIO-006 / 006A / 006B (production):** Private visual design editor at `/admin/studio/design` — curated Typography + Colors, private draft iframe preview (`/admin/studio/preview-frame`), Save Draft + optimistic concurrency, unsaved Stay/Discard guard, versioned postMessage protocol, SAMEORIGIN framing only on preview-frame. No design publish/restore/media mutations in this release. Public site remains published/canonical forest-gold until a later authorized publish tranche.

**NFT-STUDIO-006C / 006D / 006E:** 006C diagnosed preview freeze (READY then late iframe `onLoad` cleared readiness). 006D repaired handshake (per-document READY ids, `REQUEST_READY` recovery, stale-id retirement). 006E is the authorized gated code-only production release of that repair — no design Save/Publish and no schema migration.

**NFT-STUDIO-006F (production):** Visual fidelity released — homepage presentation uses live semantic `--site-*` helpers under `SiteTheme`; typography inheritance fixed; Modern/Classic/Editorial stacks distinguishable via loaded Next fonts only. Public published design remains forest-gold canonical until a later authorized publish tranche.

**NFT-STUDIO-007A (production):** Expanded curated palette library (15 palettes) + deterministic contrast foundation released code-only. Source of truth: `lib/site-design/palette-registry.ts`. Contrast: `lib/site-design/contrast.ts` + `palette-contrast-contract.ts`. Studio Colors gallery grouped with swatches. Public published appearance still forest-gold until an authorized publish tranche. No production design Save/Publish during release. Custom color pickers / saved palette tables deferred.

**NFT-STUDIO-007A-UX01 (production hotfix):** Palette gallery alignment repair — stacked card composition + container-query columns (`@container` / `@[26rem]:grid-cols-2`) replacing viewport `sm:grid-cols-2`. Fixes swatch overflow/overlap in the narrow Design panel. Code-only release; no design Save/Publish. Operator production Studio visual confirmation deferred.

**NFT-STUDIO-007B + PERF02 (NFT-STUDIO-007B-REL01 production release):** Expanded curated typography library (3 → 9 pairings) with public/Studio font delivery separation. Source of truth: `lib/site-design/typography-registry.ts`. Classic/Editorial/Modern preserved. New pairings: Literary, Warm Serif, Scholarly, Distinctive, Soft Sans, Contemporary. Delivery: root chrome (Inter/Montserrat/Cormorant), `PublicFontScope` for published supplements, Studio layout full library (`preload: false` on non-chrome). Commits `8b8bd85` + `d611872`; production `dpl_FhQ2itvUNBxcR4asZCp7MpztcmAs` Ready on `www.flockoffox.org`. Measured Classic public: 4 WOFF2 / ~158–159 KB. schemaVersion remains 1. Public published appearance remains forest-gold + Classic (legacy `presetId`) until an authorized publish tranche. Operator production Studio visual confirmation deferred.

**NFT-STUDIO-007C-DISC01 / ENG01 (NFT-STUDIO-007C-REL02 production release):** Accessibility validation architecture discovery completed; ENG01 ships non-blocking deterministic Accessibility feedback in Studio Design (`accessibility-evaluation.ts` + `DesignAccessibilityPanel`). Reuses contrast contract; evaluates unsaved design; no Save Draft/DB/publish side effects during release; no WCAG compliance claims. schemaVersion remains 1. Code-only release — no design Save/Publish, no migrations, no production DB writes. Authenticated production Studio visual confirmation of the Accessibility panel deferred to operator.

**NFT-STUDIO-007C-ENG02 (NFT-STUDIO-007C-REL04 production release):** Public keyboard accessibility — skip-to-main-content via `SiteTheme`/`SkipToContent`, `#main-content` landmarks, `[data-site-theme]` `:focus-visible` rings (accent + surface cushion). Resting visuals unchanged. Code-only release — no registry/Prisma/Studio Save/Publish, no migrations, no production DB writes. Published design remains forest-gold / Classic. Operator keyboard smoke (Tab / skip / focus rings) deferred.

**NFT-STUDIO-007C-ENG03 (local, uncommitted):** Rendered browser accessibility harness — Playwright + axe-core on public routes (`npm run test:a11y`, config `playwright.a11y.config.ts`, specs in `e2e/a11y/`). Complements deterministic ENG01; does not authenticate, write SiteDesign, or claim WCAG conformance. Palette sampling is ephemeral DOM-only on representative light/dark + chrome fonts. Artifacts: `tmp/a11y/` (gitignored).

**NFT-STUDIO-007C-ENG03-FIX01 (local, uncommitted):** Enforcement correction — removed inverted “light palette gaps must exist” assertion. Published/default routes + forest-gold axe are enforced; alternate palettes are advisory (recorded; zero gaps valid). See `e2e/a11y/helpers/enforcement-policy.ts` and `tmp/a11y/enforcement-summary.json`. `npm run test:a11y:policy` for unit checks. Green suite ≠ all palettes clean.

**NFT-STUDIO-007C-ENG03-STAB01 (local, uncommitted):** Harness stability for intermittent `/articles` Next recovery UI. webServer readiness on `/articles`, opt-in reuse (`A11Y_REUSE_SERVER=1`), `global-setup` route warmup, `gotoPublic` requires `[data-site-theme]` with one recovery remount + diagnostics under `tmp/a11y/stab01/`. Three consecutive full `test:a11y` runs clean. Accessibility assertions unchanged. Report: `NFT-STUDIO-007C-ENG03-STAB01-REPORT.md`. No commit/push/deploy.

**NFT-STUDIO-007C-BUILD01 / BUILD02 (local, uncommitted):** BUILD01 diagnosed prerender `Invalid time value` as `formatPublishedDate` rejecting ISO strings from `unstable_cache` (DB dates valid). BUILD02 hardened `formatPublishedDate` for `Date | string | null | undefined` + `lib/articles.test.ts`. Build now PASS with both article slugs SSG; a11y 15/15. Report: `NFT-STUDIO-007C-BUILD02-REPORT.md`. No commit/push/deploy.

**NFT-STUDIO-007C-ENG04-DISC01 / ENG01 / REL01 / REL02 (production):** DISC01 traced light-palette axe `color-contrast` to `.focus-pill` + `.site-accent-soft-muted` alpha composition. ENG01 light-scoped Option B remaps (opaque accent) for four Light & Airy palettes; Forest & Gold preserved; no Option C tokens. REL01 preflight GO WITH CONDITIONS. REL02 authorized gated code-only production release — no design Save/Publish, no migrations, no production DB writes. Public published design remains forest-gold / Classic; light palettes unpublished. Reports: ENG01 / REL01 / REL02. Baseline tip includes ENG04: `bdec26a`.

**NFT-STUDIO-007D-DISC01 (local report):** Publishing architecture audit — backend publish/restore/history complete; Studio UI lacked Publish/Restore. Report: `NFT-STUDIO-007D-DISC01-REPORT.md`.

**NFT-STUDIO-007D-ENG01 (NFT-STUDIO-007D-ENG01-REL02 production release):** Safe Publish UI on `/admin/studio/design` wired to existing `publishSiteDesignAction`. Saved-only, confirmation required, duplicate-match blocked, both revision tokens, informational a11y readiness (no hard gate). Helpers: `lib/site-design/publish-ui.ts` + `PublishDesignDialog`. Code-only release — no design Save/Publish/Restore during release; public published design remains forest-gold / Classic until a separately authorized intentional publish. Operator Studio acceptance deferred. Reports: ENG01 / REL01 / REL02. Baseline tip: `a6e6921`.

**NFT-STUDIO-007D-ENG02 (NFT-STUDIO-007D-ENG02-REL02 production release):** History Restore to Draft UI wired to existing `restoreSiteDesignVersionAction`. Confirmation required; draft-only; never auto-publishes; live revision preserved. Helpers: `lib/site-design/restore-ui.ts` + `HistoryRestorePanel` / `RestoreDesignDialog`. Version list may show palette/typography labels when snapshot parses. Code-only release — no design restore/publish/save during release; public published design remains forest-gold / Classic. Operator History acceptance deferred. Reports: ENG02 / REL01 / REL02.

**NFT-STUDIO-008-DISC01 (local report):** Design workspace UX architecture discovery — scrolling root cause is expanded option cards + status chrome + non-sticky preview; recommends compact left rail + persistent preview. Report: `NFT-STUDIO-008-DISC01-REPORT.md`.

**NFT-STUDIO-008-ENG01 (NFT-STUDIO-008-ENG01-REL02 production release):** Compact Design workspace — left compact selectors (15 palettes / 9 pairings / segmented scales), right persistent draft preview (`xl` sticky + independent control scroll), compact a11y details, sticky Save/Publish session strip, four status cards removed from Design happy path (Overview keeps them). Reuses `DesignPreviewPane` / preview-frame protocol / `HomePresentation`. REL01: GO WITH CONDITIONS. Code-only release — no design Save/Publish/Restore during release; public published design remains forest-gold / Classic. Operator Studio visual acceptance deferred. Reports: ENG01 / REL01 / REL02.

**NFT-STUDIO-009 / 009-ARCH01 / 009-ARCH02 (local architecture):** Canvas-first Studio + unified private content/design drafts ratified in discovery/architecture only. No implementation until H0.

**NFT-STUDIO-009-H0 (local, uncommitted source):** Additive data foundation only — Prisma models `HomepageStudioState`, `HomepageStudioVersion`, `HomepageCanonicalEpoch` + manual SQL `prisma/migrations-manual/nft-studio-009-h0-homepage-studio.sql`. Epoch-0 seed only; no draft/publish runtime; migration **not** applied to any database. CMS + SiteDesign remain authoritative. Report: `NFT-STUDIO-009-H0-REPORT.md`. Await operator review before H1 or SQL apply.

**NFT-STUDIO-009-H1 (local, uncommitted source):** Shared validation/safety foundation — `lib/homepage-studio/*` document schema + fingerprint helpers; `lib/profile-fields.ts` shared with `updateProfile`; `writeAuditLogTx` (throws, TX-scoped) alongside existing best-effort `writeAuditLog`. Tests: `npm run test:homepage-studio` (21 pass). No DB apply, no draft/publish runtime, no public behavior change. Report: `NFT-STUDIO-009-H1-REPORT.md`. Await review before H2.

**NFT-STUDIO-009-H2 (local, uncommitted source):** Canonical CMS mutation safety — `runHomepageCmsMutation` + optional epoch participation (flag off by default). Profile/details + CMS profile/specialties/practice paths wired; durable specialty/practice audits; atomic insurance replace. Publish readiness fail-closed helper. PG integration tests blocked without disposable DB. No H0 apply, no flags enabled, no publish. Report: `NFT-STUDIO-009-H2-REPORT.md`. Await review before H3 / SQL apply / flag enable.

**NFT-STUDIO-009-H3 (local, uncommitted source):** Private draft lifecycle service (`ensure` / `load` / `save` / `reset` / `status`) under `lib/homepage-studio/service.ts`. No route mounting, no flags, no SiteDesign draft mirror, no public CMS writes. Fail-closed if H0 tables missing. PG integration blocked. Report: `NFT-STUDIO-009-H3-REPORT.md`.

**NFT-STUDIO-009-H4 (local, uncommitted source):** Private preview infrastructure for HomepageStudioDocument V1 — precedence resolver, `nft-homepage-studio-preview` protocol, section ids, viewport contract, `HomepageStudioPreviewRenderer` / `FrameClient` / `Pane` (all **unmounted**). Flag `HOMEPAGE_STUDIO_PRIVATE_PREVIEW` default OFF. Does not replace Design preview (`nft-studio-preview`). Does not call H3 ensure on preview visit. Tests: `npm run test:homepage-studio` (52 pass; PG SKIP). No H0 apply, no public changes. Report: `NFT-STUDIO-009-H4-REPORT.md`. Await review before H5 / flag enable / SQL apply.

**NFT-STUDIO-009-H5 (local, uncommitted source):** Canvas-first Design workspace at `/admin/studio/canvas` + frame host `/admin/studio/preview-frame/document` — both flag-gated (`HOMEPAGE_STUDIO_PRIVATE_PREVIEW=1`, OFF) and 404 otherwise. Parallel to, not replacing, `/admin/studio/design`. State in `lib/homepage-studio/canvas-state.ts` (single selection authority), fields in `inspector-fields.ts` (V1 document paths only), server actions in `lib/actions/homepage-studio.ts` (H3 service only). H4 protocol extended with `SET_SELECTION`. Tests: `npm run test:homepage-studio` (95 pass), typecheck/build PASS, E2E specs (`npm run test:studio-canvas:e2e`) written but BLOCKED/not run (need flag-enabled server, credentials, disposable H0 DB). No visual review done. Pre-existing whole-repo lint errors (16) are in untouched files. No H0 apply, no publish, no public changes. Report: `NFT-STUDIO-009-H5-REPORT.md`. Await review before H6 / H0 apply / flag enable / replacing the Design route.

**NFT-STUDIO-009-H5.1 (local, uncommitted source):** Layout correction of the canvas editor. `/admin/studio/canvas` now renders in a route-scoped editing shell (`isHomepageStudioCanvasPath` in `lib/homepage-studio/canvas-layout.ts`; additive branch in `AdminShell`, bare wrapper in `app/admin/studio/layout.tsx`; same auth gates). 52px toolbar, compact rail, canvas takes the remaining width, inspector scrolls on its own, measured fit-to-canvas scaling (0.25 floor removed) + zoom. State/protocol/service/field-map/save semantics unchanged. Flag still OFF. Tests: `npm run test:homepage-studio` (125 pass), typecheck/build PASS; browser specs `npm run test:studio-canvas:e2e` need an operator-provided local server + `STUDIO_CANVAS_*` env (22 passed locally against a throwaway DB, 2 skipped without H0). App login limiter is 10/15min per IP — specs sign in once via `global-setup.ts`. **Human visual acceptance pending.** Report: `NFT-STUDIO-009-H5.1-REPORT.md`.

**NFT-STUDIO-009-H5.4 (local, uncommitted source):** Pre-publication hardening. (1) F2: `lib/homepage-studio/canonical-compat.ts` + `live-content.ts` make Studio ensure/reset return `UNSUPPORTED_CANONICAL_CONTENT` (exact unsupported insurance/payment values, `unsupported[]`, fail-closed, no data touched); reconciliation is a human decision — see report "Canonical content reconciliation". (2) `runHomepageCmsMutation` has no `auditMode`: audit is always in-transaction, so audit failure rolls back every canonical mutation in both epoch modes. (3) `rollbackAuditLog` (profile/practice/insurances) now runs through `runHomepageCmsMutation`. (4) `h54.test.ts` statically pins all canonical writers to the shared lock contract. New PG suite `h54.postgres.integration.test.ts` (82 total via `npm run test:homepage-studio:db`), `canvas-compat.spec.ts` browser spec; start test servers with `required_permissions: ["all"]` and inline explicit local env. Still open: legacy practice API can accept non-curated values (decision pending), Details form silently drops them on save, pooler/advisory-lock behaviour unverified — staging plan in `NFT-STUDIO-009-H5.4-REPORT.md` §8. H6 gated and not started.

**NFT-STUDIO-009-H5.3 (local, uncommitted source):** Isolated PostgreSQL verification on disposable DB `nft_h53_integration_test` (gate: `npm run h53:db-gate`, `assertH53ProcessDatabaseEnvironment` in `test-db-guard.ts`; always pass explicit `DATABASE_URL`/`DIRECT_URL`, never rely on `.env*`). `npm run test:homepage-studio:db` is now serial (`--test-concurrency=1`) and includes `h53.postgres.integration.test.ts` (54 tests total). New browser specs `canonical-entry-points.spec.ts` and `canvas-persistence.spec.ts` (+ `h53-db.ts`) need `STUDIO_CANVAS_H53_DB_URL`; test server must use port 3006 (`.env.local` NEXTAUTH_URL). **F1 fixed:** `runHomepageCmsMutation` always takes the advisory lock (collection replacements previously interleaved with epoch writes OFF). Open: F2 (non-curated insurance names break Studio init with a generic ERROR), production pooler/advisory-lock behaviour unverified, H6 gated and not started. Details: `NFT-STUDIO-009-H5.3-REPORT.md`.

**NFT-STUDIO-009-H5.2 (local, uncommitted source):** Editor-role + interaction verification and targeted fixes. Tech Desk (editor-only; authorization unchanged) is now a compact "Help" button in the canvas section rail on `lg+` (`supportDeskPlacementForPath` in `canvas-layout.ts`; `AdminSupportChatHost` decides placement only after its auth check) and is hidden inside the preview frame; dialog closes on Escape and returns focus. Canvas workspace has a narrow Back/Forward guard while edits are unsaved (`popstate` + one marker history entry). Preview links are non-tabbable inside the frame and the frame is skipped by Tab (keyboard users select sections via the rail). Contrast/focus/tab-key/label-in-name fixes in the canvas inspector and rail; 5 colour classes in shared `DesignControlPanel`. Tests: `npm run test:homepage-studio` (140), browser specs `canvas-interaction.spec.ts` (run with `STUDIO_CANVAS_ROLE=EDITOR`, optional `STUDIO_CANVAS_DEV_EMAIL/PASSWORD`): 55 passed / 2 skipped as EDITOR. Persisted-draft and conflict specs still skipped (need H0 on a disposable DB); no concurrency verification. Pre-existing lint: `SupportChatDrawer` set-state-in-effect. **Human acceptance pending; H6 gated on it and on a disposable-DB H0 persistence pass.** Report: `NFT-STUDIO-009-H5.2-REPORT.md`.

**Public caching (production-measured 2026-11-10):**
- `/`, `/articles`, `/bookshelf`, `/articles/[slug]` → static/ISR (`x-vercel-cache: HIT`, prerender)
- `/login`, `/admin/*` → dynamic (`login` private/no-store; `/admin` auth redirect)
- CMS writes → `revalidatePublicSurfaces()` + path revalidation (now also expires `CACHE_TAGS.siteDesign`)
- Maintenance toggle → `revalidateMaintenanceSurfaces()` (immediate tag expire)
- Acceptance helpers: `scripts/nft-perf-002-verify.mjs`, `scripts/nft-perf-003-acceptance.mjs`

**Visual assets (NFT-PERF-004):**
- Hero: `public/images/hero/forest-{768,1280,1920}.{avif,webp,jpg}` via `.hero-bg--optimized` + `lib/hero-background.ts`
- Nav/footer mark: `/images/fof-logo-mark.png`; icons: `/favicon.ico`, `/favicon.png`, `/icon.png`, `/apple-touch-icon.png`
- OG/Twitter: `/images/brand/fof-logo-og.jpg`

**Icon system (NFT-DESIGN-001):**
- Library: `lucide-react` (named imports only)
- Specialty CMS emoji keys → Lucide via `lib/specialty-icons.tsx` (presentation only; DB unchanged)

**Presentation foundation (NFT-STUDIO-003 + 004 + 006 local):**
- Homepage composition: `components/site/HomePresentation.tsx` (used by `app/page.tsx` + Studio preview)
- Public theme scope: `components/site/SiteTheme.tsx` → `data-site-theme` / font / heading / body attrs
- Semantic tokens: `app/globals.css` (`--site-*` on `:root` + curated theme/type scopes)
- Design state: `lib/site-design/*` + `lib/actions/site-design.ts`
- Studio editor: `components/admin/studio/DesignEditor.tsx` + control/preview panes
- Additive migration (production-applied in 004D): `prisma/migrations-manual/nft-studio-004-site-design.sql`

## How to run
```bash
npm install
npm run db:setup
npm run dev
```

Public site: `http://localhost:3000`
Articles hub: `http://localhost:3000/articles`
Bookshelf: `http://localhost:3000/bookshelf`
CMS login: `http://localhost:3000/login`
Admin: `http://localhost:3000/admin`
Developer support desk: `http://localhost:3000/admin/support`
Cache console: `http://localhost:3000/admin/cache`

SiteDesign unit tests: `npm run test:site-design`
SiteDesign isolated DB integration: `SITE_DESIGN_TEST_DATABASE_URL=postgresql://…@127.0.0.1:5432/nft_studio_004a_* npm run test:site-design:db` (refuses Supabase / non-`nft_studio_004a_*` names)
Rendered public a11y (Playwright + axe): `npm run test:a11y` (optional `A11Y_BASE_URL=http://127.0.0.1:PORT` to reuse a running server; artifacts under `tmp/a11y/`). Policy unit tests: `npm run test:a11y:policy`. Read `enforcement-summary.json` for advisory findings — do not treat green runs as multi-palette certification.
Local ISR verification helper: `scripts/nft-perf-002-verify.mjs` (uses isolated DB env vars; do not point at production for writes).

### Seeded accounts (from `.env` / `.env.example`)
| Role | Email | Password | Force password |
| --- | --- | --- | --- |
| Developer | `dev@flockoffox.org` | `ChangeMeDev!` | `false` (never blocked) |
| Editor | `nicolegarcia@flockoffox.org` | `ChangeMeEditor!` | `true` on seed (modal on first login) |

Database: PostgreSQL via `DATABASE_URL` (pooler) + `DIRECT_URL` (migrations).

## Ownership map
| Concern | Owner |
| --- | --- |
| Public presentation | `components/site/HomePresentation.tsx`, `components/site/SiteTheme.tsx`, `components/*`, `app/page.tsx`, `app/articles/**`, `app/bookshelf/**` |
| Semantic public theme tokens | `app/globals.css` (`--site-*`, `[data-site-theme]`) |
| SiteDesign contract / defaults | `lib/site-design/schema.ts`, `lib/site-design/defaults.ts`, `lib/site-design/options.ts` |
| Design draft/publish/history | `lib/site-design/service.ts`, `lib/actions/site-design.ts` |
| Studio visual editor (draft only) | `components/admin/studio/DesignEditor.tsx`, preview-frame route |
| Published design public read | `lib/site-design/published.ts` / `resolve-published.ts` |
| Design persistence SQL | `prisma/migrations-manual/nft-studio-004-site-design.sql` |
| Public ISR + invalidation | `lib/public-cache.ts`, `lib/public-cache-shared.ts`, CMS actions/APIs |
| Maintenance rewrite | `proxy.ts`, `getMaintenanceModeCached`, `/maintenance` |
| Admin shell / mobile nav | `AdminShell`, `AdminHeader`, `AdminSidebar` |
| Brand + semantic design tokens | `app/globals.css` `@theme` + `--site-*` semantic variables |
| Content reads | `lib/content.ts`, `lib/articles.ts`, `lib/bookshelf.ts` |
| Auth / sessions | `lib/auth.ts`, `proxy.ts` |
| RBAC rules | `lib/rbac.ts` |
| CMS mutations | `app/api/cms/**`, `lib/actions/**` |
| Support desk | `app/api/admin/support/route.ts`, `SupportChatDrawer`, `SupportDesk` |
| Developer ops | `lib/admin-ops.ts`, `lib/audit.ts`, `lib/system-settings.ts`, `app/api/admin/**` |
| Schema / seed | `prisma/schema.prisma`, `prisma/seed.ts` |

## Editor vs developer
- **Editor:** profile (including location + optional phone/fax/publicEmail), specialties, practice details, articles/essays, curated bookshelf, announcement banner, floating Tech Desk chat, **SiteDesign draft/publish/history (server actions; UI deferred)**.
- **Developer:** Command Center (overview + support desk), Management (activity/rollback, backups, users/magic links), Controls (cache, SEO, system settings/maintenance), same SiteDesign ops.

## Contact fields ownership
| Concern | Owner |
| --- | --- |
| Validation + save | `lib/profile-contact.ts`, `lib/actions/profile.ts` |
| Admin UI | `components/admin/ProfileForm.tsx`, `/admin/profile` |
| Public render | `components/Contact.tsx`, `components/Footer.tsx` (fax only) |
| Content mapping | `lib/content.ts`, `lib/types.ts` |
| Legacy API | Does **not** accept phone/fax/publicEmail (`EDITOR_PROFILE_FIELDS`) |

## Do not regress
- Keep audit color hex values exact.
- Public home page must remain a single-page composition with in-page anchors (`/#about` etc. from Essays).
- Editors must not reach developer-only paths (`/admin/users`, `/admin/settings`, `/admin/support`, `/admin/activity`, `/admin/backup`, `/admin/seo`, `/admin/cache`).
- Unpublished essays must not appear on `/articles` or `[slug]`.
- After force-password change: call `update({ mustChangePassword: false })` then hard reload — do not rely on `router.refresh()` alone.
- Seed: editor starts with `mustChangePassword: true`; developer stays `false`.
- Article covers from the Photo Studio are stored as compressed data URLs; set `GEMINI_API_KEY` for AI botanical generation.
- Force-password modal: authenticated EDITOR + mustChangePassword only; Sign Out → `/` via client `signOut`.
- Optional `DISCORD_SUPPORT_WEBHOOK_URL` posts EDITOR support messages to Discord (failures never block the DB save).
- JSON backups via `/api/admin/backup` never include password hashes.
- Maintenance mode: anonymous/EDITOR public traffic rewritten to `/maintenance`; DEVELOPER JWT bypasses and may see client banner cookie.
- Magic links are single-use and expire in 15 minutes (`MagicToken`).
- Do not reintroduce root `force-dynamic` / layout `auth()` for public pages without revisiting the caching contract.
- SiteDesign: never auto-publish on startup/migration; never overwrite invalid stored JSON on public read; never expose draft via public reader; never `prisma db push` production for Studio tables — use additive manual SQL.
