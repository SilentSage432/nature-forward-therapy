# NFT-STUDIO-009-H4 REPORT

## Unified Private Preview Infrastructure

**Mode:** Source-only implementation  
**Date:** 2026-12-01 (local)  
**Baseline HEAD:** `8836bf317356b6dacad8c6cb7aaf57c5832f5fbb` (`8836bf3`)  
**Depends on:** H0 (unapplied) + H1 + H2 + H3  
**NO ROUTES MOUNTED · NO FLAGS ENABLED · NO DB APPLY · NO COMMIT · NO PUSH · NO DEPLOY**

---

## 1. Baseline verification

| Check | Result |
|-------|--------|
| Repository | Nature Forward Therapy |
| Branch tip inspected | `main` @ `8836bf3` (+ local uncommitted H0–H3) |
| H0 SQL applied | **No** |
| Feature flags | All Homepage Studio flags remain OFF |
| Public `/` | Unchanged; still `HomePresentation` |
| Design workspace | Unchanged; still `DesignEditor` + `DesignPreviewPane` |

### Current Studio routes (unchanged)

| Route | Role |
|-------|------|
| `/admin/studio` | Overview + read-only published preview (`StudioPreviewFrame`) |
| `/admin/studio/design` | Design editor + private Design draft iframe |
| `/admin/studio/preview-frame` | Authenticated Design preview iframe (`StudioPreviewFrameClient`, `nft-studio-preview`) |
| `/admin/studio/history` | History / restore UI |
| `/admin/studio/media` | Media surface |

### Existing preview-frame implementation

- Parent: `DesignPreviewPane` → iframe `src="/admin/studio/preview-frame"`
- Frame: loads **live CMS content** server-side, then applies **design-only** updates via `STUDIO_PREVIEW_SET_DESIGN`
- Protocol source: `nft-studio-preview`
- Auth: `requireStudioPreviewAccess()` (Editor/Developer)

### Homepage rendering / theme

- Public and Design preview both use `HomePresentation` + `SiteTheme`
- Theme resolution: `presentationFromDesign` / published reader → theme + typography tokens
- Section anchors: `hero`, `about`, `specialties`, `contact`

### H3 service contracts (preserved)

- `ensure` / `load` / `save` / `reset` / `status` remain **unmounted**
- H4 preview pane **does not** call ensure/load on visit

### Authentication / RBAC / flags

- Studio preview access remains Editor+ via `preview-access`
- New flag `HOMEPAGE_STUDIO_PRIVATE_PREVIEW` added, **default OFF**
- Existing: `HOMEPAGE_CANONICAL_EPOCH_WRITES`, `HOMEPAGE_STUDIO_PUBLISH` remain OFF

### Baseline discrepancies / notes (pre-implementation)

1. **Design preview is not a full HomepageStudioDocument preview** — it paints live CMS content + private SiteDesign draft. H4 introduces a parallel SET_DOCUMENT pathway without replacing Design.
2. **Desktop media-query honesty** — Design already documents that desktop mode uses available Studio width, not a fixed logical desktop viewport with scale-to-fit. H4 inherits the same constraint (desktop `max-w-6xl`, mobile `390px`).
3. **H0 tables absent** — any future route that called H3 ensure would fail-closed; H4 avoids that by never initializing workspace from preview infrastructure.
4. **Dual draft authorities remain** until later cutover (SiteDesign draft vs HomepageStudioState). H4 does not publish or mirror.

No unexpected public-route contamination found before or after H4 source landing.

---

## 2. Files changed

### Added

| File | Role |
|------|------|
| `lib/homepage-studio/sections.ts` | Stable section ids + DOM walk |
| `lib/homepage-studio/preview-viewport.ts` | Desktop/mobile frame contract |
| `lib/homepage-studio/preview-precedence.ts` | Unsaved → draft → live resolution |
| `lib/homepage-studio/document-to-site-content.ts` | Document → SiteContent mapping |
| `lib/homepage-studio/preview-protocol.ts` | Typed `nft-homepage-studio-preview` protocol |
| `lib/homepage-studio/preview-activation.ts` | Fail-closed mount gate + isolation constants |
| `lib/homepage-studio/preview-h4.test.ts` | Focused H4 unit/isolation tests |
| `components/admin/studio/HomepageStudioPreviewRenderer.tsx` | Document renderer via HomePresentation |
| `components/admin/studio/HomepageStudioPreviewFrameClient.tsx` | Iframe client (unmounted) |
| `components/admin/studio/HomepageStudioPreviewPane.tsx` | Parent pane (unmounted) |
| `NFT-STUDIO-009-H4-REPORT.md` | This report |

