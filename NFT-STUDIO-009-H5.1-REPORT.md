> Follow-up: `NFT-STUDIO-009-H5.2-REPORT.md` verified this layout with a real EDITOR account and fixed the Tech Desk overlap noted under limitations.

# NFT-STUDIO-009-H5.1 — Canvas-First Workspace Layout Correction

**Status:** Local, uncommitted source. Layout-only correction of the H5 canvas editor.
**Not done (hard boundaries):** no production database change, no H0 migration, no flag activation in production, no publication, no H6, no replacement of `/admin/studio/design`, no change to Studio Overview, no unrelated admin redesign, no commit, no push, no deploy.
**Not claimed:** human visual acceptance. Screenshots are provided for review; automated measurements are not a substitute.

---

## 1. Baseline

Verified against the repository (not the docs):

- Branch `main`, HEAD `8836bf3` ("feat(studio): introduce compact design workspace"). Working tree: 55 changed entries from H0–H5 (modified tracked files + untracked H0–H5 sources/reports) before this tranche; all preserved.
- `app/admin/layout.tsx` wraps every `/admin/*` route in `AdminShell`. `AdminShell` already has one route-specific variant (a bare shell for `/admin/studio/preview-frame*`); everything else got `AdminHeader` + a `max-w-6xl` grid with a 240px sidebar.
- `app/admin/studio/layout.tsx` gates on `isEditor`, then wraps non-frame routes in `space-y-6`.
- H5 workspace was a three-column grid `[11.5rem | 1fr | 21rem]` inside that ~832px column, with a stacked header (title, paragraph, 4 chips, hint) plus full-size notice cards.
- Preview scale was clamped to a **0.25 floor** and the stage height was `clamp(640px, 78vh, 1280px)`.
- Inspector panel scrolled inside `max-h-[calc(100dvh-16rem)]` (a viewport guess).
- H4 protocol (`nft-homepage-studio-preview` + `SET_SELECTION`), H3 draft service, HomepageStudioDocument V1, reducer, field map and server actions: read and left unchanged.

### Measured defects at H5 (from the first visual review, local throwaway DB)

| Measure | 1280 | 1440 | 1920 |
|---|---|---|---|
| Usable workspace width | ~832 | ~832 | ~832 |
| Canvas column width | 280 | 280 | 280 |
| Preview frame width | 320 (floor) | 320 | 320 |
| Overlap into inspector | ~25px | ~25px | ~25px |
| Visual scale | 0.25 (needed ≈0.22) | 0.25 | 0.25 |
| Canvas starts at y | 437 | 437 | 437 |
| Page scrolls vertically | yes (1109) | yes (1171) | yes (1311) |

The layout was identical at every window width because the admin shell capped it.

## 2. Files changed

**Added**
- `lib/homepage-studio/canvas-layout.ts` — single source for shell geometry (rail/inspector widths, canvas budget) and the route matcher `isHomepageStudioCanvasPath`.
- `lib/homepage-studio/canvas-h51.test.ts` — 30 focused tests.
- `components/admin/studio/CanvasNoticeBar.tsx` — one-line notice with on-demand details.
- `components/admin/studio/useElementSize.ts` — ResizeObserver size hook.
- `e2e/studio-canvas/global-setup.ts`, `e2e/studio-canvas/canvas-layout.spec.ts` — single sign-in + layout browser specs.

**Modified**
- `components/admin/AdminShell.tsx` — one additive, path-scoped branch (+18 lines). The global admin layout is untouched.
- `app/admin/studio/layout.tsx` — bare wrapper for the canvas path only (+10 lines).
- `components/admin/studio/CanvasDesignWorkspace.tsx` — layout rewrite (toolbar, notices, rail/canvas/inspector, readout). State wiring, reducer, save flow, and test ids unchanged.
- `components/admin/studio/CanvasSectionNavigator.tsx` — compact rail.
- `components/admin/studio/CanvasContextualInspector.tsx` — independent scroll column.
- `components/admin/studio/HomepageStudioPreviewPane.tsx` — accepts a measured `canvasLayout`; no own sizing in canvas mode.
- `lib/homepage-studio/preview-viewport.ts` — floor removed; `computeHomepageStudioPreviewLayout` and zoom options added. `lib/homepage-studio/index.ts` exports.
- `lib/homepage-studio/canvas-h5.test.ts` — one assertion updated (see §9).
- `e2e/studio-canvas/canvas-workspace.spec.ts`, `playwright.studio-canvas.config.ts` — use the shared sign-in; selector/text updates.

