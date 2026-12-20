import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { ArticleHeadwayCta } from "@/components/articles/ArticleHeadwayCta";
import { Contact } from "@/components/Contact";
import { Hero } from "@/components/Hero";
import { absentHeadwayExternalLinkCheck } from "@/lib/admin-ops";
import {
  HOMEPAGE_STUDIO_SCHEMA_VERSION,
  parseHomepageStudioDocument,
} from "@/lib/homepage-studio/schema";
import { siteContentFromHomepageStudioDocument } from "@/lib/homepage-studio/document-to-site-content";
import {
  configuredHeadwayUrl,
  practitionerProfileUpdateSchema,
} from "@/lib/profile-fields";
import { cloneCanonicalSiteDesign } from "@/lib/site-design/defaults";
import {
  generationZeroPublishedButtons,
  publishedButtonsOnSurface,
} from "@/lib/public-booking-buttons";
import { FALLBACK_CONTENT, type SiteContent } from "@/lib/types";

function profileInput(headwayUrl: unknown, psychologyTodayUrl?: unknown) {
  return {
    name: FALLBACK_CONTENT.profile.name,
    credentials: FALLBACK_CONTENT.profile.credentials,
    tagline: FALLBACK_CONTENT.profile.tagline,
    bio: FALLBACK_CONTENT.profile.bio,
    location: FALLBACK_CONTENT.profile.location,
    phone: null,
    fax: null,
    publicEmail: null,
    headwayUrl,
    psychologyTodayUrl:
      psychologyTodayUrl === undefined
        ? FALLBACK_CONTENT.profile.psychologyTodayUrl
        : psychologyTodayUrl,
  };
}

function profileWith(headwayUrl: string): SiteContent["profile"] {
  return { ...FALLBACK_CONTENT.profile, headwayUrl };
}

function surface(kind: "hero" | "contact" | "article", value: SiteContent["profile"]) {
  return publishedButtonsOnSurface(generationZeroPublishedButtons(value), kind);
}

describe("optional Headway URL validation", () => {
  it("accepts a valid Headway URL", () => {
    const parsed = practitionerProfileUpdateSchema.safeParse(
      profileInput(FALLBACK_CONTENT.profile.headwayUrl),
    );
    assert.equal(parsed.success, true);
    if (parsed.success) {
      assert.equal(parsed.data.headwayUrl, FALLBACK_CONTENT.profile.headwayUrl);
    }
  });

  it("accepts an empty Headway URL as an empty string", () => {
    const parsed = practitionerProfileUpdateSchema.safeParse(profileInput(""));
    assert.equal(parsed.success, true);
    if (parsed.success) {
      assert.equal(parsed.data.headwayUrl, "");
    }
  });

  it("normalizes whitespace-only Headway input to an empty string", () => {
    const parsed = practitionerProfileUpdateSchema.safeParse(
      profileInput(" \n\t "),
    );
    assert.equal(parsed.success, true);
    if (parsed.success) {
      assert.equal(parsed.data.headwayUrl, "");
    }
  });

  it("rejects an invalid nonempty Headway URL", () => {
    for (const value of ["not a url", "headway.co", "javascript:alert(1)"]) {
      const parsed = practitionerProfileUpdateSchema.safeParse(profileInput(value));
      assert.equal(parsed.success, false, value);
    }
  });

  it("still requires Psychology Today", () => {
    const empty = practitionerProfileUpdateSchema.safeParse(
      profileInput(FALLBACK_CONTENT.profile.headwayUrl, ""),
    );
    assert.equal(empty.success, false);
    const missing = practitionerProfileUpdateSchema.safeParse({
      ...profileInput(""),
      psychologyTodayUrl: undefined,
    });
    assert.equal(missing.success, false);
  });

  it("does not treat a missing Headway key as blank", () => {
    const rest = profileInput("");
    delete (rest as { headwayUrl?: unknown }).headwayUrl;
    const parsed = practitionerProfileUpdateSchema.safeParse(rest);
    assert.equal(parsed.success, false);
  });
});