### Modified

| File | Change |
|------|--------|
| `lib/homepage-studio/flags.ts` | `HOMEPAGE_STUDIO_PRIVATE_PREVIEW` (default OFF) |
| `lib/homepage-studio/flags.test.ts` | Cover private preview flag + mount gate |
| `lib/homepage-studio/index.ts` | Export H4 preview APIs |
| Journal / handoff / roadmap | H4 documentation |

### Not changed

- `app/page.tsx` and all public routes
- `DesignEditor` / `DesignPreviewPane` / `StudioPreviewFrameClient`
- `/admin/studio/preview-frame` (still Design-only)
- H0 migration apply / Prisma DB
- SiteDesign save/publish services
- H3 ensure/save routes (still none)

---

## 3. Rendering architecture

```
Parent (future Studio session)
  └─ HomepageStudioPreviewPane
       ├─ resolveHomepageStudioPreviewDocument(...)
       └─ postMessage SET_DOCUMENT / SET_VIEWPORT / VALIDATION_ERROR
            └─ (future authenticated iframe URL)
                 └─ HomepageStudioPreviewFrameClient
                      └─ HomepageStudioPreviewRenderer
                           ├─ siteContentFromHomepageStudioDocument
                           ├─ presentationFromDesign(document.design, …)
                           └─ HomePresentation(content, banner=null, presentation)
```

**Reuse:** `HomePresentation`, `presentationFromDesign`, preview handshake helpers.

**Not a second public authority:** public `/` continues to load CMS + published SiteDesign only. Preview mapping ids are synthetic (`homepage-studio-preview-*`) and must never be written back.

### Preview vs live differences

| Concern | Live `/` | H4 private preview |
|---------|----------|--------------------|
| Content source | CMS tables | HomepageStudioDocument.content |
| Design source | Published SiteDesign (or canonical) | Document.design |
| Announcement banner | CMS/articles path | Forced `null` (not in V1 document) |
| `site.siteTitle` / description | CMS site row | `FALLBACK_CONTENT.site` |
| `profile.footerCredit` | CMS profile | `FALLBACK_CONTENT.profile.footerCredit` |
| Row ids | Real DB ids | Synthetic preview ids |

---

## 4. Preview document precedence

Explicit order inside an authenticated editing session:

1. **Validated unsaved client document**
2. **Persisted unified private draft**
3. **Current canonical live document**

Rules:

- Present-but-**invalid** unsaved or persisted draft → **visible error**; **no silent live fallback**
- Missing higher tiers → fall through
- All missing/invalid → error (`blockedSource: "none"`)
- Resolution is pure (`resolveHomepageStudioPreviewDocument`); **no H3 ensure/load**

---

## 5. Iframe communication protocol

| Constant | Value |
|----------|-------|
| Source | `nft-homepage-studio-preview` |
| Version | `1` |
| Max payload | 250_000 serialized chars |

| Type | Direction | Purpose |
|------|-----------|---------|
| `HOMEPAGE_STUDIO_PREVIEW_READY` | frame → parent | Handshake document id |
| `HOMEPAGE_STUDIO_PREVIEW_REQUEST_READY` | parent → frame | Re-announce READY |
| `HOMEPAGE_STUDIO_PREVIEW_SET_DOCUMENT` | parent → frame | Validated document + sequence |
| `HOMEPAGE_STUDIO_PREVIEW_SET_VIEWPORT` | parent → frame | desktop/mobile |
| `HOMEPAGE_STUDIO_PREVIEW_ENABLE_SELECTION` | parent → frame | Section click mode |
| `HOMEPAGE_STUDIO_PREVIEW_SECTION_SELECTED` | frame → parent | Selected section id |
| `HOMEPAGE_STUDIO_PREVIEW_VALIDATION_ERROR` | parent → frame | Visible validation failure |
| `HOMEPAGE_STUDIO_PREVIEW_RENDER_ERROR` | frame → parent | Render failure signal |

**Transport checks:** exact origin match + `event.source === expectedSource` (parent or iframe window).  
**Stale rejection:** `shouldApplyHomepageStudioPreviewSequence` requires strictly greater sequence.  
**Channel isolation:** Design `nft-studio-preview` messages are rejected by the Homepage Studio parser (and vice versa).

