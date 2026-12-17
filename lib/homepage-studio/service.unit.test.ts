import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createDiscardLocalUnsavedContract,
  discardLocalUnsavedEdits,
  isLocalDraftDirty,
} from "@/lib/homepage-studio/client-contract";
import {
  HOMEPAGE_STUDIO_SCHEMA_VERSION,
  parseHomepageStudioDocument,
} from "@/lib/homepage-studio/schema";
import {
  ensureHomepageStudioWorkspace,
  loadHomepageStudioWorkspace,
  resetHomepageStudioDraftFromLive,
  saveHomepageStudioDraft,
} from "@/lib/homepage-studio/service";
import { cloneCanonicalSiteDesign } from "@/lib/site-design/defaults";
import { FALLBACK_CONTENT } from "@/lib/types";

function sampleDocument() {
  return {
    schemaVersion: HOMEPAGE_STUDIO_SCHEMA_VERSION,
    content: {
      profile: {
        name: FALLBACK_CONTENT.profile.name,
        credentials: FALLBACK_CONTENT.profile.credentials,
        location: FALLBACK_CONTENT.profile.location,
        phone: FALLBACK_CONTENT.profile.phone,
        fax: FALLBACK_CONTENT.profile.fax,
        publicEmail: FALLBACK_CONTENT.profile.publicEmail,
        tagline: FALLBACK_CONTENT.profile.tagline,
        bio: FALLBACK_CONTENT.profile.bio,
        bioHighlight: FALLBACK_CONTENT.profile.bioHighlight,
        headshotPath: FALLBACK_CONTENT.profile.headshotPath,
        headwayUrl: FALLBACK_CONTENT.profile.headwayUrl,
        psychologyTodayUrl: FALLBACK_CONTENT.profile.psychologyTodayUrl,
        heroBackgroundUrl: FALLBACK_CONTENT.profile.heroBackgroundUrl,
        aboutImageUrl: FALLBACK_CONTENT.profile.aboutImageUrl,
        specialtiesImageUrl: FALLBACK_CONTENT.profile.specialtiesImageUrl,
        contactImageUrl: FALLBACK_CONTENT.profile.contactImageUrl,
      },
      specialties: FALLBACK_CONTENT.specialties.map(
        ({ title, icon, description, sortOrder }) => ({
          title,
          icon,
          description,
          sortOrder,
        }),
      ),
      focusTags: FALLBACK_CONTENT.focusTags.map(({ label, sortOrder }) => ({
        label,
        sortOrder,
      })),
      practice: {
        expertise: [...FALLBACK_CONTENT.practice.expertise],
        therapyTypes: [...FALLBACK_CONTENT.practice.therapyTypes],
        processSteps: FALLBACK_CONTENT.practice.processSteps.map((s) => ({
          ...s,
        })),
        paymentMethods: [...FALLBACK_CONTENT.practice.paymentMethods],
        insurances: [...FALLBACK_CONTENT.practice.insurances],
      },
    },
    design: cloneCanonicalSiteDesign(),
  };
}

describe("Homepage Studio draft service authorization", () => {
  it("rejects unauthorized ensure/load/save/reset", async () => {
    const ensure = await ensureHomepageStudioWorkspace(null);
    assert.equal(ensure.ok, false);
    if (!ensure.ok) assert.equal(ensure.code, "UNAUTHORIZED");

    const load = await loadHomepageStudioWorkspace(undefined);
    assert.equal(load.ok, false);
    if (!load.ok) assert.equal(load.code, "UNAUTHORIZED");

    const save = await saveHomepageStudioDraft({
      actor: null,
      document: sampleDocument(),
      expectedDraftRevision: 0,
    });
    assert.equal(save.ok, false);
    if (!save.ok) assert.equal(save.code, "UNAUTHORIZED");

    const reset = await resetHomepageStudioDraftFromLive({
      actor: null,
      expectedDraftRevision: 0,
      confirmExplicitIntent: true,
    });
    assert.equal(reset.ok, false);
    if (!reset.ok) assert.equal(reset.code, "UNAUTHORIZED");
  });

  it("rejects invalid documents on save without claiming persistence", async () => {
    const save = await saveHomepageStudioDraft({
      actor: { id: "a", email: "a@example.com" },
      document: { schemaVersion: 1, content: {}, design: {} },
      expectedDraftRevision: 0,
    });
    assert.equal(save.ok, false);
    if (!save.ok) assert.equal(save.code, "INVALID_DOCUMENT");
  });

  it("requires explicit intent for reset", async () => {
    const reset = await resetHomepageStudioDraftFromLive({
      actor: { id: "a", email: "a@example.com" },
      expectedDraftRevision: 0,
      confirmExplicitIntent: false,
    });
    assert.equal(reset.ok, false);
    if (!reset.ok) assert.equal(reset.code, "ERROR");
  });
});

describe("Homepage Studio client discard contract", () => {
  it("documents discard-local as a non-mutating client action", () => {
    const contract = createDiscardLocalUnsavedContract();
    assert.equal(contract.serverMutation, false);
    assert.equal(contract.action, "discard-local-unsaved");
  });

  it("restores local session from persisted document without server writes", () => {
    const parsed = parseHomepageStudioDocument(sampleDocument());
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;

    const dirtyLocal = structuredClone(parsed.document);
    dirtyLocal.content.profile.tagline = "Local unsaved";
    assert.equal(isLocalDraftDirty(parsed.document, dirtyLocal), true);

    const discarded = discardLocalUnsavedEdits({
      persistedDocument: parsed.document,
      persistedRevision: 3,
    });
    assert.equal(discarded.dirty, false);
    assert.equal(discarded.persistedRevision, 3);
    assert.equal(
      discarded.localDocument.content.profile.tagline,
      parsed.document.content.profile.tagline,
    );
  });
});

describe("Homepage Studio runtime safety notes", () => {
  it("does not mount ensure against ambient DATABASE_URL in unit tests", () => {
    // ensure/load/save/reset against real DBs belong in the disposable
    // PostgreSQL integration suite only — never create production drafts here.
    assert.equal(typeof ensureHomepageStudioWorkspace, "function");
    assert.equal(typeof loadHomepageStudioWorkspace, "function");
  });
});