**Not touched:** HomepageStudioDocument V1 schema, H3 service, H2 epoch, H4 protocol semantics, `canvas-state.ts`, `canvas-save-flow.ts`, `inspector-fields.ts`, server actions, canvas route/page, Design route, Studio Overview, canonical CMS, SiteDesign, flags (default OFF), Prisma schema, SQL.

## 3. Dedicated shell implementation

`/admin/studio/canvas` now renders in an editing shell: no admin header, no 240px sidebar, no `max-w-6xl`. Mechanism: `AdminShell` already follows the pattern "bare shell for a specific path" (preview-frame). H5.1 adds a second narrowly scoped branch for `isHomepageStudioCanvasPath(pathname)` that runs **after** the existing loading / unauthenticated / force-password gates, so authentication and role enforcement are the same code as before (plus `StudioLayout`'s `isEditor` gate and the page's flag-first `requireHomepageStudioCanvasAccess`). No second auth system. The matcher is exact-or-subpath (tests assert Overview, Design, history, media, preview frames, `canvasx`, `canvas-old` and `/admin` do **not** match).

Side effect to note: if the flag is OFF the canvas path returns 404 inside this bare shell (plain Next 404 without admin chrome) — acceptable for an inactive route.

Route back: toolbar button "← Studio Overview" → `/admin/studio`. Admin navigation elsewhere is unchanged. Because the sidebar no longer provides an exit with a guard, the link is **guarded when edits are unsaved** (inline "Leave without saving / Stay and keep editing"); `beforeunload` still covers hard navigations. Sign-out is no longer in this shell; it is one click away on Studio Overview.

## 4. Navigation changes

- **Rail** (left, 64px): icon + short visible label per section (Hero, About, Specialties, Contact); `aria-label` carries the full "Section: description"; `aria-current` marks the selection.
- **Expand toggle** (`aria-expanded`, `aria-controls`): widens to 208px and adds descriptions. Collapsed by default.
- All controls are real `<button>`s; selection never depends on a pointer. Preview click, navigator click and keyboard activation all dispatch the same `select-section` action (selection authority unchanged).

## 5. Canvas sizing

Layout is `[rail 64] [canvas 1fr] [inspector clamp(320px, 24vw, 416px)]`, viewport-bound (`lg:h-dvh`, `overflow-hidden`), so the canvas receives every remaining pixel. Below `lg` the editor stacks (canvas 70dvh, inspector 70dvh) and the page scrolls normally.

## 6. Preview scaling

- The 0.25 floor is **removed**; fit scale is exactly `min(1, available / logicalWidth)`. The frame can no longer exceed its container.
- The workspace measures the real canvas area (ResizeObserver on the content box) and hands the computed layout to the pane, so the readout and the frame can never disagree.
- Stage height = measured canvas height; the frame's layout height is `visualHeight / scale`, so desktop breakpoints (1280 logical) stay active and the page fills the canvas.
- Desktop at 1920 renders 1:1 and centered (no upscaling); mobile (390 logical) renders 1:1.
- **Zoom** select: Fit to canvas / 50% / 75% / 100%. A zoom wider than the canvas scrolls horizontally *inside* the canvas and the readout says so; fit never scrolls.
- **Readout** (canvas footer) keeps three quantities distinct: `Page width 1280px` (preview viewport), `Shown at 68% (fit to canvas)` (scale), `Canvas 872px wide` (available width).

## 7. Inspector scrolling

The inspector is a flex column: header and tabs are fixed; only the tab panel scrolls (`overflow-y: auto`, `overscroll-contain`), each section/tab opens at the top (keyed panel). The old viewport-height `max-h` is gone. Browser run showed the page no longer scrolls and the canvas does not move when the inspector scrolls, including the long Specialties (3295px) and Contact forms.

Bug found and fixed during verification: the design controls render `sr-only` radio inputs (absolutely positioned). With no positioned ancestor they escaped the inspector's overflow and inflated the document's scroll height (page scrolled when the inspector did). The scroll container and the inspector aside are now `position: relative`.

## 8. Toolbar and status (progressive disclosure)

One 52px row: Studio Overview · [Website Studio /] Design canvas (≥1536px; screen-reader heading otherwise) · chips **Draft (private) · …**, **No unsaved changes / Unsaved changes / Saved as revision N**, **Live site: unchanged** · Status (details popover) · Desktop/Mobile · Discard my edits (only when dirty) · Save draft.