---

## 6. Authentication boundaries

- H4 ships **no production route** that serves private draft documents.
- Future mounts must:
  1. Pass `assertHomepageStudioPrivatePreviewMountReady()` (`HOMEPAGE_STUDIO_PRIVATE_PREVIEW=1`)
  2. Use Editor/Developer server auth (same class as `requireStudioPreviewAccess`)
  3. Supply document candidates from an already-authenticated Studio session — **not** initialize H3 merely because preview was visited
- Public routes must never import Homepage Studio preview symbols (enforced by isolation tests)

---

## 7. Section identification model

Stable ids: `hero` | `about` | `specialties` | `contact`  
Optional chrome ids (reserved, not V1 selection targets): `navbar` | `footer`  
Resolution: walk event target ancestors for `id` or `data-homepage-studio-section`.  
No contextual inspector in H4 — selection messages only.

---

## 8. Desktop / mobile behavior

| Mode | Frame | Content document |
|------|-------|------------------|
| desktop | `max-w-6xl`, height 760 | Same HomepageStudioDocument |
| mobile | `max-w-[390px]`, height 640 | Same HomepageStudioDocument |

Responsive CSS reflow only — **no** separate desktop/mobile documents.  
Canvas height budget slightly larger than Design (`75vh` / `48rem`) to support canvas-first work.  
Overview / Design UI layouts were **not** redesigned.

---

## 9. Activation safety

| Gate | Status |
|------|--------|
| H0 migration | Unapplied |
| `HOMEPAGE_STUDIO_PRIVATE_PREVIEW` | OFF |
| Route mount for Homepage Studio preview | None |
| Design save/publish | Intact |
| Public draft disclosure | None |

---

## 10. Tests and limitations

### Executed

```text
npm run typecheck          → PASS
npx eslint (H4 paths)      → PASS
npm run test:homepage-studio → 52 pass / 0 fail
  (includes H4 preview-h4 + flags; PG suites SKIP as before)
```

Covered:

- Valid document → SiteContent mapping
- Invalid document rejection
- Precedence + no silent live fallback
- Origin/source validation
- Stale sequence rejection
- Section selection + viewport messages
- Desktop/mobile contract
- No public/Studio route mounts of H4 components
- No CMS / SiteDesign / H3 writer imports in preview infra
- Protocol channel separation from Design
- Public homepage still HomePresentation-only

### Not executed (environment unavailable)

| Suite / scenario | Why |
|------------------|-----|
| `test:homepage-studio:db` | No disposable PostgreSQL URL |
| Browser iframe E2E (postMessage READY/SET_DOCUMENT in Chromium) | No Playwright browser run for H4 |
| Authenticated route smoke with flag ON | Flag intentionally OFF; no route mounted |

Do **not** claim those passed.

---

## 11. H5 integration dependencies

1. Apply H0 on disposable DB; verify epoch singleton.
2. Authenticated iframe route that renders `HomepageStudioPreviewFrameClient` (do **not** reuse Design SET_DESIGN frame as the document authority without an explicit cutover).
3. Enable `HOMEPAGE_STUDIO_PRIVATE_PREVIEW=1` only after route + auth gates exist.
4. Wire `HomepageStudioPreviewPane` into a Studio editing surface **without** replacing Design until cutover tranche.
5. Parent must load candidates (unsaved / H3 draft / live projection) — preview visit must not call `ensureHomepageStudioWorkspace`.
6. Optional: scale-to-fit fixed logical desktop width for true desktop media queries.
7. Later: inspector consuming `SECTION_SELECTED` (fields limited to HomepageStudioDocument V1).
8. Unified publication remains a separate flag/tranche (`HOMEPAGE_STUDIO_PUBLISH`).

---

## 12. Risks to existing public rendering

| Risk | Mitigation |
|------|------------|
| Accidental public import of preview renderer | Isolation tests; no public imports landed |
| Confusing Design vs Homepage Studio protocols | Separate source strings; Design path untouched |
| Synthetic preview ids leaking into CMS writes | Preview mapping never wired to writers; forbidden-import tests |
| Invalid draft silently showing live | Precedence hard-blocks on invalid private docs |
| Preview visit creating H0/H3 rows | No ensure calls in H4 components |

**Public rendering authority remains CMS + published SiteDesign.** H4 does not alter it.

---

## Stop

H4 complete at source-only boundaries. Awaiting operator review before H5 / flag enable / H0 apply / commit / push / deploy.
