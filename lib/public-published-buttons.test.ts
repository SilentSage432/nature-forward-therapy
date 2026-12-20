/**
 * NFT-STUDIO-009-H6-J — public button rendering from one publication read.
 * No database. Generation decisions stay in the published-button interpreter.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";
import { ArticleHeadwayCta } from "@/components/articles/ArticleHeadwayCta";
import { Contact } from "@/components/Contact";
import { Hero } from "@/components/Hero";
import {
  interpretPublishedButtonSnapshot,
  publishedButtonsOnSurface,
  type PublishedButtonSnapshot,
  type PublishedButtonsRead,
} from "@/lib/public-booking-buttons";
import { loadPublishedButtons } from "@/lib/public-booking-read";
import { attachPublishedButtonRefresh } from "@/lib/published-button-refresh";
import { FALLBACK_CONTENT } from "@/lib/types";

const HEADWAY = "https://headway.example.test/nicole";
const PSYCHOLOGY = "https://psychologytoday.example.test/nicole";

function snapshot(overrides: Partial<PublishedButtonSnapshot> = {}): PublishedButtonSnapshot {
  return {
    workspaceCount: 1,
    generation: 0,
    profileCount: 1,
    headwayUrl: HEADWAY,
    psychologyTodayUrl: PSYCHOLOGY,
    destinations: [],
    placements: [],
    ...overrides,
  };
}

function ready(read: PublishedButtonsRead) {
  assert.equal(read.status, "ready");
  if (read.status !== "ready") throw new Error("expected a ready publication read");
  return read;
}

function profile() {
  return {
    ...FALLBACK_CONTENT.profile,
    headwayUrl: "https://ignored.example/profile",
    psychologyTodayUrl: "https://ignored.example/other",
    contactImageUrl: "/images/nicole.jpg",
    headshotPath: "/images/nicole.jpg",
  };
}

function hero(read: PublishedButtonsRead) {
  return renderToStaticMarkup(
    createElement(Hero, { profile: profile(), buttons: publishedButtonsOnSurface(read, "hero") }),
  );
}

function contact(read: PublishedButtonsRead) {
  return renderToStaticMarkup(
    createElement(Contact, {
      profile: profile(),
      processSteps: FALLBACK_CONTENT.practice.processSteps,
      buttons: publishedButtonsOnSurface(read, "contact"),
    }),
  );
}

function article(read: PublishedButtonsRead) {
  return renderToStaticMarkup(
    createElement(ArticleHeadwayCta, { buttons: publishedButtonsOnSurface(read, "article") }),
  );
}

function studio(generation: number, placements: PublishedButtonSnapshot["placements"], destinations = [
  { id: "portal", url: "https://portal.example/book", enabled: true },
  { id: "quiet", url: "https://quiet.example/hidden", enabled: false },
  { id: "bad", url: "javascript:alert(1)", enabled: true },
]): PublishedButtonsRead {
  return interpretPublishedButtonSnapshot(snapshot({
    generation,
    destinations,
    placements,
  }));
}

describe("public generation 0 compatibility", () => {
  const read = ready(interpretPublishedButtonSnapshot(snapshot()));

  it("A, B, and C. keeps the legacy labels, destinations, order, target, and rel", () => {
    const heroHtml = hero(read);
    const contactHtml = contact(read);
    const articleHtml = article(read);
    assert.match(heroHtml, /Book via Headway/);
    assert.match(heroHtml, /View Psychology Today Profile/);
    assert.ok(heroHtml.indexOf("Book via Headway") < heroHtml.indexOf("View Psychology Today Profile"));
    assert.match(heroHtml, new RegExp(`href="${HEADWAY}"`));
    assert.match(heroHtml, /target="_blank"/);
    assert.match(heroHtml, /rel="noopener noreferrer"/);
    assert.match(heroHtml, /btn-gold/);
    assert.match(heroHtml, /btn-outline/);
    assert.match(contactHtml, /Psychology Today/);
    assert.match(contactHtml, />Headway</);
    assert.ok(contactHtml.indexOf("Psychology Today") < contactHtml.indexOf(">Headway<"));
    assert.match(articleHtml, /Book a Consultation on Headway/);
    assert.match(articleHtml, new RegExp(`href="${HEADWAY}"`));
    assert.doesNotMatch(heroHtml, /ignored\.example/);
  });

  it("Z. an omitted legacy URL stays omitted and the section remains", () => {
    const read = ready(interpretPublishedButtonSnapshot(snapshot({ headwayUrl: "not a url" })));
    assert.doesNotMatch(hero(read), /Book via Headway/);
    assert.match(hero(read), /Nicole Garcia/);
    assert.match(contact(read), /Psychology Today/);
    assert.doesNotMatch(contact(read), />Headway</);
    assert.equal(article(read), "");
  });
});

describe("public generation greater than zero", () => {
  it("D, E, F, K, L, and M. renders committed labels, order, and emphasis", () => {
    const read = ready(studio(2, [
      { id: "second", linkId: "portal", surface: "hero", label: "Second", sortOrder: 1, visible: true, emphasis: "secondary" },
      { id: "first", linkId: "portal", surface: "hero", label: "First", sortOrder: 0, visible: true, emphasis: "primary" },
      { id: "contact", linkId: "portal", surface: "contact", label: "Write", sortOrder: 0, visible: true, emphasis: "primary" },
      { id: "essay", linkId: "portal", surface: "article", label: "Consult", sortOrder: 0, visible: true, emphasis: "secondary" },
    ]));
    const heroHtml = hero(read);
    assert.ok(heroHtml.indexOf("First") < heroHtml.indexOf("Second"));
    assert.match(heroHtml, /btn-gold[\s\S]*First/);
    assert.match(heroHtml, /btn-outline[\s\S]*Second/);
    assert.match(contact(read), />Write</);
    assert.match(article(read), />Consult</);
    assert.match(article(read), /btn-outline/);
    assert.doesNotMatch(heroHtml, /Book via Headway/);
  });

  it("G. an empty committed snapshot renders no buttons", () => {
    const read = ready(studio(1, []));
    assert.doesNotMatch(hero(read), /href=/);
    assert.doesNotMatch(contact(read), /portal\.example/);
    assert.equal(article(read), "");
    assert.match(hero(read), /Nicole Garcia/);
    assert.match(contact(read), /Take the Next Step/);
  });

  it("H, I, and J. omits hidden placements, disabled destinations, and invalid URLs", () => {
    const read = ready(studio(3, [
      { id: "hidden", linkId: "portal", surface: "hero", label: "Hidden", sortOrder: 0, visible: false, emphasis: "primary" },
      { id: "disabled", linkId: "quiet", surface: "hero", label: "Disabled", sortOrder: 1, visible: true, emphasis: "secondary" },
      { id: "unsafe", linkId: "bad", surface: "contact", label: "Unsafe", sortOrder: 0, visible: true, emphasis: "primary" },
    ]));
    const html = `${hero(read)}\n${contact(read)}`;
    assert.doesNotMatch(html, /Hidden|Disabled|Unsafe|javascript:/);
  });

  it("N. a surface over its cap renders nothing on that surface", () => {
    const placements = [0, 1, 2].map((sortOrder) => ({
      id: `article-${sortOrder}`,
      linkId: "portal",
      surface: "article",
      label: `Article ${sortOrder}`,
      sortOrder,
      visible: true,
      emphasis: sortOrder === 0 ? "primary" as const : "secondary" as const,
    }));
    const read = ready(studio(4, placements));
    assert.equal(article(read), "");
  });

  it("O, P, and Q. missing, invalid, and failed reads render nothing and do not restore legacy labels", async () => {
    for (const read of [
      interpretPublishedButtonSnapshot(snapshot({ workspaceCount: 0, generation: null })),
      interpretPublishedButtonSnapshot(snapshot({ generation: -1 })),
      await loadPublishedButtons(async () => {
        throw new Error("postgres password=secret");
      }),
    ]) {
      assert.equal(read.status, "unavailable");
      const html = `${hero(read)}\n${contact(read)}\n${article(read)}`;
      assert.doesNotMatch(html, /Book via Headway|Psychology Today|>Headway</);
      assert.doesNotMatch(html, /secret/);
    }
  });

  it("R and Y. Hero and Contact share one homepage read, and draft profile URLs are not used", () => {
    const read = ready(studio(5, [
      { id: "hero", linkId: "portal", surface: "hero", label: "Portal", sortOrder: 0, visible: true, emphasis: "primary" },
    ]));
    const html = `${hero(read)}\n${contact(read)}`;
    assert.match(html, /Portal/);
    assert.doesNotMatch(html, /ignored\.example/);
    assert.equal(html.match(/https:\/\/portal\.example\/book/g)?.length, 1);
    assert.match(
      fs.readFileSync("components/site/HomePresentation.tsx", "utf8"),
      /publishedButtonsOnSurface\(publishedButtons, "hero"\)[\s\S]*publishedButtonsOnSurface\(publishedButtons, "contact"\)/,
    );
  });
});

describe("post-commit refresh", () => {
  const success = {
    ok: true as const,
    code: "SUCCESS" as const,
    draftRevision: 4,
    previousGeneration: 1,
    generation: 2,
    previousCanonicalEpoch: 3,
    canonicalEpoch: 4,
    destinationCount: 1,
    placementCount: 1,
  };

  it("S and W. a confirmed commit refreshes once and does not advance generation again", () => {
    let calls = 0;
    const result = attachPublishedButtonRefresh(success, () => {
      calls += 1;
      return "requested";
    });
    assert.equal(calls, 1);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.generation, 2);
      assert.equal(result.previousGeneration, 1);
      assert.equal(result.publicRefresh, "requested");
    }
  });

  it("T and U. a conflict or an unknown outcome does not refresh", () => {
    let calls = 0;
    const refresh = () => {
      calls += 1;
      return "requested" as const;
    };
    const conflict = attachPublishedButtonRefresh(
      { ok: false, code: "CONFLICT", reason: "STALE_GENERATION", message: "Nothing was written." },
      refresh,
    );
    const unknown = attachPublishedButtonRefresh(
      { ok: false, code: "UNKNOWN_OUTCOME", message: "Do not retry." },
      refresh,
    );
    assert.equal(calls, 0);
    assert.equal(conflict.ok, false);
    assert.equal(unknown.ok, false);
    if (!unknown.ok) assert.equal(unknown.code, "UNKNOWN_OUTCOME");
  });

  it("V. a refresh failure keeps the committed generation and does not claim the public page was checked", () => {
    const result = attachPublishedButtonRefresh(success, () => {
      throw new Error("revalidate failed: postgres password=secret");
    });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.generation, 2);
      assert.equal(result.publicRefresh, "uncertain");
      assert.equal(JSON.stringify(result).includes("secret"), false);
      assert.equal(JSON.stringify(result).includes("UNKNOWN_OUTCOME"), false);
    }
  });
});