describe("public Headway rendering", () => {
  const steps = FALLBACK_CONTENT.practice.processSteps;

  it("renders the hero Headway CTA only when a URL is configured", () => {
    const filled = profileWith(FALLBACK_CONTENT.profile.headwayUrl);
    const withHeadway = renderToStaticMarkup(
      createElement(Hero, { profile: filled, buttons: surface("hero", filled) }),
    );
    assert.match(withHeadway, /Book via Headway/);
    assert.match(withHeadway, /View Psychology Today Profile/);
    assert.match(withHeadway, /care\.headway\.co/);

    const blank = profileWith("");
    const without = renderToStaticMarkup(
      createElement(Hero, { profile: blank, buttons: surface("hero", blank) }),
    );
    assert.doesNotMatch(without, /Book via Headway/);
    assert.doesNotMatch(without, /href=""/);
    assert.match(without, /View Psychology Today Profile/);
  });

  it("hides the contact Headway option when absent and keeps Psychology Today", () => {
    const contactProfile = (headwayUrl: string) => ({
      ...profileWith(headwayUrl),
      contactImageUrl: "/images/nicole.jpg",
    });
    const present = contactProfile("https://example.com/headway");
    const withHeadway = renderToStaticMarkup(
      createElement(Contact, {
        profile: present,
        processSteps: steps,
        buttons: surface("contact", present),
      }),
    );
    assert.match(withHeadway, />Headway</);
    assert.match(withHeadway, /Psychology Today/);
    assert.match(withHeadway, /Take the Next Step/);

    const spaced = contactProfile("   ");
    const without = renderToStaticMarkup(
      createElement(Contact, {
        profile: spaced,
        processSteps: steps,
        buttons: surface("contact", spaced),
      }),
    );
    assert.doesNotMatch(without, />Headway</);
    assert.doesNotMatch(without, /href=""/);
    assert.match(without, /Psychology Today/);
    assert.match(without, /View Detailed Profiles/);
    assert.match(without, /The Path/);
  });

  it("hides the article consultation CTA when Headway is absent", () => {
    const consult = profileWith("https://example.com/consult");
    const withHeadway = renderToStaticMarkup(
      createElement(ArticleHeadwayCta, { buttons: surface("article", consult) }),
    );
    assert.match(withHeadway, /Book a Consultation on Headway/);
    assert.match(withHeadway, /href="https:\/\/example.com\/consult"/);

    const without = renderToStaticMarkup(
      createElement(ArticleHeadwayCta, { buttons: surface("article", profileWith("")) }),
    );
    assert.equal(without, "");
    const invalid = renderToStaticMarkup(
      createElement(ArticleHeadwayCta, { buttons: surface("article", profileWith("not a url")) }),
    );
    assert.equal(invalid, "");
  });
});

describe("Headway diagnostics when absent", () => {
  it("reports not configured and does not describe a failed connection", () => {
    assert.equal(configuredHeadwayUrl(""), null);
    assert.equal(configuredHeadwayUrl("   "), null);
    assert.equal(configuredHeadwayUrl("not a url"), null);
    const check = absentHeadwayExternalLinkCheck();
    assert.equal(check.availability, "not-configured");
    assert.equal(check.url, "");
    assert.equal(check.ok, false);
    assert.equal(check.statusCode, null);
    assert.equal(check.error, undefined);
  });
});

describe("HomepageStudioDocument V1 Headway compatibility", () => {
  it("keeps schema version 1 and accepts blank and existing Headway URLs", () => {
    assert.equal(HOMEPAGE_STUDIO_SCHEMA_VERSION, 1);
    const parsed = parseHomepageStudioDocument({
      schemaVersion: 1,
      content: {
        profile: {
          name: FALLBACK_CONTENT.profile.name,
          credentials: FALLBACK_CONTENT.profile.credentials,
          location: FALLBACK_CONTENT.profile.location,
          phone: null,
          fax: null,
          publicEmail: null,
          tagline: FALLBACK_CONTENT.profile.tagline,
          bio: FALLBACK_CONTENT.profile.bio,
          bioHighlight: FALLBACK_CONTENT.profile.bioHighlight,
          headshotPath: FALLBACK_CONTENT.profile.headshotPath,
          headwayUrl: "",
          psychologyTodayUrl: FALLBACK_CONTENT.profile.psychologyTodayUrl,
          heroBackgroundUrl: FALLBACK_CONTENT.profile.heroBackgroundUrl,
          aboutImageUrl: FALLBACK_CONTENT.profile.aboutImageUrl,
          specialtiesImageUrl: FALLBACK_CONTENT.profile.specialtiesImageUrl,
          contactImageUrl: FALLBACK_CONTENT.profile.contactImageUrl,
        },
        specialties: [],
        focusTags: [],
        practice: {
          expertise: [],
          therapyTypes: [],
          processSteps: [],
          paymentMethods: [],
          insurances: [],
        },
      },
      design: cloneCanonicalSiteDesign(),
    });
    assert.equal(parsed.ok, true, parsed.ok ? "" : parsed.issues?.join("\n"));
    if (!parsed.ok) return;
    assert.equal(parsed.document.schemaVersion, 1);
    assert.equal(parsed.document.content.profile.headwayUrl, "");

    const content = siteContentFromHomepageStudioDocument(parsed.document);
    const preview = renderToStaticMarkup(
      createElement(Hero, { profile: content.profile, buttons: surface("hero", content.profile) }),
    );
    assert.doesNotMatch(preview, /Book via Headway/);
    assert.match(preview, /View Psychology Today Profile/);

    const existing = practitionerProfileUpdateSchema.safeParse(
      profileInput(FALLBACK_CONTENT.profile.headwayUrl),
    );
    assert.equal(existing.success, true);
  });
});
