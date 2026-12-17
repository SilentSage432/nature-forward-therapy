# NFT-STUDIO-009-H5 — Canvas-First Design Workspace (Source Implementation Only)

> **Layout superseded by `NFT-STUDIO-009-H5.1-REPORT.md`** (visual review found the canvas ~280px wide; H5.1 added a route-scoped editing shell and measured fit scaling). Architecture, field map, state, protocol and security sections below remain accurate.

**Status:** Local, uncommitted source. Flag-gated, default-404 routes. Existing `/admin/studio/design` and Studio Overview untouched.
**Not done (by hard boundary):** migration apply, flag enablement, public route changes, replacing the Design route, public CMS writes, unified publication, commit, push, deploy.
**Not claimed:** visual acceptance (needs human review) and browser E2E (blocked — see §9).

---

## 1. Baseline and discrepancies

Verified before implementation:

- `/admin/studio/design` (`DesignEditor` + `DesignPreviewPane` + `StudioPreviewFrameClient`, protocol `nft-studio-preview`) is the production Design workspace and is **unchanged**. Studio Overview (`/admin/studio/page.tsx`) unchanged.
- H4 (`nft-homepage-studio-preview` protocol, precedence resolver, Renderer/FrameClient/Pane) existed but was unmounted. H3 service (`ensure/load/save/reset/status`, optimistic `draftRevision`) existed with no server-action surface.
- H0 tables remain **unapplied**; H3 returns `TABLES_MISSING` / `NOT_FOUND` / `INVALID_DRAFT` accordingly.

Discrepancies found and how they were handled:

| # | Finding | Handling |
|---|---------|----------|
| 1 | H4 frame owned selection state (click → local highlight). Two sources of truth would result. | Selection now lives in one pure reducer in the workspace. Added parent→frame `SET_SELECTION`; the frame only reports clicks and displays what it is told. |
| 2 | H4 viewport used max-width classes; in a narrow center column the desktop frame collapsed below desktop breakpoints. | Fixed logical widths (desktop 1280, mobile 390) scaled to fit with a `ResizeObserver`; iframe breakpoints stay truthful. |
| 3 | `SiteDesign` persists section order / visibility / layout variants / media slots / hero focal point, but the renderer ignores them. | **Intentionally not editable.** The inspector exposes only HomepageStudioDocument V1 fields. A test asserts forbidden paths are not editable. |
| 4 | Section headings ("About", "Specialties", …) are hard-coded in `HomePresentation`, not document fields. | Shown as "fixed in Homepage Studio V1" in the inspector, not as inputs. |
| 5 | Live baseline read for the workspace is non-locking (not the H2 epoch-locked read). | Acceptable for a baseline display; drift is surfaced via `getHomepageStudioStatus`. Locked reads remain H3's job at save time. |
| 6 | No in-app link-navigation guard (Design has one from 006A). | Only `beforeunload` when dirty. Listed as a limitation / H6 item. |
| 7 | Frame content is not keyboard-navigable as a selection surface. | Section navigator is the keyboard path; preview click is a pointer convenience. |

## 2. Files changed

**Added**
- `lib/homepage-studio/document-paths.ts` — safe immutable path get/set.
- `lib/homepage-studio/inspector-fields.ts` — canonical field → document path map, navigator entries, fixed facts.
- `lib/homepage-studio/inspector-list-ops.ts` — list append/remove/update/allowlist toggle.
- `lib/homepage-studio/canvas-state.ts` — workspace reducer + selectors.
- `lib/homepage-studio/canvas-save-flow.ts` — dependency-injected save/ensure orchestration.
- `lib/homepage-studio/canvas-access.ts` — flag-first access gate.
- `lib/homepage-studio/canvas-load.ts` — read-only server initial load.
- `lib/homepage-studio/test-fixtures.ts`, `lib/homepage-studio/canvas-h5.test.ts` (43 tests).
- `lib/actions/homepage-studio.ts` — three server actions (save / load / ensure) over the H3 service.
- `components/admin/studio/CanvasDesignWorkspace.tsx`, `CanvasSectionNavigator.tsx`, `CanvasContextualInspector.tsx`, `CanvasInspectorField.tsx`.
- `app/admin/studio/canvas/page.tsx` — flag-gated workspace route.
- `app/admin/studio/preview-frame/document/page.tsx` — flag-gated authenticated frame host (loads no content server-side).
- `e2e/studio-canvas/canvas-workspace.spec.ts`, `playwright.studio-canvas.config.ts` (self-skipping; see §9).

**Modified**
- `lib/homepage-studio/preview-protocol.ts` (+`SET_SELECTION`), `lib/homepage-studio/preview-viewport.ts` (+logical widths, scale), `lib/homepage-studio/index.ts` (export).
- `components/admin/studio/HomepageStudioPreviewFrameClient.tsx`, `HomepageStudioPreviewPane.tsx` (canvas variant, scale-to-fit, selection sync).
- `next.config.ts` — `SAMEORIGIN` header for `/admin/studio/preview-frame/document` only (default stays `DENY`).
- `package.json` — script `test:studio-canvas:e2e`.