- Draft vs published is always visible; "Live site: unchanged" never disappears. The Save button's tooltip states it does not publish; the Status popover says saving keeps changes private and the workspace cannot publish.
- Popover (Escape closes) holds the longer facts: draft storage, live comparison, what the preview shows, why Save is disabled.
- Notices became one-line bars (`CanvasNoticeBar`) with "Details" on demand; critical ones (invalid draft, save error, validation) open expanded. Conflict and ensure actions are inline. All H5 notice test ids and semantics are preserved. Save-unavailable and conflict states stay visible without stacking cards.

## 9. Accessibility

Keyboard: Tab/Enter/Space on section buttons (verified), ArrowLeft/Right on inspector tabs (existing, verified), Escape closes the Status popover, native `<select>` for zoom. Focus indicators: gold 2px outline classes on all new controls; the rendered outline was verified in the browser on the section buttons at 1280/1440/1920 (the others share the same class). Names: collapsed rail buttons carry full `aria-label`; toggle has `aria-expanded`; toolbar controls labelled; scrollable tab panel is focusable for keyboard scrolling; status regions use `role="status"/"alert"`. Not audited: screen-reader walkthrough, browser zoom ≥200%, Windows high-contrast, the support-chat drawer overlay for EDITOR role (see §12). Not a WCAG certification.

## 10. Test results

| Check | Result |
|---|---|
| `npm run typecheck` | PASS |
| ESLint on all changed/new files | PASS (0 errors, 0 warnings) |
| ESLint `AdminShell.tsx` | 1 **pre-existing** error (line 46 `setMobileNavOpen` in an effect), in code I did not change; reported, not fixed |
| `npm run test:homepage-studio` | PASS 125/125 (95 prior + 30 new) |
| `npm run test:site-design` | PASS 192/192 |
| `npm run build` | PASS; all Studio routes (incl. canvas + frame) listed dynamic |
| Whole-repo `npm run lint` | Not rerun to green: 16 pre-existing errors in untouched files (reported in H5) |
| Browser: `capture-h51.mjs` (ad hoc) at 1280×800 / 1440×900 / 1920×1080 | 90/90 checks PASS |
| Browser: formal Playwright specs (`canvas-layout.spec.ts` + `canvas-workspace.spec.ts`) | **22 passed, 2 skipped** (the two persistence/conflict specs need H0 applied) |

One existing assertion in `canvas-h5.test.ts` changed on purpose: it asserted the 0.25 floor (`computeHomepageStudioViewportScale(10, 1280) === 0.25`), which encoded the defect. It now asserts exact fit and that `(320, 1280)` is 0.25 legitimately.

The 30 new tests cover: exact-fit scaling and no overflow across widths, the 280→320px regression, page-width/scale/canvas-width distinctness, no upscaling, mobile 1:1, height fill, zoom + scroll signalling, unmeasured state, NaN tolerance, the spatial budget at 1280/1440/1920 (canvas ≥ 65% of the window; desktop scale ≥ 0.65), shell route scoping, AdminShell global layout preserved, Studio layout gate preserved, workspace/inspector/navigator/pane source contracts, and that protocol/service/state code is not touched. Source-contract tests are guard rails, not visual proof.

Executed environment (all local, nothing shared): a throwaway Postgres database `nft_h5_visual_review` on the local server (`127.0.0.1:5432`), schema generated offline with `prisma migrate diff` and loaded with `psql`, the three H0 tables dropped from it, seeded with the repo seed and two throwaway users. The build and the server ran with `DATABASE_URL`/`DIRECT_URL` overridden to that database on the command line; `HOMEPAGE_STUDIO_PRIVATE_PREVIEW=1` was set **only on that server process**. `.env` (production Supabase URL) and `.env.local` were not edited or used for the runs.

Process notes: (1) The first formal run appeared to hang because the app's in-memory login limiter (10 attempts / 15 min) blocked repeated sign-ins; the specs now sign in once via `global-setup.ts`. (2) During final validation I mistakenly ran `git stash`, then restored it immediately with `git stash pop`; the stash list is empty, all 15 tracked modifications are back, and typecheck + 125 tests pass afterwards. No data was lost.

## 11. Screenshot inventory

Directory: `tmp/h5-visual-review/screens-h51/` (gitignored). Prefix = window size (`1280x800-`, `1440x900-`, `1920x1080-`).

