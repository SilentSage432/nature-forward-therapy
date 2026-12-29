/**
 * Magic-link credential logging and authorization boundaries.
 * These tests inspect source and RBAC helpers. They do not print tokens.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { canAccessAdminPath, isDeveloper, isEditor } from "@/lib/rbac";
import { isCredentialsAuthPath } from "@/lib/rate-limit";

const issueRoute = readFileSync("app/api/admin/magic-link/route.ts", "utf8");
const consumeRoute = readFileSync("app/api/auth/magic-login/route.ts", "utf8");
const authSource = readFileSync("lib/auth.ts", "utf8");
const usersUi = readFileSync("components/admin/UsersManager.tsx", "utf8");

describe("magic-link credential logging", () => {
  it("does not write magic-link URLs or tokens to issuance logs", () => {
    assert.doesNotMatch(issueRoute, /console\.info\(\s*"\[magic-link\]"/);
    assert.doesNotMatch(issueRoute, /console\.(?:log|info|debug|warn|error)\([^)]*url/);
    assert.doesNotMatch(issueRoute, /console\.(?:log|info|debug|warn|error)\([^)]*token/);
    assert.match(issueRoute, /console\.error\("\[magic-link\]", \{ status: "failed" \}\)/);
  });

  it("does not serialize magic-login failures with credential-bearing objects", () => {
    assert.doesNotMatch(consumeRoute, /console\.error\("\[magic-login\] rejected", result\)/);
    assert.doesNotMatch(consumeRoute, /console\.error\("\[magic-login\]", error\)/);
    assert.doesNotMatch(consumeRoute, /error\.message/);
    assert.match(consumeRoute, /\{ status: "rejected" \}/);
    assert.match(consumeRoute, /\{ status: "auth-error", type: error\.type \}/);
    assert.match(consumeRoute, /\{ status: "failed" \}/);
  });

  it("keeps the authenticated delivery response and developer gate", () => {
    assert.match(issueRoute, /isDeveloper\(session\?\.user\?\.role\)/);
    assert.match(issueRoute, /url,/);
    assert.match(usersUi, /fetch\("\/api\/admin\/magic-link"/);
    assert.match(usersUi, /setMagicUrl\(body\.url\)/);
  });

  it("preserves token generation, 15-minute expiry, and one-time consumption", () => {
    assert.match(issueRoute, /randomBytes\(32\)\.toString\("hex"\)/);
    assert.match(issueRoute, /15 \* 60 \* 1000/);
    assert.match(authSource, /prisma\.magicToken\.findUnique/);
    assert.match(authSource, /Single-use: consume immediately/);
    assert.match(authSource, /prisma\.magicToken\.delete/);
    assert.match(authSource, /Fail closed/);
  });
});

describe("magic-link authorization and rate-limit preservation", () => {
  it("keeps developer-only issuance and editor admin boundaries", () => {
    assert.equal(isDeveloper("DEVELOPER"), true);
    assert.equal(isDeveloper("EDITOR"), false);
    assert.equal(isDeveloper(undefined), false);
    assert.equal(isEditor("EDITOR"), true);
    assert.equal(canAccessAdminPath("EDITOR", "/admin/users"), false);
    assert.equal(canAccessAdminPath("DEVELOPER", "/admin/users"), true);
    assert.equal(canAccessAdminPath(undefined, "/admin"), false);
  });

  it("does not change credentials login rate-limit path matching", () => {
    assert.equal(isCredentialsAuthPath("/api/auth/callback/credentials"), true);
    assert.equal(isCredentialsAuthPath("/api/auth/magic-login"), false);
  });
});
