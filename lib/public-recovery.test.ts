import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  homepageSectionLocation,
  redirectHomepageSection,
} from "./public-recovery";
import { shouldRedirectInactiveMaintenanceVisit } from "./system-settings-shared";

describe("inactive maintenance visits", () => {
  it("sends a direct visit home only while the gate is off", () => {
    assert.equal(shouldRedirectInactiveMaintenanceVisit("/maintenance", false), true);
    assert.equal(
      shouldRedirectInactiveMaintenanceVisit("/maintenance/", false),
      true,
    );
    assert.equal(shouldRedirectInactiveMaintenanceVisit("/maintenance", true), false);
    assert.equal(shouldRedirectInactiveMaintenanceVisit("/maintenance/", true), false);
  });

  it("leaves public, admin, and unknown paths alone", () => {
    for (const path of ["/", "/articles", "/bookshelf", "/login", "/admin", "/about", "/nope"]) {
      assert.equal(shouldRedirectInactiveMaintenanceVisit(path, false), false);
      assert.equal(shouldRedirectInactiveMaintenanceVisit(path, true), false);
    }
  });
});

describe("homepage section recovery", () => {
  it("maps the three legacy paths onto homepage anchors", () => {
    assert.equal(homepageSectionLocation("/about"), "/#about");
    assert.equal(homepageSectionLocation("/specialties"), "/#specialties");
    assert.equal(homepageSectionLocation("/contact"), "/#contact");
    assert.equal(homepageSectionLocation("/about/"), "/#about");
  });

  it("keeps the query string and does not recover unknown paths", () => {
    assert.equal(homepageSectionLocation("/about", "?ref=1"), "/?ref=1#about");
    assert.equal(homepageSectionLocation("/contact", "?x=1&y=2"), "/?x=1&y=2#contact");
    assert.equal(homepageSectionLocation("/articles"), null);
    assert.equal(homepageSectionLocation("/admin"), null);
    assert.equal(homepageSectionLocation("/an-unknown-public-path"), null);
  });

  it("returns a permanent redirect whose location includes the anchor", async () => {
    const response = redirectHomepageSection(
      new Request("https://www.flockoffox.org/about?ref=1"),
    );
    assert.equal(response.status, 308);
    assert.equal(
      response.headers.get("location"),
      "https://www.flockoffox.org/?ref=1#about",
    );

    const unknown = redirectHomepageSection(
      new Request("https://www.flockoffox.org/an-unknown-public-path"),
    );
    assert.equal(unknown.status, 404);
  });
});

describe("recovery wiring", () => {
  it("keeps the maintenance redirect temporary and the unmatched page separate", () => {
    const proxy = readFileSync("proxy.ts", "utf8");
    const config = readFileSync("next.config.ts", "utf8");
    const notFound = readFileSync("app/global-not-found.tsx", "utf8");
    assert.match(proxy, /shouldRedirectInactiveMaintenanceVisit/);
    assert.match(proxy, /307/);
    assert.match(proxy, /private, no-store/);
    assert.match(config, /globalNotFound:\s*true/);
    assert.equal(notFound.includes("/admin"), false);
    assert.equal(notFound.includes("/login"), false);
    assert.match(notFound, /Page not found/);
    assert.match(notFound, /href: "\/#about"/);
    assert.match(notFound, /getPublishedPresentationConfig/);
  });
});