| Requested | File suffix |
|---|---|
| Full desktop editor (3 sizes) | `01-full-editor.png` |
| Hero Content | `02-hero-content.png` |
| Hero Appearance | `03-hero-appearance.png`, `03b-…-inspector-scrolled.png` |
| Specialties | `04-specialties.png` |
| Contact | `05-contact.png` |
| Mobile preview | `06-mobile-preview.png` |
| Draft unavailable | `11-draft-unavailable-collapsed.png`, `10-draft-unavailable-unsaved-details.png` (notice expanded, with an unsaved local edit) |
| Extras | `07-zoom-100`, `08-nav-expanded`, `09-status-details`, `12-leave-guard`, `13-studio-overview-after-back` |

Also `findings.txt` (all measurements) and `checks.json`. Every screenshot is from the unavailable-storage state (H0 absent). Persisted-draft, saved, and conflict states were **not** visually reviewed (need H0 on a disposable DB).

## 12. Measured before / after

| Measure | Before (H5) | After 1280×800 | After 1440×900 | After 1920×1080 |
|---|---|---|---|---|
| Usable workspace width | ~832 | 1280 | 1440 | 1920 |
| Rail width | 184 | 64 | 64 | 64 |
| Canvas column width | 280 | 896 | 1030 | 1440 |
| Preview available width | 280 | 872 | 1006 | 1416 |
| Canvas share of window | 15–22% | 70% | 72% | 75% |
| Inspector width | 336 | 320 | 346 | 416 |
| Preview scale | 0.25 (floored, overflowing) | 0.681 | 0.786 | 1.000 |
| Preview vs inspector overlap | ~25px | none | none | none |
| Header region above canvas | stacked title + paragraph + chips + notice card (not separately measured; canvas began at y=437 incl. admin chrome) | 52 (toolbar) | 52 | 52 |
| Notice (unavailable, collapsed) | full-width card (not measured) | 35 | 35 | 35 |
| Canvas starts at y | 437 | 99 | 99 | 99 |
| Canvas viewport (w × h) | 280 × 702 | 872 × 652 | 1006 × 752 | 1416 × 932 |
| Page-level horizontal / vertical overflow | none / yes | none / none | none / none | none / none |

## 13. Remaining limitations

- **No human visual acceptance.** Judgement of density, hierarchy, and aesthetics is yours.
- At 1280 the preview is 68% (the page is laid out at 1280 and shrunk): legible but small text. Zoom 75%/100% scrolls sideways by design. A narrower logical width would trade away real desktop breakpoints.
- Inspector at the 320px minimum is tight for the palette cards (e.g. "Forest & Gold" wraps); the design controls were reused as-is.
- Status popover overlays the top-left of the canvas while open.
- EDITOR accounts get the floating Tech Desk button on every admin page; in this full-bleed shell it can sit over the inspector's bottom-right. The scroll area has bottom padding to keep the last field clear, but this was only exercised with a DEVELOPER account (the EDITOR seed user needs a forced password change). Unverified visually.
- Preview iframe is still pointer-selectable only; the rail is the keyboard path. In-app navigation guard covers only the new Studio Overview link; the browser back button relies on `beforeunload`.
- Persisted-draft, save success, and conflict layouts are tested only by unit/source tests and skipped browser specs (H0 absent).
- Below `lg` (<1024px) the editor is a stacked fallback, not a designed tablet layout.
- Pre-existing lint error in `AdminShell` (and 16 repo-wide) remain.

## 14. Recommendation for visual acceptance

Review the 1440×900 set first (`01`, `03`, `04`, `05`, `06`, `11`), then 1280×800 (the tightest), then 1920×1080. Specifically judge: (1) is the canvas dominant enough and is 68–79% scale legible; (2) is the single-row toolbar clear about draft vs live; (3) is the compact rail discoverable; (4) is the Status popover and one-line notices enough, or should "unavailable" stay more prominent; (5) inspector width at 1280. If accepted, H6 prerequisites are unchanged from H5 (H0 apply on a disposable DB → rerun the two skipped specs, then unified publication and eventual replacement of the Design route — each needs separate authorization).

To review live yourself (local only): start a server against a **disposable** database with `HOMEPAGE_STUDIO_PRIVATE_PREVIEW=1` on that process, sign in with an editor/developer account, open `/admin/studio/canvas`.

## Stop

H5.1 is complete at the source and local-verification level. Awaiting human visual acceptance before any further work.
