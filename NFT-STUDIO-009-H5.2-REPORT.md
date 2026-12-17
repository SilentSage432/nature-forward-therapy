# NFT-STUDIO-009-H5.2 — Canvas Interaction and Editor-Role Acceptance

Local verification and targeted corrections. **Nothing was committed, pushed, deployed, migrated or flag-enabled.** No production database, production credentials, public CMS or published SiteDesign was touched. H6 was not started.

Status: **source corrections + focused tests complete locally; awaiting human acceptance.**

---

## 1. Baseline

| Item | Value |
|---|---|
| Branch / HEAD | `main` @ `8836bf3` ("feat(studio): introduce compact design workspace") |
| Working tree | H0–H5.1 are **uncommitted** (15 tracked files modified + new untracked files/dirs before H5.2). H5.2 additionally modified 3 tracked files (`AdminSupportChatHost.tsx`, `SupportChatDrawer.tsx`, `DesignControlPanel.tsx`) |
| Canvas route | `/admin/studio/canvas` (404 unless `HOMEPAGE_STUDIO_PRIVATE_PREVIEW=1`), preview document `/admin/studio/preview-frame/document` |
| Auth/RBAC | `app/admin/layout.tsx` (session) → `app/admin/studio/layout.tsx` (`isEditor`) → `requireHomepageStudioCanvasAccess`; Developer-only paths in `lib/rbac.ts` |
| Tech Desk | `AdminSupportChatHost` (mounted in `app/admin/layout.tsx`) shows `SupportChatDrawer` for `EDITOR`, or for a DEVELOPER in "Preview Editor View"; force-password users are blocked |
| Existing browser coverage | `canvas-workspace.spec.ts` (H5) + `canvas-layout.spec.ts` (H5.1), both previously run only with a DEVELOPER login |

Disposable environment: local Postgres database `nft_h5_visual_review` (schema from offline `prisma migrate diff`, **H0 tables absent**), throwaway seeded users `visual-editor@example.test` (EDITOR) and `visual-dev@example.test` (DEVELOPER), `next start` on port 3006 with the flag set on that process only, Discord/Gemini variables blanked. The seeded editor had `mustChangePassword=true`; I verified the force-password gate first (the canvas workspace did **not** render, the "Create a new password" modal did), then set the flag to `false` in the disposable DB only.

## 2. Files changed (H5.2)

Source
- `lib/homepage-studio/canvas-layout.ts` — `supportDeskPlacementForPath`, `HOMEPAGE_STUDIO_PREVIEW_FRAME_PATH` (pure, presentation-only)
- `lib/homepage-studio/index.ts` — exports
- `components/admin/AdminSupportChatHost.tsx` — placement decided **after** the unchanged authorization check
- `components/admin/SupportChatDrawer.tsx` — `placement` prop, `data-testid`, Escape + focus handling
- `components/admin/studio/CanvasDesignWorkspace.tsx` — Back/Forward unsaved-edits guard
- `components/admin/studio/CanvasContextualInspector.tsx` — Home/End on tabs, helper text contrast
- `components/admin/studio/CanvasInspectorField.tsx` — focus ring, counter/help contrast
- `components/admin/studio/CanvasSectionNavigator.tsx` — label-in-name, description contrast
- `components/admin/studio/HomepageStudioPreviewFrameClient.tsx` — preview links not tabbable
- `components/admin/studio/HomepageStudioPreviewPane.tsx` — frame skipped by Tab (canvas mode only)
- `components/admin/studio/DesignControlPanel.tsx` — **shared with the Design route**: 5 colour-class contrast fixes only (no behaviour change)

Tests
- `lib/homepage-studio/canvas-h52.test.ts` — 15 new tests
- `lib/homepage-studio/canvas-h51.test.ts` — one assertion deliberately updated (rail `aria-label` is now conditional)
- `e2e/studio-canvas/canvas-interaction.spec.ts` — 33 new browser tests (see §8)
- `e2e/studio-canvas/global-setup.ts`, `playwright.studio-canvas.config.ts` — optional second (DEVELOPER) sign-in; `STUDIO_CANVAS_ROLE`

Untouched: HomepageStudioDocument V1, H2/H3 service, H4 protocol semantics, reducer/selection/save flow, field map, `AdminShell`, authorization model, Design route, Studio Overview, canonical CMS, SiteDesign, Prisma, flags.

