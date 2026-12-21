import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const navbar = readFileSync("components/Navbar.tsx", "utf8");
const footer = readFileSync("components/Footer.tsx", "utf8");
const loginPage = readFileSync("app/login/page.tsx", "utf8");
const loginClient = readFileSync("components/admin/LoginPageClient.tsx", "utf8");
const proxy = readFileSync("proxy.ts", "utf8");

describe("public staff navigation", () => {
  it("keeps the public header links and removes the staff login entry", () => {
    for (const label of ["About", "Specialties", "Essays", "Bookshelf", "Contact"]) {
      assert.match(navbar, new RegExp(`label: "${label}"`));
    }
    assert.equal(navbar.includes("Portal Login"), false);
    assert.equal(navbar.includes("Staff Login"), false);
    assert.equal(navbar.includes('href="/login"'), false);
    assert.equal(navbar.includes("Client Portal"), false);
  });

  it("keeps one discreet footer staff login to the existing route", () => {
    assert.equal(footer.includes("Portal Login"), false);
    assert.match(footer, /href="\/login"/);
    assert.match(footer, />\s*Staff Login\s*</);
    assert.equal(footer.split('href="/login"').length - 1, 1);
    assert.equal(footer.includes("Client Portal"), false);
    assert.match(footer, /href="\/articles"/);
    assert.match(footer, /href="\/bookshelf"/);
  });

  it("leaves the staff login route and anonymous admin redirect in place", () => {
    assert.match(loginPage, /redirect\("\/admin"\)/);
    assert.match(loginClient, /CMS Sign In/);
    assert.match(proxy, /pathname\.startsWith\("\/admin"\)/);
    assert.match(proxy, /new URL\("\/login"/);
  });
});
