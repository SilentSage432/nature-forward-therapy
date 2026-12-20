import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";
import { ArticleHeadwayCta } from "@/components/articles/ArticleHeadwayCta";
import { Contact } from "@/components/Contact";
import { Hero } from "@/components/Hero";
import {
  LEGACY_HEADWAY_DESTINATION_ID,
  LEGACY_LINK_ID_PREFIX,
  LEGACY_PLACEMENT_IDS,
  LEGACY_PSYCHOLOGY_TODAY_DESTINATION_ID,
  LEGACY_PUBLIC_LINK_LABELS,
  projectLegacyPublicLinks,
  type LegacyLinkProjectionResult,
} from "@/lib/legacy-link-projection";
import { EXTERNAL_LINK_ID_MAX } from "@/lib/external-links";
import { HOMEPAGE_CONTENT_FINGERPRINT_VERSION } from "@/lib/homepage-studio/fingerprint";
import { HOMEPAGE_STUDIO_SCHEMA_VERSION } from "@/lib/homepage-studio/schema";
import {
  generationZeroPublishedButtons,
  publishedButtonsOnSurface,
} from "@/lib/public-booking-buttons";
import { FALLBACK_CONTENT } from "@/lib/types";

const HEADWAY = "https://booking.example/nicole?utm=1#form";
const OTHER_HEADWAY = "https://booking.example/other";
const PSYCHOLOGY_TODAY = "https://profiles.example/nicole?ref=site#about";

function profile(headwayUrl: string, psychologyTodayUrl = PSYCHOLOGY_TODAY) {
  return {
    ...FALLBACK_CONTENT.profile,
    headwayUrl,
    psychologyTodayUrl,
    contactImageUrl: "/images/nicole.jpg",
  };
}

function renderedButtons(html: string) {
  const buttons = [];
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/g;
  for (const match of html.matchAll(re)) {
    const attrs = match[1];
    if (!/target="_blank"/.test(attrs)) continue;
    const href = /href="([^"]*)"/.exec(attrs)?.[1] ?? "";
    const rel = /rel="([^"]*)"/.exec(attrs)?.[1] ?? "";
    const className = /class="([^"]*)"/.exec(attrs)?.[1] ?? "";
    const text = match[2].replace(/<[^>]+>/g, "").trim();
    buttons.push({ href, rel, className, text });
  }
  return buttons;
}

function success(result: LegacyLinkProjectionResult) {
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("expected a projection");
  return result;
}

function buttonsFor(
  surface: "hero" | "contact" | "article",
  headwayUrl: string,
  psychologyTodayUrl = PSYCHOLOGY_TODAY,
) {
  const value = profile(headwayUrl, psychologyTodayUrl);
  const surfaceButtons = publishedButtonsOnSurface(generationZeroPublishedButtons(value), surface);
  if (surface === "hero") {
    return renderedButtons(
      renderToStaticMarkup(createElement(Hero, { profile: value, buttons: surfaceButtons })),
    );
  }
  if (surface === "contact") {
    return renderedButtons(
      renderToStaticMarkup(
        createElement(Contact, {
          profile: value,
          processSteps: FALLBACK_CONTENT.practice.processSteps,
          buttons: surfaceButtons,
        }),
      ),
    );
  }
  return renderedButtons(
    renderToStaticMarkup(createElement(ArticleHeadwayCta, { buttons: surfaceButtons })),
  );
}

function expectParity(headwayUrl: string, psychologyTodayUrl = PSYCHOLOGY_TODAY) {
  const projected = success(
    projectLegacyPublicLinks({ headwayUrl, psychologyTodayUrl }),
  );
  for (const surface of ["hero", "contact", "article"] as const) {
    const rendered = buttonsFor(surface, headwayUrl, psychologyTodayUrl);
    const placements = projected.placements.filter((item) => item.surface === surface);
    assert.equal(rendered.length, placements.length, surface);
    placements.forEach((placement, index) => {
      const button = rendered[index];
      const destination = projected.destinations.find((item) => item.id === placement.linkId);
      assert.ok(destination);
      assert.equal(button.href, destination.url);
      assert.equal(button.text, placement.label);
      assert.equal(button.rel, "noopener noreferrer");
      assert.match(button.className, placement.emphasis === "primary" ? /btn-gold/ : /btn-outline/);
    });
  }
  return projected;
}