## 3. Editor-role findings

Tested with a real `EDITOR` account at 1280×800, 1440×900, 1920×1080.

| Check | Result |
|---|---|
| Editor reaches the canvas workspace; inspector/rail/toolbar work | PASS |
| `EDITOR` blocked from all 8 developer-only paths (`/admin/users`, `settings`, `support`, `activity`, `backup`, `diagnostics`, `cache`, `seo`) | PASS (redirected to `/admin`) |
| Existing canvas authorization (unauthenticated → blocked; flag OFF → 404) | PASS (existing spec still green) |
| Force-password editor never sees the workspace | PASS (ad hoc probe, not in a spec) |
| Developer unchanged: no Tech Desk in canvas, still reaches `/admin/users` | PASS |
| Editing/previewing wrote nothing: zero non-GET requests; disposable DB `AuditLog`, `SiteDesignState`, `SiteDesignVersion` all 0 rows | PASS |

## 4. Tech Desk findings

**Confirmed defects (before):**
1. The floating pill (249×46 px, `fixed right-4 bottom-4`) sat **on the inspector's bottom-right** at all three sizes (measured overlap 249×46).
2. For editors the pill was also rendered **inside the preview iframe** (a second "Need Help / Chat with Dev" button inside the website picture). Developers did not have it.
3. The dialog ignored **Escape** and focus fell to `<body>` after closing.

**Corrections (authorization unchanged):**
- `canvas-rail` placement: on `lg+` the button becomes a 52×52 "Help" button in the empty lower part of the 64 px section rail (`x 8–60`, stage starts at `x 64`). Below `lg` the existing pill is kept. Accessible name stays "Need Help / Chat with Dev".
- `hidden` placement for `/admin/studio/preview-frame/*` (the preview must look like the website). Authorization is evaluated first and is byte-for-byte the same.
- Dialog: focus moves to Close on open, Escape closes, focus returns to the opener.

**After:** measured overlap with inspector, toolbar, Save Draft, Back link, readout, stage, viewport buttons, zoom and every rail control = **none** at all three sizes (also with the rail expanded); Tech Desk absent from the iframe; developer unchanged.

## 5. Interaction test matrix (EDITOR, real browser, 1440×900 unless noted)

| Interaction | Result |
|---|---|
| Rail: Hero / About / Specialties / Contact → inspector title, `aria-current`, preview scrolls to section | PASS |
| Click a section in the preview → rail + inspector follow (About, Specialties, Contact, Hero) | PASS |
| Inspector tabs Content/Appearance/Settings by click; Arrow keys; Home/End (added) | PASS |
| Text edit → preview updates immediately | PASS |
| Second edit in another field/section does not reset the first; edits survive section, tab, viewport and zoom changes | PASS |
| Desktop ⇄ Mobile (390 px at 100 %) keeps edits | PASS |
| Zoom 50/75/100/Fit; 100 % scrolls sideways with hint; Fit returns | PASS |
| Wheel-scroll the preview | PASS |
| Long inspector form (Hero/Appearance) scrolls on its own; page does not scroll | PASS |
| Selection stays synchronized after all of the above | PASS |

## 6. Unsaved-change behaviour

| Behaviour | Result |
|---|---|
| "Unsaved changes" chip appears immediately | PASS |
| Discard needs a second deliberate click; cancel keeps edits | PASS |
| "Studio Overview" with edits → warning (mouse **and** keyboard Enter); "Stay" keeps edits | PASS |
| Hard refresh with edits → browser `beforeunload` prompt; stay keeps edits | PASS |
| Switching section/viewport/zoom does not discard | PASS |
| Validation error (empty name) keeps what was typed and the other edits; Save stays off; clears when fixed | PASS |
| **Browser Back through client-side history with edits** | **Gap found, fixed** (below) |

**Gap:** `beforeunload` only covers document unloads. Entering the canvas by a client-side navigation and pressing Back silently unmounted the workspace and lost the edits (no prompt; reproduced before the fix).