**Verified untouched:** `/admin/studio/design`, `DesignEditor`, `DesignPreviewPane`, `StudioPreviewFrameClient`, `/admin/studio/preview-frame`, `HomePresentation`, `app/page.tsx`, Prisma schema / SQL, all flags (default OFF).

## 3. Workspace architecture (Rule 10 ownership)

| Concern | Owner |
|---------|-------|
| Homepage content/design document shape | `HomepageStudioDocument` V1 schema (H1) |
| Draft persistence & revision | H3 service (only reached via server actions) |
| Preview rendering | `HomePresentation` via H4 renderer (reuse; no duplicate renderer) |
| Selection, tab, viewport, local edits, save status | `canvasReducer` (single authority) |
| Field → document path mapping | `inspector-fields.ts` |
| Layout / chrome | `CanvasDesignWorkspace` (presentation only) |
| Palette / typography controls | existing `DesignControlPanel` (reused, not duplicated) |

Layout (`xl`): `[section navigator 11.5rem] [dominant canvas] [contextual inspector 21rem]`, sticky side columns, header with Desktop/Mobile switch, draft-status chips, Discard local (two-step), and Save Draft. Below `xl` the columns stack with the canvas first. Does not reuse the rejected narrow settings-first layout.

## 4. Inspector field coverage (V1 only)

| Section | Content | Appearance | Settings |
|---------|---------|------------|----------|
| Hero | `content.profile.name/credentials/tagline/location` | `content.profile.heroBackgroundUrl`, `…headshotPath` + site-wide palette/typography | `…headwayUrl`, `…psychologyTodayUrl` |
| About | `…bio`, `…bioHighlight` | `…aboutImageUrl` | — |
| Specialties | `content.specialties`, `content.focusTags`, `content.practice.expertise`, `content.practice.therapyTypes` | `…specialtiesImageUrl` | `content.practice.paymentMethods`, `content.practice.insurances` (allowlists) |
| Contact | `content.practice.processSteps`, `content.profile.phone/fax/publicEmail` | `…contactImageUrl` | headway / Psychology Today links |

Site-wide design paths exposed: `design.theme.presetId`, `design.typography.fontFamilyId|headingScaleId|bodyScaleId`. Every field carries `data-path` for its canonical path. **Not exposed (no document support):** section order, visibility, layout variants, media slots, hero focal point, section headings. Edits go through `setAtDocumentPath`, which only touches existing path segments and rejects prototype keys.

## 5. Draft state handling

- Storage states: `persisted`, `not-initialized`, `unavailable` (e.g. H0 missing), `invalid-draft`, `unauthorized`.
- Local edits update the preview immediately; dirty detection compares schema-normalized values (typed input is never rewritten).
- Invalid in-progress edit: preview keeps the last valid unsaved document with an explicit banner; Save disabled; no silent fallback to draft/live.
- `unavailable`: edits allowed against the live baseline, **Save disabled with an explicit "Saving is unavailable" notice**; the save callback is never invoked; nothing is claimed as persisted.
- `not-initialized`: explicit "Create private draft" button — the only way H3 rows are created. Visiting never creates them. Local edits survive initialization.
- `invalid-draft` / `unauthorized`: editing locked, canvas hidden, explanatory notice.
- Save uses the persisted `draftRevision` as the optimistic token. `CONFLICT` preserves local edits, loads the remote draft for comparison, and offers two confirmed choices: *Use remote* (discards local) or *Keep mine* (advances the revision token; the next explicit save overwrites). No auto-overwrite.
- Draft vs published: chips show "Draft (private)" and "Live (published): unchanged"; no publish control exists.
- Server drift (live changed since draft baseline) is shown as a notice, never auto-merged.

## 6. Preview integration (H4 protocol)

`nft-homepage-studio-preview`: strict origin + source-window validation, strictly increasing sequence, 250k-char limit. New parent→frame `SET_SELECTION { sectionId|null, reveal }`; `reveal` is true only for navigator-origin selection (no scroll jump on preview clicks). Frame→parent `SECTION_SELECTED` and `RENDER_ERROR` (error boundary). Chrome clicks (no section) keep the current selection. The Design protocol `nft-studio-preview` is untouched.

## 7. Security boundaries

