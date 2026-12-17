import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { INSURANCE_OPTIONS, PAYMENT_OPTIONS } from "@/lib/cms-options";
import {
  HOMEPAGE_STUDIO_SCHEMA_VERSION,
  parseHomepageStudioDocument,
  parseHomepageStudioDocumentJson,
} from "@/lib/homepage-studio/schema";
import { practitionerProfileUpdateSchema } from "@/lib/profile-fields";
import {
  CANONICAL_SITE_DESIGN,
  cloneCanonicalSiteDesign,
} from "@/lib/site-design/defaults";
import { FALLBACK_CONTENT } from "@/lib/types";

function sampleContent() {
  return {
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
      processSteps: FALLBACK_CONTENT.practice.processSteps.map((step) => ({
        ...step,
      })),
      paymentMethods: [...FALLBACK_CONTENT.practice.paymentMethods],
      insurances: [...FALLBACK_CONTENT.practice.insurances],
    },
  };
}

function sampleDocument(overrides?: Record<string, unknown>) {
  return {
    schemaVersion: HOMEPAGE_STUDIO_SCHEMA_VERSION,
    content: sampleContent(),
    design: cloneCanonicalSiteDesign(),
    ...overrides,
  };
}

describe("HomepageStudioDocument V1", () => {
  it("accepts a valid fallback-shaped document with canonical SiteDesign", () => {
    const result = parseHomepageStudioDocument(sampleDocument());
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.document.schemaVersion, 1);
      assert.equal(result.document.design.theme.presetId, "forest-gold");
      assert.equal(
        result.document.content.profile.name,
        FALLBACK_CONTENT.profile.name,
      );
      assert.equal(result.document.content.specialties.length, 3);
    }
  });

  it("rejects unsupported schema versions", () => {
    const result = parseHomepageStudioDocument(sampleDocument({ schemaVersion: 99 }));
    assert.equal(result.ok, false);
  });

  it("rejects articles / bookshelf-shaped unknown keys on content", () => {
    const content = {
      ...sampleContent(),
      articles: [{ title: "nope" }],
    };
    const result = parseHomepageStudioDocument(
      sampleDocument({ content }),
    );
    assert.equal(result.ok, false);
  });

  it("rejects footerCredit on profile", () => {
    const content = sampleContent();
    const result = parseHomepageStudioDocument(
      sampleDocument({
        content: {
          ...content,
          profile: { ...content.profile, footerCredit: "x" },
        },
      }),
    );
    assert.equal(result.ok, false);
  });

  it("accepts legacy typography.presetId design via SiteDesign normalization", () => {
    const design = {
      ...CANONICAL_SITE_DESIGN,
      typography: { presetId: "classic" },
    };
    const result = parseHomepageStudioDocument(sampleDocument({ design }));
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.document.design.typography.fontFamilyId, "classic");
    }
  });

  it("rejects invalid SiteDesign theme identifiers", () => {
    const design = cloneCanonicalSiteDesign();
    (design as { theme: { presetId: string } }).theme.presetId = "neon-cyber";
    const result = parseHomepageStudioDocument(sampleDocument({ design }));
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(
        (result.issues ?? []).some((issue) => /theme|design/i.test(issue)),
      );
    }
  });

  it("parses JSON and rejects malformed JSON", () => {
    const ok = parseHomepageStudioDocumentJson(
      JSON.stringify(sampleDocument()),
    );
    assert.equal(ok.ok, true);
    const bad = parseHomepageStudioDocumentJson("{not-json");
    assert.equal(bad.ok, false);
  });
});

describe("HomepageStudioDocument validation reuse", () => {
  it("shares profile/contact rules with practitionerProfileUpdateSchema", () => {
    const profile = sampleContent().profile;
    const shared = practitionerProfileUpdateSchema.safeParse({
      name: profile.name,
      credentials: profile.credentials,
      tagline: profile.tagline,
      bio: profile.bio,
      location: profile.location,
      phone: profile.phone,
      fax: profile.fax,
      publicEmail: profile.publicEmail,
      headwayUrl: profile.headwayUrl,
      psychologyTodayUrl: profile.psychologyTodayUrl,
    });
    assert.equal(shared.success, true);

    const invalidPhone = practitionerProfileUpdateSchema.safeParse({
      name: profile.name,
      credentials: profile.credentials,
      tagline: profile.tagline,
      bio: profile.bio,
      location: profile.location,
      phone: "x".repeat(41),
      fax: null,
      publicEmail: null,
      headwayUrl: profile.headwayUrl,
      psychologyTodayUrl: profile.psychologyTodayUrl,
    });
    assert.equal(invalidPhone.success, false);

    const doc = parseHomepageStudioDocument(
      sampleDocument({
        content: {
          ...sampleContent(),
          profile: { ...profile, phone: "x".repeat(41) },
        },
      }),
    );
    assert.equal(doc.ok, false);
  });

  it("accepts specialty and focus-tag shapes; rejects empty titles/labels", () => {
    const content = sampleContent();
    content.specialties[0] = { ...content.specialties[0], title: "" };
    assert.equal(
      parseHomepageStudioDocument(sampleDocument({ content })).ok,
      false,
    );

    const content2 = sampleContent();
    content2.focusTags[0] = { ...content2.focusTags[0], label: "" };
    assert.equal(
      parseHomepageStudioDocument(sampleDocument({ content: content2 })).ok,
      false,
    );
  });

  it("enforces insurance and payment allowlists", () => {
    assert.ok(PAYMENT_OPTIONS.includes("Visa"));
    assert.ok(INSURANCE_OPTIONS.length > 0);

    const badPay = sampleContent();
    badPay.practice.paymentMethods = ["NotARealCard"];
    assert.equal(
      parseHomepageStudioDocument(sampleDocument({ content: badPay })).ok,
      false,
    );

    const badIns = sampleContent();
    badIns.practice.insurances = ["Fake Mutual"];
    assert.equal(
      parseHomepageStudioDocument(sampleDocument({ content: badIns })).ok,
      false,
    );

    const good = sampleContent();
    good.practice.paymentMethods = [...PAYMENT_OPTIONS];
    good.practice.insurances = INSURANCE_OPTIONS.slice(0, 3);
    assert.equal(
      parseHomepageStudioDocument(sampleDocument({ content: good })).ok,
      true,
    );
  });

  it("normalizes blank optional contacts to null like profile validators", () => {
    const content = sampleContent();
    content.profile.phone = "   " as unknown as null;
    content.profile.fax = "" as unknown as null;
    content.profile.publicEmail = "  " as unknown as null;
    const result = parseHomepageStudioDocument(sampleDocument({ content }));
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.document.content.profile.phone, null);
      assert.equal(result.document.content.profile.fax, null);
      assert.equal(result.document.content.profile.publicEmail, null);
    }
  });
});
