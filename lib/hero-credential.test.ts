import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const hero = readFileSync("components/Hero.tsx", "utf8");
const preview = readFileSync(
  "components/admin/studio/HomepageStudioPreviewV2Document.tsx",
  "utf8",
);
const css = readFileSync("app/globals.css", "utf8");

function headingBlock(source: string): string {
  const start = source.indexOf('className="site-fg-heading animate-slide-up delay-2');
  assert.ok(start >= 0, "hero heading class is present");
  return source.slice(start, start + 700);
}

describe("hero credential wrapping", () => {
  it("keeps the public heading text owned by the profile", () => {
    const heading = headingBlock(hero);
    assert.match(heading, /animate-slide-up delay-2/);
    assert.match(heading, /\{profile\.name\},\{" "\}/);
    assert.match(heading, /className="hero-credential"/);
    assert.match(heading, /\{profile\.credentials\}/);
    assert.equal(hero.includes("LCSW-C"), false);
    assert.match(hero, /alt=\{displayName\}/);
  });

  it("uses the same heading correction in the private canvas preview", () => {
    const heading = headingBlock(preview);
    assert.match(heading, /animate-slide-up delay-2/);
    assert.match(heading, /className="hero-credential"/);
    assert.match(heading, /\{profile\.credentials\}/);
    assert.equal(preview.includes("LCSW-C"), false);
  });

  it("leaves theme heading size authoritative", () => {
    assert.match(css, /--site-heading-hero: clamp\(1\.85rem, 4vw \+ 1rem, 3\.75rem\)/);
    assert.match(css, /--site-heading-hero: clamp\(2\.05rem, 4\.4vw \+ 1rem, 4\.1rem\)/);
    assert.match(css, /--site-heading-hero: clamp\(1\.65rem, 3\.4vw \+ 1rem, 3\.25rem\)/);
    assert.match(
      css,
      /\[data-site-theme\] #hero h1 \{\s*font-size: var\(--site-heading-hero\);\s*max-width: 100%;\s*min-width: 0;\s*\}/,
    );
    assert.match(css, /\[data-site-theme\] #hero \.hero-copy \{\s*container-type: inline-size;\s*\}/);
    assert.match(css, /#hero h1 \.hero-credential/);
    assert.match(css, /white-space: nowrap/);
    assert.equal(css.includes("publishSiteDesignAction"), false);
  });
});