describe("legacy public link projection", () => {
  it("matches both rendered providers, including labels, order, and emphasis", () => {
    const projected = expectParity(HEADWAY);
    assert.equal(projected.headway, "projected");
    assert.deepEqual(
      projected.placements
        .filter((item) => item.linkId === LEGACY_HEADWAY_DESTINATION_ID)
        .map((item) => [item.surface, item.label, item.sortOrder, item.emphasis]),
      [
        ["hero", LEGACY_PUBLIC_LINK_LABELS.heroHeadway, 0, "primary"],
        ["contact", LEGACY_PUBLIC_LINK_LABELS.contactHeadway, 1, "primary"],
        ["article", LEGACY_PUBLIC_LINK_LABELS.articleHeadway, 0, "primary"],
      ],
    );
    assert.deepEqual(
      projected.placements
        .filter((item) => item.linkId === LEGACY_PSYCHOLOGY_TODAY_DESTINATION_ID)
        .map((item) => [item.surface, item.label, item.sortOrder]),
      [
        ["hero", LEGACY_PUBLIC_LINK_LABELS.heroPsychologyToday, 1],
        ["contact", LEGACY_PUBLIC_LINK_LABELS.contactPsychologyToday, 0],
      ],
    );
    assert.ok(projected.destinations.every((item) => item.purpose === "resource" && item.enabled));
    assert.ok(projected.placements.every((item) => item.visible));
  });

  it("omits Headway when the URL is null, empty, or whitespace, and keeps Psychology Today first", () => {
    for (const headwayUrl of [null, undefined, "", "   "]) {
      const projected = success(
        projectLegacyPublicLinks({
          headwayUrl,
          psychologyTodayUrl: PSYCHOLOGY_TODAY,
        }),
      );
      assert.equal(projected.headway, "absent");
      assert.deepEqual(
        projected.destinations.map((item) => item.id),
        [LEGACY_PSYCHOLOGY_TODAY_DESTINATION_ID],
      );
      assert.equal(
        projected.placements.some((item) => item.id.startsWith("legacy-headway")),
        false,
      );
      expectParity("");
    }
  });

  it("omits an invalid Headway URL without failing Psychology Today", () => {
    const projected = success(
      projectLegacyPublicLinks({
        headwayUrl: "not a url",
        psychologyTodayUrl: PSYCHOLOGY_TODAY,
      }),
    );
    assert.equal(projected.headway, "invalid");
    assert.equal(projected.destinations.length, 1);
    expectParity("not a url");
    assert.equal(buttonsFor("article", "not a url").length, 0);
  });

  it("keeps the same ids when either URL changes, and preserves query and fragment", () => {
    const first = success(
      projectLegacyPublicLinks({
        headwayUrl: HEADWAY,
        psychologyTodayUrl: PSYCHOLOGY_TODAY,
      }),
    );
    const second = success(
      projectLegacyPublicLinks({
        headwayUrl: OTHER_HEADWAY,
        psychologyTodayUrl: "https://profiles.example/other",
      }),
    );
    assert.deepEqual(
      first.destinations.map((item) => item.id),
      second.destinations.map((item) => item.id),
    );
    assert.deepEqual(
      first.placements.map((item) => item.id),
      second.placements.map((item) => item.id),
    );
    assert.equal(first.destinations[0].url, HEADWAY);
    assert.equal(first.destinations[1].url, PSYCHOLOGY_TODAY);
    assert.notEqual(first.destinations[0].url, second.destinations[0].url);
  });

  it("is identical when repeated", () => {
    const input = { headwayUrl: HEADWAY, psychologyTodayUrl: PSYCHOLOGY_TODAY };
    assert.deepEqual(projectLegacyPublicLinks(input), projectLegacyPublicLinks(input));
  });

  it("fails closed when Psychology Today is missing or not an http(s) URL", () => {
    for (const psychologyTodayUrl of [null, "", "   ", "not a url", "javascript:alert(1)", "ftp://files.example/a"]) {
      const result = projectLegacyPublicLinks({
        headwayUrl: HEADWAY,
        psychologyTodayUrl,
      });
      assert.equal(result.ok, false);
      if (result.ok) continue;
      assert.match(result.message, /Nothing was written/);
      assert.equal("destinations" in result, false);
    }
    const missing = projectLegacyPublicLinks({ headwayUrl: HEADWAY, psychologyTodayUrl: "" });
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.code, "PSYCHOLOGY_TODAY_REQUIRED");
    const invalid = projectLegacyPublicLinks({
      headwayUrl: HEADWAY,
      psychologyTodayUrl: "javascript:alert(1)",
    });
    assert.equal(invalid.ok, false);
    if (!invalid.ok) assert.equal(invalid.code, "PSYCHOLOGY_TODAY_INVALID");
  });

  it("uses the legacy- namespace and ids the H5.6 validator accepts", () => {
    const ids = [
      LEGACY_HEADWAY_DESTINATION_ID,
      LEGACY_PSYCHOLOGY_TODAY_DESTINATION_ID,
      ...Object.values(LEGACY_PLACEMENT_IDS),
    ];
    for (const id of ids) {
      assert.ok(id.startsWith(LEGACY_LINK_ID_PREFIX));
      assert.ok(id.length <= EXTERNAL_LINK_ID_MAX);
      assert.match(id, /^[A-Za-z0-9_-]+$/);
    }
    assert.equal(new Set(ids).size, ids.length);
  });

  it("does not write, fetch, or change Studio V1", () => {
    const source = fs.readFileSync(
      path.resolve(__dirname, "legacy-link-projection.ts"),
      "utf8",
    );
    assert.doesNotMatch(source, /prisma|fetch\(|INSERT|homepage-studio\/schema/);
    assert.equal(HOMEPAGE_STUDIO_SCHEMA_VERSION, 1);
    assert.equal(HOMEPAGE_CONTENT_FINGERPRINT_VERSION, 1);
    for (const rel of [
      "components/Hero.tsx",
      "components/Contact.tsx",
      "components/articles/ArticleHeadwayCta.tsx",
    ]) {
      const component = fs.readFileSync(path.resolve(__dirname, "..", rel), "utf8");
      assert.match(component, /PublicBookingLinks/);
      assert.doesNotMatch(component, /legacy-link-projection|projectLegacyPublicLinks|validateExternalLinkConfiguration/);
    }
    assert.match(
      fs.readFileSync(path.resolve(__dirname, "../components/public/PublicBookingLinks.tsx"), "utf8"),
      /readExternalLinkUrl/,
    );
  });
});
