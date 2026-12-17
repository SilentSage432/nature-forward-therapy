# NFT-STUDIO-009-H1 REPORT

## Unified Studio — Shared Validation and Safety Foundation

**Mode:** Source-only implementation  
**Date:** 2026-12-01 (local)  
**Baseline HEAD:** `8836bf317356b6dacad8c6cb7aaf57c5832f5fbb`  
**Depends on:** NFT-STUDIO-009-H0 (unapplied)  
**NO DB APPLY · NO COMMIT · NO PUSH · NO DEPLOY · NO PUBLIC BEHAVIOR CHANGE**

---

## 1. Baseline and working-tree status

| Check | Result |
|-------|--------|
| Repository | `/Users/silentsage/Desktop/Nature-Forward Therapy` |
| Branch | `main` |
| HEAD | `8836bf3` — `feat(studio): introduce compact design workspace` |
| H0 source | Present (`prisma/schema.prisma` models + manual SQL + H0 report) |
| H0 migration applied | **No** |
| Pre-H1 unexpected tracked drift | Only expected H0 edits + docs |
| Historical untracked reports | Preserved |

---

## 2. Files added / modified

### Added

| File | Role |
|------|------|
| `lib/profile-fields.ts` | Shared practitioner Zod validators |
| `lib/homepage-studio/schema.ts` | HomepageStudioDocument V1 parse/validate |
| `lib/homepage-studio/fingerprint.ts` | Projection + normalization + SHA-256 |
| `lib/homepage-studio/index.ts` | Public exports |
| `lib/homepage-studio/schema.test.ts` | Document / reuse tests |
| `lib/homepage-studio/fingerprint.test.ts` | Fingerprint contract tests |
| `lib/audit.tx.test.ts` | TX audit error propagation tests |
| `NFT-STUDIO-009-H1-REPORT.md` | This report |

### Modified

| File | Change |
|------|--------|
| `lib/actions/profile.ts` | Uses `practitionerProfileUpdateSchema` (behavior-preserving extract) |
| `lib/audit.ts` | Adds `writeAuditLogTx` + `AuditTransactionClient`; legacy `writeAuditLog` still best-effort |
| `package.json` | Script `test:homepage-studio` |
| `DEVELOPMENT_JOURNAL.md` / `CHAT_HANDOFF.md` / `MASTER_ROADMAP.md` | H1 documentation |

### Unchanged (intentionally)

- CMS mutation routes (specialties/practice/details) behavior
- SiteDesign publish/save services
- Public rendering
- H0 SQL (still unapplied)
- Feature flags (none)

---

## 3. Exact document schema

```ts
HomepageStudioDocument V1 = {
  schemaVersion: 1,
  content: {
    profile: {
      name, credentials, location, phone, fax, publicEmail,
      tagline, bio, bioHighlight,
      headshotPath, headwayUrl, psychologyTodayUrl,
      heroBackgroundUrl, aboutImageUrl, specialtiesImageUrl, contactImageUrl
    },
    specialties: Array<{ title, icon, description, sortOrder }>,
    focusTags: Array<{ label, sortOrder }>,
    practice: {
      expertise: string[],
      therapyTypes: string[],
      processSteps: Array<{ title, description }>,
      paymentMethods: allowlisted string[],
      insurances: allowlisted string[]
    }
  },
  design: SiteDesign // existing siteDesignSchema / parseSiteDesign
}
```

**Excluded:** articles, bookshelf, announcements, SiteConfig, `footerCredit`, inventing section layout/order/visibility editors.

---

## 4. Validator reuse decisions

| Concern | Decision |
|---------|----------|
| Profile update fields | Extracted to `practitionerProfileUpdateSchema` in `lib/profile-fields.ts`; `updateProfile` imports it — same limits/contact transforms |
| Contact | Continues to use `lib/profile-contact.ts` schemas |
| Studio-only profile extras | `bioHighlight` + image path/URL strings (`min 1`, `max 2048`) — relative paths allowed (not `z.string().url()`) |
| Design | `parseSiteDesign` first (legacy typography normalization), then document schema |
| Insurance / payments | Curated allowlists from `lib/cms-options.ts` (same sources as details editor) |
| Specialties / focus / lists | New bounded shapes aligned with CMS string usage; no divergent second profile contract |

---

## 5. Fingerprint normalization contract

| Item | Rule |
|------|------|
| Constant | `HOMEPAGE_CONTENT_FINGERPRINT_VERSION = 1` |
| Algorithm | SHA-256 hex of `JSON.stringify({ v, content: normalized })` |
| Projection | Strip DB ids / `footerCredit`; validate via `homepageStudioContentSchema` |
| specialties / focusTags | Sort by `sortOrder` ASC, then title/label ASC |
| expertise / therapyTypes / processSteps / paymentMethods / insurances | **Preserve order** (meaningful display sequence) |
| Contacts | Zod-normalized (`""` / whitespace → `null`) |
| Design | **Not** included |
| Authority | Diagnostic/UI only — **not** a substitute for `HomepageCanonicalEpoch` |

---

## 6. Audit helper contract

| Helper | Behavior |
|--------|----------|
| `writeAuditLog` (existing) | Global `prisma`; catches errors; `console.error` only — **unchanged intent** |
| `writeAuditLogTx(tx, input)` (new) | Uses **only** `tx.auditLog.create`; **throws** on failure for TX rollback |
| `AuditTransactionClient` | Minimal `{ auditLog: { create } }` surface |

Publication audit metadata supported via existing `WriteAuditInput` (`action`, `entity`, `entityId`, `previousState`, `newState`, actor).

---

## 7. Test results

| Check | Result |
|-------|--------|
| `npm run test:homepage-studio` | **21/21 pass** |
| `npm run typecheck` | **PASS** |
| `npx prisma validate` | **PASS** |
| ESLint on touched sources | **PASS** (exit 0) |

DB integration / production writes: **not run**.

---

## 8. Known limitations

- H0 tables still absent from any database until authorized SQL apply.
- No draft service, publish TX, epoch bumping on CMS routes, or Studio UI.
- Fingerprint does not provide TOCTOU safety alone (ARCH02 epoch still required in H2+).
- Image fields accept broad strings (path or URL); Media Library allowlisting deferred.
- `writeAuditLog` remains swallowing for legacy callers by design.

---

## 9. H2 dependencies

H2 (draft service / validation wiring) should build on:

1. Authorized H0 migration apply (at least disposable DB) + `prisma generate`
2. This document schema + fingerprint helpers
3. `writeAuditLogTx` for later publish durability (H5)
4. Still-required: `HomepageCanonicalEpoch` participation on legacy CMS writers before unified publish

---

## 10. Confirmations

- **No database modified**
- **No H0 SQL applied**
- **No prisma db push / migrate**
- **No commit / push / deploy**
- **No unified draft or publication enabled**
- **No public rendering changes**

Await operator review before H2.
