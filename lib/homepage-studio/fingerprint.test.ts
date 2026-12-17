import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  fingerprintCanonicalHomepageProjection,
  fingerprintHomepageStudioContent,
  HOMEPAGE_CONTENT_FINGERPRINT_VERSION,
  normalizeHomepageStudioContentForFingerprint,
  projectFromSiteContent,
  projectHomepageStudioContent,
  serializeHomepageContentFingerprintPayload,
} from "@/lib/homepage-studio/fingerprint";
import { FALLBACK_CONTENT } from "@/lib/types";

describe("Homepage content fingerprint", () => {
  it("uses versioned payload envelope", () => {
    const content = projectFromSiteContent(FALLBACK_CONTENT);
    const payload = JSON.parse(serializeHomepageContentFingerprintPayload(content));
    assert.equal(payload.v, HOMEPAGE_CONTENT_FINGERPRINT_VERSION);
    assert.ok(payload.content);
  });

  it("identical content produces identical hashes", () => {
    const a = fingerprintCanonicalHomepageProjection({
      profile: FALLBACK_CONTENT.profile,
      specialties: FALLBACK_CONTENT.specialties,
      focusTags: FALLBACK_CONTENT.focusTags,
      practice: FALLBACK_CONTENT.practice,
    });
    const b = fingerprintCanonicalHomepageProjection({
      profile: { ...FALLBACK_CONTENT.profile },
      specialties: FALLBACK_CONTENT.specialties.map((s) => ({ ...s })),
      focusTags: FALLBACK_CONTENT.focusTags.map((t) => ({ ...t })),
      practice: {
        ...FALLBACK_CONTENT.practice,
        expertise: [...FALLBACK_CONTENT.practice.expertise],
        processSteps: FALLBACK_CONTENT.practice.processSteps.map((s) => ({
          ...s,
        })),
      },
    });
    assert.equal(a, b);
    assert.match(a, /^[a-f0-9]{64}$/);
  });

  it("database row ID regeneration does not change hashes", () => {
    const withIds = fingerprintCanonicalHomepageProjection({
      profile: { ...FALLBACK_CONTENT.profile, id: "id-a" },
      specialties: FALLBACK_CONTENT.specialties.map((s, i) => ({
        ...s,
        id: `spec-${i}`,
      })),
      focusTags: FALLBACK_CONTENT.focusTags.map((t, i) => ({
        ...t,
        id: `tag-${i}`,
      })),
      practice: { ...FALLBACK_CONTENT.practice, id: "practice-a" },
    });
    const otherIds = fingerprintCanonicalHomepageProjection({
      profile: { ...FALLBACK_CONTENT.profile, id: "id-b" },
      specialties: FALLBACK_CONTENT.specialties.map((s, i) => ({
        ...s,
        id: `other-spec-${i}`,
      })),
      focusTags: FALLBACK_CONTENT.focusTags.map((t, i) => ({
        ...t,
        id: `other-tag-${i}`,
      })),
      practice: { ...FALLBACK_CONTENT.practice, id: "practice-b" },
    });
    assert.equal(withIds, otherIds);
  });

  it("collection retrieval order does not change specialty/focus hashes", () => {
    const ordered = fingerprintCanonicalHomepageProjection({
      profile: FALLBACK_CONTENT.profile,
      specialties: [...FALLBACK_CONTENT.specialties],
      focusTags: [...FALLBACK_CONTENT.focusTags],
      practice: FALLBACK_CONTENT.practice,
    });
    const shuffled = fingerprintCanonicalHomepageProjection({
      profile: FALLBACK_CONTENT.profile,
      specialties: [...FALLBACK_CONTENT.specialties].reverse(),
      focusTags: [...FALLBACK_CONTENT.focusTags].reverse(),
      practice: FALLBACK_CONTENT.practice,
    });
    assert.equal(ordered, shuffled);
  });

  it("meaningful content changes do change hashes", () => {
    const base = projectFromSiteContent(FALLBACK_CONTENT);
    const changed = projectHomepageStudioContent({
      profile: { ...FALLBACK_CONTENT.profile, tagline: "Changed tagline" },
      specialties: FALLBACK_CONTENT.specialties,
      focusTags: FALLBACK_CONTENT.focusTags,
      practice: FALLBACK_CONTENT.practice,
    });
    assert.notEqual(
      fingerprintHomepageStudioContent(base),
      fingerprintHomepageStudioContent(changed),
    );
  });

  it("optional null/empty contact semantics match after projection", () => {
    const withBlanks = projectHomepageStudioContent({
      profile: {
        ...FALLBACK_CONTENT.profile,
        phone: "  " as unknown as null,
        fax: "" as unknown as null,
        publicEmail: null,
      },
      specialties: FALLBACK_CONTENT.specialties,
      focusTags: FALLBACK_CONTENT.focusTags,
      practice: FALLBACK_CONTENT.practice,
    });
    const withNulls = projectHomepageStudioContent({
      profile: {
        ...FALLBACK_CONTENT.profile,
        phone: null,
        fax: null,
        publicEmail: null,
      },
      specialties: FALLBACK_CONTENT.specialties,
      focusTags: FALLBACK_CONTENT.focusTags,
      practice: FALLBACK_CONTENT.practice,
    });
    assert.equal(withBlanks.profile.phone, null);
    assert.equal(
      fingerprintHomepageStudioContent(withBlanks),
      fingerprintHomepageStudioContent(withNulls),
    );
  });

  it("ordered lists preserve meaningful order in the fingerprint", () => {
    const a = projectHomepageStudioContent({
      profile: FALLBACK_CONTENT.profile,
      specialties: FALLBACK_CONTENT.specialties,
      focusTags: FALLBACK_CONTENT.focusTags,
      practice: {
        ...FALLBACK_CONTENT.practice,
        expertise: ["Alpha", "Beta"],
        processSteps: [
          { title: "One", description: "a" },
          { title: "Two", description: "b" },
        ],
        paymentMethods: ["Visa", "Mastercard"],
        insurances: ["Aetna", "Medicaid"],
      },
    });
    const b = projectHomepageStudioContent({
      profile: FALLBACK_CONTENT.profile,
      specialties: FALLBACK_CONTENT.specialties,
      focusTags: FALLBACK_CONTENT.focusTags,
      practice: {
        ...FALLBACK_CONTENT.practice,
        expertise: ["Beta", "Alpha"],
        processSteps: [
          { title: "Two", description: "b" },
          { title: "One", description: "a" },
        ],
        paymentMethods: ["Mastercard", "Visa"],
        insurances: ["Medicaid", "Aetna"],
      },
    });
    assert.notEqual(
      fingerprintHomepageStudioContent(a),
      fingerprintHomepageStudioContent(b),
    );

    const normalized = normalizeHomepageStudioContentForFingerprint(a);
    assert.deepEqual(normalized.practice.expertise, ["Alpha", "Beta"]);
    assert.deepEqual(normalized.practice.paymentMethods, ["Visa", "Mastercard"]);
  });

  it("excludes design from content fingerprint helpers", () => {
    const content = projectFromSiteContent(FALLBACK_CONTENT);
    const payload = serializeHomepageContentFingerprintPayload(content);
    assert.equal(payload.includes("forest-gold"), false);
    assert.equal(payload.includes("schemaVersion"), false);
  });
});