**Narrow guard (canvas workspace only):** while edits are unsaved, one marker history entry sits on top of the canvas entry. Back lands on the canvas entry itself (a no-op for the router) and shows the existing "unsaved edits" notice (`confirm-leave`, same buttons): *Stay and keep editing* keeps everything; *Leave without saving* steps back two entries without a second browser prompt. Without edits nothing is intercepted. Direct-load entries are covered too. No other navigation code was touched (a source test asserts `AdminShell`/`AdminSidebar`/`AdminHeader` contain no guard).

Note: nothing in the app links to the canvas today (it is reached by URL), so the test simulates a client-side entry with `window.next.router.push` — a Next internal used **in the test only**.

## 7. Accessibility findings

Confirmed and fixed:
1. Inspector helper text and character counters used `text-sage-dark` (contrast 2.4–2.8 : 1, needs 4.5 : 1) → `text-sage-light`. In the shared `DesignControlPanel`: "Default" (`gold/70`, 3.75), "Change" (`gold/80`, 4.42) and a `sage-dark` live note → readable tokens. (Also visible on the Design route — a contrast-only improvement; `test:site-design` 192/192.)
2. Inspector inputs: the intended 2 px outline never rendered (`outline-none` sets Tailwind v4's outline-style variable to `none`); focus was only a 1 px border colour change → added a 2 px gold ring.
3. The preview iframe contributed ~15 inert-link tab stops ahead of the inspector → links are made non-tabbable inside the frame and the frame is skipped (canvas mode). axe `frame-focusable-content` is asserted so this hides no operable content. **Trade-off:** the preview cannot be focused/scrolled by keyboard; keyboard users reach every section through the rail (which scrolls the preview) and edit through the inspector. An earlier attempt to keep the frame as one tab stop failed because focus inside an iframe cannot be styled from the parent (no visible indicator), so it was abandoned.
4. Tab lists lacked Home/End → added.
5. Expanded rail buttons failed axe `label-content-name-mismatch` (`aria-label` ≠ visible text) → the visible text names them when expanded.
6. Tech Desk dialog: Escape/focus (see §4).

Verified OK: tab order (toolbar → notices → rail → zoom → inspector tabs → panel → fields → Tech Desk, no trap, wraps to the browser); visible focus indicator on every stop (outline ≥ 2 px or ring, checked in the browser); accessible names for toolbar/viewport/Status/zoom/rail/Tech Desk; Enter/Space on rail; Status popover closes with Escape; axe WCAG 2.0/2.1/2.2 A/AA = **0 violations** for Hero content, Hero appearance, Specialties, Contact content/settings, expanded rail + open Status popover (iframe excluded: that is the public website, audited separately).

Not covered: screen readers (no VoiceOver/NVDA run); only semantics via axe and role/name assertions. 200 % browser zoom is checked only as "toolbar actions reachable, no sideways page scroll" at 720×450 — **not visually reviewed**, and the below-`lg` stacked layout remains undesigned.

## 8. Browser test results

Run: `npx playwright test -c playwright.studio-canvas.config.ts` with `STUDIO_CANVAS_*` env, system Chrome, single sign-in per role (`global-setup`).

| Run | Passed | Failed | Skipped |
|---|---|---|---|
| EDITOR (+ DEVELOPER account for the unchanged-developer spec), final build | **55** | 0 | **2** |
| DEVELOPER only (Editor-role specs correctly self-skip) | 47 | 0 | 10 |

Skipped (**not** passed): `persisted draft: explicit create, save with revision, and no live change` and `draft conflict: local edits kept, explicit resolution required` — both need the H0 tables, which are intentionally absent. In the DEVELOPER-only run the 8 Editor/Developer-role specs plus those 2 are skipped.

Earlier iterations of this tranche had failures that were fixed or were test bugs (listed for honesty): an ArrowRight test that focused a non-selected tab; `page.reload()` with a dismissed `beforeunload` waiting forever (now 5 s timeout, rejection expected); axe flagging the iframe's public-site content (now excluded) and `frame-focusable-content` / `label-content-name-mismatch` (real, fixed).

These are browser tests. **They make no claim about PostgreSQL concurrency, H0 persistence, conflict handling or revision races.**

New specs (`canvas-interaction.spec.ts`): Tech Desk clearance ×3 sizes, absence from preview, dialog Escape/focus, developer-only path blocking, developer unchanged, rail/preview selection, tab keys, edit synchronization & preservation, viewport/zoom/scroll, inspector scroll, unsaved chip/discard, leave guard (mouse+keyboard), Back guard (Stay/Leave), Back without edits, refresh prompt, validation preservation, storage boundary (no save, no success notice, no writes, no publish control, no browser-storage substitute), tab order, focus indicators, frame-focusable-content, rail keyboard, toolbar names, 6 axe states, 200 % zoom reachability.

## 9. Validation

| Check | Result |
|---|---|
| `npx tsc --noEmit` | **PASS** |
| ESLint on all changed/new files | **PASS except one pre-existing error**: `SupportChatDrawer.tsx` `react-hooks/set-state-in-effect` at the untouched `setLoading(true)` effect (identical at `HEAD`, line 99 there) — not fixed (out of scope) |
| `npm run test:homepage-studio` | **140/140** (125 + 15 new) |
| `npm run test:site-design` | **192/192** |
| `npm run build` (disposable DB env) | **PASS** |
| Browser E2E | see §8 |
| Whole-repo lint | not clean — 16 pre-existing errors in untouched files (as before H5.2) |

## 10. Screenshots (`tmp/h52/screens/`, gitignored)

| # | File | Shows |
|---|---|---|
| 1 | `01-editor-1440x900-workspace.png` | Editor, 1440×900, Tech Desk "Help" in the rail |
| 2 | `02-editor-1280x800-workspace.png`, `02b-…-rail-expanded.png` | Editor, 1280×800 (and expanded rail) |
| 3 | `03a-techdesk-with-inspector-scrolled-to-end.png`, `03b-techdesk-dialog-open.png` | Tech Desk beside an inspector scrolled to the end; dialog open |
| 4 | `04-hero-unsaved-changes.png` | Hero edits, "Unsaved changes", Discard visible, Save off |
| 5 | `05-specialties-inspector.png` | Specialties inspector |
| 6 | `06-contact-inspector-scrolled.png` | Contact inspector scrolled |
| 7 | `07-mobile-preview.png` | Mobile 390 px at 100 % |
| 8 | `08a-keyboard-focus-rail.png`, `08b-…-inspector-tab.png`, `08c-…-input.png` | Keyboard focus on rail, inspector tab, input |
| – | `09-editor-1920x1080-workspace.png`, `measurements.txt` | 1920×1080 and per-size overlap/overflow measurements |

Report of what I saw: **no overlap, clipping, page overflow or unreadable control** at 1280×800, 1440×900, 1920×1080 (measured: page overflow X/Y false; Tech Desk intersects nothing). Capture caveats: CSS colour transitions can lag in headless screenshots (one early frame showed the previous tab colour; state/colour were verified by script and the frame retaken); the preview scrolls smoothly so frames taken mid-scroll show a neighbouring section.

## 11. Remaining issues

- **No H0/persistence verification.** Save Draft, revisions, conflicts and "Saved as revision N" were never exercised; the storage-unavailable state is what was verified (Save disabled, no success message, nothing written).
- Preview is not keyboard-focusable/scrollable (accessibility trade-off above).
- History guard leaves one marker entry after edits become clean, so a later Back needs one extra step; relies on Next's history integration (verified on this Next version only).
- One EDITOR account, Chrome only, no screen-reader testing, no human visual acceptance.
- Below `lg` (< 1024 px) the stacked fallback is still undesigned.
- Tech Desk "Help" button is a compact rail button on `lg+`; whether Nicole finds the shorter label discoverable is a human call.
- Shared `DesignControlPanel` colour changes also appear on `/admin/studio/design` (contrast only).
- The disposable DB remains available; its editor now has `mustChangePassword=false`.

## 12. Recommendation for H6 readiness

**Interaction, Editor-role clearance, unsaved-edit protection and accessibility of the canvas editor are verified locally and are fit for human acceptance.** I recommend H6 be gated on: (1) your visual acceptance of the screenshots above (especially the "Help" rail button and the Tech Desk move); (2) a separate, explicitly authorized pass that applies H0 to a **disposable** database and runs the two skipped persistence/conflict specs plus the existing PostgreSQL integration tests (`test:homepage-studio:db`) — browser tests here prove none of that. Until then, H6 (unified publication) must not rely on any persistence behaviour. Stopping here as instructed.
