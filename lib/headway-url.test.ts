import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { fileURLToPath } from "node:url";
import { ArticleHeadwayCta } from "@/components/articles/ArticleHeadwayCta";
import { Contact } from "@/components/Contact";
import { Hero } from "@/components/Hero";
import { absentHeadwayExternalLinkCheck } from "@/lib/admin-ops";
import {
  configuredHeadwayUrl,
  optionalHeadwayUrlSchema,
} from "@/lib/headway-url";
import { FALLBACK_CONTENT, type SiteContent } from "@/lib/types";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

function read(rel: string): string {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

function profileWith(headwayUrl: string): SiteContent["profile"] {
  return {
    ...FALLBACK_CONTENT.profile,
    headwayUrl,
    contactImageUrl: "/images/nicole.jpg",
  };
}

describe("reconciled profile save compatibility", () => {
  it("keeps optional Headway on the Studio canonical profile action", () => {
    const source = read("lib/actions/profile.ts");
    const fields = read("lib/profile-fields.ts");
    const schema = read("prisma/schema.prisma");
    assert.match(source, /practitionerProfileUpdateSchema/);
    assert.match(source, /runHomepageCmsMutation/);
    assert.match(source, /isEditor\(session\?\.user\?\.role\)/);
    assert.match(fields, /optionalHeadwayUrlSchema/);
    assert.match(fields, /from "@\/lib\/headway-url"/);
    assert.match(fields, /psychologyTodayUrl: z\.string\(\)\.url\(\)/);
    assert.doesNotMatch(fields, /export function normalizeOptionalHeadwayUrl/);
    assert.match(schema, /headwayUrl\s+String\b/);
    assert.doesNotMatch(schema, /headwayUrl\s+String\?/);
    assert.match(schema, /model HomepageStudioState/);
    assert.match(schema, /model HomepageCanonicalEpoch/);
  });

  it("accepts a valid URL, blank, and whitespace, and rejects invalid URLs", () => {
    const valid = optionalHeadwayUrlSchema.safeParse(
      FALLBACK_CONTENT.profile.headwayUrl,
    );
    assert.equal(valid.success, true);
    if (valid.success) {
      assert.equal(valid.data, FALLBACK_CONTENT.profile.headwayUrl);
    }
    const empty = optionalHeadwayUrlSchema.safeParse("");
    assert.equal(empty.success, true);
    if (empty.success) assert.equal(empty.data, "");
    const spaces = optionalHeadwayUrlSchema.safeParse(" \n\t ");
    assert.equal(spaces.success, true);
    if (spaces.success) assert.equal(spaces.data, "");
    for (const value of ["not a url", "headway.co", "javascript:alert(1)"]) {
      assert.equal(optionalHeadwayUrlSchema.safeParse(value).success, false, value);
    }
  });
});

describe("public rendering and diagnostics", () => {
  it("hides Headway on the hero, contact section, and article CTA", () => {
    const hero = renderToStaticMarkup(
      createElement(Hero, { profile: profileWith("") }),
    );
    assert.doesNotMatch(hero, /Book via Headway/);
    assert.match(hero, /View Psychology Today Profile/);

    const heroWith = renderToStaticMarkup(
      createElement(Hero, {
        profile: profileWith(FALLBACK_CONTENT.profile.headwayUrl),
      }),
    );
    assert.match(heroWith, /Book via Headway/);

    const contact = renderToStaticMarkup(
      createElement(Contact, {
        profile: profileWith("   "),
        processSteps: FALLBACK_CONTENT.practice.processSteps,
      }),
    );
    assert.doesNotMatch(contact, />Headway</);
    assert.match(contact, /Psychology Today/);

    assert.equal(
      renderToStaticMarkup(createElement(ArticleHeadwayCta, { headwayUrl: "" })),
      "",
    );
    assert.match(
      renderToStaticMarkup(
        createElement(ArticleHeadwayCta, {
          headwayUrl: "https://example.com/consult",
        }),
      ),
      /Book a Consultation on Headway/,
    );
  });

  it("reports an absent Headway URL as not configured", () => {
    assert.equal(configuredHeadwayUrl(""), null);
    assert.equal(configuredHeadwayUrl("not a url"), null);
    const check = absentHeadwayExternalLinkCheck();
    assert.equal(check.availability, "not-configured");
    assert.equal(check.url, "");
    assert.equal(check.ok, false);
    assert.equal(check.error, undefined);
    assert.doesNotMatch(read("lib/admin-ops.ts"), /https:\/\/headway\.co/);
    assert.doesNotMatch(read("app/api/admin/diagnostics/route.ts"), /https:\/\/headway\.co/);
  });
});
