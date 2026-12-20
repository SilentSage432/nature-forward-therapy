/**
 * NFT-STUDIO-009-H5.6-W2 — public Headway and Psychology Today links.
 * Rendering only. No database.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ArticleHeadwayCta } from "@/components/articles/ArticleHeadwayCta";
import { Contact } from "@/components/Contact";
import { Hero } from "@/components/Hero";
import {
  generationZeroPublishedButtons,
  publishedButtonsOnSurface,
} from "@/lib/public-booking-buttons";
import { FALLBACK_CONTENT, type SiteContent } from "@/lib/types";

const HEADWAY = "https://headway.example.test/nicole?utm=1#book";
const PSYCHOLOGY = "http://psychologytoday.example.test/nicole#profile";
const UNSAFE = "javascript:alert(1)";
const CREDENTIAL = "https://user:secret@example.com/a";

function profile(overrides: Partial<SiteContent["profile"]> = {}): SiteContent["profile"] {
  return {
    ...FALLBACK_CONTENT.profile,
    contactImageUrl: "/images/nicole.jpg",
    headshotPath: "/images/nicole.jpg",
    headwayUrl: HEADWAY,
    psychologyTodayUrl: PSYCHOLOGY,
    ...overrides,
  };
}

function buttons(surface: "hero" | "contact" | "article", value: SiteContent["profile"]) {
  return publishedButtonsOnSurface(generationZeroPublishedButtons(value), surface);
}

function hero(overrides?: Partial<SiteContent["profile"]>): string {
  const value = profile(overrides);
  return renderToStaticMarkup(createElement(Hero, { profile: value, buttons: buttons("hero", value) }));
}

function contact(overrides?: Partial<SiteContent["profile"]>): string {
  const value = profile(overrides);
  return renderToStaticMarkup(
    createElement(Contact, {
      profile: value,
      processSteps: FALLBACK_CONTENT.practice.processSteps,
      buttons: buttons("contact", value),
    }),
  );
}

function article(headwayUrl: string): string {
  const value = profile({ headwayUrl });
  return renderToStaticMarkup(
    createElement(ArticleHeadwayCta, { buttons: buttons("article", value) }),
  );
}

function assertSafe(html: string) {
  assert.doesNotMatch(html, /javascript:|data:text|user:secret|href=""/);
  assert.doesNotMatch(html, /href="#"/);
}

describe("public booking links", () => {
  it("keeps both valid buttons, including query, fragment, target, and rel", () => {
    for (const html of [hero(), contact()]) {
      assert.match(html, new RegExp(`href="${HEADWAY.replace(/[?]/g, "\\?")}"`));
      assert.match(html, new RegExp(`href="${PSYCHOLOGY}"`));
      assert.match(html, /target="_blank"/);
      assert.match(html, /rel="noopener noreferrer"/);
      assertSafe(html);
    }
    assert.match(hero(), /Book via Headway/);
    assert.match(hero(), /View Psychology Today Profile/);
    assert.match(contact(), />Headway</);
    assert.match(contact(), /Psychology Today/);
    assert.match(contact(), /Take the Next Step/);
  });

  it("omits only the unsafe button", () => {
    const headwayOnly = hero({ psychologyTodayUrl: UNSAFE });
    assert.match(headwayOnly, /Book via Headway/);
    assert.doesNotMatch(headwayOnly, /View Psychology Today Profile/);
    assert.match(headwayOnly, /Nicole Garcia/);
    assertSafe(headwayOnly);

    const psychologyOnly = contact({ headwayUrl: CREDENTIAL });
    assert.match(psychologyOnly, /Psychology Today/);
    assert.doesNotMatch(psychologyOnly, />Headway</);
    assert.match(psychologyOnly, /Take the Next Step/);
    assert.match(psychologyOnly, /The Path/);
    assertSafe(psychologyOnly);
  });

  it("omits both buttons and leaves the sections in place", () => {
    const emptyHero = hero({ headwayUrl: "", psychologyTodayUrl: "   " });
    assert.doesNotMatch(emptyHero, /Book via Headway/);
    assert.doesNotMatch(emptyHero, /View Psychology Today Profile/);
    assert.match(emptyHero, /Nicole Garcia/);
    assertSafe(emptyHero);

    const emptyContact = contact({ headwayUrl: "not a url", psychologyTodayUrl: null as unknown as string });
    assert.doesNotMatch(emptyContact, />Headway</);
    assert.doesNotMatch(emptyContact, /Psychology Today/);
    assert.match(emptyContact, /Take the Next Step/);
    assert.match(emptyContact, /The Path/);
    assertSafe(emptyContact);
  });

  it("keeps a valid article consultation link and omits an unsafe or missing one", () => {
    const valid = article(HEADWAY);
    assert.match(valid, /Book a Consultation on Headway/);
    assert.match(valid, new RegExp(`href="${HEADWAY.replace(/[?]/g, "\\?")}"`));
    assert.match(valid, /target="_blank"/);
    assert.match(valid, /rel="noopener noreferrer"/);

    const page = renderToStaticMarkup(
      createElement(
        Fragment,
        null,
        createElement("p", null, "The essay body stays on the page."),
        createElement(ArticleHeadwayCta, { buttons: buttons("article", profile({ headwayUrl: UNSAFE })) }),
      ),
    );
    assert.match(page, /The essay body stays on the page/);
    assert.doesNotMatch(page, /Book a Consultation on Headway/);
    assertSafe(page);

    assert.equal(article(""), "");
    assert.equal(article(CREDENTIAL), "");
  });
});