- Both new routes `notFound()` unless `HOMEPAGE_STUDIO_PRIVATE_PREVIEW === "1"`; the flag check runs **before** auth and any DB access. Flag is not enabled.
- Workspace page: auth → `isEditor` → `resolveDesignActor`; redirects to `/login` or `/admin`. `proxy.ts` already guards `/admin`.
- Each server action re-checks the flag and the actor; returns `WORKSPACE_DISABLED` / `UNAUTHORIZED`. They call only the H3 service: no CMS / SiteDesign writes, no `revalidate*`, no `prisma` import in the client bundle. Tests assert these properties.
- Initial load is read-only and never calls ensure/save/reset.
- The frame route loads **no content** server-side; content only arrives via authenticated, origin/source-validated postMessage from the parent. No unauthenticated preview, no public draft exposure.
- `X-Frame-Options: SAMEORIGIN` is applied only to `/admin/studio/preview-frame/document`; everything else stays `DENY`.

## 8. Tests executed

| Check | Result |
|-------|--------|
| `npm run typecheck` | PASS |
| ESLint on all H5 files (lib/homepage-studio, actions, studio components, app/admin/studio, next.config, e2e, playwright config) | PASS (0 errors, 0 warnings) |
| `npm run test:homepage-studio` | PASS — 95/95 (52 prior + 43 H5), 0 skipped |
| `npm run test:site-design` | PASS — 192/192 (Design workspace regression) |
| `npm run build` | PASS; both new routes appear as dynamic (`ƒ`) |
| `npm run lint` (whole repo) | **FAIL, pre-existing:** 16 errors in untouched files (`AnnouncementBanner`, `AdminShell`, `ImageEditorModal`, `app/admin/seo/page.tsx`, etc.). None in H5 files. Not modified here. |

The 43 H5 tests cover: field-map coverage and forbidden order/visibility/layout paths, document-path edits and prototype rejection, selection authority, editing state, storage/unavailable states, save integration (no call when unavailable, no false persisted claim), conflict handling, `SET_SELECTION` protocol, viewport scale, and source-contract isolation (no prisma in client, no CMS writes in actions, Design route untouched).

## 9. Browser E2E — BLOCKED (not executed)

Specs are written in `e2e/studio-canvas/canvas-workspace.spec.ts` covering: preview synchronization, section selection (both directions), inspector tab/field mapping, desktop/mobile switching, unsaved-change preservation, no-false-save when H0 is absent, persisted save, two-session draft conflict, and unauthenticated denial. Running them with no environment yields **9 skipped, 0 run** — verified; skipped is not passed.

Blockers (each needs separate operator authorization): a server started with `HOMEPAGE_STUDIO_PRIVATE_PREVIEW=1` (flag enablement is forbidden here), editor credentials, and a disposable DB with H0 applied (apply is forbidden here) for the persistence/conflict specs. To run: set `STUDIO_CANVAS_E2E=1`, `STUDIO_CANVAS_BASE_URL`, `STUDIO_CANVAS_EMAIL`, `STUDIO_CANVAS_PASSWORD`, optionally `STUDIO_CANVAS_H0_APPLIED=1`, then `npm run test:studio-canvas:e2e`. Selectors in the specs were written against the component test ids but have **never run against a browser** and may need adjustment on first execution. PG integration suites for H2/H3 remain blocked as before.

## 10. Remaining limitations

- No visual review has occurred. Layout, density, and scale-to-fit behavior are unverified by a human.
- No in-app navigation guard (only `beforeunload`).
- Frame is pointer-selectable only; keyboard path is the navigator.
- Not accessibility-audited beyond roles/labels/arrow-key tabs.
- Live baseline read is non-locking.
- Reserved SiteDesign dimensions remain unexposed until the renderer and document model support them.

## 11. Human visual review instructions

Only under separate operator authorization, against a **local disposable database** (never production): apply H0 to it, start the dev server with `HOMEPAGE_STUDIO_PRIVATE_PREVIEW=1`, sign in as an editor, and open `/admin/studio/canvas`. Check: (1) the website canvas visually dominates; (2) clicking each section in the preview selects it in navigator and inspector; (3) navigator selection scrolls the preview; (4) typing in Content fields updates the preview instantly; (5) Desktop/Mobile switch keeps the same content and shows true breakpoints; (6) "Draft (private)" vs "Live (published): unchanged" is unmistakable; (7) with H0 not applied, the "Saving is unavailable" state is clear; (8) conflict panel reads clearly. Then confirm `/admin/studio/design` is unchanged. Turn the flag off afterwards.

## 12. H6 dependencies

- Operator-authorized H0 apply on a disposable DB + H2/H3 PG integration + running the canvas E2E specs.
- Unified publication (separate design/authorization); the workspace has no publish control by design.
- Explicit approval before the canvas replaces or redirects `/admin/studio/design`.
- Reorder / visibility only after the document model and renderer support them.
- In-app navigation guard parity with Design; preview freshness/drift refinements; accessibility review.

## Stop

H5 source is complete locally. No migration applied, no flag enabled, no public route changed, Design route preserved, no public CMS writes, no publication, no commit, push, or deploy. Awaiting review before H6.
